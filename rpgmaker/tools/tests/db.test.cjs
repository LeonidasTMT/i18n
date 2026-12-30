'use strict';
// Regression tests for db.cjs (audit findings §27, §28, §29).
// MV command-code semantics reference:
//   - rpgmaker/FORMAT.md §1 (in-repo): 101 Show Text, 102 Show Choices, 401/402 scroll-type text/choices.
//   - Audit handoff §27 (parent-verified): 201 = Transfer Player, 202 = Set Vehicle Location,
//     108 = Comment (editor-only), 408 = Comment continuation.
//   - External RMMV reference fetch attempted 2026-12-30 (raw.githubusercontent 404, GitHub code
//     search 401) — unavailable from this machine; audit + FORMAT.md are the cited sources.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const db = require('../db.cjs');

function tmpData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mvdata-'));
  const map = {
    events: [
      null,
      {
        id: 1, name: 'ev', pages: [
          { conditions: null, list: [
            { code: 101, parameters: ['', 'hello'] },            // list[0]
            { code: 102, parameters: [['a', 'b']] },              // list[1]
            { code: 401, parameters: ['scroll text'] },           // list[2]
            { code: 402, parameters: [['x']] },                   // list[3]
            { code: 201, parameters: [0, 2, 3, 4, 2] },           // list[4] Transfer Player
            { code: 202, parameters: [1, 5, 6, 2] },              // list[5] Set Vehicle Location
            { code: 108, parameters: ['editor note'] },           // list[6] Comment
            { code: 408, parameters: ['more note'] },             // list[7] Comment continuation
          ] },
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(dir, 'Map0001.json'), JSON.stringify(map));
  return dir;
}
const keyAt = (i) => `Map0001.json/events/1/pages/0/list/${i}/parameters/0`;
const rowFor = (i) => ({ key: 'k' + i, jp: 'jp' + i, count: 1, rawKeys: [keyAt(i)], triage: null, status: 'RAW' });

test('§27 MV_CODE: Transfer Player / Set Vehicle Location are not dialogue', () => {
  const dir = tmpData();
  assert.strictEqual(db.classify(rowFor(4), {}, dir), 'non-text');
  assert.strictEqual(db.classify(rowFor(5), {}, dir), 'non-text');
});

test('§27 MV_CODE: Comment + continuation are editor-only, not player text', () => {
  const dir = tmpData();
  assert.strictEqual(db.classify(rowFor(6), {}, dir), 'editor-only');
  assert.strictEqual(db.classify(rowFor(7), {}, dir), 'editor-only');
});

test('§27 FORMAT.md-supported codes keep their buckets', () => {
  const dir = tmpData();
  assert.strictEqual(db.classify(rowFor(0), {}, dir), 'dialogue');
  assert.strictEqual(db.classify(rowFor(1), {}, dir), 'dialogue-choice');
  assert.strictEqual(db.classify(rowFor(2), {}, dir), 'dialogue');
  assert.strictEqual(db.classify(rowFor(3), {}, dir), 'dialogue-choice');
});

test('§28 re-triage never downgrades MTL/EDITED/FINAL; records reclassification', () => {
  const dir = tmpData();
  const rows = [
    { key: 'a', jp: 'A', rawKeys: [keyAt(0)], triage: null, status: 'RAW' },
    { key: 'b', jp: 'B', rawKeys: [keyAt(0)], triage: 'old-bucket', status: 'MTL', mtl: 'x' },
    { key: 'c', jp: 'C', rawKeys: [keyAt(1)], triage: 'dialogue-choice', status: 'EDITED', edited: 'y' },
    { key: 'd', jp: 'D', rawKeys: [keyAt(0)], triage: 'dialogue', status: 'FINAL', edited: 'z' },
  ];
  db.triageRows(rows, dir);
  assert.strictEqual(rows[0].status, 'TRIAGE', 'RAW advances to TRIAGE');
  assert.strictEqual(rows[1].status, 'MTL', 'MTL must not be downgraded');
  assert.strictEqual(rows[2].status, 'EDITED', 'EDITED must not be downgraded');
  assert.strictEqual(rows[3].status, 'FINAL', 'FINAL must not be downgraded');
  assert.ok(Array.isArray(rows[1].retriageLog) && rows[1].retriageLog.length === 1, 'reclassification recorded');
  assert.strictEqual(rows[1].retriageLog[0].to, 'dialogue');
  // second re-triage with same bucket must not append again
  db.triageRows(rows, dir);
  assert.strictEqual(rows[1].retriageLog.length, 1, 'no duplicate reclassification notes');
});

test('§29 no hardcoded data-dir fallback: missing env/flag fails usefully', () => {
  const saved = process.env.I8N_DATA_DIR;
  delete process.env.I8N_DATA_DIR;
  try {
    assert.throws(() => db.resolveDataDir([]), /I8N_DATA_DIR|--data/);
    assert.throws(() => db.resolveDataDir(['--data', path.join(os.tmpdir(), 'definitely-missing-dir-xyz')]), /not found|does not exist/i);
  } finally {
    if (saved !== undefined) process.env.I8N_DATA_DIR = saved;
  }
  assert.strictEqual(db.resolveDataDir(['--data', tmpData()]).length > 0, true);
});

test('§29 classify aggregates ALL occurrences; mixed roles are explicit', () => {
  const dir = tmpData();
  const mixed = { key: 'm', jp: 'M', rawKeys: [keyAt(0), keyAt(1)], triage: null, status: 'RAW' };
  assert.strictEqual(db.classify(mixed, {}, dir), 'mixed-context');
  const same = { key: 's', jp: 'S', rawKeys: [keyAt(0), keyAt(2)], triage: null, status: 'RAW' };
  assert.strictEqual(db.classify(same, {}, dir), 'dialogue');
  const none = { key: 'n', jp: 'N', rawKeys: [], triage: null, status: 'RAW' };
  assert.strictEqual(db.classify(none, {}, dir), 'unclassified');
});

test('§29 set-field validation: allowed fields, monotonic status, required reason', () => {
  const row = { key: 'a', jp: 'A', status: 'RAW' };
  assert.throws(() => db.validateSetField('bogus', 'x', row, 'r'), /not allowed|allowed field/i);
  assert.throws(() => db.validateSetField('status', 'RAW', { key: 'a', status: 'MTL' }, 'r'), /downgrade/i);
  assert.throws(() => db.validateSetField('mtl', 'x', row, null), /reason/i);
  db.validateSetField('edited', 'x', { key: 'a', status: 'EDITED' }, 'because');
  db.validateSetField('status', 'FINAL', { key: 'a', status: 'EDITED' }, 'r');
});

test('§29 export rejects embedded tabs/newlines instead of corrupting TSV', () => {
  const rows = [
    { key: 'a', jp: 'clean', edited: 'fine', mtl: null, status: 'EDITED', triage: 'dialogue' },
    { key: 'b', jp: 'has\ttab', edited: 'fine', mtl: null, status: 'EDITED', triage: 'dialogue' },
  ];
  assert.throws(() => db.exportLines(rows), /control char|tab|newline/i);
  const ok = [{ key: 'a', jp: 'clean', edited: 'fine', mtl: null, status: 'EDITED', triage: 'dialogue' }];
  assert.strictEqual(db.exportLines(ok).length, 1);
});