# Harness fork provenance (historical — archived 2026-12-30)

Moved out of `harness/README.md` by the knowledge-gap audit: fork-origin
narration is historical observation, not operational knowledge. Kept here for
provenance only; the operational gate table and quickstart stay in the README.

## Generalized vs ikusei (what changed in the fork)

- All project paths config-driven (`harness.config.json` / `$HARNESS_CONFIG`);
  defaults = template standard tree. No `ver200` literals anywhere.
- Seed heuristics configurable: `raw_submission_by_surface` map and
  `scene_artifact_regex` (default `/retrans/([^/]+)/`); without config, the RAW
  submission is derived from the earliest RAW row in `submission_register`.
- Project name/game/version come from config, not hardcoded.
- Frontend title/brand generic.
- Tests fully hermetic (the two ikusei-repo-touching tests were replaced with a
  tmp-git-repo equivalent); new gate tests added — 40 total.
- `run_server.bat` logs to `logs/server.log` (gitignored), no hardcoded paths.

Fork origin: ikusei_i18n Translation Harness v2.0 + 2026-12-11 hardening pass.