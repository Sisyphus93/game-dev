# 09 — Checkpoint, Death & Retry Loop

Inspect how fast, fair, and friction-free failing and retrying feels across all reference games.

## Sub-topics

- **9.1 Respawn placement & state reset** — Checkpoint density (per step/encounter vs per act/segment), spawn offset/facing toward the next objective, and exact reset rules for dynamic elements, enemies, destructibles, and active modifiers.
- **9.2 Death penalty & counters** — What is kept (collectibles, unlocked shortcuts, broken seals) vs lost (streak, time, damage layers), death counter presentation, and tone.
- **9.3 Respawn timing & input lock** — Dead-phase duration, transition fade, input lock before control returns, accidental-walk-off prevention, and instant quick-restart shortcuts.
- **9.4 Fall bounds & kill planes** — Relative drop-below-checkpoint vs global world kill plane, vertical spiral edge cases (falling past lower rings without dying or landing on unintended acts), and early-catch triggers.
- **9.5 Safe-spot memory** — Conditions for recording a fallback safe position (static/enabled platform only, inward footprint margin, minimum dwell time) and when it overrides the last checkpoint.
- **9.6 Retry friction audit** — End-to-end timing from mistake → death detected → fade → respawn → actionable control, identifying any dead waits, awkward camera resets, or repetitive obstacle re-runs.

## Spec extras

Measure and compare **time-to-retry (seconds)** across every reference game and set a hard target budget for the target game.
