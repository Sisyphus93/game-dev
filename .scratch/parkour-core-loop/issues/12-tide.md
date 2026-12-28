# 12 — Tide

Status: open
Phase: P1
Depends on: 11
Spec refs: §6.4, §6.6

## Goal

Add the game's only pressure mechanic: a rising kill surface that is slow when it is close and fast when it is far, and that always sends the player back to the checkpoint.

## Scope

**In**

- `Tide` in `src/game/sim/world.ts`, created only when `level.tide` is defined:
  - state `waiting` at `start` until `player.y > triggerY`, then `rising`;
  - `gap = player.y − tide`; speed `lerp(TIDE_V_MIN, TIDE_V_MAX, smoothstep(TIDE_NEAR, TIDE_FAR, gap))` = `lerp(0.34, 1.9, smoothstep(6, 15, gap))` m/s;
  - never rises above `top`;
  - holds: `TIDE_HOLD_BEACON` 5.5 s after each beacon is lit; `TIDE_HOLD_RESPAWN` 3 s after a respawn;
  - catch: `tide + TIDE_CATCH > player.y` (0.1 m) → `tide` event, `takes + 1`, respawn **at the checkpoint**, then `tide = min(tide, spawnY − TIDE_RESET_BELOW)` (10 m).
- Constants: `TIDE_V_MIN`, `TIDE_V_MAX`, `TIDE_NEAR`, `TIDE_FAR`, `TIDE_CATCH`, `TIDE_HOLD_BEACON`, `TIDE_HOLD_RESPAWN`, `TIDE_RESET_BELOW`.
- `Sim` exposes `tide: number | null` and `tideRising: boolean`.
- `world.reset()` returns the tide to `start` / `waiting`.
- `tests/tide.test.ts`.

**Out**

- Tide visuals, sound, the pursuing figure G3 attaches to it (later phases / domain 07).
- Any other timer, meter or pressure source (principle P5).

## Affected files

- `games/highline/src/game/sim/constants.ts`
- `games/highline/src/game/sim/world.ts`
- `games/highline/src/game/sim/sim.ts`
- `games/highline/tests/tide.test.ts`

## Acceptance criteria

1. A level without `tide` never produces a `tide` event and reports `tide === null`.
2. Below `triggerY` the tide stays at `start`; it starts rising on the first tick the player is above it.
3. Rising speed at gap 6 m is 0.34 m/s, at gap 10.5 m is 1.12 m/s (±0.01) and at gap ≥ 15 m is 1.9 m/s; it never exceeds 1.9 m/s.
4. The tide stops at `top` and stays there.
5. After a beacon is lit the tide holds for 5.5 s; after a respawn it holds for 3 s.
6. When `tide + 0.1 > player.y` the player is caught: `tide` event, `takes + 1`, respawn at the checkpoint (not the safe spot), and `tide ≤ spawnY − 10` afterwards.
7. A caught player's lit beacons, marks and broken seals are unchanged; crumbles are restored.
8. `world.reset()` restores `start` / `waiting`.
9. `npm test` and `npm run typecheck` pass.

## Notes

The formula and the holds are G3's Reel Three tide (`reference-games/3/src/game/reels/comb.ts`, `script` / `open` / `onTold` / `onRespawn`), minus the noise (`hum`) and knock factors, which belong to systems the target does not have. G1's `climb` pursuer uses the same rubber-band idea (×3.4 when far, ×0.75 when close). The target keeps the tide to Level 3 only so it stays an event rather than a rule.
