# WORKFLOW — RPG Maker MV

The pipeline proven on a shipped MV bundle. Steps are ordered; each one
leaves an artifact the next one reads.

## 0. Inventory

List the bundle: `www/data/Map*.json` count, `CommonEvents.json` size,
`js/plugins.js` entry count, `www/js/plugins/*.js`. Note the game title from
`System.json` (`gameTitle`) and the circle/author from the store page.

## 1. Structural sequence dump (the review unit)

`tools/seq_dump.cjs` (see `tools/README.md`) emits a **static structural
traversal**, not player execution order: maps sorted by name, events and pages
in file order, called common events inlined at the call site (depth-capped,
recursion reported as `CYCLE`), choice stems and WHEN arms kept with their
branch context. JP and current EN are emitted paired, with a `ctx:` header
naming map, event and common event. One file per map plus `common.txt`.

**Page conditions are printed, never resolved** — no save state is loaded, so
every gated page carries `[UNRESOLVED: no save-state evaluation]`. Read the
dump as authoring structure: choice branches and gate pages are visible, but
their active/inactive state in a given playthrough is not decided here. The
backup dir is a required argument; there is no default.

## 2. Dedup by unique JP

`tools/dedup_dump.cjs` collapses the dumps to unique JP lines in first-
appearance order. It parses **every** line type the sequence dumper emits —
dialogue, choices (`[k] JP:`) and WHEN arms — and pairs each EN with the
occurrence it follows, keeping every occurrence context. Repeated encounter
scenes collapse hard (measured collapses: the proven run's case study).

Unique-line review is a **work-saving view over complete occurrence data**, not
a destructive reduction: inspect all recorded contexts for a unique string
before applying one translation; split into context-specific entries when
speaker, function, syntax or scene changes the meaning; and run a final
occurrence-level check that every occurrence resolved. A unique JP carrying
distinct EN values is reported as a context-sensitive conflict and must be
adjudicated, never silently merged.

## 3. Catalog

One row per unique string: hash key, `jp`, `mtl`, `edited`, `status`
(RAW/MTL/EDITED/FINAL), `provenance` (rawKeys pointing back into the source
JSON files), `count`. Manage with `tools/db.cjs get-field / set-field …
--reason "…"`. The catalog is the source of truth; dumps, TSVs and `www/data`
are derived.

## 4. MTL then edit

Batch machine-translate the RAW rows offline, then run the edit pass against
the governing gate (`prompts/EDITORIAL_PROMPT.md` + `prompts/EDITORIAL_CHECKLIST.md`):
structure and
communicative function before English quality; two-pass parse check
(transitivity, を path vs direction, voice, らしい/んだ evidentials, tense
stance, subject/staging, name/self-reference, terminals). The MTL row is only
the floor — pass 1 faithful, pass 2 best-flowing English.

## 5. Apply

Findings arrive as TSV rows `dumpfile, line, jp, en_current, verdict,
en_proposed, reason` (strict 7 columns). The catalog **source of truth is
`catalog/provenance.jsonl`** — one row per unique JP, written by `db.cjs`;
`catalog/catalog.json` is not read by the apply pipeline. `tools/apply_review.cjs`
resolves each row to its unique catalog row by exact JP, verifies the current
EN, writes EDITED rows, and reverse-patches `www/data` by **exact provenance
path** (the JSON node each rawKey points at, current value verified before the
write — no global text replacement). Ambiguous, stale, malformed or conflicting
rows **abort before any write**; `--dry` prints the plan first and
`--allow-partial` is the only opt-out. (Findings rows and their adjudication
record live in the project workspace.)

## 6. Reflow and install

MV's message window wraps at display time, so deploy-time rewrap was never
needed in the proven run; if a playtest shows a line clipped or badly
engine-wrapped, rewrap that line by hand at deploy time (shorten or break the
line; no external tool required). Install =
copy patched `www/data` and `www/js` into the game bundle. `plugins.js`
changes need a game relaunch; `www/data` changes do not.

## 7. QC

Grep `www/data` for residual JP outside known name fields — and grep the
config-driven surfaces the dump never sees (`System.json` terms,
`plugins.js` params, `js/plugins/*.js` JA header blocks; see QC item 10);
re-run the dedup dumps so they reflect new EN; playtest screenshots for
layout (long EN lines in fixed-width windows); verify every applied row kept
its inline tags.

## Ship

The bundle folder (Game.exe + `www/`) is self-contained: shipping it ships the
translation. The repo workspace (catalog, tools, dumps) is provenance and
reuse, linked from the release post — not part of the runtime.