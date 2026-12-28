# 13 — Level validator

Status: open
Phase: P2
Depends on: 02, 04
Spec refs: §6.2, §6.3, §6.5, §6.9

## Goal

Make every authored gap provable: measure reach with the real controller, classify each route edge into a tier, and check levels against the blueprint. A level that passes the validator cannot contain a gap the player cannot make.

## Scope

**In**

- `src/game/sim/reach.ts`: `measureReach(rise: number, mode: "hold" | "dash"): number`
  - builds a synthetic world: a runway box (30 × 4 m, top at y = 0) and a target box (4 × 4 m) whose near edge is `gap` from the runway's far edge and whose top is at `rise`;
  - drives the real `Controller` with scripted input: run straight, press jump on the tick the centre crosses the runway edge, hold; for `"dash"`, press dash on the first tick with `vy ≤ 0`;
  - "cleared" = the controller becomes grounded on the target with its centre inside the target footprint;
  - binary-searches `gap` in [0, 12] m to 0.01 m.
- `src/game/levels/blueprint.ts`: the §6.2 and §6.3 tables as data (per level: platforms, edges, beacons, marks, climb, tier counts, rest indices, archetype counts).
- `tools/validate-levels.ts` (CLI, exit code 1 on any error) and `src/game/levels/validate.ts` (pure function returning `{ edges, errors, warnings, skipReport }`):
  - **Gap / rise:** edge-to-edge gap between footprint boundaries and rise between top surfaces, for every consecutive pair in `route`.
  - **Tier:** with `R = R_hold(rise)`, `Rd = R_dash(rise)`: A if `g ≤ 0.50 R`; B if `g ≤ 0.75 R`; C if `g ≤ 0.88 R`; C* if `g ≤ R + 2·EDGE_GRACE`; D if `g ≤ 0.85·(Rd + 2·EDGE_GRACE)`; otherwise error. A route edge in C* is an error. Rise > 1.6 m is an error; a D edge with rise > 1.2 m is an error.
  - **Updraft edges:** spec §6.3 rule 5 (column within 1.5 m of the source centre, top within 2.5 m of the target top, column-edge-to-target gap ≤ 2.0 m, rise within [−2.5, +0.5]); such edges are excluded from tier counts.
  - **Blueprint rules:** tier counts equal the blueprint; archetype counts equal the blueprint; rest indices equal the blueprint; ≤ 6 edges between rest platforms (static with smallest top dimension ≥ 2.4 m, beacons and the goal count); ≤ 2 C/D edges per rest window; ≤ 12 edges between beacons; ≤ 2 D edges per beacon segment.
  - **Marks:** each mark is within 1.6 m of some platform top, and either that platform is not in the route or the mark is ≥ 1.6 m above its top.
  - **Seals:** each seal is within 3.0 m of a mark or a non-route platform, and no route segment (centre to centre) passes through the seal's box grown by 1.0 m.
  - **Warnings:** overlapping route footprints with |rise| < 0.25 m.
  - **Skip report (informational):** non-consecutive route platform pairs with gap ≤ 9.5 m and rise ≤ 0.5 m.
- `tests/reach.test.ts`, `tests/validator.test.ts`.

**Out**

- Visual level preview, editor, or any rendering.
- Judging difficulty or fun; the validator checks geometry against the envelope and the blueprint, nothing else.

## Affected files

- `games/highline/src/game/sim/reach.ts`
- `games/highline/src/game/levels/blueprint.ts`
- `games/highline/src/game/levels/validate.ts`
- `games/highline/tools/validate-levels.ts`
- `games/highline/tests/reach.test.ts`
- `games/highline/tests/validator.test.ts`

## Acceptance criteria

1. `measureReach` reproduces spec §6.5 within ±3 %: held 4.83 m at rise 0, 4.20 m at +1.0; dash 7.28 m at rise 0, 6.67 m at +1.0.
2. A synthetic level whose single edge is at 49 % / 51 %, 74 % / 76 % and 87 % / 89 % of `R_hold(0)` is classified A / B / C at the lower value and B / C / C* at the upper value.
3. An edge at `R_hold(0) + 0.37` is D; at `R_hold(0) + 0.35` it is C* (error on a route); at `0.85·(R_dash(0) + 0.36) + 0.02` it is an error.
4. Each blueprint rule rejects a level that violates exactly that rule, with one error naming the rule and the edge or platform.
5. An updraft edge matching §6.3 rule 5 is accepted and excluded from tier counts; the same geometry without the updraft is rejected.
6. A mark 1.7 m from every platform top is rejected; a mark 1.0 m above a route platform's top is rejected; a mark 1.7 m above it is accepted.
7. `npm run validate:levels` prints, per level, an edge table (from, to, gap, rise, tier), the tier summary against the blueprint, the skip report, then errors and warnings; exit code 1 when any level has an error, 0 otherwise.
8. With no levels registered it prints "no levels" and exits 0.
9. `npm test` and `npm run typecheck` pass.

## Notes

Measuring with the real controller (rather than re-deriving a formula) is what keeps the validator honest: if a constant changes, the tiers change with it. `analysis/gaps.mjs` in the study folder is the prototype for gap sampling and was run against G6's `layout.ts` and G3's Reel One.
