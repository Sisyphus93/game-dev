# 19 — QA, Telemetry & Playtesting

Inspect how each reference game verifies correctness, catches regressions, and measures real player experience.

## Sub-topics

- **19.1 Automated tests vs none** — Survey existing unit/integration/headless suites, what is covered (movement math, collision, modifiers, level invariants) vs untested, and fastest feedback loops.
- **19.2 Verification routes** — Deterministic scripted playthroughs, jump/gap envelope assertions, reachability audits across moving/crumbling platforms and modifiers, and golden snapshots.
- **19.3 Determinism tests** — Repeated-run hash/position equality, seed reproducibility, frame-rate invariance (30 vs 60 vs 120 fps), and reset-state cleanliness after respawn.
- **19.4 Playtest instrumentation** — Local/opt-in event logging (deaths/failures per section, fail coords, retries, primary-action usage, detour rate, hint dismissals, act completion times) and minimal summary reports for tuning.

## Spec extras

Define a **concrete test & telemetry checklist** tied to the top failure modes of the target game.
