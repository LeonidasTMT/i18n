'use strict';
// apply_review.cjs — turn reviewer findings TSVs into catalog EDITED rows + exact
// provenance-path reverse-patch of www/data.
//
// Audit §30 rewrite: catalog source of truth is catalog/provenance.jsonl (the db.cjs
// DB, per WORKFLOW.md §3/§5) — NOT catalog/catalog.json. Findings resolve by exact
// JP match against unique catalog rows; anything ambiguous, stale, malformed or
// conflicting aborts BEFORE any write (safe partial only via --allow-partial).
// Reverse-patching walks each row's rawKeys to the exact JSON node, verifies the
// current value, and mutates only that node. No global text replacement, no
// hardcoded project paths.
//
// usage: I8N_DATA_DIR=<dir> node tools/apply_review.cjs <review.tsv>... [--dry] [--allow-partial] [--data <dir>]
// review TSV columns (strict, 7): dumpfile, line, jp, en_current, verdict, en_proposed, reason
const fs = require('fs');
const path = require('path');

const DB_NAME = 'provenance.jsonl';
const COLS = 7;

function resolveKey(root, keyPath) {
  let node = root;
  for (const seg of String(keyPath).split('/')) {
    if (seg === '' || node == null) return undefined;
    node = node[/^\d+$/.test(seg) ? Number(seg) : seg];
  }
  return node;
}

function loadRows(catalogDir) {
  const p = path.join(catalogDir, DB_NAME);
  if (!fs.existsSync(p)) throw new Error('no provenance DB at ' + catalogDir + ' — run db.cjs init');
  return fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
}

const curEn = (r) => (r.edited != null && r.edited !== '' ? r.edited : r.mtl);

// §30.6: strict TSV — wrong column counts are malformed findings, not skipped lines.
function parseReviewFile(p) {
  const lines = fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim());
  const findings = [];
  const malformed = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split('\t');
    if (c.length !== COLS) {
      malformed.push({ file: p, lineNo: i + 1, cols: c.length, text: lines[i].slice(0, 60) });
      continue;
    }
    if (c[4] !== 'fix') continue; // keep/ok verdicts carry no change
    findings.push({ dumpfile: c[0], line: +c[1], jp: c[2], en: c[3], verdict: c[4], prop: c[5], reason: c[6], srcLine: i + 1 });
  }
  return { findings, malformed };
}

function stamp() { return new Date().toISOString().replace(/[:.]/g, '-'); }

