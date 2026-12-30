'use strict';
// Regression tests for seq_dump.cjs (audit finding §25).
// The tool is a STATIC STRUCTURAL traversal (file order, no save-state
// evaluation): page conditions are printed UNRESOLVED, common-event cycles are
// reported instead of silently truncated, and the backup dir is a required arg.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const path = require('path');

const seq = require('../seq_dump.cjs');

test('§25 page conditions are labelled unresolved, never presented as resolved', () => {
  const cond = { switch1Valid: true, switch1Id: 1, variableValid: true, variableId: 3, variableValue: 2 };
  const line = seq.pageCondLine(cond);
  assert.ok(/UNRESOLVED/i.test(line), 'cond line marks unresolved');
  assert.ok(/sw1/.test(line), 'condition expression still printed');
  assert.ok(/UNRESOLVED/i.test(seq.pageCondLine(null)) === false || /-/.test(seq.pageCondLine(null)), 'empty cond still readable');
});

test('§25 common-event recursion is reported as a cycle, not depth-cap truncation', () => {
  const out = [];
  const selfCall = { code: 117, parameters: [7] };
  // CommonEvents.json/7 calls itself
  seq.dumpList([selfCall], 'CommonEvents.json/7', 0, out, 0, [7], '');
  assert.ok(out.some((l) => /CYCLE/.test(l)), 'cycle reported');
  assert.ok(!out.some((l) => /depth cap/.test(l)), 'no silent depth-cap for a cycle');
});

test('§25 non-cyclic depth overflow still reports the cap honestly', () => {
  const out = [];
  const call = { code: 117, parameters: [8] };
  seq.dumpList([call], 'Map0001.json', 0, out, 2, [1, 2], '', { commonById: new Map([[8, { name: 'deep', list: [] }]]) });
  assert.ok(out.some((l) => /depth cap|not inlined/i.test(l)), 'cap reported at depth limit');
  assert.ok(!out.some((l) => /CYCLE/.test(l)), 'not a cycle at the cap');
});

test('§25 backup dir is a required argument (no dated hardcoded default)', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'seq_dump.cjs')], { encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0, 'no-arg run must fail');
  assert.ok(/backupDir|required|usage/i.test((r.stderr || '') + (r.stdout || '')), 'useful error');
});

test('§25 header labels the dump as static structural traversal', () => {
  const hdr = seq.headerLine('Map0001.json');
  assert.ok(/static|structural/i.test(hdr), 'header says structural');
  assert.ok(/NOT player execution order/i.test(hdr), 'header disclaims execution order');
});