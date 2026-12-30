# Translation Harness — generic JP→EN project dashboard + record backend

Local, single-user HTML dashboard for the translation project operating standard:
per-line **RAW → MTL → TR → ED → QC → FN** state, submission records, revision
history, lint lifecycle, git association, and release traceability. Stdlib-only
Python backend, vanilla JS frontend, no build step, loopback-only, no auth.

Projects **without an MTL engine** simply skip that slot: an agent authors TR
directly (G7 gates ED-on-TR, not MTL-on-TR), so the RAW → **TR** → ED → QC → FN
chain still holds.

**Provenance:** forked from `ikusei_i18n/management/dashboard` (Translation
Harness v2.0, 35 tests) on 2026-12-11 and generalized + hardened per
[`../archive/plans/2026-12-11_harness_hardening.md`](../archive/plans/2026-12-11_harness_hardening.md).
In the i18n repo, `harness/` is the **canonical copy** and
`template/management/dashboard/` is the synced distribution copy (workspace
repos must be self-contained). `sync_template.py --check/--sync` owns the
parity (see "Template sync contract" below); when one tree changes, sync and
re-run the tests in both places. `VERSION` holds the stamp.

## Install into a workspace

```
copy i18n\harness\  →  <workspace>\management\harness\     (app/, tests/, harness_check.py, …)
```

`harness.config.json` is optional — defaults follow the workspace-template
standard tree (`management/project_registers/`, `04. translations/master/lines.tsv`, …).
Copy `harness.config.example.json` → `harness.config.json` and override anything
that differs (project name, catalog/state/patcher paths, research docs, port,
seed heuristics). Paths are absolute, or relative to `workspace_root`.

## Quickstart

```bat
cd management\harness
python app\server.py --seed        :: one-time seed from the registers (G2 preflight)
python app\server.py               :: serve at http://127.0.0.1:8377
python harness_check.py            :: closeout gate (run before every commit/closeout)
python -m pytest tests\test_harness.py -q
```

## Seed contract

`--seed` builds the store from six CSVs in `registers_dir` (config-overridable):
`line_register.csv`, `file_register.csv`, `release_line_register.csv`,
`submission_register.csv`, `submission_line_register.csv`, `qc_findings_register.csv`.
The column contract is whatever `seed_project()` in `app/server.py` reads; a
worked example of populated registers lives in ikusei_i18n git history
(`management/project_registers/` at commit `8457c88`). Missing inputs are
refused with a clear list (gate **G2**) — never a traceback.

After seed, the store is canonical for *workflow state*; translation **values**
stay canonical in the SoT master (`master_tsv`). `parity_report` (in
`/api/health`) is the advisory store-vs-master divergence count (gate **G5**).

**Store built by project tools instead of `--seed`** (extraction tooling writing
`project/units/*.json` directly): materialize `project/project.json` — the
loader only needs a `units` map of `{surface, name, order}` per unit file — and
set `release_status: "included"` on every in-scope line. `derived_state()`
gates the whole workflow on that field; anything else renders the entire store
as `out_of_scope` (proven on Akiba Idol, 2026-12-13).

## Hardening gates (the reason this fork exists)

