# PHASE A RESULTS — rpgmaker toolchain remediation (audit §25–§31)

Date: 2026-12-30. Method per handoff §48: tests written first, run to capture
the failure, then the fix, then run to green. Runner: `node --test
rpgmaker/tools/tests/` (node v26.15.1). All fixtures synthetic (tmpdir JSON);
no real game data touched. **No git commit/push performed** (parent commits).

## Test-first evidence (verbatim runner summaries)

1. First run (before any fix): `ℹ tests 8 / ℹ pass 0 / ℹ fail 8` — db.test,
   apply_review.test, seq.test crashed at require (tools executed `main()` on
   load: usage error / missing `catalog/catalog.json` / missing backup dir),
   dedup tests failed on `parseDumpLines is not a function`.
2. Intermediate run (after db.cjs + seq_dump.cjs + dedup_dump.cjs fixes):
   `ℹ tests 19 / ℹ pass 17 / ℹ fail 2` — apply_review.test had a fixture
   syntax error (missing object brace) and one db test regex mismatched the
   error wording; both test-side defects, fixed.
3. Final run: `ℹ tests 26 / ℹ pass 26 / ℹ fail 0`.

## Per finding

### §25 seq_dump.cjs — static structural traversal, honest labeling — FIXED
- Tests: `tests/seq.test.cjs` (page conditions labelled UNRESOLVED; common-event
  recursion reported as CYCLE instead of depth-cap truncation; non-cyclic depth
  overflow still reports the cap; no-arg CLI fails with usage, exit 2; header
  line disclaims execution order).
- Fix: header comment + per-file header relabelled "static structural traversal
  (file order; NOT player execution order; page conditions unresolved)";
  `pageCondLine()` appends `[UNRESOLVED: no save-state evaluation]` to every
  non-empty page condition; `backupDir` is a required argv (no dated default);
  `case 117` checks `commonStack` and prints `(CYCLE — not inlined)`; module
  exports + `require.main` guard added.

### §26 dedup_dump.cjs — choices + occurrence pairing — FIXED
- Tests: `tests/dedup.test.cjs` (choice lines present with kind/choiceIdx; EN
  pairs with its own JP occurrence incl. choices; repeated JP same EN collapses
  with all contexts; repeated JP different EN = conflict; missing EN reported;
  first-appearance order + common-event ctx).
- Fix: `parseDumpLines` recognises dialogue (`JP[…]`/`JP?`), choices (`[k] JP:`)
  and ctx lines; EN attaches to the last un-EN'd occurrence (dialogue or
  choice); `buildUnique` preserves every occurrence context and flags
  `conflict` when distinct ENs exist; output prints CONFLICT/MISSING markers.

### §27 db.cjs MV_CODE wrong categories — FIXED
- Tests: `tests/db.test.cjs` (201/202 → `non-text`; 108/408 → `editor-only`;
  101/102/401/402 keep FORMAT.md-supported buckets).
- Fix: MV_CODE corrected; new buckets `non-text` (integer-param commands) and
  `editor-only` (Comment + continuation). Reference: audit handoff §27 +
  `rpgmaker/FORMAT.md` §1. External RMMV reference fetch attempted and failed
  (raw.githubusercontent 404; GitHub code search 401) — cited sources are the
  audit's verified statements and FORMAT.md; see residual risks.

### §28 db.cjs re-triage downgrade — FIXED
- Tests: re-triage rows at RAW/MTL/EDITED/FINAL; statuses never regress;
  changed bucket on a past-TRIAGE row appends one `retriageLog` entry; second
  identical re-triage appends nothing.
- Fix: `triageRows` advances status only while at/below TRIAGE; later stages
  keep their status and record `{at, from, to}` reclassification notes.

### §29 db.cjs hardcoded path + classify/preflight/set-field/export — FIXED
- Tests: `resolveDataDir` throws usefully without env/flag and on missing dir;
  `classify` aggregates all rawKeys (`mixed-context` when roles differ);
  `validateSetField` rejects unknown fields, status downgrades, missing
  `--reason`; `exportLines` rejects embedded tab/newline.
- Fix: `DATA_DIR` fallback deleted; `resolveDataDir(env | --data, must exist)`;
  `triage --apply` runs a classify-only preflight and aborts before any save on
  unresolvable rawKeys; `set-field` validated (allowed fields, monotonic
  status, reason on content writes, monotonic content-stage advance); export
  rejects control chars.

### §30 / §30.2 apply_review.cjs — provenance-exact, all-or-nothing — FIXED
- Tests: `tests/apply_review.test.cjs` (happy path edits catalog row + exact
  data node + backup + post-write proof that only intended nodes changed and
  intended nodes hold the new value; duplicate-jp ambiguity aborts with zero
  writes; stale current EN unresolved; unknown jp unresolved; conflicting props
  abort; malformed 6-column TSV aborts; `--dry` writes nothing; missing dataDir
  throws).
- Fix: full rewrite. Catalog SoT = `catalog/provenance.jsonl` (catalog.json no
  longer read). Strict 7-column TSV; resolution by exact unique JP match with
  current-EN verification; ambiguity/stale/malformed/conflict ⇒ abort before
  any write (`--allow-partial` opt-out). Reverse-patch walks each rawKey to the
  exact JSON node, verifies current value, mutates only that node — the global
  `split/join` text replacement is gone. Writes: timestamped backups, temp file
  + parse validation + rename for catalog and every touched data file;
  post-write deep-compare proves unintended changes = 0. Hardcoded RJ316854
  sibling path removed; data dir required.

### §31 unique-review must preserve contexts — DOCUMENTED
- `WORKFLOW.md` §2 rewritten: unique-line review is a work-saving view over
  complete occurrence data; inspect all contexts, split on meaning change,
  occurrence-level final check, conflicts adjudicated.

### Doc alignment (same phase, in-scope files)
- `WORKFLOW.md` §1 relabelled structural traversal + unresolved conditions +
  required backup arg; §5 states provenance.jsonl as catalog SoT and the
  apply_review contract; `README.md` tools list + workspace paragraph updated.

## Files changed
- rpgmaker/tools/db.cjs
- rpgmaker/tools/apply_review.cjs
- rpgmaker/tools/dedup_dump.cjs
- rpgmaker/tools/seq_dump.cjs
- rpgmaker/WORKFLOW.md
- rpgmaker/README.md
- rpgmaker/tools/tests/db.test.cjs (new)
- rpgmaker/tools/tests/apply_review.test.cjs (new)
- rpgmaker/tools/tests/dedup.test.cjs (new)
- rpgmaker/tools/tests/seq.test.cjs (new)
- rpgmaker/tools/PHASE_A_RESULTS.md (new)

## Deferred / residual
- **MV code external verification**: no reachable authoritative RMMV reference
  from this machine (404/401); 201/202/108/408 semantics taken from the audit
  handoff §27 (parent-verified) — re-confirm against Game_Interpreter when
  network is available.
- **401/402 semantics**: FORMAT.md calls them scroll-type text/choices; the old
  seq_dump treated 402 as WHEN-choice. Left as-is (both agree choice/text
  family; WHEN arms carry no translatable rawKeys) — flagged, not changed.
- `--allow-partial` and the triage preflight abort path are implemented but not
  covered by tests (fixtures don't exercise them); default abort paths are.
- No runtime/game validation performed — static + unit tests only, per handoff.