# Reference Games

Study corpus for the [`game-study`](../.agents/skills/game-study/SKILL.md) skill.
Each folder is a standalone Vite + React + Three.js game — read its source
directly during a study; don't guess from titles or `package.json` names
(all three still say `react-vite-tailwind`; the real title is in `index.html`).

> **Read-only.** These games are study material only — never edit them or
> build on top of them. New work goes in a new from-scratch game folder.

## Manifest

| Folder | Title | Genre / hook | Stages / reels | Best reference for |
|---|---|---|---|---|
| [`1/`](./1/) | **Deciduous** | Stop-motion horror, thread-rail traversal | Impression · Wax · Extraction · Occlusion | SDF-sculpted organic sets, custom XPBD/verlet physics, stalking-enemy AI, dental/horror theme integration |
| [`3/`](./3/) | **Nobody Told the Bees** | Stop-motion horror platformer | Stubble · The Stairs · The Comb · The Telling | Platformer feel (coyote/buffer/dash), Rapier physics, swarm/puppet enemies, reel-based level structure |
| [`6/`](./6/) | **NEEDLEDARK** — a stop-motion vigil | Stealth-horror, light & shelter | The Button Yard · Thimble Row · The Clockwork Throat · The Waking Bell | Suspicion/stealth AI, lamplight-as-shelter, third/first camera toggle, resource loops (stitches/wick) |

All three share the same DNA: React 19 + Vite + Three.js + Tailwind 4 +
TypeScript, stop-motion exposure clocks (24/12/8/6 fps), custom GI volumes,
shared material libraries, and film-style post pipelines. That makes them
ideal comparables — differences between them are design choices, not tech.

## Game 1 — Deciduous (`1/`)

- **Entry:** `src/App.tsx` → `src/game/game.ts` (`Game` class, `Prey` impl)
- **Movement:** arc position `u` along a thread (`CatmullRomCurve3`); player
  and enemy (`Nineteen`, `src/game/actors/nineteen.ts`) both ride the rail
- **Enemy:** `HerMode = 'over' | 'stalk' | 'climb' | 'crown'` with patience/
  strike timers — good study for rail-based pursuit AI
- **Physics:** hand-rolled XPBD solver (`src/game/physics/xpbd.ts`), verlet
  cloth (`verlet.ts`), character controller (`character.ts`), voronoi
  fracture (`voronoi.ts`) — no physics engine dependency
- **World building:** SDF toolkit (`src/game/scan/sdf.ts`) sculpts every
  organic mesh; stages in `src/game/stages/stage1–4.ts` via `builder.ts`
- **Extras:** `three-mesh-bvh` for collision acceleration; scanned textures
  in `src/assets/scan/`; `#dev` hash exposes `window.__g` for inspection

## Game 3 — Nobody Told the Bees (`3/`)

- **Entry:** `src/App.tsx` → `src/game/Game.ts` (`Game` class, `REELS` list)
- **Movement:** platformer controller (`src/game/actors/player.ts`) — jump
  buffering, coyote time, ground/air dash with cooldowns; Rapier
  (`@dimforge/rapier3d-compat`) via `src/game/core/physics.ts`
- **Enemies/actors:** swarm (`actors/swarm.ts`), puppet (`actors/puppet.ts`),
  suit (`actors/suit.ts`) on a shared rig (`actors/rig.ts`)
- **Levels:** four "reels" (`src/game/reels/stubble|stairs|comb|telling.ts`)
  built by `src/game/world/builder.ts`; cloth (`world/cloth.ts`) and
  fracture (`world/fracture.ts`) systems
- **Render:** quality tiers (`render/quality.ts`), film LUT (`render/lut.ts`),
  full pipeline (`render/pipeline.ts`)

## Game 6 — NEEDLEDARK (`6/`)

- **Entry:** `src/App.tsx` → `src/game/Game.ts` (orchestrator: fixed-step
  sim, stop-motion clock, stage logic, cinematics)
- **Stealth core:** the Seamstress (`src/game/enemy/seamstress.ts`) runs a
  0–1 suspicion meter — builds when she sees you unsheltered, decays in
  lamplight; line-of-sight + distance checks, strike/hunt states
- **Shelter mechanic:** lamplight shelters you (`sheltered` in HUD state);
  carrying flame between Vigil Lamps drives progression
- **Camera:** third/first-person toggle (`src/game/camera/rig.ts`,
  `viewmodel.ts`) with focal/f-stop/focus HUD readouts
- **Sim:** custom fixed-step world (`src/game/sim/`) — controller, rigid
  bodies, collision, layout constants (`sim/layout.ts`); leanest deps of
  the three (Three.js only)
- **Resources:** stitches, wick, dash readiness, buttons, lamps — all in
  `HudState`; good study for risk/reward and HUD legibility

## How to run

Each game is independent — run from its own folder:

```bash
cd reference-games/<1|3|6>
npm install
npm run dev      # Vite dev server
npm run build    # production build
```

`node_modules/` and `dist/` are gitignored — never commit them.

## How the skill uses these

The `game-study` skill's Step 2 ("survey every reference game") starts
here: pick the games relevant to the scoped domain, then read the actual
source files, constants, and configs cited above. Every claim in a study
spec should cite a concrete file/symbol in one of these folders.
