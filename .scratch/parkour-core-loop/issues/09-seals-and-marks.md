# 09 — Seals and marks

Status: open
Phase: P1
Depends on: 05
Spec refs: §6.4, §6.6

## Goal

Give the dash its second job (breaking a seal) and add the optional collectible (a mark), both of which persist once earned.

## Scope

**In**

- **Seal**: a `kind: "seal"` platform's collider (tag `seal`) is solid until the player is dashing (`dashT > 0`) with their centre inside the box grown by `SEAL_GROW_XZ` 0.75 m horizontally and `SEAL_GROW_Y` 0.6 m vertically. Then the collider is disabled and `sealBreak` is emitted. The break persists across respawns and is undone only by `world.reset()`.
- **Mark**: taken when the player's centre (`y + HEIGHT / 2`) is within `MARK_R` 0.9 m of the mark (3D distance); `mark` event; `marks` counter (`taken / total`). Taken marks persist across respawns.
- Constants: `SEAL_GROW_XZ`, `SEAL_GROW_Y`, `MARK_R`.
- `tests/seals-and-marks.test.ts`.

**Out**

- Shatter effects, sound, lore text (later phases).
- Seals on the main route: the validator (ticket 13) rejects a seal that gates a route platform.

## Affected files

- `games/highline/src/game/sim/constants.ts`
- `games/highline/src/game/sim/world.ts`
- `games/highline/src/game/sim/sim.ts`
- `games/highline/tests/seals-and-marks.test.ts`

## Acceptance criteria

1. Walking or jumping into a seal blocks the player like a wall.
2. Dashing into a seal from 1.0 m away breaks it on the tick the player's centre enters the grown box; the player continues through.
3. A dash that passes beside the seal (centre never inside the grown box) does not break it.
4. A broken seal stays broken after a fall respawn and after a tide respawn; `world.reset()` restores it.
5. A mark 0.8 m from the player's centre is taken; one 1.0 m away is not; the test is run for a mark above, beside and below the player.
6. A taken mark is not taken twice; `marks` reports `taken` and `total`.
7. Marks persist across respawns; `world.reset()` restores them.
8. `npm test` and `npm run typecheck` pass.

## Notes

Precedents: G1's plaster seals break when dashing within the box grown by 0.75 / 0.6 / 0.75 (`reference-games/1/src/game/game.ts`, `triggers`); G6's urns break when dashing within 0.85 m. The seal is the reason dash is more than a gap closer (principle P2).
