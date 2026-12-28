# 07 — Crumble platforms

Status: open
Phase: P1
Depends on: 05
Spec refs: §6.4, §6.6

## Goal

Add brittle platforms that punish standing still: they crack on first contact, break after a short delay, and come back on a timer.

## Scope

**In**

- `Crumble` in `src/game/sim/world.ts` with states `whole → cracking → broken → whole`:
  - `whole → cracking` on the first tick the player is grounded on it (`crumbleStart`);
  - `cracking → broken` after `delay` (platform `delay`, default `CRUMBLE_DELAY` 0.6 s): collider disabled, `crumbleBreak`; if the player was standing on it at that moment, the controller's coyote is set to `COYOTE`;
  - `broken → whole` no earlier than `CRUMBLE_MEND` 4.0 s after the break, and only on a tick when the player is clear: footprint distance to the platform > `CRUMBLE_CLEAR` 0.35 m **or** vertical distance > `CRUMBLE_CLEAR_DY` 1.3 m (`crumbleMend`).
- Constants in `constants.ts`: `CRUMBLE_DELAY`, `CRUMBLE_MEND`, `CRUMBLE_CLEAR`, `CRUMBLE_CLEAR_DY`.
- World `reset()` and the respawn hook (ticket 11) restore every crumble to `whole`.
- `tests/crumble.test.ts`.

**Out**

- Visual cracking, particles, sound (later phases). The state machine is the deliverable.
- Crumbles on movers (schema forbids it).
- Stand-timer decay as in G6 (`stand` decays at 0.6/s when the player steps off): the target uses G3's simpler rule — once cracking, it breaks.

## Affected files

- `games/highline/src/game/sim/constants.ts`
- `games/highline/src/game/sim/world.ts`
- `games/highline/src/game/sim/sim.ts`
- `games/highline/tests/crumble.test.ts`

## Acceptance criteria

1. A crumble stays `whole` while the player is near or above it but not grounded on it.
2. First grounded contact emits `crumbleStart` exactly once; the collider is still solid during `cracking`.
3. The break happens `delay` ± 1 tick after contact, for `delay` = 0.4, 0.6 and 1.0.
4. After the break the player falls through; a player who was on it has coyote = 0.12 s, so a jump within 0.10 s succeeds and one after 0.14 s does not.
5. A crumble broken at t = 0 does not return before t = 4.0 s.
6. With the player hovering 0.2 m above the broken platform's footprint at t = 4.0 s, it stays broken; when the player moves 0.5 m away it returns on the next tick and is solid again.
7. Two crumbles in a row (a chain) behave independently.
8. `world.reset()` restores all crumbles; a beacon checkpoint does not need anything special.
9. `npm test` and `npm run typecheck` pass.

## Notes

Precedents: `Crumble` in `reference-games/3/src/game/world/entities.ts` (crack on tread, break after 0.62–0.85 s, mend later) and the plank logic in `reference-games/6/src/game/Game.ts` (`updatePlanks`: 0.55 s of standing, 4.5 s respawn when clear, coyote granted when the ground collider is disabled). The coyote grant is what makes a crumble chain feel fair rather than a trap.
