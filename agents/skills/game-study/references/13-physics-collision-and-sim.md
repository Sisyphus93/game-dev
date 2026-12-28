# 13 — Physics, Collision & Simulation Architecture

Inspect how each reference game guarantees crisp, predictable, bug-free platform collision and movement math.

## Sub-topics

- **13.1 Kinematic capsule vs analytic collision** — Engine KCC/physics vs pure analytic shapes (rings, splines, slabs, OBBs), depenetration iteration counts, tunneling prevention, and trade-offs for testability.
- **13.2 Fixed timestep & substepping** — Simulation tick rate, frame-delta clamp, accumulator/interpolation for rendering, dash substepping, and avoiding frame-rate-dependent jump height.
- **13.3 Collision layer design** — Separation of player ground/wall collision, camera-blocking proxies, trigger/sensor zones (checkpoints, updrafts, hints, seals), and visual-only dressing.
- **13.4 XPBD / Verlet secondary systems** — Where soft-body/pendulum physics earn their keep (scarves, chains, hanging lanterns, non-critical bridges) vs where kinematic scripting wins (critical-path landing targets).
- **13.5 Moving collider handling** — Swept/previous→current transform deltas, rider carry (translation + yaw + velocity-on-jump), huge-delta safety release, and preventing crush/teleport bugs.
- **13.6 Slope / walkable normal logic** — Max walkable angle, anti-creep on slopes, step-up vs wall slide, snap-down limits, and edge/lip forgiveness rays.
- **13.7 Determinism** — Seeded RNG isolation, pure `(index, time)` state evaluation, fixed-step reproducibility, and avoiding hidden wall-clock or unordered-iteration drift.

## Spec extras

Include a **collision layer matrix** and identify any place where visual geometry and collision truth can diverge.
