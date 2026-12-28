# 15 — Level 1 `first-line`

Status: open
Phase: P3
Depends on: 13, 14
Spec refs: §6.2, §6.3 (L1 table), §6.4, §6.5

## Goal

Author the vertical slice: the level that teaches every archetype once, in isolation, and that proves the whole pipeline (data → validator → bot) end to end.

## Scope

**In**

- `src/game/levels/first-line.ts` exporting a `LevelDef` and registered first in `LEVELS`.
- Blueprint to hit exactly (spec §6.3):

| Seg | Edges (route idx) | Featured | Tiers A/B/C/D | Rise | Rest idx |
|---|---|---|---|---|---|
| 1 | 9 (0–9) | static only | 7 / 2 / 0 / 0 | +2.0 | 0, 5, 9* |
| 2 | 10 (9–19) | crumble ×2 (idx 11, 12), slide mover ×1 (idx 16), first D gap at edge 14 | 4 / 4 / 1 / 1 | +2.0 | 9*, 14, 19* |
| 3 | 10 (19–29) | updraft ×1 (h 4.0, before idx 24), ribbon ×1 (idx 26), D gap at edge 27 | 4 / 3 / 2 / 1 | +4.0 | 19*, 24, 29† |

- Totals: 30 platforms, 29 edges, 2 beacons (idx 9, 19), goal at idx 29, climb +8.0 m, 23 static / 2 beacon / 1 goal / 2 crumble / 1 mover / 1 ribbon, 1 updraft, 1 seal, 3 marks.
- Marks: one on an A-tier side ledge off segment 1; one 1.6–1.9 m above a route platform in segment 2 (jump only); one behind the seal off segment 3.
- Topology: linear S-curve, lateral offset ≤ 10 m; `killY` at least 6 m below the lowest platform top.
- Authoring helpers (e.g. a `polar`-style placement function) are allowed inside the file; the export is plain data.

**Out**

- Scenery, decoration, lighting, landmarks (later phases). Only platforms, updrafts, seals and marks.
- Tutorial text or hints.

## Affected files

- `games/highline/src/game/levels/first-line.ts`
- `games/highline/src/game/levels/index.ts`
- `games/highline/tests/levels.test.ts`

## Acceptance criteria

1. `validateStructure` passes.
2. `npm run validate:levels` reports zero errors and zero warnings for `first-line`, and the tier counts are A 15 / B 9 / C 3 / D 2.
3. `npm run bot -- first-line` completes with `takes ≤ 3`.
4. The first D gap (edge 14) lands on the rest platform at idx 14; the updraft edge satisfies spec §6.3 rule 5.
5. A unit test walks the level's platforms and asserts the archetype counts and the total climb (+8.0 m ± 0.2).
6. `npm test` and `npm run typecheck` pass.

## Notes

If a count has to change to make the level work, change spec §6.3 and `blueprint.ts` in the same commit (risk R9). The first level is the reference for how the other three are authored: one new archetype at a time, a rest platform after every hard edge, nothing decorative.
