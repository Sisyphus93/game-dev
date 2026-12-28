# 17 — Level 3 `the-riser`

Status: open
Phase: P3
Depends on: 15
Spec refs: §6.2, §6.3 (L3 table), §6.4, §6.6

## Goal

Author the vertical level and the game's only pressure set-piece: a spiral climb around a central column with the tide rising behind the player.

## Scope

**In**

- `src/game/levels/the-riser.ts` exporting a `LevelDef`, registered third in `LEVELS`.
- Blueprint to hit exactly (spec §6.3):

| Seg | Edges (route idx) | Featured | Tiers A/B/C/D | Rise | Rest idx |
|---|---|---|---|---|---|
| 1 | 9 (0–9) | static spiral; tide arms at `triggerY` | 5 / 4 / 0 / 0 | +6.0 | 0, 4, 9* |
| 2 | 9 (9–18) | updraft ×2 | 3 / 4 / 2 / 0 | +7.0 | 9*, 13, 18* |
| 3 | 9 (18–27) | mover ×2, crumble ×2, updraft ×1 | 3 / 3 / 2 / 1 | +7.0 | 18*, 23, 27* |
| 4 | 8 (27–35) | ribbon ×1, D gap | 2 / 3 / 2 / 1 | +6.0 | 27*, 31, 35† |

- Totals: 36 platforms, 35 edges, 3 beacons (idx 9, 18, 27), goal at idx 35, climb +26.0 m, 27 static / 3 beacon / 1 goal / 2 crumble / 2 mover / 1 ribbon, 3 updrafts, 0 seals, 4 marks.
- Topology: spiral with route radius 9–13 m around a central column of radius 5 m; about 2.25 turns. The column is scenery for now: it may be a `static` platform outside `route`, or omitted — it must not appear in `route` or affect tier counts.
- `tide: { start: <at least 6 m below the start platform>, triggerY: 2.4, top: <goal top − 1.5> }`.
- `killY` at least 6 m below `tide.start`.

**Out**

- Scenery, decoration, the pursuing figure, tide visuals.
- Any second pressure source.

## Affected files

- `games/highline/src/game/levels/the-riser.ts`
- `games/highline/src/game/levels/index.ts`
- `games/highline/tests/levels.test.ts`

## Acceptance criteria

1. `validateStructure` passes.
2. `npm run validate:levels` reports zero errors and zero warnings for `the-riser`, with tier counts A 13 / B 14 / C 6 / D 2.
3. `npm run bot -- the-riser` completes with `takes ≤ 3` with the tide active (the bot does not need a tide-specific strategy; it must simply not dawdle).
4. `tide.triggerY` is reached within the first three route platforms; `tide.top` is below the goal's top.
5. Each updraft edge satisfies spec §6.3 rule 5.
6. A unit test asserts the archetype counts, the total climb (+26.0 m ± 0.3) and the tide bounds.
7. `npm test` and `npm run typecheck` pass; levels 1 and 2 still validate and the bot still completes them.

## Notes

The rubber band is tuned so that a steady climber outruns the tide: at a 6 m gap it rises at 0.34 m/s, at 15 m at 1.9 m/s. If the bot is caught, the level is too slow — shorten waits or move a beacon, do not weaken the tide (that would change the one pressure mechanic the game has).
