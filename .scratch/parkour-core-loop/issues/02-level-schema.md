# 02 — Level schema

Status: open
Phase: P0
Depends on: 01
Spec refs: §6.7, §6.8

## Goal

Define the level data contract and a structural validator, so every later ticket and every level file speaks one language.

## Scope

**In**

- `src/game/levels/types.ts`: `Vec3`, `PlatformKind`, `Shape`, `Motion`, `PlatformDef`, `UpdraftDef`, `MarkDef`, `TideDef`, `LevelDef` exactly as in spec §6.7.
- `src/game/levels/index.ts`: `export const LEVELS: LevelDef[] = []` (filled by tickets 15–18).
- `src/game/levels/structure.ts`: `validateStructure(level: LevelDef): string[]` returning human-readable errors (empty array = valid). Rules:
  - ids are unique across platforms, updrafts and marks;
  - every id in `route` exists, is not a `seal`, and appears at most once;
  - `route` is non-empty; `start.at` lies within 0.5 m horizontally and 0.2 m vertically of the top of `route[0]`;
  - at least one `beacon`; exactly one `goal`; the goal is the last entry of `route`;
  - `beacon` and `goal` platforms are `box` or `cyl` with smallest top dimension ≥ 2.4 m;
  - `motion` only on `kind: "mover"`; `delay` only on `kind: "crumble"`; `delay` within [0.4, 1.0];
  - `h > 0`; box `w, d > 0`; cyl `r > 0`; ribbon has ≥ 2 points and `w > 0`;
  - `slide.period > 0`, `piston.period > 0`, piston peak speed `amp · 2π / period ≤ 3` m/s;
  - marks and updrafts are not inside a platform's solid volume (centre at least 0.3 m above any top surface they overlap, or outside its footprint);
  - `tide`, if present, satisfies `start < triggerY < top`.

**Out**

- Reach, tier and blueprint checks (ticket 13).
- Any runtime behaviour.

## Affected files

- `games/highline/src/game/levels/types.ts`
- `games/highline/src/game/levels/index.ts`
- `games/highline/src/game/levels/structure.ts`
- `games/highline/tests/level-schema.test.ts`

## Acceptance criteria

1. A minimal valid level (start platform, one beacon, goal, one updraft, one mark) passes `validateStructure`.
2. One test per rule above: a level that violates exactly that rule produces exactly one error mentioning the rule.
3. `validateStructure` is pure and returns all errors, not just the first.
4. `npm test` and `npm run typecheck` pass.

## Notes

Yaw uses the three.js `rotation.y` convention (spec §6.7); document the two world→local formulas in a comment in `types.ts` so the collision code and a later renderer cannot disagree.
