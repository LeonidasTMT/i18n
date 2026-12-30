'use strict';
// Regression tests for dedup_dump.cjs (audit finding §26).
// The sequence dumper emits dialogue as "JP[spk]: …" / "EN: …" and choices as
// "[k] JP: …" / "EN: …" (seq_dump.cjs cases 101/401 and 102). Dedup must parse
// ALL of them, pair each EN with its immediately-preceding JP occurrence WITH
// context, and report same-RAW-different-EN as a conflict — never silently pick.
const test = require('node:test');
const assert = require('node:assert');

const dd = require('../dedup_dump.cjs');

const DUMP = [
  'EV 3 "gate" @5,7 pages=2',
  '  PAGE 0 cond: sw1 ON [UNRESOLVED]',
  '  BOX SPK:Hero:',
  '    JP[Hero]: hello once',
  '    EN: hello once',
  '  CHOICES:',
  '    [0] JP: yes please',
  '        EN: yes please',
  '    [1] JP: no thanks',
  '        EN: no thanks',
  '  WHEN choice 0 "yes please":',
  '    JP[Hero]: hello once',
  '    EN: hello once',
  '  PAGE 1 cond: - [UNRESOLVED]',
  '  BOX SPK:Hero:',
  '    JP[Hero]: hello once',
  '    EN: totally different',
  '  BOX SPK:Hero:',
  '    JP[Hero]: no en yet',
  '  -> COMMON 4 "shared"',
  '    JP[narr]: shared line',
].join('\n');

test('§26 choice lines are included in the unique corpus', () => {
  const recs = dd.parseDumpLines(DUMP.split('\n'));
  const { unique } = dd.buildUnique(recs);
  const jps = unique.map((u) => u.jp);
  assert.ok(jps.includes('yes please'), 'choice 0 present');
  assert.ok(jps.includes('no thanks'), 'choice 1 present');
  const ch = unique.find((u) => u.jp === 'yes please');
  assert.strictEqual(ch.kind, 'choice');
  assert.strictEqual(ch.choiceIdx, 0);
});

test('§26 EN pairs with its own JP occurrence, not the previous dialogue line', () => {
  const recs = dd.parseDumpLines(DUMP.split('\n'));
  const byJp = {};
  for (const r of recs) (byJp[r.jp] = byJp[r.jp] || []).push(r);
  // the choice ENs must sit on the choice records, and the dialogue "hello once"
  // records must each carry exactly the EN that followed them
  assert.deepStrictEqual(byJp['yes please'].map((r) => r.en), ['yes please']);
  assert.deepStrictEqual(byJp['hello once'].map((r) => r.en), ['hello once', 'hello once', 'totally different']);
  assert.deepStrictEqual(byJp['no en yet'].map((r) => r.en), [null]);
});

test('§26 repeated JP with identical EN collapses to one record with all contexts', () => {
  const recs = dd.parseDumpLines(DUMP.split('\n'));
  const { unique } = dd.buildUnique(recs);
  const h = unique.find((u) => u.jp === 'hello once');
  assert.strictEqual(h.n, 3);
  assert.strictEqual(h.ens.length, 2, 'two distinct EN values recorded');
  assert.strictEqual(h.conflict, true, 'distinct ENs flagged as context-sensitive conflict');
  assert.ok(h.ctxs.length === 3, 'every occurrence context preserved');
});

test('§26 missing EN is reported, not invented', () => {
  const recs = dd.parseDumpLines(DUMP.split('\n'));
  const { unique } = dd.buildUnique(recs);
  const m = unique.find((u) => u.jp === 'no en yet');
  assert.strictEqual(m.missing, 1);
  assert.strictEqual(m.ens.length, 0);
});

test('§26 first-appearance order preserved and shared/common ctx captured', () => {
  const recs = dd.parseDumpLines(DUMP.split('\n'));
  const { unique } = dd.buildUnique(recs);
  assert.deepStrictEqual(unique.map((u) => u.jp), ['hello once', 'yes please', 'no thanks', 'no en yet', 'shared line']);
  const sh = unique.find((u) => u.jp === 'shared line');
  assert.ok(/COMMON 4/.test(sh.ctxs[0]), 'common-event context captured');
});