'use strict';
// Regression tests for apply_review.cjs (audit findings §30, §30.2 catalog SoT).
// Catalog source of truth: catalog/provenance.jsonl (db.cjs + WORKFLOW.md §3/§5),
// NOT catalog/catalog.json — apply_review must read provenance.jsonl.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ar = require('../apply_review.cjs');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arfix-'));
  const catalogDir = path.join(root, 'catalog');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(catalogDir);
  fs.mkdirSync(dataDir);
  const keyPath = 'events/1/pages/0/list/1/parameters/0';
  const rows = [
    { key: 's1', jp: 'JP-one', count: 1, rawKeys: [`Map0001.json/${keyPath}`], triage: 'dialogue', mtl: 'OLD-one', edited: null, editReason: null, status: 'MTL' },
    { key: 's2', jp: 'JP-two', count: 1, rawKeys: [`Map0001.json/events/1/pages/0/list/3/parameters/0`], triage: 'dialogue-choice', mtl: 'OLD-two', edited: null, editReason: null, status: 'MTL' },
  ];
  fs.writeFileSync(path.join(catalogDir, 'provenance.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(dataDir, 'Map0001.json'), JSON.stringify({
    events: [null, { id: 1, name: 'ev', pages: [{ conditions: null, list: [
      { code: 101, parameters: ['', 'JP-one'] },
      { code: 401, parameters: ['OLD-one'] },
      { code: 102, parameters: [['JP-two']] },
      { code: 402, parameters: [['OLD-two']] },
    ] }],
  }]}));
  return { root, catalogDir, dataDir, keyPath };
}
function reviewFile(dir, rows) {
  const p = path.join(dir, 'review.tsv');
  const head = 'dumpfile\tline\tjp\ten\tverdict\tprop\treason';
  fs.writeFileSync(p, [head, ...rows].join('\n') + '\n');
  return p;
}
const readRows = (catalogDir) => fs.readFileSync(path.join(catalogDir, 'provenance.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const dataNode = (dataDir, kp) => {
  const d = JSON.parse(fs.readFileSync(path.join(dataDir, 'Map0001.json'), 'utf8'));
  let n = d;
  for (const s of kp.split('/')) n = n[/^\d+$/.test(s) ? Number(s) : s];
  return n;
};

test('§30.2 happy path: provenance-exact edit + node patch + backup + verified diff', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-one\tOLD-one\tfix\tNEW-one\tregister fix']);
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv] });
  assert.strictEqual(rep.applied, 1);
  assert.deepStrictEqual(rep.unresolved, []);
  const rows = readRows(f.catalogDir);
  assert.strictEqual(rows[0].edited, 'NEW-one');
  assert.strictEqual(rows[0].status, 'EDITED');
  assert.strictEqual(dataNode(f.dataDir, f.keyPath), 'NEW-one');
  assert.ok(fs.readdirSync(f.dataDir).some((n) => /^Map0001\.json\.bak/.test(n)), 'backup kept');
  assert.strictEqual(rep.verification.intendedNodesChanged, 1);
  assert.strictEqual(rep.verification.unintendedChanges, 0);
  // untouched line stays untouched
  assert.strictEqual(dataNode(f.dataDir, 'events/1/pages/0/list/3/parameters/0/0'), 'OLD-two');
  assert.strictEqual(rows[1].edited, null);
});

test('§30.3 ambiguous jp (duplicate rows) aborts with ZERO writes', () => {
  const f = fixture();
  const dup = { key: 's3', jp: 'JP-one', count: 1, rawKeys: [], triage: 'dialogue', mtl: 'OLD-one', edited: null, editReason: null, status: 'MTL' };
  fs.appendFileSync(path.join(f.catalogDir, 'provenance.jsonl'), JSON.stringify(dup) + '\n');
  const before = fs.readFileSync(path.join(f.catalogDir, 'provenance.jsonl'), 'utf8');
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-one\tOLD-one\tfix\tNEW-one\tr']);
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv] });
  assert.strictEqual(rep.applied, 0);
  assert.ok(rep.unresolved.some((u) => /ambiguous/i.test(u.reason)));
  assert.strictEqual(fs.readFileSync(path.join(f.catalogDir, 'provenance.jsonl'), 'utf8'), before, 'catalog untouched');
  assert.strictEqual(dataNode(f.dataDir, f.keyPath), 'OLD-one', 'data untouched');
});

test('§30 stale/mismatched current EN is unresolved, never cands[0]', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-one\tWRONG-EN\tfix\tNEW-one\tr']);
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv] });
  assert.strictEqual(rep.applied, 0);
  assert.ok(rep.unresolved.some((u) => /current EN/i.test(u.reason)));
  assert.strictEqual(dataNode(f.dataDir, f.keyPath), 'OLD-one');
});

test('§30 unknown jp is unresolved', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-ghost\tX\tfix\tY\tr']);
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv] });
  assert.strictEqual(rep.applied, 0);
  assert.ok(rep.unresolved.length === 1);
});

test('§30 conflicting props for one row abort before any write', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, [
    'Map0001.txt\t2\tJP-one\tOLD-one\tfix\tNEW-a\tr1',
    'Map0001.txt\t5\tJP-one\tOLD-one\tfix\tNEW-b\tr2',
  ]);
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv] });
  assert.strictEqual(rep.applied, 0);
  assert.ok(rep.conflicts.length >= 1);
  assert.strictEqual(dataNode(f.dataDir, f.keyPath), 'OLD-one');
});

test('§30.6 malformed TSV (wrong column count) aborts before any write', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-one\tOLD-one\tfix\tNEW-one']); // 6 cols
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv] });
  assert.strictEqual(rep.applied, 0);
  assert.ok(rep.malformed.length >= 1);
  assert.strictEqual(dataNode(f.dataDir, f.keyPath), 'OLD-one');
});

test('§30 dry run writes nothing', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-one\tOLD-one\tfix\tNEW-one\tr']);
  const rep = ar.applyReview({ catalogDir: f.catalogDir, dataDir: f.dataDir, reviewFiles: [tsv], dry: true });
  assert.strictEqual(rep.applied, 1);
  assert.strictEqual(dataNode(f.dataDir, f.keyPath), 'OLD-one');
  assert.strictEqual(readRows(f.catalogDir)[0].edited, null);
});

test('§30 data-dir requirement: missing dataDir fails, no silent sibling path', () => {
  const f = fixture();
  const tsv = reviewFile(f.root, ['Map0001.txt\t2\tJP-one\tOLD-one\tfix\tNEW-one\tr']);
  assert.throws(() => ar.applyReview({ catalogDir: f.catalogDir, reviewFiles: [tsv] }), /data/i);
});