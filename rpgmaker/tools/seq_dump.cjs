#!/usr/bin/env node
// Static STRUCTURAL traversal of dialog sources for review (audit §25 relabel).
// This tool walks Map*.json + CommonEvents.json in deterministic FILE order —
// maps sorted by name, events/pages in file order, common events inlined at
// call sites up to depth 2, cycles reported. It is NOT player execution order:
// no save state is loaded and page conditions are printed UNRESOLVED. Choice
// stems and WHEN arms are included so review data keeps its branch context.
// Usage: node tools/seq_dump.cjs <backupDir> [outDir]   (backupDir required)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function headerLine(file) {
  return '# ' + file + ' — static structural traversal (file order; NOT player execution order; page conditions unresolved)';
}

// --- catalog reverse index: "MapXXX.json/events/E/pages/P/list/L/parameters/..." -> key
function buildIndexes(catPath) {
  const rev = new Map();
  const jpIdx = new Map();
  for (const line of fs.readFileSync(catPath, 'utf8').trim().split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    for (const p of r.rawKeys || []) rev.set(p, r);
    if (!jpIdx.has(r.jp)) jpIdx.set(r.jp, r);
  }
  return { rev, jpIdx };
}

// --- condition rendering (printed, never resolved: no save-state evaluation) ---
function condStr(cond) {
  if (!cond) return '-';
  const parts = [];
  if (cond.switch1Valid) parts.push('sw' + cond.switch1Id + ' ON');
  if (cond.switch2Valid) parts.push('sw' + cond.switch2Id + ' ON');
  if (cond.variableValid) parts.push('var' + cond.variableId + ' >= ' + cond.variableValue); // MV page cond: value >= variableValue
  if (cond.itemValid) parts.push('item' + cond.itemId);
  if (cond.actorValid) parts.push('actor' + cond.actorId + ' in party');
  if (cond.selfSwitchValid) parts.push('self=' + cond.selfSwitchCh);
  return parts.length ? parts.join(' & ') : '-';
}

function pageCondLine(cond) {
  const s = condStr(cond);
  return s === '-' ? s : s + ' [UNRESOLVED: no save-state evaluation]';
}

// --- command walk ---
function dumpList(list, base, indent, out, depth, commonStack, evName, idx) {
  const pad = '  '.repeat(indent);
  idx = idx || { rev: new Map(), jpIdx: new Map() };
  const enOf = (p, jp) => {
    const r = idx.rev.get(p) || (jp !== undefined ? idx.jpIdx.get(jp) : undefined);
    return r ? (r.edited || r.mtl || '') : '';
  };
  let i = 0;
  while (i < list.length) {
    const cmd = list[i];
    const code = cmd.code;
    const p = cmd.parameters || [];
    const at = (sub) => `${base}/list/${i}/parameters${sub}`;
    i++;
    switch (code) {
      case 0: break; // end
      case 101: { // text header: speaker param0 (empty => narration box)
        const spk = p[0] || '';
        let firstTxt = '';
        for (let j = i; j < list.length && list[j].code === 401; j++) { firstTxt = list[j].parameters[0]; break; }
        const tag = firstTxt.match(/<([^>]+)>/);
        const pre = firstTxt.match(/^([^<\n]{1,8})：/);
        const spkName = spk || (tag ? tag[1] : pre ? pre[1] : (evName && !/^EV\d+$/.test(evName) ? evName : ''));
        out.push(`${pad}BOX${spkName ? ' SPK:' + spkName : ' SPK:? (untagged — decide from staging above)'}:`);
        let cur = spkName;
        while (i < list.length && list[i].code === 401) {
          const txt = list[i].parameters[0];
          const t2 = txt.match(/<([^>]+)>/);
          const p2 = txt.match(/^([^<\n]{1,8})：/);
          if (t2) cur = t2[1]; else if (p2) cur = p2[1];
          out.push(`${pad}  JP${cur ? '[' + cur + ']' : '[?]'}: ${txt.replace(/\n/g, ' / ')}`);
          const en = enOf(`${base}/list/${i}/parameters/0`, txt);
          if (en) out.push(`${pad}  EN: ${en.replace(/\n/g, ' / ')}`);
          i++;
        }
        break;
      }
      case 102: { // show choices: p[0] = [[text,...],...]
        out.push(`${pad}CHOICES:`);
        (p[0] || []).forEach((c, k) => {
          const t = typeof c === 'string' ? c : (c[0] || '');
          out.push(`${pad}  [${k}] JP: ${t}`);
          const en = enOf(at('/0') + '/' + k, t); // choice text lives at parameters/0/<k>
          if (en) out.push(`${pad}      EN: ${en}`);
        });
        break;
      }
      case 402: out.push(`${pad}WHEN choice ${p[0]} "${p[1] || ''}":`); break;
      case 403: out.push(`${pad}WHEN cancel:`); break;
      case 108: out.push(`${pad}// ${p[0]}`); break;
      case 111: out.push(p[0] === 0 ? `${pad}IF switch${p[1]} ${p[2] ? 'ON' : 'OFF'}`
        : p[0] === 1 ? `${pad}IF var${p[1]} ${p[3] === 0 ? '==' : p[3] === 1 ? '>=' : '<='} ${p[2]}`
        : `${pad}IF script: ${String(p[1]).slice(0, 70)}`); break;
      case 201: out.push(`${pad}TRANSFER -> map ${p[0] === 0 ? p[1] : 'var' + p[1]} @${p[2]},${p[3]} dir${p[4]}`); break;
      case 117: { // call common event
        const ce = idx.commonById ? idx.commonById.get(p[0]) : undefined;
        if (commonStack.includes(p[0])) {
          out.push(`${pad}-> COMMON ${p[0]} (CYCLE — not inlined)`);
        } else if (ce && depth < 2) {
          out.push(`${pad}-> COMMON ${p[0]} "${ce.name}" (inlined)`);
          dumpList(ce.list, `CommonEvents.json/${p[0]}`, indent + 1, out, depth + 1, commonStack.concat([p[0]]), evName, idx);
        } else if (ce) {
          out.push(`${pad}-> COMMON ${p[0]} "${ce.name}"`);
          out.push(`${pad}   (depth cap: body not inlined)`);
        } else {
          out.push(`${pad}-> COMMON ${p[0]} (missing)`);
        }
        break;
      }
      case 205: { // loop / break-loop; with-list form carries its body
        out.push(`${pad}LOOP break=${p[0]}`);
        if (p[1] && p[1].list) dumpList(p[1].list, base + '@loop', indent + 1, out, depth, commonStack, evName, idx);
        break;
      }
      case 221: out.push(`${pad}LABEL ${p[0] === undefined ? '' : p[0]}`); break;
      case 121: out.push(`${pad}set switch ${p[0]}=${p[1] ? 'ON' : 'OFF'}`); break;
      case 122: out.push(`${pad}set var ${p[0]} ${p[1]}=${p[2]}`); break;
      case 123: out.push(`${pad}set self ${p[0]}=${p[1] ? 'ON' : 'OFF'}`); break;
      case 125: out.push(`${pad}var-op ${p[0]} ${p[1]}`); break;
      case 230: out.push(`${pad}gold ${p[0]}`); break;
      case 231: out.push(`${pad}erase event`); break;
      case 232: out.push(`${pad}shake`); break;
      case 235: out.push(`${pad}wait ${p[0]}`); break;
      case 250: out.push(`${pad}wait`); break;
      case 212: out.push(`${pad}anim`); break;
      case 213: out.push(`${pad}balloon`); break;
      case 222: out.push(`${pad}fadein`); break;
      case 223: out.push(`${pad}tint`); break;
      case 224: out.push(`${pad}flash`); break;
      case 241: out.push(`${pad}bgm ${p[0] && p[0].name ? p[0].name : ''}`); break;
      case 311: out.push(`${pad}picture`); break;
      case 356: out.push(`${pad}plugin ${String(p[0]).slice(0, 40)}`); break;
      case 355: out.push(`${pad}script ${String(p[0]).slice(0, 60)}`); break;
      case 404: case 411: case 412: case 505: break; // editor sentinels, engine skips
      default: out.push(`${pad}<code ${code}>`); break;
    }
  }
}

