# 08 — Updraft vents

Status: open
Phase: P1
Depends on: 05
Spec refs: §6.4, §6.5

## Goal

Wire level-defined updraft columns into the world and prove the lift rule end to end: a column lifts the player, tapers at the top, refunds the air dash, and does not grant a jump.

## Scope

**In**

- `buildWorld` turns `level.updrafts` into the `Updraft[]` the controller already consumes (ticket 04 implements the rule and owns the `UPDRAFT_*` constants: `UPDRAFT_R` 1.2 m, `UPDRAFT_V` 7.0 m/s, `UPDRAFT_TAPER` 1.6 m, `UPDRAFT_RATE` 7.5 /s, `UPDRAFT_LIFTED` 0.35 s): `r` and `v` fall back to the defaults when a level omits them.
- `tests/updrafts.test.ts` using a level with one column.

**Out**

- Smoke, particles, sound (later phases).
- Updrafts that move, or that push horizontally.

## Affected files

- `games/highline/src/game/sim/world.ts`
- `games/highline/tests/updrafts.test.ts`

## Acceptance criteria

1. A player walking into a column of `v` = 7 from the side at ground level reaches `vy ≥ 6.3` (90 % of `v`) within 0.3 s.
2. The target speed tapers linearly over the top 1.6 m to 5 % of `v` at the top; a player released at the top coasts less than 0.1 m higher.
3. The column's vertical extent is from 0.4 m below its base to `h` above it; outside that range there is no effect.
4. Entering the column restores the air dash (a dash spent before entry is available again inside).
5. Inside the column the gravity rule treats the jump as held (`lifted`): releasing the jump button does not apply `GRAV_CUT`.
6. Coyote is not granted: a player who left the ground more than 0.12 s ago cannot jump while inside.
7. Leaving the column sideways stops the lift on the next tick; `lift` is emitted once per entry.
8. A column placed in open air (no platform under it) lifts a falling player who passes through it.
9. `npm test` and `npm run typecheck` pass.

## Notes

The rule is G3's `smoker` (`reference-games/3/src/game/actors/player.ts`, updraft loop): target speed `v · clamp((h − height)/1.6, 0.05, 1)`, approach rate 7.5 /s, `airDash = true`, `lifted = 0.35`. In G3 the updraft is also the level's vertical shortcut (the tree deck is 1.75 m below the column top and 1.69 m to its side); spec §6.3 rule 5 encodes that geometry for the validator.
