# Task modes — dispatcher

Pick one **stage** before opening a file. An instruction written for one stage
does not authorize the others. Doctrine lives in the governing references
(`TRANSLATION.md`, `prompts/EDITORIAL_PROMPT.md`, engine docs) — this file is
the dispatcher: purpose, authority, outputs, handoff. It deliberately does not
restate rules.

The pipeline is a sequence of five stages. A single agent may play several
roles, but it must **finish and record one stage before beginning the next** —
the boundary is about work product and authority, not about different people.

## 1. Translation

- **Purpose:** render the Japanese source into English.
- **Permitted:** edit working translation fields; register glossary rows
  before string edits (terminology-first).
- **Prohibited:** rewriting during review/QC; touching frozen artifacts.
- **Inputs:** RAW + project context (PROJECT / CHARACTERS / GLOSSARY /
  STYLE_GUIDE). Doctrine: `TRANSLATION.md`.
- **Output:** translated lines + per-line notes for anything flagged.
- **Done when:** parity and glossary rules hold; flags recorded, not silenced.
- **Handoff:** → stage 2.

## 2. Independent review (review-only)

- **Purpose:** challenge the existing English against the Japanese.
- **Permitted:** read; write findings/challenges.
- **Prohibited:** editing the translation. A review pass that edits has failed
  its own contract.
- **Inputs:** RAW + current EN + surrounding context. Method:
  `prompts/EDITORIAL_PROMPT.md` (review role), `prompts/EDITORIAL_CHECKLIST.md`.
- **Output:** challenge list with per-challenge evidence (source phrase,
  current interpretation, the grammatical/contextual issue, alternatives where
  material, effect on the English). KEEP verdicts must show the check survived.
- **Done when:** every line carries a verdict (challenge or demonstrated KEEP).
- **Handoff:** → stage 3.

## 3. Adjudication / fix

- **Purpose:** decide each challenge and apply what survives.
- **Permitted:** edit the translation; record adjudications.
- **Prohibited:** dismissing a challenge without a stated parse-grounded
  reason; unexplained rewrites.
- **Inputs:** challenge list + RAW.
- **Output:** corrected EN + adjudication record (accepted/dismissed + reason).
- **Done when:** no open findings; every change explained.
- **Handoff:** → stage 4.

## 4. Linguistic QC (translation QC) — report-only

- **Purpose:** a fresh pass reads the final candidate against the RAW and as
  English; it reports issues, it does not silently rewrite.
- **Permitted:** read; write findings.
- **Prohibited:** editing during the QC phase; folding technical checks into
  linguistic judgment.
- **Inputs:** final candidate + RAW. Ideally a fresh reader (the person who
  introduced an edit should not be the only reviewer of it).
- **Output:** findings report; fixes return to stage 3, then stages 3–4 rerun.
- **Done when:** report issued and dispositions recorded.
- **Handoff:** → stage 5.

## 5. Technical / release QC

- **Purpose:** verify integration/release readiness mechanically.
- **Permitted:** run engine gates; rebuild; byte-verify; playtest.
- **Prohibited:** modifying content. Fixes return to the appropriate editing
  stage (3), then all relevant checks rerun.
- **Inputs:** the applicable engine's QC doc (its mechanical checks, encoding,
  repack, deploy verification).
- **Output:** readiness report; unresolved issues listed separately from
  confirmed errors.
- **Done when:** engine gates pass on the built artifact.

## Naming

- **Linguistic review / translation QC** = stages 2–4 (RAW-vs-English judgment).
- **Technical / release QC** = stage 5 (packaging, encoding, tags, ids,
  coverage, runtime verification).
  Older docs that call the editorial pass "QC" mean linguistic review; the two
  are named distinctly from now on.

## Boundaries

- Review-only stages cannot be instructed to edit anywhere else; if a document
  tells a reviewer to "edit immediately", that document is wrong.
- QC instructions do not authorize modifying the Japanese source.
- A stage's checks are its own: don't run stage 2/3 judgment calls inside a
  stage 5 sweep, and don't skip stage 5's mechanical sweep inside a linguistic
  pass.