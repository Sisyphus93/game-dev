---
name: game-study
description: >-
  Universal comparative study workflow for improving any game against reference
  games. Use when studying, auditing, or planning improvements for a scoped
  game domain (core loop/mechanics, camera, game feel, animation, audio,
  art/rendering, environment, hazards/AI, resources, retry loop, onboarding,
  UI/HUD, input, physics, level tooling, performance, progression, pacing,
  theme integration, QA/telemetry, or architecture), or when asked to run the
  next recommended study topic.
---

# Game Study

Runs a comparative study of the target game against reference games (local repos, builds, or comparable shipped titles in the same genre) and turns the findings into a verified spec and numbered implementation tickets.

**Inputs:**
- **Reference games:** the repo's default corpus at `reference-games/` in the repo root (see `reference-games/README.md` for the manifest of what's in there), or user-provided directory/repos, or named shipped comparables in the target genre.
- **Output:** `.scratch/<slug>/spec.md` and numbered `.scratch/<slug>/issues/NN-<short-name>.md` files with `Status:` lines, following the target repo's `AGENTS.md` (or the user's preferred docs path).

## Steps

1. **Select scope, domain file, and optional genre lens.**
   Match the user's request to one or more entries in the [Domain Index](#domain-index) and read **only** those `references/*.md` file(s). If the target game fits a file in the [Genre Index](#genre-index), read that single add-on too. If no topic is named, pick from the [Suggested Order](#suggested-order).
   *Done when:* the target domain(s), sub-topic(s), genre lens (if any), and `<slug>` are named and the matching file(s) are loaded.

2. **Survey every reference game for the scoped domain.**
   Start from the `reference-games/README.md` manifest to pick the relevant games, then inspect actual source files, constants, configs, and assets (or documented mechanics if no source is available) for each checklist item in the loaded reference file(s). Capture concrete numbers, state rules, and failure modes to avoid.
   *Done when:* every reference game has concrete evidence for each sub-topic in scope (no guesses or placeholders).

3. **Baseline the target game.**
   Inspect the target game's corresponding code, data files, and existing tests. Run relevant headless/automated baseline checks where available and record exact measurements.
   *Done when:* current behavior, measured constants, and existing test constraints are cited by file/symbol.

4. **Write the spec.**
   Create `.scratch/<slug>/spec.md` containing:
   - Executive summary & recommendation
   - Method & evidence (reference sources, target files, baseline test output)
   - Comparative study table across all reference games + per-game lessons (*copy* vs *avoid*)
   - Target-game baseline & gap analysis mapped to core design principles
   - Target design (concrete architecture, parameters, contracts, non-goals)
   - Phased implementation roadmap & risks/mitigations
   *Done when:* every sub-topic in scope is covered with concrete recommendations, trade-offs, and non-goals.

5. **Break into numbered issues.**
   Create `.scratch/<slug>/issues/01-<name>.md` … following `AGENTS.md`. Each ticket needs a `Status:` line, goal, scope, dependencies, affected files, and verifiable exit criteria.
   *Done when:* the roadmap in `spec.md` and the ticket files have a 1:1 mapping with explicit dependencies.

6. **Cross-check for discrepancies and fix them.**
   Audit `spec.md` and every issue file together for mismatched numbers, constants, file paths, ticket counts, dependencies, statuses, contradictions, or unaddressed edge cases. Fix every discrepancy found.
   *Done when:* spec, roadmap, constants, and all issue files agree cleanly with zero contradictions.

## Suggested Order

If the user wants the highest-impact topics first:
1. **00 Core loop & mechanics** (+ matching genre lens) → foundational verbs, layout, archetypes, and balance envelope.
2. **01.3 Auto-align**, **01.5 Camera feel**, **02 Game feel & juice**, **12.1–12.2 Input responsiveness** → highest feel-per-hour.
3. **07 Hazards, enemies & AI** → biggest tension/interaction pillar.
4. **04.2 Mechanic audio cues**, **04.3 Dynamic music**, **05.3 Lighting design** → sell rules, states, and acts.
5. **10.1 Contextual hints**, **10.2 Teaching through design** → make mechanics legible without text walls.
6. **19.4 Playtest instrumentation**, **14.5 Verification bots** → make every later change measurable.