| Gate | What it enforces | Where |
|---|---|---|
| **G1** | Audit trail is committed: nothing uncommitted/untracked under `project/`, `history/`, `imports/`; every `SUB-*.json` tracked | `harness_check.py` C1/C2 — run at closeout / as pre-commit |
| **C3** | Journal integrity, fail-closed (audit §32): a non-blank unparseable line (incl. truncated final line) is corruption and fails; `started` twice for one op_id = `duplicate_started` anomaly; terminal event without `started` = `orphan_completion` anomaly; `started` without terminal = pending (blocks closeout, reported as pending not corrupt) | `harness_check.check_c3()` |
| **G2** | Seed refuses with an explicit list when register inputs are missing | `server.preflight_seed()` |
| **G3** | `--reseed` refuses when the store has uncommitted changes; always auto-snapshots `project/`+`history/` to `exports/pre_reseed_<ts>/` before wiping (`--reseed-force` overrides) | `server.main()` |
| **G4** | Unit-file/index mismatch at boot blocks all POST mutations (409) until reconciled + restart | `server.STORE_INCONSISTENT` |
| **G5** | Store-vs-SoT-master parity reported on `/api/health` (advisory, never blocks) | `server.parity_report()` |
| **G6** | **Drift gate**: lint-run / release-manifest / release-export / reconcile refuse (409) while the audit trail has uncommitted/untracked changes — those operations consume the trail as truth, so unprovenanced state must be committed or routed through the API first (`drift_gate: false` in config disables) | `server.trail_dirty()` |
| **C5** | **Scoped write contract**: `harness_check.py --scope "work/**,exports/**"` fails listing every changed path outside the agent's lane (post-batch verification that a worker stayed in scope) | `harness_check.check_scope()` |
| **G8** | `--reseed` refuses when store lines have no backing register row (silent reseed wipe impossible); `--reseed-accept-losses` overrides | `server.main()` |
| **G9** | admission validator on unit payloads (exact ordered `line_order` == serialized `lines` keys — no dups/omissions/reorder; raw+EN present; provenance pointer; `release_status: included`; register-backed ids): watcher hot-reload REJECTS manual JSON bypass; boot load flags; closeout re-checks. Order rule shared with C8 via `app/provenance.py` | `server.validate_unit_payload()` |
| **C6** | verified-coverage protection (audit §34/§4.4): `02. research/verified_coverage.tsv` (TSV; columns jp_key, status, integrity, provenance, scope, corroboration, reason, evidence_reconsidered, replacement) lists **corroborated** keys; every `status=verified` row must remain in the compiled catalog. `status=retracted` rows (reason + evidence_reconsidered required) are excluded from the requirement but MUST still appear in the append-only ledger `02. research/runtime_observations.tsv` — an invalidated record stays historically visible. Raw observations never force catalog inclusion; a legacy `runtime_seen_freeze.tsv` without a verified artifact is ledger-only and does not enforce | `harness_check.check_c6_runtime_coverage()` |
| **C7** | catalog monotonicity: vs `HEAD:FINAL_pairs.txt`, dropped keys must appear in `purge_manifest.csv` — parsed with the csv module (quoted fields/embedded commas safe), header `jp_key,type,reason,evidence_reconsidered,replacement`, `type` ∈ purge/retraction, reason required (evidence_reconsidered required for retractions); malformed manifest or header fails closed; unmanifested drops fail | `harness_check.check_c7_catalog_monotonicity()` |
| **C8** | closeout admission (audit §33): exact ordered `line_order` (dups/omissions/reorder fail), raw+EN+release_status, and for unregistered ids a **resolvable** provenance pointer (`prov:`/`rec:` ref to a register line id or existing `file#anchor`) or an explicit `manual: type=… reason=…` exception — substring `prov:` mentions no longer pass. Empty/absent register with units on disk = explicit `unseeded_register` failure, never a silent bypass | `harness_check.check_c8_unit_admission()` |
| **C9** | no empty unit shells: a unit file with zero `lines` means the store was mutated without cleanup (route-split shells get purged) | `harness_check.check_c9_no_empty_units()` |
| **G10** | terminology twin/drift gate (project linter, run at closeout): identical normalized JP raw must ship identical EN across units/routes (twins), and every recurring JP term renders only inside its allow-listed EN set (drift); add the allowlist row + glossary entry BEFORE the string edit. Both counts must be 0 | project `tools/glossary_lint.py` (pattern) |
| — | `compile_pairs.py` hard-refuses (exit 2/3) on order-invariant violation or unmanifested catalog drops — no-write-on-violation | `tools/compile_pairs.py` |
| — | tag-driven auto-reclass: lines whose PRIMARY provenance segment is `ConvRoute2.` move to `<unit>_route2` (register SCENARIO_ID updated in place; only genuinely-new lids inserted). `python tools/reclassify_units.py --by-tag` | `tools/reclassify_units.py` |
| **L6/S4** | PID lockfile (`harness.lock`) — one live server per store; stale locks are taken over; seed/reseed refuse under a live lock | `server.acquire_lock()` |

`harness_check.py --commit [-m MSG]` commits the audit trail (project/, history/,
imports/) in one step, then re-checks — submissions should never end up untracked.

### Audit-trail commit boundary (G1 / `--commit`, audit §35)

| Path class | Examples | Committed by | Covered by |
|---|---|---|---|
| Canonical inputs (must be committed before lint/build/release) | `project/units/*.json`, `project/project.json`, `management/project_registers/*` | units/store: G1 `--commit`; registers/master/state: the project's normal git closeout (DOX) — **outside** G1's auto-commit scope | C4 (store integrity), C8/G9 (register backing), G2 seed preflight |
| Generated projections | dashboard store indexes, `catalog/` outputs, `exports/`, release manifests | whatever produces them, then G1 if under `project/`/`history/`/`imports/` | C7 (catalog monotonicity), release manifest hashes |
| History / audit records | `history/submissions/`, `history/revisions/`, `history/transactions/journal.jsonl`, `imports/` | G1 `--commit` (one step) | C1, C2, C3 |
| Final state inputs to the patcher | `releases/`, project `state/` | project git closeout — outside G1 | release manifest + engine QC |

G1 intentionally auto-commits only the dashboard's own audit trail
(`project/`, `history/`, `imports/`). Registers, the translation master and
final state are committed through the project's normal closeout; the checks
that bind them to the store are C8/G9 (register-backed ids, resolvable
provenance) and C4 (store ↔ units), not `--commit`. Do not widen `--commit`
without reviewing what it would sweep in.

## Template sync contract (audit §9)

`harness/` is canonical; `template/management/dashboard/` is the distribution
copy. `sync_template.py` owns the relationship:

```
python harness/sync_template.py --check   # verify every MANIFEST file hash + parity
python harness/sync_template.py --sync    # copy canonical → template, run tests in BOTH
```