function main() {
  const BAK = process.argv[2];
  if (!BAK) {
    console.error('usage: node seq_dump.cjs <backupDir> [outDir] — backupDir is required (no default); this is a static structural traversal, not an execution-order dump');
    process.exit(2);
  }
  const OUT = process.argv[3] || path.join(ROOT, 'work/editorial/seq');
  const CAT = path.join(ROOT, 'catalog/provenance.jsonl');
  const { rev, jpIdx } = fs.existsSync(CAT) ? buildIndexes(CAT) : { rev: new Map(), jpIdx: new Map() };
  const readJson = (f) => JSON.parse(fs.readFileSync(path.join(BAK, f), 'utf8'));
  const maps = fs.readdirSync(BAK).filter((f) => /^Map\d+\.json$/.test(f)).sort();
  const common = readJson('CommonEvents.json');
  const commonById = new Map(common.map((c, i) => [i, c]));
  const idx = { rev, jpIdx, commonById };

  fs.mkdirSync(OUT, { recursive: true });
  const callSites = new Map(); // commonId -> ["MapXXX evN", ...]
  for (const f of maps) {
    const d = readJson(f);
    const lines = [headerLine(f)];
    for (const ev of d.events) {
      if (!ev) continue;
      const hasText = ev.pages.some((pg) => pg.list.some((c) => c.code === 101 || c.code === 102 || c.code === 108 || c.code === 117));
      if (!hasText) continue;
      lines.push('');
      lines.push(`EV ${ev.id} "${ev.name}" @${ev.x},${ev.y} pages=${ev.pages.length}`);
      ev.pages.forEach((pg, pi) => {
        lines.push(`  PAGE ${pi} cond: ${pageCondLine(pg.conditions)}`);
        dumpList(pg.list, `${f}/events/${ev.id}/pages/${pi}`, 2, lines, 0, [], ev.name, idx);
      });
      const walk = (list) => list.forEach((c) => {
        if (c.code === 117) { const k = c.parameters[0]; if (!callSites.has(k)) callSites.set(k, []); callSites.get(k).push(`${f} ev${ev.id}`); }
        else if (c.code === 205 && c.parameters[1] && c.parameters[1].list) walk(c.parameters[1].list);
      });
      ev.pages.forEach((pg) => walk(pg.list));
    }
    fs.writeFileSync(path.join(OUT, f.replace('.json', '.txt')), lines.join('\n') + '\n');
  }
  const cl = ['# CommonEvents — bodies inlined at call sites above; call sites listed here (static structural traversal)'];
  common.forEach((ce, i) => {
    if (!ce || !ce.list) return;
    cl.push('');
    cl.push(`COMMON ${i} "${ce.name}"  trigger=${ce.trigger}  called from: ${(callSites.get(i) || []).join(', ') || '(none found)'}`);
    dumpList(ce.list, `CommonEvents.json/${i}`, 1, cl, 1, [i], undefined, idx);
  });
  fs.writeFileSync(path.join(OUT, 'common.txt'), cl.join('\n') + '\n');
  console.log('wrote', maps.length, 'map dumps + common.txt (static structural traversal) ->', OUT);
}

module.exports = { dumpList, condStr, pageCondLine, headerLine, buildIndexes };

if (require.main === module) main();