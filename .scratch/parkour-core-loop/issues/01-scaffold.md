# 01 — Scaffold `games/highline/`

Status: open
Phase: P0
Depends on: —
Spec refs: §6.8, §6.9

## Goal

Create the new top-level game folder with the minimum toolchain needed for a headless, deterministic simulation: TypeScript, Vite, Vitest and a TS runner for CLI tools. Nothing renders.

## Scope

**In**

- `games/highline/package.json` with dev dependencies `typescript` 5.9.3 and `vite` 7.3.7 (same versions as the reference corpus), `vitest` (current stable, compatible with Vite 7), `tsx`, `@types/node` 22.x.
- Scripts: `test` → `vitest run`; `typecheck` → `tsc --noEmit`; `validate:levels` → `tsx tools/validate-levels.ts`; `bot` → `tsx tools/route-bot.ts`.
- `tsconfig.json` (strict, ES2022, module resolution bundler) and `vite.config.ts` with the Vitest config (`environment: "node"`).
- The folder layout of spec §6.8, with empty placeholder modules only where a later ticket owns the content (no stub logic).
- `README.md`: what the project is, the folder layout, the scripts, and the rule that `src/game/sim/` and `src/game/levels/` import neither Three.js nor DOM APIs.
- `tests/purity.test.ts`: fails if any file under `src/game/sim/` or `src/game/levels/` imports `three`, references `window`/`document`/`navigator`, or calls `Math.random`.

**Out**

- React, Three.js, Tailwind, `index.html`, any rendering, any UI. They arrive with the camera/art phases.
- Copying code from `reference-games/` (read-only corpus).

## Affected files

- `games/highline/package.json`
- `games/highline/tsconfig.json`
- `games/highline/vite.config.ts`
- `games/highline/README.md`
- `games/highline/tests/purity.test.ts`

## Acceptance criteria

1. `cd games/highline && npm install && npm test` passes (purity test + one trivial placeholder test).
2. `npm run typecheck` passes with `strict: true`.
3. `npm run validate:levels` and `npm run bot` exist and exit 0 when there are no levels yet (they print "no levels" rather than crashing).
4. The folder tree matches spec §6.8 exactly; no file outside the listed paths is added.
5. The purity test fails when a temporary `import * as THREE from "three"` is added under `src/game/sim/`, and passes again when it is removed.
6. `git status` shows no modification under `reference-games/`.

## Notes

`games/highline/` is a brand-new top-level folder, as `AGENTS.md` requires for from-scratch work. `.scratch/` and `node_modules/` stay untracked.
