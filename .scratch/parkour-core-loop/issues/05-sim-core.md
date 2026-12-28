# 05 — Sim core

Status: open
Phase: P0
Depends on: 02, 04
Spec refs: §6.5, §6.6, §6.7, §6.8

## Goal

Turn the controller into a game simulation: a fixed-step orchestrator that builds a world from a `LevelDef`, advances the player, exposes state and events, and computes the landing probe and route progress.

## Scope

**In**

- `src/game/sim/world.ts`: `buildWorld(level: LevelDef): SimWorld` producing
  - colliders: `static` / `beacon` / `goal` → tag `static`; `crumble` → tag `crumble`; `mover` → tag `mover`; `seal` → tag `seal`; `ribbon` → a chain of box segments ≤ 0.45 m long with linear slope along each segment (the only sloped surfaces);
  - `rides: Map<string, Ride>` (empty until ticket 06), `updrafts: Updraft[]`, and empty collections for crumbles, seals, beacons, marks and tide that later tickets fill;
  - `reset()` restoring every piece of world state to its initial value.
- `src/game/sim/sim.ts`: `Sim` with
  - `constructor(level: LevelDef)`;
  - `tick(input: ControlFrame)`: one 1/120 s step — world update, controller update, rule hooks (later tickets), clock;
  - `step(dt, input)`: accumulate `dt` (cap 0.1 s) and run whole ticks;
  - `alpha`: accumulator remainder for render interpolation;
  - `player: PlayerState` including previous-tick position, `groundBelow` (landing probe, `LAND_PROBE` = 14 m) and `progress`;
  - `events: SimEvent[]` drained by the caller;
  - `phase: "play" | "complete"`; `clock` in seconds;
  - `restart()`.
- `progress`: index of the nearest route platform (by horizontal distance to its top centre) divided by `route.length − 1`, clamped to [0, 1].
- `SimEvent` union in `types.ts`, starting with the controller events (`jump`, `land`, `dash`, `lift`, `bonk`).
- `tests/sim-core.test.ts`.

**Out**

- Every archetype rule (tickets 06–12); this ticket only provides the hooks and the empty collections.
- Rendering, interpolation of anything but the player's previous position.

## Affected files

- `games/highline/src/game/sim/world.ts`
- `games/highline/src/game/sim/sim.ts`
- `games/highline/src/game/sim/types.ts`
- `games/highline/tests/sim-core.test.ts`

## Acceptance criteria

1. **Fixed step:** `step(1/30)` runs exactly 4 ticks; `step(2.0)` runs at most 12 ticks (0.1 s cap) and leaves `alpha` in [0, 1).
2. **Determinism:** the same input sequence produces bit-identical player state across two runs; a different sequence does not.
3. **World build:** a level with one box, one cylinder, one ribbon and one seal produces 1 + 1 + ≥ 2 + 1 colliders with the expected tags, and the ribbon's segment tops interpolate linearly between its points.
4. **Landing probe:** while airborne over a platform 5 m below, `groundBelow` reports `{ y, id, dist: 5 }` (±1e-6); over a void deeper than 14 m it is `null`.
5. **Progress:** 0 on the first route platform, 1 on the last, and it follows the player along a straight route in between.
6. **Events:** controller events appear in `events` after the tick that produced them and are cleared by `drainEvents()`.
7. **Clock:** advances by exactly `TICK` per tick while `phase === "play"`.
8. `restart()` returns the world and the player to their initial state (bit-identical to a fresh `Sim`).
9. `npm test`, `npm run typecheck` and the purity test pass.

## Notes

`Sim` is the only place that knows about levels; the controller knows only colliders, rides and updrafts. Keep it that way so the controller's tests never need a level.
