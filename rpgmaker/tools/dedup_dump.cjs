'use strict';
// dedup_dump.cjs — collapse structural sequence dumps to unique JP lines for review.
//
// Audit §26 rewrite: parse EVERY line type the sequence dumper emits — dialogue
// ("JP[spk]: …"), choices ("[k] JP: …") and WHEN arms — and pair each EN with the
// JP occurrence it actually follows (WITH context: map/event/page/common/choice index)
// BEFORE deduplicating. The old parser recognised only "JP[…]:", so every choice
// line vanished and choice ENs attached to the preceding dialogue line.
// Dedup is a work-saving VIEW over complete occurrence data (§31): contexts are
// preserved, and a unique JP with distinct EN values is reported as a
// context-sensitive conflict, never silently resolved.
//
// usage: node tools/dedup_dump.cjs [srcDir] [outDir]
const fs = require('fs');
const path = require('path');

const RE_CTX = /^\s*(EV \d+ .*|PAGE \d+ .*|-> COMMON .*)$/;
const RE_CHOICE = /^\s*\[(\d+)\]\s*JP:\s*(.*)$/;
const RE_JP = /^\s*JP(?:\[[^\]]*\]|\?):\s*(.*)$/;
const RE_EN = /^\s*EN:\s*(.*)$/;

function parseDumpLines(lines) {
  const recs = [];
  let ctx = '';
  for (const l of lines) {
    const c = l.match(RE_CTX);
    if (c) { ctx = c[1].trim(); continue; }
    const ch = l.match(RE_CHOICE);
    if (ch) { recs.push({ kind: 'choice', jp: ch[2], en: null, ctx, choiceIdx: +ch[1] }); continue; }
    const j = l.match(RE_JP);
    if (j) { recs.push({ kind: 'dialogue', jp: j[1], en: null, ctx }); continue; }
    const e = l.match(RE_EN);
    if (e) {
      for (let i = recs.length - 1; i >= 0; i--) {
        if (recs[i].en === null) { recs[i].en = e[1]; break; }
      }
    }
  }
  return recs;
}

function buildUnique(recs) {
  const order = [];
  const byJp = new Map();
  for (const r of recs) {
    let u = byJp.get(r.jp);
    if (!u) {
      u = { jp: r.jp, kind: r.kind, choiceIdx: r.choiceIdx == null ? null : r.choiceIdx, n: 0, ctxs: [], ens: [], missing: 0, conflict: false };
      byJp.set(r.jp, u);
      order.push(r.jp);
    }
    u.n += 1;
    u.ctxs.push(r.ctx);
    if (r.en === null) u.missing += 1;
    else if (!u.ens.includes(r.en)) u.ens.push(r.en);
  }
  const unique = order.map((k) => {
    const u = byJp.get(k);
    u.conflict = u.ens.length > 1;
    return u;
  });
  return { unique, conflicts: unique.filter((u) => u.conflict) };
}

function main() {
  const SRC = process.argv[2] || path.join(__dirname, '..', 'work', 'editorial', 'seq');
  const OUT = process.argv[3] || path.join(SRC, 'dedup');
  fs.mkdirSync(OUT, { recursive: true });
  let conflictsTotal = 0;
  for (const fn of fs.readdirSync(SRC)) {
    if (!fn.endsWith('.txt') || fn.startsWith('dedup')) continue;
    const lines = fs.readFileSync(path.join(SRC, fn), 'utf8').split('\n');
    const { unique, conflicts } = buildUnique(parseDumpLines(lines));
    conflictsTotal += conflicts.length;
    const out = ['# ' + fn + ' — unique JP lines in first-appearance order (static structural traversal; occurrence contexts preserved)', ''];
    for (const r of unique) {
      out.push('[' + r.n + 'x] ctx: ' + r.ctxs[0] + (r.ctxs.length > 1 ? ' (+' + (r.ctxs.length - 1) + ' more contexts)' : ''));
      out.push('JP: ' + r.jp);
      out.push('EN: ' + (r.ens[0] || ''));
      if (r.conflict) out.push('# CONFLICT: distinct EN values across occurrences: ' + r.ens.join(' || '));
      if (r.missing) out.push('# MISSING EN on ' + r.missing + ' occurrence(s)');
      out.push('');
    }
    fs.writeFileSync(path.join(OUT, fn), out.join('\n'));
    console.log(fn, 'unique', unique.length, 'of', unique.reduce((a, r) => a + r.n, 0), '| conflicts', conflicts.length);
  }
  if (conflictsTotal) console.log('!! ' + conflictsTotal + ' context-sensitive conflict(s) — inspect before applying shared translations');
}

module.exports = { parseDumpLines, buildUnique };

if (require.main === module) main();