# Editorial checklist — decision procedures

Supporting document to `EDITORIAL_PROMPT.md`. Checks are grouped by the **risk
they detect**. Each check names its **observable evidence** and its **trigger**:
mandatory (every line) or conditional (fires on a detected signature). Write a
finding only when a check changes or materially validates the translation —
concise pass results for clean lines; the detailed parse lives in
`prompts/EDITORIAL_REFERENCE.md` worked examples, not in every line's output.

## Group A — meaning fidelity (mandatory screen; deep-dive conditional)

- **A1 clause skeleton.** Evidence: predicate identified; clause boundaries
  marked; every modifier attached to its head. Deep-dive when a relative clause
  or long modifier has two possible attachment sites (reference: worked
  examples).
- **A2 argument structure.** Evidence: which particle marks topic/subject/
  object; every omitted argument resolved with the resolving context quoted —
  never resolved by assuming speaker or addressee.
- **A3 modality, evidentiality, aspect.** Evidence: the marker itself
  (らしい/ようだ/そうだ/みたい/んだ/ている/てある…) and what it conveys
  (hearsay vs inference vs explanatory focus; completion vs continuation vs
  habituality).
- **A4 referents and addressees.** Evidence: zero-anaphora and pronouns
  resolved against quoted surrounding dialogue.
- **A5 interactional function.** Evidence: what the speaker is *doing* with
  this line (asking, correcting, teasing, boasting, hedging), tied to its
  position in the exchange.
- Deep-dive trigger: nonstandard syntax, negation/scope ambiguity, or an
  ambiguity surviving the screen → full parse with alternatives (reference).

## Group B — register and voice (mandatory screen; deep-dive conditional)

- **B1 voice-sheet match.** Evidence: the line agrees with the character's
  established formality/tics/register tier.
- **B2 deliberate deviation.** Trigger: stutter, broken syntax, dialect,
  childlike speech, written-out pronunciation. Evidence: deviation *type and
  degree*; the English reproduces the effect, not the Japanese error grammar.
- **B3 lexical sense.** Trigger: euphemism, innuendo, slang, wordplay, or a
  term with a non-default contextual sense. Evidence: the contextual sense
  quoted; dictionary default explicitly rejected or confirmed.

## Group C — English quality (mandatory screen)

- **C1** grammar, referent clarity, clause relationships.
- **C2** carried-over Japanese structures: dangling modifiers, orphaned
  fragments, unnecessary repetition.
- **C3** spoken-aloud rhythm and register.
- **C4** punctuation serves the communicative pause function (hesitation,
  interruption, trailing-off) — not a mechanical mirror of JP comma/ellipsis
  counts.

## Group D — context and continuity (conditional)

- **D1 reinterpretation.** Trigger: the next line reinterprets, completes, or
  contradicts this one. Evidence: both lines quoted; the review is block-level.
- **D2 engine joins.** Trigger: the engine joins lines into one displayed
  block (engine docs say which). Evidence: the joined form read as a whole.
- **D3 recurrence.** Trigger: term or expression recurs. Evidence: the
  consistency record consulted; same sense → same treatment, different sense →
  documented exception.

## Group E — technical integrity (mandatory, machine-first)

- **E1** formatting, identifiers, control codes: run the engine's QC scan
  first; eyes only for residue the scan cannot see. A passing scan is not a
  linguistic pass.

## Scene sweep (stage 4, report-only)

Accuracy · English quality · contextual coherence · emotional fidelity ·
character voice — findings reported; fixes go through adjudication/fix
(TASK_MODES stage 3). Technical integrity is stage 5, not here.

## Project-wide sweep (before release)

Remaining untranslated source · terminology/name/form-of-address consistency ·
recurring grammatical problems · voice consistency · missing/duplicated lines ·
unresolved ambiguities · overlooked strings.