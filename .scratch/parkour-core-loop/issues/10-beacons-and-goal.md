# 10 — Beacons and goal

Status: open
Phase: P1
Depends on: 05
Spec refs: §6.1, §6.4, §6.6

## Goal

Add the commitment verb and the level's win condition: beacons bank progress, and the goal opens only when every beacon is lit.

## Scope

**In**

- **Beacon**: lit when the player is grounded within `BEACON_R` 1.6 m horizontally and `BEACON_DY` 1.2 m vertically of the beacon platform's top centre. On lighting: `beacon { id, index, total }`; the checkpoint becomes the platform's top centre with yaw facing the next route platform (the goal has no next platform: yaw unchanged).
- **Goal**: `locked` until every beacon in the level is lit, then `open`. Touching it while open (grounded, same trigger) sets `phase = "complete"`, stops the clock and emits `complete`. Touching it while locked emits `goalLocked` at most once per `GOAL_LOCKED_COOLDOWN` 2 s.
- `Sim` state: `beaconsLit: Set<string>`, `beaconTotal`, `goalOpen`, `checkpoint: { x, y, z, yaw }`.
- Constants: `BEACON_R`, `BEACON_DY`, `GOAL_LOCKED_COOLDOWN`.
- `tests/beacons-and-goal.test.ts`.

**Out**

- Beacon visuals, HUD, banners (later phases).
- Hints and tutorial text (domain 10).
- Dwell-style objectives (G3's three knocks): the target uses touch, like G6's lamps.

## Affected files

- `games/highline/src/game/sim/constants.ts`
- `games/highline/src/game/sim/world.ts`
- `games/highline/src/game/sim/sim.ts`
- `games/highline/tests/beacons-and-goal.test.ts`

## Acceptance criteria

1. A beacon lights when the player stands on it; jumping through the trigger volume without touching the ground does not light it.
2. A player 1.7 m from the beacon centre, or 1.3 m above its top, does not light it.
3. Lighting a beacon moves the checkpoint to the beacon's top centre; its yaw points at the next route platform's centre (within 1e-6 rad).
4. Beacons may be lit in any order; `beacon` events carry the correct `index` and `total`.
5. The goal stays locked while any beacon is unlit; touching it emits `goalLocked` no more than once per 2 s.
6. The goal opens on the tick the last beacon is lit, without touching the goal.
7. Touching the open goal while grounded completes the level: `phase === "complete"`, `complete` emitted once, clock frozen at that value; airborne contact does not complete.
8. After completion further input does not change the clock or the player state.
9. `world.reset()` unlights all beacons and locks the goal.
10. `npm test` and `npm run typecheck` pass.

## Notes

Precedents: G3's door unlocks when `told >= 3` (`reference-games/3/src/game/Game.ts`); G6's bell is "dumb until all three lamps burn" and its lamps move the checkpoint on contact. G3 also couples the checkpoint to the objective (each told hive becomes the respawn point), which is the behaviour adopted here.
