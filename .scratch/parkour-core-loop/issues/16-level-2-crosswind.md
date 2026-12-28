# 16 — Level 2 `crosswind`

Status: open
Phase: P3
Depends on: 15
Spec refs: §6.2, §6.3 (L2 table), §6.4, §6.5

## Goal

Author the timing level: two parallel lines with crossovers, built around movers and a crumble chain.

## Scope

**In**

- `src/game/levels/crosswind.ts` exporting a `LevelDef`, registered second in `LEVELS`.
- Blueprint to hit exactly (spec §6.3):

| Seg | Edges (route idx) | Featured | Tiers A/B/C/D | Rise | Rest idx |
|---|---|---|---|---|---|
| 1 | 8 (0–8) | slide ×2, spin ×1 | 4 / 4 / 0 / 0 | +2.5 | 0, 4, 8* |
| 2 | 9 (8–17) | crumble chain ×3, piston ×1 | 3 / 4 / 2 / 0 | +3.0 | 8*, 12, 17* |
| 3 | 9 (17–26) | ribbons ×2, seal-gated mark, D gap | 4 / 3 / 1 / 1 | +3.0 | 17*, 21, 26* |
| 4 | 7 (26–33) | crumble ×1, mover ×1 | 2 / 3 / 1 / 1 | +3.5 | 26*, 30, 33† |

- Totals: 34 platforms, 33 edges, 3 beacons (idx 8, 17, 26), goal at idx 33, climb +12.0 m, 19 static / 3 beacon / 1 goal / 4 crumble / 5 mover / 2 ribbon, 0 updrafts, 1 seal, 4 marks.
- Topology: two lines about 6 m apart with three crossovers; `killY` at least 6 m below the lowest platform top.
- The crumble chain in segment 2 must be three consecutive route platforms with no rest platform between them.

**Out**

- Scenery, decoration, landmarks, hints.

## Affected files

- `games/highline/src/game/levels/crosswind.ts`
- `games/highline/src/game/levels/index.ts`
- `games/highline/tests/levels.test.ts`

## Acceptance criteria

1. `validateStructure` passes.
2. `npm run validate:levels` reports zero errors and zero warnings for `crosswind`, with tier counts A 13 / B 14 / C 4 / D 2.
3. `npm run bot -- crosswind` completes with `takes ≤ 3`.
4. The three crumble platforms of segment 2 are consecutive in `route`; every mover's period is ≥ 3 s and piston peak speed ≤ 3 m/s.
5. A unit test asserts the archetype counts and the total climb (+12.0 m ± 0.2).
6. `npm test` and `npm run typecheck` pass; `first-line` still validates and the bot still completes it.

## Notes

Movers here are the first test of rider carry in a real level: every mover must be reachable on foot from the previous platform at some point in its cycle (the validator's tier check uses the mover's rest pose; the bot's waiting rule covers the motion).