## Domain Index

Read only the file(s) matching the requested scope:

| # | Domain | Sub-topics | Reference |
|---|---|---|---|
| 00 | Core loop & mechanics | 0.1–0.4 | [00-core-loop-and-mechanics.md](./references/00-core-loop-and-mechanics.md) |
| 01 | Camera & framing | 1.1–1.7 | [01-camera-and-framing.md](./references/01-camera-and-framing.md) |
| 02 | Game feel & juice | 2.1–2.7 | [02-game-feel-and-juice.md](./references/02-game-feel-and-juice.md) |
| 03 | Character animation, rig & presentation | 3.1–3.6 | [03-character-animation-and-rig.md](./references/03-character-animation-and-rig.md) |
| 04 | Audio design & music | 4.1–4.6 | [04-audio-and-music.md](./references/04-audio-and-music.md) |
| 05 | Art direction, materials, lighting & rendering | 5.1–5.8 | [05-art-materials-and-rendering.md](./references/05-art-materials-and-rendering.md) |
| 06 | Environment, dressing & world composition | 6.1–6.7 | [06-environment-and-world-composition.md](./references/06-environment-and-world-composition.md) |
| 07 | Hazards, enemies & AI | 7.1–7.9 | [07-hazards-enemies-and-ai.md](./references/07-hazards-enemies-and-ai.md) |
| 08 | Resources, health & risk/reward | 8.1–8.4 | [08-resources-health-and-risk-reward.md](./references/08-resources-health-and-risk-reward.md) |
| 09 | Checkpoint, death & retry loop | 9.1–9.6 | [09-checkpoint-death-and-retry.md](./references/09-checkpoint-death-and-retry.md) |
| 10 | Onboarding, tutorialization & hints | 10.1–10.4 | [10-onboarding-and-hints.md](./references/10-onboarding-and-hints.md) |
| 11 | UI, HUD, menus & settings | 11.1–11.6 | [11-ui-hud-and-settings.md](./references/11-ui-hud-and-settings.md) |
| 12 | Input & controls | 12.1–12.6 | [12-input-and-controls.md](./references/12-input-and-controls.md) |
| 13 | Physics, collision & simulation architecture | 13.1–13.7 | [13-physics-collision-and-sim.md](./references/13-physics-collision-and-sim.md) |
| 14 | Level authoring pipeline & tooling | 14.1–14.6 | [14-level-authoring-and-tooling.md](./references/14-level-authoring-and-tooling.md) |
| 15 | Performance & budgets | 15.1–15.6 | [15-performance-and-budgets.md](./references/15-performance-and-budgets.md) |
| 16 | Progression, endings & meta-structure | 16.1–16.6 | [16-progression-endings-and-meta.md](./references/16-progression-endings-and-meta.md) |
| 17 | Pacing & rhythm | 17.1–17.4 | [17-pacing-and-rhythm.md](./references/17-pacing-and-rhythm.md) |
| 18 | Theme–mechanic integration | 18.1–18.6 | [18-theme-mechanic-integration.md](./references/18-theme-mechanic-integration.md) |
| 19 | QA, telemetry & playtesting | 19.1–19.4 | [19-qa-telemetry-and-playtesting.md](./references/19-qa-telemetry-and-playtesting.md) |
| 20 | Engineering architecture & maintainability | 20.1–20.5 | [20-engineering-architecture.md](./references/20-engineering-architecture.md) |

## Genre Index (optional add-ons)

Read at most the single file matching the target game's genre:

| Genre | Add-on |
|---|---|
| Platformer / parkour | [platformer-parkour.md](./genres/platformer-parkour.md) |
| Action / melee combat | [action-combat.md](./genres/action-combat.md) |
| Shooter (FPS / TPS) | [shooter.md](./genres/shooter.md) |
| Puzzle / strategy / tactics | [puzzle-strategy.md](./genres/puzzle-strategy.md) |
