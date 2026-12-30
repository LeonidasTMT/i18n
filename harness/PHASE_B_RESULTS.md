# PHASE B RESULTS — harness guarantees (audit §32–§36, §9, §4.4/§4.7)

Date: 2026-12-30. Method per handoff §48: adversarial tests written first,
run against CURRENT code to capture the failure, then the fix, then green.
Python runner: `python -m pytest harness/tests/test_harness.py -q` (repo root).
No git commit/push performed by this pass (parent commits).

## Test-first evidence

Red run (before any implementation change): `23 failed, 52 passed` —
every new Phase B test failed against current code (saved list: malformed /
truncated / duplicate-started / orphan-completion journal cases; verified-
coverage cases; typed-manifest cases; exact-order + provenance-resolution
cases; sync-manifest case = ModuleNotFoundError).
Intermediate red (after first implementation round): `2 failed, 73 passed`
(ledger header counted as a key; sync drift pre-sync — both expected).
Final: canonical `75 passed`; template copy `74 passed, 1 skipped` (the sync
test skips on a standalone template copy by design); `--collect-only -q` =
**75 tests collected**.

## Per-finding

### B1 (§32) C3 fail-closed journal
Tests: `test_c3_malformed_mid_journal_fails`, `test_c3_truncated_final_line_fails`,
`test_c3_duplicate_started_fails`, `test_c3_orphan_completion_fails`,
`test_c3_valid_completed_passes`, `test_c3_genuinely_pending_is_pending_not_corrupt`.
Fix: `check_c3()` no longer swallows `ValueError`. Non-blank unparseable line
(incl. truncated final line) → `corrupt` entry naming the line number, FAIL.
`started` twice per op_id → `duplicate_started` anomaly, FAIL. Terminal event
without `started` → `orphan_completion` anomaly, FAIL. `started` without
terminal → `pending` (blocks closeout, reported as pending, not corrupt).
Result keys now: `ok / pending / corrupt / anomalies`.

### B2 (§34 + §4.4/§4.7) C6 verified coverage; C7 typed csv manifest
Tests: `test_c6_valid_verified_record_passes`,
`test_c6_verified_missing_from_catalog_fails`,
`test_c6_unverified_observation_not_forced`,
`test_c6_retraction_with_ledger_visibility_passes`,
`test_c6_retraction_without_ledger_fails`, `test_c6_malformed_status_fails`,
`test_c6_verified_without_corroboration_fails`, `test_c6_legacy_freeze_not_enforced`;
`test_c7_unmanifested_drop_fails`, `test_c7_manifested_purge_passes`,
`test_c7_retraction_entry_passes`, `test_c7_quoted_commas_parsed_by_csv`,
`test_c7_bad_type_fails`, `test_c7_missing_reason_fails`.
Fix C6: enforcement moves from raw `runtime_seen_freeze.tsv` to
`02. research/verified_coverage.tsv` (TSV; columns jp_key, status, integrity,
provenance, scope, corroboration, reason, evidence_reconsidered, replacement).
`status=verified` rows (corroboration required) must remain in the catalog.
`status=retracted` rows (reason + evidence_reconsidered required) are excluded
from the requirement but MUST appear in the append-only ledger
`02. research/runtime_observations.tsv` — invalidated records stay historically
visible; retraction without ledger visibility FAILS. Malformed rows FAIL.
Legacy freeze without a verified artifact = ledger-only, warns, does not
enforce (raw observations never force catalog inclusion, §4.4).
Fix C7: `purge_manifest.csv` parsed with the `csv` module (quoted fields and
embedded commas safe); header `jp_key,type,reason,evidence_reconsidered,
replacement` required; `type` ∈ purge|retraction; reason required for both,
evidence_reconsidered required for retraction; malformed manifest/header FAILS
closed. Unmanifested drops still FAIL.