`MANIFEST` (in the script) lists the files that must be byte-identical: gate/
tool source, `app/` backend + frontend + adapters, `tests/`, `README.md`,
`VERSION`. Store data, history, exports, releases and local config are
project-local and never copied. After `--sync` the trees are identical, so an
identical `VERSION` stamp is honest; if the copy drifts again, `--check` fails
loudly instead of the VERSION lying. `tests/test_harness.py::
test_sync_manifest_in_sync` fails on drift, so a collected test run catches it
too.

## One command for agents — and order that enforces itself

`python harness.py up` is the whole onboarding: seeds if needed, starts the server
in the background, prints the URL. **`python harness.py next` is the anti-skip
oracle**: it prints the ordered list of legal next actions (commit dirty trail →
fix inconsistencies → resolve lint → translate/edit → check), so an agent never
has to remember a pipeline — it asks. `status` / `check` / `commit` / `down` /
`test` wrap the rest.

Skipping or reordering is *structurally* refused, not just discouraged:

- **G7 stage order** — ED on a line with no TR value is rejected loudly and
  recorded as a rejected submission (auditable); the RAW→MTL→TR→ED chain can't
  be punched through (`stage_order: false` in config disables).
- **G6 drift** — builds/lint/export refuse on an uncommitted audit trail.
- **G4 integrity** — mutations blocked on a broken store.
- **G2/G3** — seed refuses without registers; reseed refuses without a snapshot.

## Regenerate-only builds (project-side contract)

The harness gates *consumption* of unprovenanced state (G6) but the build side is
project-owned. Rule for every project build script (e.g. `build_release.py`):
**artifacts are always produced from the ledger/store, never edited in place — and
the build must report drift** ("N direct edits to derived files detected and
overwritten"), never squash silently. A direct edit to a derived artifact is then
provably useless; a direct edit to the ledger is caught by G1/G6 before any build
can consume it.

## What's inherited from v2.0 (keep)

Atomic writes (fsync + `.bak` + replace) · transaction journal with
interrupted-op detection · optimistic concurrency (`base_rev`) · preview dry-run
that commits nothing · submission records for accepted **and** rejected changes ·
lint engine with finding lifecycle (dismiss needs a reason) · reconcile-as-event
without text revision · roles per field/stage · research-context endpoints that
report absence instead of fabricating · release manifest = content hashes + QC
pin + git HEAD · external-change watcher with hot reload · loopback-only.

Fork provenance (ikusei v2.0 + 2026-12-11 hardening; what changed in the fork):
`archive/case_studies/harness_fork_provenance.md`. Historical only.

## QC helper scripts (read-only)

`qc_scan.py [glob]` — doctrine-based mechanical sweep over the unit store
(default `project/units/scn_*.json`): empty TR, JP-kana / fullwidth-bracket
residue in TR, tag mismatch RAW-vs-TR, ellipsis-run parity, em-dash rule,
shared-RAW consistency. `qc_show.py LINE_ID...` — RAW/TR viewer by line id.
Both are read-only projections of the store; run from the dashboard dir.
(Proven on Ura Akiba's 2,565-line story pass.)

## Files

```
harness.py                    ONE-COMMAND entry: up/status/check/commit/down/test
qc_scan.py                    read-only doctrine sweep over the unit store
qc_show.py                    RAW/TR viewer by line_id
harness.config.example.json   config template (copy → harness.config.json)
harness_check.py              G1 closeout gate + C5 scope check + audit-trail auto-commit
run_server.bat                detached-safe launcher
app/server.py                 backend (Store, journal, submissions, lint, gates)
app/git_adapter.py            read-only git interface, path-confined to repo root
app/lint.py                   lint engine (shared_raw_conflict, duplicate_translation, …)
app/import_adapters/          csv/tsv/json → normalized rows
app/frontend/                 index.html, app.js, styles.css
app/provenance.py             shared exact-order + provenance-pointer invariants
sync_template.py              canonical↔template sync contract (--check / --sync)
tests/test_harness.py         75 hermetic tests (pytest --collect-only -q)
```
## Traceability pattern (register set)

- **One row per line** in a line register: id, unit, JP source, EN final,
  stage/provenance, status. Everything else (dashboards, reports, release
  manifests) is derived from this.
- **"stage" means "last stage that wrote the field"** — provenance by
  last-writer, not first-seen. Correcting a provenance tag must never change a
  value; if it does, you've edited content, not metadata.
- **Acceptance tests assert only verified facts.** If a claim isn't cheaply
  checkable (e.g., "string X is in file Y"), verify it once forensically, then
  assert exactly what's true — including negative assertions ("not present at
  the live slot"). A test asserting an unverified fact will rot.
- **Dashboard = projection of registers.** Build the UI from register data;
  commit the generated store as provenance so the dashboard is reproducible and
  diffable, not a separate source of truth.
- **Release package = final state + apply tool + acceptance tests.** The
  patcher consumes *state*, not history: clean install + final-state files →
  patched build, gated by content-level re-extract diff (asset side) and
  deterministic hash check (DLL side).
