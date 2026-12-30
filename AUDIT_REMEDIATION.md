# Audit remediation tracker — handoff of 2026-12-30

Living tracker for the external audit handoff (documentation + static source
review of `main`, 2026-12-30). Per the handoff §48: every finding was
**re-verified against current source before any edit** (verification column
below); implementation changes get a failing test first, then the fix, then a
passing run. Statuses: OPEN / IN-PROGRESS / FIXED / DEFERRED (reason) /
REJECTED (reason).

Work order follows handoff §41: Phase A (data protection) → B (harness
guarantees) → C (process docs) → D (portability).

## Verification record (2026-12-30, static inspection only — no runtime runs)

| Finding | Claim re-checked | Result |
|---|---|---|
| §25 seq_dump not execution-order | `depth < 2` cap (line 111), hardcoded dated backup path (line 13), no save parse | CONFIRMED |
| §26 dedup drops choices | seq emits choices as `[k] JP: …` (seq_dump:95); dedup matches only `JP[…]:` (dedup:18) | CONFIRMED |
| §27 db.cjs wrong MV codes | 201='dialogue', 202='dialogue-choice', 108='runtime-text', 408='debug-names' (db.cjs:67-71) | CONFIRMED |
| §28 re-triage downgrades | `r.status = 'TRIAGE'` unconditional (db.cjs:112) | CONFIRMED |
| §29 db.cjs hardcoded path | `DATA_DIR` fallback `…/RJ316854/www/data` (db.cjs:51) | CONFIRMED |
| §30 apply_review unsafe | hardcoded sibling RJ316854 path (:7), reads `catalog/catalog.json` (:11) while db.cjs/workflow use `provenance.jsonl`, `cands[occ] \|\| cands[0]` fallback (:38), global replace loop over every data file (:21,:50) | CONFIRMED |
| §32 C3 swallows malformed journal | `except ValueError:` in journal parse (harness_check:80) | CONFIRMED |
| §33 C8 weaker than stated | `set(order) != set(lines.keys())` (harness_check:202) — no order/dup check | CONFIRMED |
| §9 template/harness drift | server.py md5 differ (5eabd2f9 vs d84542cd); harness_check differs; both VERSION = "2.4 (2026-12-13) … synced to template" | CONFIRMED |
| §23 krkr "generic" claim | tools/README:4 "generic — they work on any KiriKiri .xp3" vs FORMAT MZ-prefix limitation | CONFIRMED |
| §37 phantom validation script | template/management/README promises re-hash script + validation_report.csv; template/management has no script | CONFIRMED |

## Phase A — protect source and translation data

| # | Finding | Pri | Scope | Status |
|---|---|---|---|---|
| A1 | §4 runtime capture ≠ source authority; §15 EXTRACTION corrections; §21.3 IL2CPP rename | P0 | EXTRACTION.md §1/§2/§4, unity/IL2CPP.md §4, harness README C6 (docs part); C6 code redesign in B2 | FIXED (docs; code in B2) |
| A2 | §30.2 catalog source-of-truth mismatch (provenance.jsonl vs catalog.json) | P0 | rpgmaker tools + WORKFLOW | FIXED (provenance.jsonl canonical; WORKFLOW states it) |
| A3 | §30 apply_review: provenance-exact updates, all-or-nothing, atomic, no global replace, no hardcoded path | P0 | rpgmaker/tools/apply_review.cjs + tests | FIXED (global replace + cands[0] gone; atomic + post-write proof). Deferred: `--allow-partial` + preflight-abort paths untested |
| A4 | §27 MV code table + §28 re-triage downgrade + §29 hardcoded path | P1 | rpgmaker/tools/db.cjs + tests | FIXED (201/202 non-text, 108/408 editor-only; downgrade guard; env/--data required). Deferred: external RMMV reference unreachable (404/401) — semantics cited from audit §27 + FORMAT.md; 401/402 scroll-vs-when discrepancy flagged, not changed |
| A5 | §26 dedup choices + occurrence pairing + §25 seq_dump honest labeling | P1 | rpgmaker/tools/{dedup_dump,seq_dump}.cjs + tests | FIXED (choices parsed, per-occurrence pairing + conflict report; static-traversal label; required backup arg; cycle reporting) |

## Phase B — make harness guarantees real

| # | Finding | Pri | Status |
|---|---|---|---|
| B1 | §32 C3 fail-closed on malformed journal + tests | P1 | FIXED (corrupt/anomalies/pending distinguished; 75 pytest green) |
| B2 | §34 C6/C7: verified-coverage protection + auditable retraction; §4.7 harness side | P0/P1 | FIXED (verified_coverage.tsv + append-only ledger + typed manifest entries; csv module). Deferred: legacy runtime_seen_freeze migration is a project decision |
| B3 | §33 C8 exact ids/dups/order + resolvable provenance pointers + tests | P1 | FIXED (shared app/provenance.py with G9 watcher; manual: exception type) |
| B4 | §36 C6–C9 regression tests + pytest collection count | P1/P2 | FIXED (collected 75; README corrected from stale 40) |
| B5 | §9 sync contract: manifest+hash check, deterministic sync cmd, honest VERSION | P1 | FIXED (sync_template.py --check/--sync; 21-file manifest; VERSION 2.5 both trees) |
| B6 | §35 G1/--commit authority boundary documented | P2 | FIXED (boundary table in both READMEs; registers/master outside G1, bound by C4/C8/G9) |

## Phase C — align process documentation

| # | Finding | Pri | Status |
|---|---|---|---|
| C1 | §7/§13 review vs adjudication vs linguistic QC vs technical QC; TASK_MODES dispatcher | P1 | FIXED (5-stage dispatcher; AGENTS step 3 sequence; twin synced to lunar) |
| C2 | §17 EDITORIAL_PROMPT role boundaries + evidence rules | P1 | FIXED (review-role no-edit phase; evidence rules; skill copy re-synced — it had drifted from canonical) |
| C3 | §18/§19 checklist procedures + reference worked examples | P2 | FIXED (risk-grouped checks with evidence+triggers; 6 structural worked examples E1-E6) |
| C4 | §16 TRANSLATION.md JP→EN method, worked examples, relax mechanical rules, §6 identity/sense | P1/P2 | OPEN |

## Phase D — portability and maintainability

| # | Finding | Pri | Status |
|---|---|---|---|
| D1 | §5 portability labels across guides; §11/§12 README/AGENTS enforcement | P2 | OPEN |
| D2 | §23 krkr claims qualified at point of introduction | P1/P2 | OPEN |
| D3 | §20/§21/§22 Unity Mono/IL2CPP/VR scope + case labels | P2 | OPEN |
| D4 | §10 workspace-size heuristic, bin/obj policy, scratch promotion, register schema | P2 | OPEN |
| D5 | §37/§38/§39 template: validation script, engine-neutral state, bootstrap distinction | P2 | OPEN |
| D6 | §8 lint/qc_scan limitation labels | P1/P2 | OPEN |

## Final report (handoff §47) — to be written at closeout

files changed; per-finding fixed/deferred/rejected + reason; tests actually
run + results; validations NOT performed; remaining assumptions;
intentionally retained case-specific material.