function applyReview(opts) {
  const { catalogDir, reviewFiles, dry = false, allowPartial = false } = opts;
  const dataDir = opts.dataDir;
  if (!dataDir) throw new Error('dataDir required (env I8N_DATA_DIR or --data; no hardcoded fallback)');
  if (!fs.existsSync(dataDir)) throw new Error('dataDir not found: ' + dataDir);
  if (!catalogDir || !fs.existsSync(catalogDir)) throw new Error('catalogDir not found: ' + catalogDir);
  const rows = loadRows(catalogDir);

  let findings = [];
  let malformed = [];
  for (const f of reviewFiles) {
    const r = parseReviewFile(f);
    findings = findings.concat(r.findings);
    malformed = malformed.concat(r.malformed);
  }

  // --- resolve every finding against exact catalog rows (never guess) ---
  const unresolved = [];
  const conflicts = [];
  const resolved = new Map(); // row.key -> {row, f}
  for (const f of findings) {
    const matches = rows.filter((r) => r.jp === f.jp);
    if (matches.length === 0) { unresolved.push({ f, reason: 'jp not in catalog' }); continue; }
    if (matches.length > 1) { unresolved.push({ f, reason: 'ambiguous jp: ' + matches.length + ' catalog rows share it' }); continue; }
    const row = matches[0];
    const cur = curEn(row);
    if (cur !== f.en) {
      unresolved.push({ f, reason: 'current EN mismatch (catalog=' + JSON.stringify(cur) + ' finding=' + JSON.stringify(f.en) + ')' });
      continue;
    }
    const prev = resolved.get(row.key);
    if (prev && prev.f.prop !== f.prop) { conflicts.push({ f, reason: 'conflicting prop for row ' + row.key + ': ' + prev.f.prop + ' vs ' + f.prop }); continue; }
    if (!prev) resolved.set(row.key, { row, f });
  }

  const blocked = unresolved.length || conflicts.length || malformed.length;
  const report = { applied: 0, unresolved, conflicts, malformed, mismatches: [], dry, written: false, verification: null, plan: null };
  const work = [...resolved.values()];
  report.plan = {
    catalog: work.map((w) => ({ key: w.row.key, jp: w.row.jp, from: curEn(w.row), to: w.f.prop, status: 'EDITED' })),
    mutations: [],
  };

  if (blocked && !allowPartial) return report; // zero writes

  // --- build the exact-node mutation plan ---
  const docCache = new Map();
  const mutations = [];
  for (const { row, f } of work) {
    for (const rk of row.rawKeys || []) {
      const [file, ...segs] = rk.split('/');
      const kp = segs.join('/');
      const p = path.join(dataDir, file);
      if (!fs.existsSync(p)) { report.mismatches.push({ row: row.key, rk, reason: 'data file missing' }); continue; }
      if (!docCache.has(file)) docCache.set(file, JSON.parse(fs.readFileSync(p, 'utf8')));
      const node = resolveKey(docCache.get(file), kp);
      if (node === f.prop) continue; // already applied
      if (typeof node === 'string' && node === f.en) mutations.push({ file, kp, old: f.en, neu: f.prop });
      else report.mismatches.push({ row: row.key, rk, reason: 'node value is neither old nor new EN: ' + JSON.stringify(node).slice(0, 40) });
    }
  }
  report.plan.mutations = mutations;
  if (report.mismatches.length && !allowPartial) return report; // zero writes

  if (dry) { report.applied = work.length; return report; }

  // --- atomic write: backups, temp files, validation, rename, post-verify ---
  const ts = stamp();
  const catPath = path.join(catalogDir, DB_NAME);
  fs.copyFileSync(catPath, catPath + '.bak-' + ts);
  for (const { row, f } of work) {
    row.edited = f.prop;
    row.status = 'EDITED';
    row.editReason = (row.editReason ? row.editReason + '; ' : '') + f.reason;
  }
  const tmpCat = catPath + '.tmp-' + ts;
  fs.writeFileSync(tmpCat, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  fs.readFileSync(tmpCat, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); // validate
  fs.renameSync(tmpCat, catPath);

  const byFile = new Map();
  for (const m of mutations) (byFile.get(m.file) || byFile.set(m.file, []).get(m.file)).push(m);
  const touched = [];
  for (const [file, ms] of byFile) {
    const p = path.join(dataDir, file);
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    const pre = JSON.parse(JSON.stringify(doc));
    for (const m of ms) {
      const node = resolveKey(doc, m.kp);
      if (node !== m.old) throw new Error('internal: node drifted before write ' + m.file + '::' + m.kp);
      const segs = m.kp.split('/');
      let target = doc;
      for (let i = 0; i < segs.length - 1; i++) target = target[/^\d+$/.test(segs[i]) ? Number(segs[i]) : segs[i]];
      target[segs[segs.length - 1]] = m.neu;
    }
    JSON.parse(JSON.stringify(doc)); // validate
    fs.copyFileSync(p, p + '.bak-' + ts);
    const tmp = p + '.tmp-' + ts;
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 1), 'utf8');
    JSON.parse(fs.readFileSync(tmp, 'utf8')); // validate
    fs.renameSync(tmp, p);
    touched.push({ file, p, pre, intended: new Set(ms.map((m) => m.kp)), ms });
  }

  // --- post-write proof: intended nodes hold the new value, nothing else moved ---
  let unintended = 0;
  for (const t of touched) {
    const post = JSON.parse(fs.readFileSync(t.p, 'utf8'));
    if (!deepEqualSkipping(post, t.pre, t.intended)) unintended += 1;
    for (const m of t.ms) if (resolveKey(post, m.kp) !== m.neu) unintended += 1;
  }
  report.verification = { intendedNodesChanged: mutations.length, unintendedChanges: unintended, backups: ts };
  report.applied = work.length;
  report.written = true;
  return report;
}

// deep compare except at skip paths (prefix match on "/"-joined key path)
function deepEqualSkipping(a, b, skip, prefix) {
  prefix = prefix || '';
  if (skip.has(prefix)) return true;
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a); const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    const p = prefix ? prefix + '/' + k : String(k);
    if (!deepEqualSkipping(a[k], b[k], skip, p)) return false;
  }
  return true;
}

function main() {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const dry = args.includes('--dry');
  const allowPartial = args.includes('--allow-partial');
  let dataDir = process.env.I8N_DATA_DIR || null;
  const di = args.indexOf('--data');
  if (di >= 0 && args[di + 1]) dataDir = args[di + 1];
  const catalogDir = path.resolve(__dirname, '..', 'catalog');
  const rep = applyReview({ catalogDir, dataDir, reviewFiles: files, dry, allowPartial });
  console.log('applied', rep.applied, '| unresolved', rep.unresolved.length, '| conflicts', rep.conflicts.length, '| malformed', rep.malformed.length, '| mismatches', rep.mismatches.length, rep.written ? '| WRITTEN' : rep.dry ? '| DRY' : '| ABORTED (no writes)');
  for (const u of rep.unresolved) console.log('  UNRESOLVED', u.f.dumpfile, u.f.srcLine, u.f.jp.slice(0, 40), '::', u.reason);
  for (const c of rep.conflicts) console.log('  CONFLICT', c.f.dumpfile, c.f.srcLine, '::', c.reason);
  for (const m of rep.malformed) console.log('  MALFORMED', m.file, m.lineNo, 'cols=' + m.cols);
  for (const m of rep.mismatches) console.log('  MISMATCH', m.row, m.rk, '::', m.reason);
  if (rep.verification) console.log('  verification:', JSON.stringify(rep.verification));
  if (!rep.written && !rep.dry && (rep.unresolved.length || rep.conflicts.length || rep.malformed.length || rep.mismatches.length)) process.exitCode = 1;
}

module.exports = { applyReview, parseReviewFile };

if (require.main === module) main();