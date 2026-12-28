# AGENTS.md

Instructions for AI agents working in this repo. Read this before making
changes.

## What this repo is

A game-development study repo — **not a single game**. It holds:

- **Agent skills** (`.agents/skills/`) — reusable workflows for studying
  and improving games.
- **Reference games** (`reference-games/`) — a corpus of three complete
  stop-motion Three.js games used as comparables for those studies.

Work in this repo happens in exactly two modes:

1. **Study only** — read the reference games, write specs and tickets to
   `.scratch/`. Reference games are never edited (see below).
2. **Build a game from scratch** — in a brand-new top-level folder
   (e.g. `games/<name>/`), never inside `reference-games/`.

## Layout

```
.agents/skills/game-study/   # the game-study skill (SKILL.md + references/ + genres/)
reference-games/
  README.md                  # manifest: what each game is, best reference for what
  1/  Deciduous              # thread-rail stop-motion horror (SDF sets, XPBD physics)
  3/  Nobody Told the Bees   # horror platformer (Rapier, dash, swarm enemies)
  6/  NEEDLEDARK             # stealth-horror (suspicion AI, lamplight shelter)
.scratch/                    # study output (gitignored): <slug>/spec.md + issues/
AGENTS.md                    # this file
```

Keep `.agents/` lightweight — instructions only, never game code or assets.
Keep `reference-games/` visible at the root (agents' search tools skip
dotfolders, so hiding the corpus would break studies).

## Skills

- **game-study** (`.agents/skills/game-study/SKILL.md`) — the main workflow:
  comparative study of a target game against the reference corpus, producing
  a verified spec + numbered implementation tickets. When asked to study,
  audit, or plan improvements for a game domain (camera, feel, AI, audio,
  physics, …), follow it: load only the matching `references/*.md` domain
  file(s) plus at most one `genres/*.md` lens, survey the reference games
  from actual source, baseline the target, then write to `.scratch/`.
- Study output format: `.scratch/<slug>/spec.md` and
  `.scratch/<slug>/issues/NN-<short-name>.md`, each issue with a `Status:`
  line. Spec and tickets must agree 1:1 (numbers, paths, dependencies).

## Reference games

- Each is a standalone Vite + React 19 + Three.js + Tailwind 4 + TypeScript
  app. Run from its own folder:
  ```bash
  cd reference-games/<1|3|6> && npm install && npm run dev
  ```
- Reference games are **strictly read-only** — inspect and cite their
  source (`src/game/...`), never edit them, never build on top of them.
  If a task needs game code changed, it belongs in a new from-scratch
  game folder, not in `reference-games/`.
- Don't trust `package.json` names (all say `react-vite-tailwind`); the real
  title is in each `index.html`. Use `reference-games/README.md` for the
  manifest and per-game entry points.
- Shared DNA to expect: stop-motion exposure clocks (24/12/8/6 fps), custom
  GI volumes, shared material libs, film-style post. Differences between
  the three are design choices — that's what makes them good comparables.

## Conventions

- TypeScript throughout; games keep engine code in `src/game/` (core,
  actors, render, world/level) and React UI in `src/ui/`.
- Never commit `node_modules/`, `dist/`, or `.scratch/` (all gitignored).
- Cite concrete files/symbols/constants in any study output — no guesses
  or placeholders.
- When adding a reference game, add it to `reference-games/README.md` and
  keep folder names descriptive.