### B3 (§33) C8 exact order + resolvable provenance
Tests: `test_c8_reordered_order_fails`, `test_c8_duplicate_order_fails`,
`test_c8_empty_register_with_units_fails`, `test_c8_empty_register_no_units_warns`,
`test_c8_false_prov_text_fails`, `test_c8_broken_pointer_fails`,
`test_c8_resolvable_file_pointer_passes`, `test_c8_manual_exception_passes`,
`test_c8_registered_row_passes`, plus `test_c9_empty_unit_fails`,
`test_c9_valid_units_pass` (B4 named C9 coverage).
Fix: new shared module `harness/app/provenance.py` owns the two invariants:
`order_violations()` (exact ordered equality with serialized `lines` keys —
dups/omissions/reorder all fail) and `prov_pointer_ok()` (unregistered lines
need a `prov:`/`rec:` ref resolving to a register line id or an existing
`file#anchor`, or an explicit `manual: type=… reason=…` exception; substring
mentions no longer pass). `check_c8` uses both; empty/absent register with
units on disk = explicit `unseeded_register` failure (no silent bypass); no
units + no register = warn (store not seeded). `server.validate_unit_payload()`
(G9 watcher) now shares `order_violations()` so live admission and closeout
cannot disagree on order.

### B4 (§36) named gate tests + honest count
All C6–C9 named tests above. Suite collected: 75 tests. README test-count
claim updated from the stale "40" to 75 (from `--collect-only -q`, not
guessed).

### B5 (§9) sync contract
New `harness/sync_template.py`: `MANIFEST` = 21 files that must be
byte-identical (gate/tool source, app backend+frontend+adapters, tests,
README.md, VERSION). `--check` verifies hashes + parity (exit 1 on drift);
`--sync` copies canonical→template in manifest order then runs the pytest
suite in BOTH trees. `test_sync_manifest_in_sync` fails on drift in collected
runs and skips on a standalone template copy. VERSION advanced honestly on
both copies to `2.5 (2026-12-30)` only after the trees became identical.
Store data / history / exports / releases / local config are project-local and
never copied.

### B6 (§35) G1/--commit authority boundary
Documented in `harness/README.md` (and thus, post-sync, in the template
README): path-class table — canonical inputs (units/store committed by G1;
registers/master/state committed by the project's normal git closeout and
bound by C4/C8/G9, outside G1's auto-commit scope), generated projections,
history/audit records (G1), final-state inputs (project closeout). Explicit
warning not to widen `--commit` without review.

## Commands run (verbatim summaries)

- `python -m pytest harness/tests/test_harness.py -q` → red: `23 failed, 52 passed`;
  intermediate: `2 failed, 73 passed`; final canonical: `75 passed`.
- `python -m pytest harness/tests/test_harness.py --collect-only -q` → `75 tests collected`.
- `python harness/sync_template.py --sync` → copied manifest; `pytest in harness: 75 passed`; `pytest in dashboard: 74 passed, 1 skipped`.
- `python harness/sync_template.py --check` → `SYNC OK - 21 manifest files identical`.
- template tree: `python -m pytest tests/test_harness.py -q` → `74 passed, 1 skipped`.

## Files changed

harness/harness_check.py, harness/app/server.py, harness/app/provenance.py
(new), harness/sync_template.py (new), harness/tests/test_harness.py,
harness/README.md, harness/VERSION, harness/PHASE_B_RESULTS.md (this file),
plus the synced distribution copy under template/management/dashboard/
(manifest files only).

## Deferrals / notes for parent

- **C6 behavior change for seeded projects**: a project that still has only
  the legacy `runtime_seen_freeze.tsv` loses C6 enforcement until someone
  seeds `verified_coverage.tsv` with corroborated rows (corroboration is
  required by design). Migrating the lunar project's freeze file into
  verified rows (with real corroboration refs) is a parent decision, not done
  here.
- **Server watcher provenance rule unchanged** (non-empty note; substring
  prov:/rec: for unregistered): §33 targets the closeout gate; keeping the
  watcher permissive avoids breaking live manual-edit bypass detection, while
  C8 remains the strict admission authority. Flagged for parent review.
- cp932 console trap hit twice in new code paths and fixed in place
  (`sync_template.py --check` print; harness_check already decoded utf-8).