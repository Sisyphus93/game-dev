# 18 — Level 4 `summit` and the core-loop gate

Status: open
Phase: P3
Depends on: 16, 17
Spec refs: §6.2, §6.3 (L4 table), §6.9, §7

## Goal

Author the finale — every archetype, the highest share of commit and dash gaps — and close the phase with a single verification gate over all four levels.

## Scope

**In**

- `src/game/levels/summit.ts` exporting a `LevelDef`, registered fourth in `LEVELS`.
- Blueprint to hit exactly (spec §6.3):

| Seg | Edges (route idx) | Featured | Tiers A/B/C/D | Rise | Rest idx |
|---|---|---|---|---|---|
| 1 | 8 (0–8) | static precision | 3 / 4 / 1 / 0 | +5.0 | 0, 4, 8* |
| 2 | 8 (8–16) | mover ×2, crumble ×2 | 2 / 3 / 2 / 1 | +6.0 | 8*, 12, 16* |
| 3 | 8 (16–24) | updraft ×2, ribbon ×2 | 2 / 3 / 2 / 1 | +8.0 | 16*, 20, 24* |
| 4 | 8 (24–32) | crumble ×3, mover ×2, seal-gated marks ×2 | 2 / 2 / 3 / 1 | +6.0 | 24*, 28, 32* |
| 5 | 7 (32–39) | ridge finale: ribbon ×1, two D gaps | 1 / 2 / 2 / 2 | +5.0 | 32*, 36, 39† |

- Totals: 40 platforms, 39 edges, 4 beacons (idx 8, 16, 24, 32), goal at idx 39, climb +30.0 m, 23 static / 4 beacon / 1 goal / 5 crumble / 4 mover / 3 ribbon, 2 updrafts, 2 seals, 5 marks.
- Topology: a shaft of radius about 7 m for segments 1–3, then a ridge run for segments 4–5; `killY` at least 6 m below the lowest platform top.
- README update: the level list with ids, and how to run the validator and the bot.
- A `verify:core-loop` npm script that runs, in order: `npm run typecheck`, `npm test`, `npm run validate:levels`, and the bot on each level.

**Out**

- Scenery, decoration, landmarks, hints, an ending sequence.
- Par times, medals, unlocks (deferred, spec §9).

## Affected files

- `games/highline/src/game/levels/summit.ts`
- `games/highline/src/game/levels/index.ts`
- `games/highline/tests/levels.test.ts`
- `games/highline/package.json`
- `games/highline/README.md`

## Acceptance criteria

1. `validateStructure` passes for all four levels.
2. `npm run validate:levels` reports zero errors and zero warnings for every level; `summit`'s tier counts are A 10 / B 14 / C 10 / D 5.
3. `npm run bot -- summit` completes with `takes ≤ 3`; so do `first-line`, `crosswind` and `the-riser`.
4. The whole game adds up to the §6.2 / §6.3 totals: 140 platforms, 136 edges, 12 beacons, 16 marks; tiers A 51 / B 51 / C 23 / D 11; archetypes 92 static, 12 beacon, 4 goal, 13 crumble, 12 mover, 7 ribbon, 6 updraft, 4 seal. A unit test asserts these totals from the registered levels.
5. `npm run verify:core-loop` exits 0, and exits 1 if any single step fails.
6. The purity test passes: nothing under `src/game/sim/` or `src/game/levels/` imports Three.js or DOM APIs.
7. `git status` shows no modification under `reference-games/`.

## Notes

This ticket closes the core-loop phase. What exists at the end is a verified simulation and four levels of data — not a playable build. The next phase (camera and input, then rendering) turns it into something a person can run; the first item there should be a debug viewer, because nothing in this phase has been felt by a human (risk R1).
