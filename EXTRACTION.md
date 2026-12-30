# Extraction & provenance doctrine (applies to every engine)

`TRANSLATION.md` governs *content*; `WORKSPACE.md` governs *structure*. This
file governs the **record**: how extracted lines get into the catalog, how
every line stays traceable to its source bytes, how lines are categorized, and
how they are ordered. Engine-specific extraction mechanics live in the engine
folders (`unity/IL2CPP.md`, `krkr/`, `rpgmaker/`).

> Proven end-to-end on a full IL2CPP Unity JP→EN job (1,222-line catalog,
> 7/7 harness gates, live runtime mod): the gates below caught real regressions
> (missing title key, order violations, unprovenanced injections) during the
> project, not after.

## 1. Provenance first: every line must be extractable

(Prerequisite: the containers must be readable. If bundles/assets are
encrypted, locate and break the encryption first — §6.)

- Build a **source index**: a deterministic byte-scan of the decrypted/
  extracted source containers (bundles, dumps, script dumps, runtime capture
  corpus) into one searchable file. Every catalog line's `raw` must appear in
  it **verbatim** (escape-normalized).
- **Guard the index, not the catalog** (gate G2b): a line that cannot be
  extracted from the index is a manual addition and is rejected unless it
  carries an explicit `provenance_note` naming its source (e.g. system/UI
  strings that exist only in code, not data). Warnings are for legacy rows;
  **new lines must pass or be noted** — no silent hand-typing from screenshots.
- **Register backing**: the line register (one row per line id: surface, JP,
  EN, scenario/unit id, status) is the identity authority. Reseeding or
  reclassifying the store must refuse rows without register backing.

### Divergence procedure (standing ladder, don't re-derive)

When JP and EN disagree for a line, resolve with a fixed precedence ladder
instead of reopening the question:

1. **Bundle field ref** — the source container's own field for that line.
2. **Register JP_TEXT** — the line register's recorded source string.
3. **Last-resort git history** — an older commit that held the string.

Plus one standing rule: **a commit is itself a possible corruption source.**
Where a historical artifact is known-bad (mid-batch mis-saves, encoding
mangling), record that in the provenance note and never trust that commit alone
for identity — the ladder stops at the first source that is not known-bad.

## 2. Traceability: frozen artifacts and monotonic coverage

- Each pipeline stage (RAW → TRIAGE → MTL → EDITED → FINAL) freezes its
  artifacts; later stages never rewrite earlier ones. Corrections land as
  editorial overrides beside the translation field, so both survive audit.
- **Coverage is monotonic** (gate C6): a frozen key set of everything seen at
  runtime may grow, never shrink. A shrink means a key was lost — investigate,
  don't accept.
- **Catalog keys are monotonic** (gate C7): keys may be dropped only via an
  adjudicated purge manifest (same-source, same-line evidence); otherwise the
  compiler exits nonzero and writes nothing.
- **Unit payloads are validated** (gate C8/G9): `line_order` must equal
  `lines` exactly; raw + EN present; provenance pointer present; release
  status included; ids register-backed. The live watcher **rejects manual JSON
  edits** (memory not swapped) — the dashboard and compiler are the only
  writers.

## 3. Tagging: categories must be supported by game data

Categories and units are not editorial inventions — derive them from
structures the game data actually carries:

- **Surface dimension** first: what kind of text container holds the line
  (scenario pool, runtime/UI pool, system strings). Prefix unit keys with the
  surface (`scn:`, `pool:`, …) so a line's home is machine-decidable.
- **Variant dimensions** (route, love/affection, alternate takes) exist only
  where the source shows a **parallel structure**: mirror objects/fields
  (`Conv` + `ConvRoute2`, `What` + `WhatLove`), per-character state enums
  (affection levels), or route enums. Tag a line into a variant unit only when
  its **primary provenance segment** names that variant — a mention in a
  provenance tail is not evidence (this rule bounced 18 mis-split lines back
  to their source units on the proven project).
- **Diff-based reclassification**: moving a line between units edits its
  register row in place; minting new ids is reserved for lines genuinely
  absent from the register (proven project: 267 moved, 0 inserted).

## 4. Ordering: playback order, and segmenting monolithic dumps

- **`line_order` is the in-game playback order** and is a hard invariant
  (compile exits nonzero on violation). It is what makes a catalog usable for
  scripts, timing, and per-scene review.
- Games often dump **all** dialogue into one pool/script/asset. That is not a
  reason to keep one undifferentiated unit: segment it using objective
  evidence, in this precedence:
  1. **Container structure** — scene/state objects, bundle object order,
     state-machine edges, per-route mirrors (each is a natural unit boundary).
     When the source serializes entries as adjacent UTF-8 runs
     (`[routeID][display label][note body]`), decode by recording
     **(offset, label, body) triples** while scanning: each triple maps one
     pool slot to a logical unit, which segments a flat monolith without
     eyeballing play order.
  2. **Provenance tags** — the primary source segment naming scene/route/
     character (see §3); tags beat eyeballed play order.
  3. **Runtime order** — captured playback sequence from a playthrough; use
     it to validate, not to invent, boundaries.
- Splits are **additive and reversible**: a new variant unit starts empty and
  receives lines by reclassification; if evidence later shows a line belonged
  to the base unit, it moves back (the 18-line bounce). Never duplicate a line
  across units to "cover both" — one home per line, decided by evidence.
- When a unit is split, purge the empty shell (gate C9): an empty unit file
  means the store was mutated without cleanup.

## 5. The gates exist to fire early

Order of enforcement, earliest first: watcher hot-reload rejection → boot
load validation → compile invariants → closeout harness check. A bad line
should die at the first gate that can see it, never at user sight.

## 6. Container encryption: locate, break, verify

Before any of the above works, encrypted source containers must be decrypted.
Engine-agnostic procedure (IL2CPP mechanics in `unity/IL2CPP.md`):

1. **Locate the scheme** from the game's type/assembly inventory: grep the
   dump/assembly list for `Encrypter`, `Aes`, `Crypto`, `Seekable` namespaces
   and classes. Note bundle header magic (clean Unity = `UnityFS`); encrypted
   containers carry a custom header — that's your post-decrypt check.
2. **Find the key path.** If an encrypter assembly ships *managed*, decompile
   it first — it usually hands over the whole derivation (password/key maps,
   substring assembly, cipher mode). Keys are frequently **assembled from
   character maps**, not literals; reproduce the derivation exactly, don't
   guess constants.
3. **RE the native path when no managed encrypter ships**: decompile the
   `GetPassword*`/`Cipher` functions (Ghidra headless / REA) and record every
   function address + decompile in the workspace — this is the expensive part;
   never redo it.
4. **Verify by parsing, not by eye**: decrypted output must yield the clean
   container header and a parseable structure with readable source strings.
   Only then build the source index (§1).
