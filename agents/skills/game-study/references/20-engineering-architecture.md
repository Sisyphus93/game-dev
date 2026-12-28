# 20 — Engineering Architecture & Maintainability

Inspect code organization, state hygiene, coupling, and resilience across all reference games.

## Sub-topics

- **20.1 Pure data/math modules** — Separating deterministic simulation/platform models (no scene/DOM/rendering dependencies) from engine view wrappers so gameplay, bots, and tests share one source of truth.
- **20.2 Scene composition & signals** — Clear ownership boundaries (world vs player vs HUD vs audio vs modifiers), event/signal contracts instead of brittle node-path lookups, and thin glue scripts.
- **20.3 State machines & timers** — Explicit enums/transitions over tangled booleans, centralizing timers/cooldowns, clean enter/exit hooks, and single-place reset logic.
- **20.4 Pause-safe timing** — Distinguishing simulation time, presentation/VFX time, hit-stop scaled time, and wall/UI unscaled time so pauses and slow-mo never corrupt cooldowns or tweens.
- **20.5 Error handling & resilience** — Missing asset/data guards, invalid index/state clamping, safe fallbacks on unexpected deltas/teleports, and loud assertions in dev/test builds.

## Spec extras

Call out the **highest-leverage refactors** that unlock future study domains without rewriting working gameplay.
