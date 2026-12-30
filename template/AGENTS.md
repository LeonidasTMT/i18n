# AGENTS.md — <GAME> i18n workspace

## Contract

This workspace follows the standard tree and the straggler-deletability
contract and the translation doctrine. Their copies land in `01. docs/`
at instantiation (from the i18n library's `WORKSPACE.md` and `TRANSLATION.md`);
until then those paths do not exist here.

- Required files live in designated folders only; every directory outside the
  standard tree must be deletable.
- **Untouched source build is immutable ground truth:** `<SOURCE INSTALL PATH>`
  (no git, never modify).
- **Target build (shipped artifact):** `<TARGET INSTALL PATH>` (no git).
- Engine / version: `<e.g. Unity/Mono ver2.00>` — see `01. docs/` pipeline doc.

## Areas

Standard tree — see `README.md` (this workspace's template README, copied
with the tree) for the area table; each area has its own README here.

`management/dashboard/` carries the Translation Harness (canonical copy:
`i18n/harness/`). Seed once (`python app/server.py --seed` — G2 preflight checks
the registers), and run `python harness_check.py` at every closeout: it fails on
uncommitted/untracked audit-trail files under `project/`, `history/`, `imports/`
(G1) and can commit them (`--commit`). Never wipe the store with `--reseed`
without it passing (G3 guard is built into the server).

## Glossary responsibility matrix (project-local data)

Per the i18n glossary contract (shared repo `AGENTS.md`), name who plays each
role in this project:

- **Can ADD** (before string edits, with rationale): <translator identity /
  editing session>.
- **Can EDIT / RETIRE** (retroactive gate changes): <hygiene owner — editor
  identity — or owner directive only>.
- **Maintains** (dedupe, retirement, glossary↔tool + twin consistency;
  closeout drift 0 and twins 0): <hygiene owner>.
- **Arbitrates** contested canonical forms: <owner>.
- **Lint**: <tool path or "manual — no lint in this project">.

## Record-file matrix (name who plays each role here)

Per the i18n record-file matrix (shared repo `AGENTS.md`):

- **PROJECT.md** facts: <session that discovers a fact, at closeout>;
  objective/constraints changes: <owner>.
- **STATUS.md**: <every meaningful session, at closeout>.
- **STYLE_GUIDE.md**: <editor identity>; exceptions proposed by <translator>,
  edited by <editor>.
- **DECISIONS.md**: append-only; recorded by <the decider> at decision time;
  supersede rows reference the old.
- **CHARACTERS.md**: voice definitions = <editor identity>; new characters =
  <character-pass session>.
- **Folder placement**: the file creator places it in the standard tree and
  updates the index in the same session.

## Current state

<one line: what stage, last verified date, acceptance result>
