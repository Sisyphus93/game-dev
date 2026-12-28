# Highline — Core Loop & Mechanics

**Study slug:** `parkour-core-loop`
**Domain:** `00 Core loop & mechanics` (sub-topics 0.1–0.4) — `.agents/skills/game-study/references/00-core-loop-and-mechanics.md`
**Genre lens:** `platformer-parkour` — `.agents/skills/game-study/genres/platformer-parkour.md`
**Target game:** *Highline* (working title), a from-scratch parkour/platformer in `games/highline/`
**Status:** spec drafted; 18 implementation tickets open in [`issues/`](issues/)

---

## 1. Executive summary & recommendation

*Highline* does not exist yet. This document defines **only its core loop and mechanics**: how play space is structured (0.1), which interactive archetypes exist and what their rules are (0.2), the verb kernel and its numeric envelope (0.3), and what makes the loop fun rather than merely functional (0.4). Camera, feel, animation, audio, art, enemy AI, health/resources, hints, HUD, input devices and the physics solver are explicitly out of scope and deferred to their own domain studies.

**Recommendation.** Build a deterministic, headless-verifiable core loop with this shape:

- **Kernel:** three traversal verbs (run, variable-height jump, horizontal dash with one air charge) plus one commitment verb (light a beacon). No health, no lives, no ammo, no speed boosts.
- **Loop:** read gap → run → jump → (dash) → land (2–6 s) → chain of 6–10 platforms → light a beacon that banks progress (20–60 s) → light every beacon to unlock the goal (3–6 min per level) → results: time, takes, marks.
- **Space:** four hand-authored levels stored as pure data with an explicit route order, so every authored gap can be checked against the movement envelope by a validator.
- **Failure:** falling below the kill plane respawns the player at the last *safe spot* (or the last beacon) after a 0.45 s hold. Falling costs time and one `take`, never progress.
- **Pressure:** exactly one pressure mechanic exists in the whole game — a rubber-banded rising tide in Level 3. No survival timers anywhere else.
- **Proof:** a fixed 120 Hz simulation with no rendering dependencies, unit tests on the envelope, a level validator that measures reach with the real controller, and a headless route bot that must finish every level.

Key numbers (derived in §6.5, measured in Appendix B): run 5.6 m/s, held-jump apex 1.92 m, held-jump flat reach 4.83 m, air dash 2.43 m, jump + air dash 7.28 m, coyote 0.12 s, jump buffer 0.15 s, dash cooldown 0.65 s.

---

## 2. Scope

**In scope**

| Sub-topic | What this spec decides |
|---|---|
| 0.1 Spatial / structural layout | Level count and topology, authoring format, beacon cadence, rest beats, optional detours, difficulty tiers (§6.2, §6.3) |
| 0.2 Element / archetype variety | The archetype catalog, each archetype's state machine, timings and reset rule (§6.4) |
| 0.3 Core verbs & mechanical kernel | Verbs, costs, cooldowns, chaining, forgiveness windows, platform carry, state-reset rules (§6.5, §6.6) |
| 0.4 What makes it fun | Signature moments, friction guards, anti-patterns avoided, mastery layer (§5, §6.10) |
| Genre lens | Route structure, platform archetypes, movement envelope, landing clarity, anti-patterns (§4, §6) |

**Out of scope (non-goals for this phase)**

- Camera rig, framing, look sensitivity, camera-relative input *device* handling (the sim takes an abstract `ControlFrame` that already contains a view yaw).
- Game feel / juice (hit-stop, screen shake, trails), animation and character rig, audio, music.
- Art direction, materials, lighting, rendering, environment dressing, theme. The title *Highline* is a placeholder.
- Enemy AI and hazards beyond the tide (domain 07). No stealth, no suspicion, no pursuit.
- Health, lives, resources, risk/reward economy (domain 08). Marks are mastery collectibles only.
- Hints, tutorial text, onboarding (domain 10); HUD, menus, results *screen* (domain 11); input devices and bindings (domain 12).
- Physics engine choice and solver architecture (domain 13). §6.8 specifies a provisional analytic collision baseline behind a narrow interface so the controller does not depend on it.
- Level editor/tooling beyond the validator and bot (domain 14); performance budgets (15); meta-progression, saves, unlocks (16); pacing polish (17); telemetry (19).

---

## 3. Method & evidence

### 3.1 Reference sources read

All three reference games were read from source. Nothing in `reference-games/` was modified.

| Game | Files read | What was taken |
|---|---|---|
| 1 — Deciduous | `src/game/physics/character.ts` (`TUNE`, `step`, `ride`, `stairs`), `src/game/game.ts` (flow, respawn, hurt/die, triggers, hints, substeps), `src/game/stages/stage1.ts` + `stage2/3/4.ts` headers (thread, knobs, her plans, goo, killY), `src/game/stages/builder.ts` (`Knob`, `Ligature`, `Breakable`, `Stage.nearest/point`), `src/game/stages/machines.ts` (`belt`), `src/game/actors/nineteen.ts` (`HerMode`, attention, strike, climb) | Envelope, dash-jump chaining, platform lift inheritance, checkpoint rollback rule, optional objectives, rubber-band pursuer |
| 3 — Nobody Told the Bees | `src/game/actors/player.ts` (all constants, `step`), `src/game/Game.ts` (fixed step, knock/door/suit/fall rules, `caught`, landing mark, hints), `src/game/core/physics.ts` (`Carrier` carry), `src/game/world/entities.ts` (`Hive`, `Door`, `Crumble`, `Hung`, `Bridge`, `Mover`, `smoker`), `src/game/world/builder.ts` (`tread`, updrafts), `src/game/reels/types.ts`, `src/game/reels/stubble.ts` (Reel One layout), `reels/comb.ts` (tide), `reels/stairs.ts` / `telling.ts` (archetype usage), `src/game/core/input.ts` | Envelope, horizontal dash that arrests falling, updraft rule, crumble timings, rider carry, objective → checkpoint coupling, tide formula, reel contract |
| 6 — NEEDLEDARK | `src/game/sim/controller.ts` (`PHYS`, `update`), `src/game/sim/layout.ts` (all platforms, `ROUTE`, pickups), `src/game/sim/world.ts` (`Mover`, planks, spline segments, world build), `src/game/sim/collision.ts` (`footprint`, `topAt`, `ground`, `ceiling`, `raycast`), `src/game/enemy/seamstress.ts` (suspicion, strike), `src/game/Game.ts` (fixed step, wick, lamps, planks, fall/safe-spot, bell) | Data-driven layout with route order, edge grace, step/ledge tolerances, safe-spot respawn, crumble-with-coyote, single pressure meter, stage gating by checkpoints |

### 3.2 Analysis scripts (this study)

| Script | Purpose | Output |
|---|---|---|
| `.scratch/parkour-core-loop/analysis/envelope.mjs` | Re-implements only the vertical/horizontal integration of each reference controller (constants transcribed from source) and of the proposed target, at dt = 1/240 s, to measure apex, air time, held/tap reach, dash distance and jump + dash reach | Appendix B.1 |
| `.scratch/parkour-core-loop/analysis/gaps.mjs` | Reads `reference-games/6/src/game/sim/layout.ts` from disk, samples platform footprints, and prints edge-to-edge gap and rise for every consecutive pair in `ROUTE`; transcribes Reel One's pillar chains from `stubble.ts` and does the same | Appendix B.2 |
| `.scratch/parkour-core-loop/analysis/crosscheck.mjs` | Step-6 audit: spec ↔ tickets (numbering, names, statuses, phases, dependencies, affected paths), spec ↔ script constants and derived values, gap-tier table, blueprint arithmetic, level-ticket tables, Appendix B verbatim | console summary; exit code 0 when clean |

`crosscheck.mjs` exits 0 only when all of the following hold: the roadmap and the 18 ticket files map 1:1 (names, statuses, phases, dependencies); every path in §6.8 belongs to at least one ticket and every ticket path appears in §6.8; the §6.5 constants equal the model in `envelope.mjs`; the derived values and the gap-tier table equal the script's measured output; the blueprint arithmetic of §6.2 and §6.3 adds up (segments → totals → game totals, archetype budgets, beacon spacing, ≤ 2 D edges per segment); tickets 15–18 repeat the §6.3 tables and totals exactly; and Appendix B is the scripts' verbatim output. Run it from the repository root: `node .scratch/parkour-core-loop/analysis/crosscheck.mjs`. Last run: 0 discrepancies.

### 3.3 Target baseline

There is no target game yet:

```
$ git ls-files | grep -c '^games/'      →  0
$ ls                                      →  .agents  .git  .gitignore  .scratch  AGENTS.md  reference-games
```

No `games/` directory, no tracked files under `games/`, no tests to run. The baseline is therefore **greenfield**: the numbers in §6 are the baseline, and ticket 04's unit tests are what will make them measured facts rather than proposals. The only existing artefact is this study.

---

## 4. Comparative study

### 4.1 Core envelope comparison

"Measured" rows come from `analysis/envelope.mjs` (running start, flat ground, dt = 1/240 s). Constants are cited from source.

| Parameter | G1 Deciduous | G3 Bees | G6 NEEDLEDARK | **Target (Highline)** |
|---|---|---|---|---|
| Capsule radius / height (m) | 0.29 / 1.02 (`Character.r/h`) | 0.255 / 1.05 (`HALF 0.27`, `RAD 0.255`) | 0.28 / 1.02 (`PHYS`) | **0.28 / 1.10** |
| Simulation step | variable dt, 120 Hz substeps (`n = ceil(dt·120)`) | fixed 1/60 s, ≤ 6 steps per frame | fixed 1/120 s, accumulator cap 0.1 s | **fixed 1/120 s, cap 0.1 s** |
| Run speed (m/s) | 6.4 | 5.2 | 4.7 | **5.6** |
| Ground accel / decel (m/s²) | 62 / 50 | 52 / 52 | 40 / 40 | **48 / 48** |
| Air accel, with / without input (m/s²) | 29 / 10.2 | 25 / 25 | 22 / 4 | **26 / 8** |
| Jump velocity (m/s) | 11.4 | 8.55 | 7.8 | **8.6** |
| Gravity up / cut / down (m/s²) | 27 / ×0.42 one-shot / 41 | 18.5 / 46 / 28 | 22 / 52 / 29 | **19.5 / 46 / 30** |
| Apex band | \|vy\| < 1.7 and held → ×0.55 | rising vy < 1.5 → 10.5; falling vy > −1.5 and held → 15.75 | \|vy\| < 1.4 while jumping and held → ×0.62 | **\|vy\| < 1.5 and held → ×0.55** |
| Terminal fall speed (m/s) | 25 | 21 | 17 | **22** |
| Coyote time / jump buffer (s) | 0.13 / 0.15 | 0.12 / 0.14 | 0.12 / 0.15 | **0.12 / 0.15** |
| Dash speed × time = distance | 18 × 0.17 = 3.06 m | 13 × 0.19 = 2.47 m | 12 × 0.18 = 2.16 m | **13.5 × 0.18 = 2.43 m** |
| Dash cooldown from dash start (s) | 0.55 + 0.17 = 0.72 | 0.5 + 0.19 = 0.69 | 0.40 | **0.65** |
| Dash exit | ×0.46, `vy = min(vy, 5)` | ×0.5 horizontal | ×0.42 horizontal, `vy = min(vy, 2.5)·0.6` | **×0.5 horizontal** |
| Air dashes per airborne | 1 | 1; restored by landing **or updraft** | 1 | **1; restored by landing or updraft** |
| Dash direction | input dir; **vertical component from camera pitch** (clamp −0.2 … 0.62) | horizontal: input dir, else facing | horizontal + 0.07 lift; more if camera pitched up; first-person pitch-coupled | **horizontal: input dir, else facing** |
| Dash vertical behaviour | `v = dir × 18` (pitch decides lift) | `vy = 0` in air — arrests a fall | `vy = dy × 12` | **`vy = 0` in air** |
| Jump during dash | cancels dash, horizontal × 0.62 | cancels dash, keeps speed | cancels dash, keeps speed | **cancels dash, keeps speed** |
| Step-up / airborne ledge assist (m) | stairs ≤ 0.46 at 7 m/s | KCC autostep 0.34 (min width 0.12) | 0.30 grounded / 0.22 airborne when vy ≤ 1.5 | **0.30 / 0.22** |
| Snap-down (m) | 0.24 crest re-solve | 0.24 | 0.28 | **0.28** |
| Edge grace (m) | capsule contact (`n.y > 0.5`) | KCC capsule, max slope 54° | ground probe tolerance = radius × 0.6 = 0.168 | **0.18** |
| Rider carry on movers | translation + rotation (`Mover.carry`), plus belts | translation + rotation (`Carrier`, `q0⁻¹·q1`) | translation + rotation (`Mover.carry`) | **translation + yaw** |
| Jump inherits platform lift | `min(5, lift)` | none | none | **`min(4, lift)`** |
| **Measured** held-jump apex (m) | 2.42 | 2.00 | 1.39 | **1.92** |
| **Measured** held-jump flat reach (m) | 5.44 | 4.90 | 3.31 | **4.83** |
| **Measured** tap-jump reach, release at 0.05 s (m) | 2.67 | 2.53 | 1.94 | **2.68** |
| **Measured** jump + air dash at apex (m) | 9.45 | 7.37 | 5.65 | **7.28** |
| Landing clarity | none (shadow only) | downward ray, 14 m, shown while airborne | none | **`groundBelow` probe, 14 m, sim output** |
| Safe-spot memory | none (knob respawn) | none (hive respawn) | yes: static ground, inset 0.2 m, 0.15 s | **yes, same rule** |

Reading of the table:

- The three references sit on a spectrum. G6 is slow and tight (3.31 m held reach); G3 is the closest comparable to a parkour game (4.90 m, horizontal dash, updrafts); G1 is fast and long (5.44 m, 9.45 m with dash) but pays for it with a camera-coupled dash whose reach changes with where the player looks.
- All three keep run speed constant in normal play. The only speed modifiers anywhere are penalties (G1 `drag` 0.12 while sinking in goo, 0.6 while staggered). Authored gaps stay honest because nothing ever makes the player faster than the envelope says.
- All three give one air dash. G3 adds a second way to earn it back (updraft) without breaking the rule.
- Forgiveness is nearly identical across the corpus (coyote 0.12–0.13 s, buffer 0.14–0.15 s, ledge tolerance 0.17–0.34 m). This is a converged convention, not a design choice; the target adopts it unchanged.

### 4.2 Spatial structure (0.1)

| Aspect | G1 Deciduous | G3 Bees | G6 NEEDLEDARK | Lesson for target |
|---|---|---|---|---|
| Topology | Linear "thread" per stage: a `CatmullRomCurve3` through hand-placed waypoints; stage 3 spirals up around a mast | Four "reels", each a compact diorama: a hub platform, two pillar chains over a pit, a landmark (pear tree), a door | One continuous spiral around a central bell tower (radius 4 m), 43 route platforms, 29 m of climb | Mix: linear teaching level, then a spiral, then a vertical finale |
| Landmark | The thread itself; the jaw in stage 4 | Pear tree / stairs / comb shaft | The tower, visible from everywhere | A central landmark makes a spiral readable without UI |
| Authoring | Code: `b.box`, `b.use`, `s.knob`, `s.thread(P)` | Code: `C(x, y, z, r, seed)` pillar calls | Pure data: `PLATFORMS` array + `ROUTE` order + polar helper `at(id, style, stage, r, deg, y, w, d, h)` | **Data + route order**; it is what makes validation possible |
| Length | 4 stages; stage 1 ≈ 100 m of thread, 3 knobs | 4 reels; Reel One has 11 reachable pillars plus a tree and a bridge, 3 hives, 1 door | 43 platforms, 3 lamps, 1 bell | 30–40 platforms per level is enough for a 3–6 min level |
| Checkpoint cadence | Stage 1 has 3 knobs (start, one mid-level, exit) at ~58 m and ~44 m spacing; later stages have 4 | Every objective (3 per reel) | Lamps at route indices 8, 24, 35 → segments of 8, 16, 11, 7 platforms | Every 8–10 platforms; G6's 16-platform segment is the longest and relies on safe-spot respawn to stay fair |
| Rest / breather beats | "Mostly forward, low steps, one of everything" (stage 1 docstring) | Hives are literal rest beats: stand in the ring for 3 knocks | Lamps restore everything and bank progress | A wide static platform at least every 6 edges; beacons are rest platforms |
| Optional detours | Vials (heal), ligatures (weaken the pursuer) | none | 9 buttons, 6 tears, 5 urns, several off-route platforms (`sidebooks`, `roofx`) | Optional marks on riskier lines; nothing mandatory off the main line |
| Pressure | "Her": attention meter, four modes (`over`, `stalk`, `climb`, `crown`); `climb` is a rubber-band riser (×3.4 when > 17 m behind, ×0.75 when < 5 m) | The Suit hunts once a reel's hives are told (after the third in Reel One, after the first in Reel Two); a rising bee tide in Reel Three (0.34–1.9 m/s by distance) | Seamstress suspicion 0–1 plus a wick that burns out in 150 s | One rubber-banded pressure mechanic, in one level only |
| Measured gap usage | not measured (irregular scanned props) | Reel One chains: gaps 0.73–3.61 m, rises ≤ +0.95 m; the two hardest (3.46, 3.61 m) are ~80 % of G3's reach at that rise | Route: median gap 0.93 m, p90 1.58 m, max 3.76 m; rises up to +1.30 m against a 1.39 m apex; two gaps exceed plain held reach (3.55, 3.76 m vs 3.31 m) and are the route's dash gaps | Most gaps should be far inside the envelope; a small number sit at or beyond it and are the level's "events" |

### 4.3 Archetype catalog (0.2)

| Archetype | G1 | G3 | G6 | Rule as found | Target decision |
|---|---|---|---|---|---|
| Static platform | boxes, scanned casts | turf pillars (mesh colliders) | 21 styles, flat or pitched tops | — | **Adopt** (flat tops only) |
| Rest / checkpoint | `Knob`: within 2.3 m → active → respawn point | `Hive`: 3 knocks, 0.72 s apart, standing in a 2.05 m ring; leaving for 1.1 s resets; told hive becomes the respawn point | `Lamp`: within 1.55 m → lit, checkpoint moves, resources refill | Touch or dwell → bank | **Adopt as beacon** (touch, grounded) |
| Goal gate | exit `Knob` (`exit: true`) | `Door` unlocks when `told >= 3` within 2.6 m | bell is "dumb until all three lamps burn" | Goal opens only after the level's objectives | **Adopt** (goal locked until all beacons lit) |
| Crumbling / brittle | — | `Crumble`: cracks on first tread, breaks after 0.62–0.85 s, mends 3.4 s + 1.05 s later | planks: break after 0.55 s of standing, stand timer decays at 0.6/s, respawn after 4.5 s when clear; **grants coyote on collapse** | Stand → break → timed respawn | **Adopt**, with coyote-on-collapse |
| Kinematic mover | `Mover` + `update` callbacks, belts | `Mover` on authored path; `Bridge` and `Hung` are dynamic bodies that take the rider's weight | `spin`, `piston`, `swing` (pendulum on ropes) | Riders are carried; G3's dynamic platforms are hard to land on | **Adopt kinematic only** (slide / spin / piston); skip dynamic and pendulum |
| Ribbon / narrow path | curved rails | — | `root`, `gutter`, `beam` splines built as short sloped box segments | Thin, curved, sloped footing | **Adopt** as spline → box segments |
| Updraft vent | — | `smoker`: column r 1.15, v 7.2–7.6, tapers over the top 1.6 m; restores air dash; sets `lifted` 0.35 s | — | Lift + air-dash refund | **Adopt** |
| Dash-breakable seal | plaster: dash within box grown by 0.75 / 0.6 / 0.75 → shatters, unseals a ligature | — | urns: dash within 0.85 m → breaks, refunds wick | Dash is also a key | **Adopt**, optional paths only |
| Collectible | vials (heal) | — | buttons (lore), tears and urns (wick) | Persist across deaths | **Adopt as marks** (mastery only) |
| Rising kill surface | `climb` pursuer (not a surface) | bee tide: speed `lerp(0.34, 1.9, smooth(6, 15, gap))`, catch when `tide + 0.1 > y`, 5.5 s hold after each objective, reset to `min(tide, spawnY − 10)` on respawn | — | Rubber-banded pressure | **Adopt as tide**, Level 3 only |
| Kill plane | `killY` per stage (−4 … −19) | `killY` per reel (−7 … −30) | mere surface inside r 16.6, or y < −5 | Fall → respawn | **Adopt** (`killY` per level) |
| Sticky / slowing surface | goo: `drag` 0.12, sinks, dies after 0.5 s | — | — | Movement penalty | **Skip** (penalty mechanics are out of scope) |
| Belt | sloped tread carrying the player the wrong way (−2.3 m/s) | — | — | Movement modifier | **Skip** |
| Enemy / watcher | `Nineteen` | `Suit` (catches within 0.95 m horizontally) | `Seamstress` | — | **Skip** (domain 07) |

### 4.4 Kernel and state rules (0.3)

| Aspect | G1 | G3 | G6 | Target |
|---|---|---|---|---|
| Verbs | move, jump, dash, cut thread (walk into pin), break plaster (dash) | move, jump, dash, knock (stand in ring) | move, jump, dash, light lamp, break urn (dash) | move, jump, dash, light beacon, break seal (dash) |
| Costs | dash cooldown 0.72 s; 1 air dash; 3 health layers; 1.5 s invulnerability after a hit | dash cooldown 0.69 s; 1 air dash; no health | dash cooldown 0.40 s; 1 air dash; 3 stitches; 1.8 s invulnerability; wick timer | dash cooldown 0.65 s; 1 air dash; no health; no timers |
| Chaining | jump cancels dash (×0.62 speed); dash direction follows camera pitch | jump cancels dash and keeps 13 m/s, which then decays toward run speed at air accel | jump cancels dash and keeps 12 m/s, decaying at air accel | jump cancels dash and keeps 13.5 m/s, decaying at air accel |
| Forgiveness | coyote 0.13, buffer 0.15, stairs 0.46, crest hug | coyote 0.12, buffer 0.14, autostep 0.34, snap 0.24, wall contact halves speed when blocked | coyote 0.12, buffer 0.15, step 0.30, ledge assist 0.22, snap 0.28, thin-platform pass-through while rising, coyote on plank collapse | same family; wall contact only removes the into-wall component |
| Moving entities | carry + belt + lift into jump | carry by `Carrier`; dynamic bodies receive the rider's weight as an impulse | carry; movers do not add lift to jumps | carry (translation + yaw) + lift into jump |
| Reset on failure | respawn at current knob; ligatures cut since the knob are re-tied; health refills; 1.9 s death beat | gate closes, teleport to spawn (the last told hive), `takes + 1`; all hives keep their state | fall: −1 stitch, respawn at last safe spot if it still exists, else at the lamp; death: respawn at lamp with full stitches and wick | fall: respawn at safe spot or beacon, `takes + 1`; beacons, marks, broken seals persist; crumbles restore; movers keep running |
| Progress signal | `u` along the thread (0–1), HUD at 12 Hz; hints fire in `u` windows | hive counter, door hint, contextual hint ladder keyed to what the player has done | stage = lamps lit + 1; banner per stage | `progress` (0–1 along the route) + beacon count as sim outputs |

### 4.5 What makes it fun, and what hurts (0.4)

| Game | Signature moments | Friction / anti-patterns | Copy | Avoid |
|---|---|---|---|---|
| G1 | Dashing through plaster to open a route; cutting a thread while "she" watches; the pursuer rising from below in stage 3 | Dash reach depends on camera pitch (9.45 m with a level camera, more looking up) — the same gap is a different gap depending on where you look. Variable-dt controller. Progress since the last knob is rolled back on death | Optional objectives that weaken pressure; "one of everything" in the first stage; progress along a thread; rubber-band pursuer | Camera-coupled dash; variable timestep; rollback of optional progress |
| G3 | Riding the smoker updraft to the tree deck; the third hive while the Suit hunts; the tide chase up the comb shaft | Dynamic rope-hung and bridge platforms are hard to land on and can be pushed around; `killY` and the tide are invisible rules until they fire | Horizontal dash that arrests a fall; updraft refunds the air dash; objective doubles as checkpoint; tide rubber band with a hold after each objective; landing marker; `takes` + `seconds` as mastery readout | Physics platforms as landing targets; two pressure sources in one reel (Suit *and* tide) |
| G6 | Reaching lamplight with the Seamstress in hunt; breaking a plank under her strike; the bell at the top | Two stacked survival systems (suspicion *and* wick) add noise; the longest segment (16 platforms between lamps) leans entirely on safe-spot respawn; rises reach 94 % of the jump apex (1.30 m of 1.39 m) | Pure-data layout with route order; safe-spot respawn; coyote on collapse; edge grace; goal gated by all checkpoints | Stacked timers; rises at the edge of the apex; long checkpoint gaps |

---

## 5. Target baseline & gap analysis

Because the target is greenfield, the "gap analysis" is a set of design principles the new game must satisfy, each traced to evidence above. Tickets reference these by number.

| # | Principle | Evidence | Consequence in the target |
|---|---|---|---|
| P1 | **A fixed, legible envelope.** Run speed never changes; nothing makes the player faster than the constants say. | §4.1: all three references; only penalties exist | No boost pads, no flow-speed meter, no momentum multiplier |
| P2 | **Every verb has at least two uses.** | G3 dash: gap closer + fall arrest; G1/G6 dash: gap closer + key | Dash: cross D-tier gaps, arrest a fall, break seals. Jump: height and distance (tap vs hold) |
| P3 | **Every authored gap is provably inside the envelope.** | G6 route has two gaps beyond held reach and rises at 94 % of apex; G3's hardest gaps are at ~80 % | Tiered gaps (§6.5) + validator that measures reach with the real controller (ticket 13) |
| P4 | **Fail fast, retry faster.** | G6 safe spot; G3 0.38 s gate re-open; G1 1.9 s death beat | Safe-spot respawn, 0.45 s hold, no lives, clock keeps running |
| P5 | **One pressure mechanic at a time.** | G6 suspicion + wick = noise; G3 Suit + tide in one reel | Tide exists only in Level 3; no timers elsewhere |
| P6 | **Rules are visible in the world.** | G3 crumble crack/break/mend states; G6 plank crack sound | Every archetype has an explicit state machine with observable states (§6.4) |
| P7 | **Reset rules are explicit and minimal.** | G1 rolls back optional progress; G3/G6 keep objectives | Persistence matrix in §6.6; nothing earned is ever lost |
| P8 | **Deterministic and headless-verifiable.** | G6's `sim/` is pure TypeScript; G1 and G3 mix rendering into the controller | `src/game/sim/` imports no Three.js or DOM; fixed step; tests run in Node |
| P9 | **A commitment beat exists.** | All three have a dwell/touch verb that banks progress | Beacons: touch while grounded, bank checkpoint, unlock the goal when all are lit |
| P10 | **Mastery is measured, not gated.** | G3 `takes` + `seconds`; G1 `clockSec`; G6 `deaths` | Results = time, takes, marks; no medals or unlocks in this phase |

---

## 6. Target design

### 6.1 Game concept (mechanics only)

*Highline* is a third-person 3D parkour/platformer played across four short levels. The player runs, jumps and dashes along an authored route of platforms, lighting beacons and finally reaching the goal. There is no combat, no health and no fail state.

**Loop**

| Layer | Duration | What happens |
|---|---|---|
| Micro | 2–6 s | Read the next gap → run → jump (tap or hold) → optionally dash → land. Crumbles punish stopping; movers reward timing; updrafts turn a climb into a launch. |
| Meso | 20–60 s | A *segment*: 6–10 platforms between beacons, mixing gap tiers with at least one rest platform. Ends by lighting a beacon, which banks the checkpoint. |
| Macro | 3–6 min | A *level*: light every beacon to unlock the goal, then touch the goal. Results: time, takes, marks collected. |
| Meta | 15–25 min | Four levels in order, each adding archetypes and raising the share of C/D-tier gaps. |

**Win:** touch the goal after all beacons are lit. **Lose:** nothing — a fall costs time and one `take`.

### 6.2 Spatial structure (0.1)

- **Four levels**, each a hand-authored route of named platforms in pure data with an explicit `route` order (G6's pattern). Coordinates are world-space metres; `y` is always the **top surface** of a platform.
- **Topologies:** L1 linear S-curve; L2 two parallel lines with three crossovers; L3 spiral around a central column; L4 vertical shaft followed by a ridge run.
- **Beacons** are 8–10 edges apart, and the goal is 7–10 edges after the last beacon (validator cap: 12 edges). The start platform is the initial checkpoint; the goal is the last route platform.
- **Rest platforms** (static, smallest top dimension ≥ 2.4 m; beacons and the goal count) appear at least every 6 route edges.
- **Marks** (optional collectibles) sit off the main line or above it; they never gate progress.
- **Authoring helpers** (`polar(r, deg, y)` in the style of G6's `at()`) are allowed inside level files, but the exported value is plain data.

| Level | id | Topology | Platforms | Edges | Beacons | Marks | Climb | Pressure |
|---|---|---|---|---|---|---|---|---|
| L1 | `first-line` | linear S-curve | 30 | 29 | 2 | 3 | +8 m | none |
| L2 | `crosswind` | two parallel lines, 3 crossovers | 34 | 33 | 3 | 4 | +12 m | none |
| L3 | `the-riser` | spiral, radius 9–13 m around a 5 m column | 36 | 35 | 3 | 4 | +26 m | tide |
| L4 | `summit` | shaft (radius 7 m) then ridge | 40 | 39 | 4 | 5 | +30 m | none |
| | | **Total** | **140** | **136** | **12** | **16** | | |

### 6.3 Beat / encounter blueprint

Route indices are 0-based platform positions in `route`; edge *k* runs from platform *k−1* to platform *k*. Asterisks mark beacons (`*`) and the goal (`†`).

**L1 `first-line`** — 30 platforms, 29 edges, +8.0 m. Teaches every archetype once, in isolation.

| Seg | Edges (route idx) | Featured archetypes | Tiers A/B/C/D | Rise | Rest idx | Beat intent |
|---|---|---|---|---|---|---|
| 1 | 9 (0–9) | static only | 7 / 2 / 0 / 0 | +2.0 | 0, 5, 9* | Tap vs hold jump; first mark on an A-tier side ledge |
| 2 | 10 (9–19) | crumble ×2 (idx 11, 12), slide mover ×1 (idx 16), first D gap at edge 14 | 4 / 4 / 1 / 1 | +2.0 | 9*, 14, 19* | "Dash exists"; "keep moving" on crumbles; land the first dash gap on a rest platform |
| 3 | 10 (19–29) | updraft ×1 (h 4.0, before idx 24), ribbon ×1 (idx 26), D gap at edge 27 | 4 / 3 / 2 / 1 | +4.0 | 19*, 24, 29† | Vertical payoff; one mark behind a seal |
| | **29** | | **15 / 9 / 3 / 2** | **+8.0** | | |

**L2 `crosswind`** — 34 platforms, 33 edges, +12.0 m. Timing and commitment.

| Seg | Edges (route idx) | Featured archetypes | Tiers A/B/C/D | Rise | Rest idx | Beat intent |
|---|---|---|---|---|---|---|
| 1 | 8 (0–8) | slide ×2, spin ×1 | 4 / 4 / 0 / 0 | +2.5 | 0, 4, 8* | Riding movers: carry, timing |
| 2 | 9 (8–17) | crumble chain ×3, piston ×1 | 3 / 4 / 2 / 0 | +3.0 | 8*, 12, 17* | A chain you cannot stop on |
| 3 | 9 (17–26) | ribbons ×2, seal-gated mark, D gap | 4 / 3 / 1 / 1 | +3.0 | 17*, 21, 26* | Narrow footing, then a dash |
| 4 | 7 (26–33) | crumble ×1, mover ×1 | 2 / 3 / 1 / 1 | +3.5 | 26*, 30, 33† | Exam |
| | **33** | | **13 / 14 / 4 / 2** | **+12.0** | | |

**L3 `the-riser`** — 36 platforms, 35 edges, +26.0 m. The only level with pressure.

| Seg | Edges (route idx) | Featured archetypes | Tiers A/B/C/D | Rise | Rest idx | Beat intent |
|---|---|---|---|---|---|---|
| 1 | 9 (0–9) | static spiral; tide arms at `triggerY` | 5 / 4 / 0 / 0 | +6.0 | 0, 4, 9* | Establish the climb; the tide starts behind you |
| 2 | 9 (9–18) | updraft ×2 | 3 / 4 / 2 / 0 | +7.0 | 9*, 13, 18* | Vertical sprints; the tide is close |
| 3 | 9 (18–27) | mover ×2, crumble ×2, updraft ×1 | 3 / 3 / 2 / 1 | +7.0 | 18*, 23, 27* | Mixed traversal under pressure |
| 4 | 8 (27–35) | ribbon ×1, D gap | 2 / 3 / 2 / 1 | +6.0 | 27*, 31, 35† | Escape to the top |
| | **35** | | **13 / 14 / 6 / 2** | **+26.0** | | |

**L4 `summit`** — 40 platforms, 39 edges, +30.0 m. Everything, at the edge of the envelope.

| Seg | Edges (route idx) | Featured archetypes | Tiers A/B/C/D | Rise | Rest idx | Beat intent |
|---|---|---|---|---|---|---|
| 1 | 8 (0–8) | static precision | 3 / 4 / 1 / 0 | +5.0 | 0, 4, 8* | Warm-up at altitude |
| 2 | 8 (8–16) | mover ×2, crumble ×2 | 2 / 3 / 2 / 1 | +6.0 | 8*, 12, 16* | Timing with no easy landing |
| 3 | 8 (16–24) | updraft ×2, ribbon ×2 | 2 / 3 / 2 / 1 | +8.0 | 16*, 20, 24* | Vertical launches into narrow footing |
| 4 | 8 (24–32) | crumble ×3, mover ×2, seal-gated marks ×2 | 2 / 2 / 3 / 1 | +6.0 | 24*, 28, 32* | The densest stretch; two marks for the brave |
| 5 | 7 (32–39) | ridge finale: ribbon ×1, two D gaps | 1 / 2 / 2 / 2 | +5.0 | 32*, 36, 39† | Two dash gaps and the summit |
| | **39** | | **10 / 14 / 10 / 5** | **+30.0** | | |

**Archetype budget** (route platforms unless noted)

| Level | static | beacon | goal | crumble | mover | ribbon | updraft | seal | marks |
|---|---|---|---|---|---|---|---|---|---|
| L1 | 23 | 2 | 1 | 2 | 1 | 1 | 1 | 1 | 3 |
| L2 | 19 | 3 | 1 | 4 | 5 | 2 | 0 | 1 | 4 |
| L3 | 27 | 3 | 1 | 2 | 2 | 1 | 3 | 0 | 4 |
| L4 | 23 | 4 | 1 | 5 | 4 | 3 | 2 | 2 | 5 |
| **Total** | **92** | **12** | **4** | **13** | **12** | **7** | **6** | **4** | **16** |

**Tier totals across the game:** A 51, B 51, C 23, D 11 (136 edges).

Blueprint rules the validator enforces (ticket 13):

1. Tier counts per level match this blueprint exactly; totals must add up to `platforms − 1`.
2. No route edge has rise > 1.6 m, except updraft edges (below).
3. At most 2 C/D edges between consecutive rest platforms; at most 6 edges between rest platforms; at most 12 edges between beacons.
4. D edges: at most 2 per beacon segment.
5. **Updraft edge:** an updraft whose base is within 1.5 m (horizontal) of the source platform's centre and whose top is within 2.5 m of the target's top is treated as the connector. The horizontal gap from the column edge to the target's edge must be ≤ 2.0 m and `target.y − (base.y + h)` must be within [−2.5, +0.5].

### 6.4 Archetype catalog (0.2)

Every archetype is a state machine with observable states. "Reset" is what happens on a fall respawn (§6.6).

| Archetype | Parameters | States | Rules | Reset |
|---|---|---|---|---|
| **static** | box `w × d` or cylinder `r`, thickness `h`, yaw | — | Walkable top; blocks from the sides and below | — |
| **rest** | a static whose smallest top dimension ≥ 2.4 m | — | Authoring rule only; no mechanics | — |
| **beacon** | static platform + trigger radius 1.6 m, vertical tolerance 1.2 m | unlit → lit | Lit when the player is **grounded** within the trigger. On lighting: checkpoint moves to the platform centre facing the next route platform; `beacon` event; tide hold (L3) | stays lit |
| **goal** | static platform + same trigger | locked → open | Opens when every beacon is lit. Touching it while open (grounded, within trigger) completes the level. Touching it while locked emits `goalLocked` (at most once per 2 s) | stays open |
| **crumble** | `delay` (default 0.6 s, authoring range 0.4–1.0) | whole → cracking → broken → whole | First grounded contact starts `cracking`. After `delay` the collider is disabled (`crumbleBreak`). If the player was standing on it, coyote is set to the full 0.12 s. After 4.0 s it may return, but only once the player is clear: footprint distance > 0.35 m or vertical distance > 1.3 m (`crumbleMend`) | all return to whole |
| **mover** | `slide` (A→B, period, optional pause at ends, eased), `spin` (rad/s about its centre), `piston` (amplitude, period) | continuous | Kinematic. A grounded rider is carried by the platform's translation and yaw delta before their own movement. A jump taken while the platform is rising inherits `min(4.0, platform vy)`. Piston peak speed is capped at 3 m/s | keeps running |
| **ribbon** | centre-line points, width | — | Built as box segments ≤ 0.45 m long with linear slope along the segment. The only sloped surface in the game | — |
| **updraft** | `r` (default 1.2), `h`, `v` (default 7.0) | — | Inside the column (from 0.4 m below the base to `h` above it): `vy` approaches `v · clamp((h − height) / 1.6, 0.05, 1)` at rate 7.5 /s; the air dash is restored; `lifted = 0.35 s` (gravity treats the jump as held). Coyote is **not** granted | — |
| **seal** | box collider | intact → broken | Breaks when the player is dashing and their centre is inside the box grown by 0.75 m horizontally and 0.6 m vertically. Seals gate optional content only | stays broken |
| **mark** | position, pickup radius 0.9 m | present → taken | Taken on proximity (3D distance from the player's centre). Counts toward results | stays taken |
| **tide** (L3 only) | `start`, `triggerY`, `top` | waiting → rising → capped | §6.6 | see §6.6 |
| **kill plane** | `killY` per level | — | `player.y < killY` → fall | — |

### 6.5 Movement envelope (0.3)

**Constants** (`src/game/sim/constants.ts`)

| Constant | Value | Constant | Value |
|---|---|---|---|
| `TICK` | 1/120 s | `RUN` | 5.6 m/s |
| `RADIUS` | 0.28 m | `ACCEL_GROUND` | 48 m/s² |
| `HEIGHT` | 1.10 m | `ACCEL_AIR` | 26 m/s² |
| `JUMP_V` | 8.6 m/s | `ACCEL_AIR_IDLE` | 8 m/s² |
| `GRAV_UP` | 19.5 m/s² | `COYOTE` | 0.12 s |
| `GRAV_CUT` | 46 m/s² | `BUFFER` | 0.15 s |
| `GRAV_DOWN` | 30 m/s² | `DASH_V` | 13.5 m/s |
| `APEX_BAND` | 1.5 m/s | `DASH_TIME` | 0.18 s |
| `APEX_MUL` | 0.55 | `DASH_CD` | 0.65 s (from dash start) |
| `TERMINAL` | 22 m/s | `DASH_EXIT` | 0.5 |
| `STEP_UP` | 0.30 m | `AIR_DASHES` | 1 |
| `LEDGE_ASSIST` | 0.22 m | `SNAP_DOWN` | 0.28 m |
| `EDGE_GRACE` | 0.18 m | `CARRY_LIFT_MAX` | 4.0 m/s |
| `SAFE_INSET` | 0.20 m | `SAFE_TIME` | 0.15 s |
| `LAND_PROBE` | 14 m | `RESPAWN_HOLD` | 0.45 s |

**Archetype and rule constants** (same file)

| Constant | Value | Used by |
|---|---|---|
| `CRUMBLE_DELAY` | 0.6 s (default; per-platform `delay` 0.4–1.0) | crumble |
| `CRUMBLE_MEND` | 4.0 s | crumble |
| `CRUMBLE_CLEAR` / `CRUMBLE_CLEAR_DY` | 0.35 m / 1.3 m | crumble |
| `UPDRAFT_R` / `UPDRAFT_V` | 1.2 m / 7.0 m/s (defaults) | updraft |
| `UPDRAFT_TAPER` / `UPDRAFT_RATE` / `UPDRAFT_LIFTED` | 1.6 m / 7.5 s⁻¹ / 0.35 s | updraft |
| `BEACON_R` / `BEACON_DY` | 1.6 m / 1.2 m | beacon, goal |
| `GOAL_LOCKED_COOLDOWN` | 2 s | goal |
| `MARK_R` | 0.9 m | mark |
| `SEAL_GROW_XZ` / `SEAL_GROW_Y` | 0.75 m / 0.6 m | seal |
| `TIDE_V_MIN` / `TIDE_V_MAX` | 0.34 / 1.9 m/s | tide |
| `TIDE_NEAR` / `TIDE_FAR` | 6 m / 15 m | tide |
| `TIDE_CATCH` | 0.1 m | tide |
| `TIDE_HOLD_BEACON` / `TIDE_HOLD_RESPAWN` | 5.5 s / 3 s | tide |
| `TIDE_RESET_BELOW` | 10 m | tide |

**Derived values** (Appendix B.1; ticket 04 asserts them within ±3 %)

| Quantity | Value |
|---|---|
| Held-jump apex | 1.92 m |
| Time to apex / total air time | 0.50 s / 0.86 s |
| Held-jump flat reach | 4.83 m |
| Tap-jump (release at 0.05 s) apex / reach | 1.04 m / 2.68 m |
| Dash distance | 2.43 m |
| Jump + air dash at apex, flat | 7.28 m |
| Reach at rise +0.6 / +1.0 / +1.2 / +1.5 m (held, no dash) | 4.48 / 4.20 / 4.04 / 3.76 m |
| Reach at rise +0.6 / +1.0 / +1.2 / +1.5 m (jump + dash) | 6.93 / 6.67 / 6.51 / 6.20 m |
| Dash-jump (jump out of a ground dash), flat | 6.01 m |
| Expert chain (ground dash → dash-jump → air dash), flat | 9.54 m |

**Rules**

- *Wish direction.* `ControlFrame` carries a stick `(mx, my)` and a view `yaw`. World wish = `(cos yaw · mx − sin yaw · my, −sin yaw · mx − cos yaw · my)`, clamped to length 1. Forward is `(−sin yaw, −cos yaw)`.
- *Step order.* (1) ride a mover; (2) timers; (3) dash start; (4) jump; (5) velocity (dash or accelerate + gravity); (6) updrafts; (7) horizontal move in sub-steps of ≤ `RADIUS × 0.45` with wall resolution; (8) vertical move with ground / ceiling probes; (9) grounded state, landing event, safe spot; (10) landing probe.
- *Jump.* `vy = JUMP_V + min(CARRY_LIFT_MAX, max(0, platform vy))`. Allowed when `buffer > 0` and `coyote > 0`. Cancels a dash and keeps its horizontal speed.
- *Gravity.* Rising: `GRAV_UP` while held (or `lifted > 0`), `GRAV_CUT` after release. Falling: `GRAV_DOWN`. Within `|vy| < APEX_BAND` while held: gravity × `APEX_MUL`. Clamped at `−TERMINAL`.
- *Dash.* Starts when `dashPressed`, cooldown ≤ 0, not already dashing, and (grounded or coyote > 0 or air dash available). Direction is horizontal: wish direction if its length > 0.15, else the facing heading. **Camera pitch never affects it.** During a dash `v = dir × DASH_V` and `vy = 0` in air (`−1` on the ground, to stay snapped). An air dash consumes the air charge. On exit, horizontal speed × `DASH_EXIT`. `dashReady` (0–1) is exposed for later HUD.
- *Air dash refund.* Landing, or entering an updraft.
- *Ground detection.* Ground probe tolerance `EDGE_GRACE`: the player's centre may overhang an edge by up to 0.18 m. Step-up `STEP_UP` when grounded, `LEDGE_ASSIST` when airborne and `vy ≤ 1.5`; a platform top within that tolerance never blocks as a wall. Thin platforms (thickness < 0.6 m) do not snag a rising player from below. Snap-down `SNAP_DOWN` keeps contact over small drops unless jumping or dashing.
- *Walls.* Only the velocity component into the wall is removed. No additional slowdown.
- *Ceiling.* Head contact zeroes `vy` and emits `bonk`.
- *Landing.* `land { speed }` is emitted only when air time exceeded 0.1 s, with `speed = −vy` at contact.
- *Safe spot.* While grounded on a `static` collider with the centre at least `SAFE_INSET` inside its footprint for `SAFE_TIME`, the position is remembered.
- *Landing probe.* Every tick, cast down up to `LAND_PROBE` and expose `groundBelow = { y, id, dist }` or `null`. Rendering a marker from it is a later phase.

**Gap tiers.** `R_hold(r)` is held-jump reach at rise `r`; `R_dash(r)` is jump + air-dash reach at rise `r`; both are *measured with the real controller* by the validator (ticket 13) and must agree with the table above within 3 %. Edge-to-edge gap `g` is measured between footprint boundaries.

| Tier | Rule | r = 0 | r = +0.6 | r = +1.0 | r = +1.2 | r = +1.5 |
|---|---|---|---|---|---|---|
| A — easy | `g ≤ 0.50 · R_hold(r)` | ≤ 2.42 | ≤ 2.24 | ≤ 2.10 | ≤ 2.02 | ≤ 1.88 |
| B — standard | `g ≤ 0.75 · R_hold(r)` | ≤ 3.62 | ≤ 3.36 | ≤ 3.15 | ≤ 3.03 | ≤ 2.82 |
| C — commit | `g ≤ 0.88 · R_hold(r)` | ≤ 4.25 | ≤ 3.94 | ≤ 3.70 | ≤ 3.56 | ≤ 3.31 |
| C* — coyote band | `0.88 · R_hold(r) < g ≤ R_hold(r) + 2·EDGE_GRACE`; optional lines only | 4.25–5.19 | 3.94–4.84 | 3.70–4.56 | 3.56–4.40 | 3.31–4.12 |
| D — dash | `R_hold(r) + 2·EDGE_GRACE < g ≤ 0.85 · (R_dash(r) + 2·EDGE_GRACE)` | 5.19–6.49 | 4.84–6.20 | 4.56–5.98 | 4.40–5.84 | 4.12–5.58 |
| error | anything above D, or a route edge in C* | — | — | — | — | — |

Route edges must be A, B, C or D. D edges have rise ≤ 1.2 m. Coyote time adds 0.67 m of reach beyond `R_hold`, so C and D edges are never *frame-perfect*; coyote is a safety margin, not a requirement.

**Sequence breaks.** The expert chain reaches 9.54 m, so platforms up to ~9.5 m apart can be skipped by a skilled player. The validator prints a *skip report* listing non-consecutive platform pairs within chain reach. Skipping is allowed between beacons; beacons themselves cannot be skipped because every one must be lit.

### 6.6 Rules: objectives, checkpoints, failure, reset

- **Start.** The player spawns at `level.start` on the first route platform. The initial checkpoint is `level.start`.
- **Beacon.** Lit on grounded contact within the trigger (§6.4). Lighting moves the checkpoint to the beacon platform's centre, facing the next route platform. Beacons may be lit in any order; all must be lit.
- **Goal.** Locked until all beacons are lit; touching it while open completes the level.
- **Fall.** `player.y < killY` → `fall` event → `takes + 1` → respawn at the safe spot if it is still valid (a ground probe at the remembered position still hits a `static` collider), otherwise at the checkpoint.
- **Tide catch** (L3). `tide + 0.1 > player.y` → `tide` event → `takes + 1` → respawn at the **checkpoint** (never the safe spot).
- **Respawn.** Teleport, zero velocity, reset dash state, restore the air dash, clear buffer/coyote; the controller is frozen for `RESPAWN_HOLD` 0.45 s; the clock keeps running.
- **Tide** (L3 only). Starts at `start`; begins rising once `player.y > triggerY`; `gap = player.y − tide`; speed `lerp(0.34, 1.9, smoothstep(6, 15, gap))` m/s; never rises above `top`. It holds for 5.5 s after each beacon is lit and 3 s after a respawn. On respawn, `tide = min(tide, spawnY − 10)`.
- **Results.** `seconds` (level clock, runs from the first tick until the goal), `takes`, `marks` (count / total).
- **Level order.** `LEVELS = [first-line, crosswind, the-riser, summit]`.

**Persistence matrix**

| State | Fall respawn | Tide respawn | Level restart |
|---|---|---|---|
| Player position | safe spot, else checkpoint | checkpoint | start |
| Beacons lit | kept | kept | cleared |
| Marks taken | kept | kept | cleared |
| Seals broken | kept | kept | restored |
| Crumble platforms | all restored to whole | all restored to whole | restored |
| Movers | keep running (phase not reset) | keep running | reset to phase 0 |
| Tide | unchanged | `min(tide, spawnY − 10)`, 3 s hold | back to `start`, waiting |
| `takes` | +1 | +1 | reset to 0 |
| Clock | keeps running | keeps running | reset to 0 |

### 6.7 Level data contract

`src/game/levels/types.ts`:

```ts
export type Vec3 = [number, number, number];
export type PlatformKind = "static" | "beacon" | "goal" | "crumble" | "mover" | "ribbon" | "seal";
export type Shape =
  | { type: "box"; w: number; d: number }
  | { type: "cyl"; r: number }
  | { type: "ribbon"; points: Vec3[]; w: number };
export type Motion =
  | { kind: "slide"; to: Vec3; period: number; phase?: number; pause?: number }
  | { kind: "spin"; speed: number; phase?: number }
  | { kind: "piston"; amp: number; period: number; phase?: number };

export interface PlatformDef {
  id: string;
  kind: PlatformKind;
  at: Vec3;              // centre of the TOP surface
  h: number;             // thickness below the top surface
  shape: Shape;
  yaw?: number;          // radians, three.js rotation.y convention, default 0
  motion?: Motion;       // kind "mover" only
  delay?: number;        // kind "crumble" only, default 0.6
}
export interface UpdraftDef { id: string; at: Vec3; r: number; h: number; v: number; }
export interface MarkDef { id: string; at: Vec3; }
export interface TideDef { start: number; triggerY: number; top: number; }
export interface LevelDef {
  id: string;
  name: string;
  start: { at: Vec3; yaw: number };
  killY: number;
  platforms: PlatformDef[];
  route: string[];       // ordered ids of walkable platforms (not seals)
  updrafts: UpdraftDef[];
  marks: MarkDef[];
  tide?: TideDef;
}
```

Conventions: yaw uses the three.js `rotation.y` convention so later rendering needs no conversion (`lx = dx·cos(yaw) − dz·sin(yaw)`, `lz = dx·sin(yaw) + dz·cos(yaw)` to go world → local). `kind: "seal"` platforms are never in `route`. `motion` is only valid on `kind: "mover"`; `delay` only on `kind: "crumble"`.

### 6.8 Architecture

```
games/highline/
  package.json            vite, typescript, vitest, tsx, @types/node  (three/react/tailwind arrive with later phases)
  tsconfig.json
  vite.config.ts
  README.md
  src/game/sim/           pure TypeScript: no three, no DOM, no Math.random
    constants.ts          the tables in §6.5
    math.ts               clamp, lerp, smoothstep, angle helpers
    types.ts              ControlFrame, PlayerState, ControllerEvent, SimEvent, Ride, Updraft
    collision.ts          colliders + footprint / topAt / ground / ceiling / resolveWalls / raycastDown
    controller.ts         Controller (movement kernel)
    world.ts              buildWorld(LevelDef): colliders, movers, crumbles, updrafts, seals, beacons, marks, tide
    sim.ts                fixed-step orchestrator, rules, events, respawn, results
    reach.ts              measureReach(rise, mode) with the real controller
  src/game/levels/
    types.ts              LevelDef and friends (§6.7)
    structure.ts          validateStructure (structural rules)
    blueprint.ts          the §6.2 / §6.3 tables as data
    validate.ts           tier classification + blueprint rules
    index.ts              LEVELS
    first-line.ts  crosswind.ts  the-riser.ts  summit.ts
  tools/
    validate-levels.ts    CLI: tiers, blueprint rules, skip report
    route-bot.ts          headless route-following bot
  tests/
    purity.test.ts  level-schema.test.ts  collision.test.ts  envelope.test.ts  controller.test.ts
    sim-core.test.ts  movers.test.ts  crumble.test.ts  updrafts.test.ts  seals-and-marks.test.ts
    beacons-and-goal.test.ts  fall-respawn.test.ts  tide.test.ts  reach.test.ts  validator.test.ts
    route-bot.test.ts  levels.test.ts
    fixtures/scratch-level.ts
```

- **Determinism.** Fixed 1/120 s tick; `Sim.step(dt, input)` accumulates (cap 0.1 s) and runs whole ticks; tests call `Sim.tick(input)` directly. The sim exposes the previous and current player positions so a later renderer can interpolate.
- **Collision baseline (provisional).** Analytic colliders behind a narrow interface: `ground(x, z, hi, lo, tol)`, `ceiling(x, z, prevHead, newHead, tol)`, `resolveWalls(x, y, z, radius, height, tol)`, `raycastDown(x, y, z, max)`. Flat tops, except ribbon segments which carry a linear slope. The physics study (domain 13) may replace the implementation; the controller and its tests must not change.
- **Scripts.** `npm test`, `npm run validate:levels`, `npm run bot -- <level-id>`.

### 6.9 Verification plan

| What | How | Ticket |
|---|---|---|
| Envelope numbers | Unit tests on the controller in a flat test world: apex, air time, held/tap reach, dash distance, jump + dash reach, within ±3 % of §6.5 | 04 |
| Forgiveness and chaining | Unit tests: coyote window, buffer window, jump cut, apex band, dash cooldown, one air dash, dash arrests a fall, jump cancels dash, step-up, ledge assist, snap-down, edge grace | 04 |
| Archetype rules | Unit tests per archetype: carry (translation + yaw), lift into jump, crumble timings and coyote on collapse, updraft lift and air-dash refund, seal break only while dashing, mark pickup | 06–09 |
| Loop rules | Unit tests: beacon → checkpoint, goal gating, fall → safe spot / checkpoint, tide catch → checkpoint, persistence matrix, results | 10–12 |
| Level integrity | Validator: structural checks, measured tiers, blueprint rules, updraft edges, marks, skip report; non-zero exit on error | 13 |
| Completability | Route bot finishes each level headlessly with `takes ≤ 3` | 14–18 |

"This phase is done" means: all four levels validate, the bot finishes all four, and `npm test` is green. No human playtest is possible in this phase because there is no renderer; that is the first risk in §8.

### 6.10 What makes it fun (0.4)

**Signature moments**

- *The dash gap:* a D-tier gap you cannot cross with a jump, crossed with a held jump and an air dash at the apex — then a rest platform.
- *The arrest:* a fall saved by a dash, because dashing sets `vy = 0`.
- *The launch:* an updraft that lifts you five metres and hands the air dash back for the next gap.
- *The crumble sprint:* three brittle platforms in a row that punish stopping.
- *The escape* (L3): the tide behind you, an updraft ahead.
- *The skip:* a dash-jump chain that clears a platform the designer did not intend you to skip.

**Friction guards**

- Failure costs seconds, not progress: safe-spot respawn, 0.45 s hold, nothing earned is lost (P4, P7).
- No lives, no health, no stacked timers (P5).
- Every gap is inside a measured envelope, so "I didn't make it" is never the level's fault (P3).
- Rules are legible: crumbles crack before they break, movers carry, the goal says it is locked (P6).

**Mastery layer:** time, takes and marks. No medals in this phase (P10).

---

## 7. Roadmap

Eighteen tickets, four phases. Each ticket file is `issues/NN-<name>.md`.

| # | Ticket | Phase | Depends on | Deliverable |
|---|---|---|---|---|
| 01 | [scaffold](issues/01-scaffold.md) | P0 | — | `games/highline/` with Vite + TypeScript + Vitest, folder layout, scripts, README |
| 02 | [level-schema](issues/02-level-schema.md) | P0 | 01 | `LevelDef` types, level registry, structural validation |
| 03 | [collision-world](issues/03-collision-world.md) | P0 | 01 | Analytic colliders and queries behind the narrow interface |
| 04 | [controller](issues/04-controller.md) | P0 | 03 | Movement kernel + envelope tests |
| 05 | [sim-core](issues/05-sim-core.md) | P0 | 02, 04 | Fixed-step orchestrator, world build, events, landing probe, progress |
| 06 | [movers](issues/06-movers.md) | P1 | 05 | Slide / spin / piston movers with carry and jump lift |
| 07 | [crumble](issues/07-crumble.md) | P1 | 05 | Crumble state machine with coyote on collapse |
| 08 | [updrafts](issues/08-updrafts.md) | P1 | 05 | Updraft lift and air-dash refund |
| 09 | [seals-and-marks](issues/09-seals-and-marks.md) | P1 | 05 | Dash-breakable seals, mark pickups |
| 10 | [beacons-and-goal](issues/10-beacons-and-goal.md) | P1 | 05 | Beacon checkpoints, goal gating |
| 11 | [fall-respawn-results](issues/11-fall-respawn-results.md) | P1 | 05, 10 | Kill plane, safe spot, respawn, persistence, results, restart |
| 12 | [tide](issues/12-tide.md) | P1 | 11 | Tide pressure for Level 3 |
| 13 | [level-validator](issues/13-level-validator.md) | P2 | 02, 04 | Measured reach tables, tier classification, blueprint rules, skip report |
| 14 | [route-bot](issues/14-route-bot.md) | P2 | 06, 07, 08, 09, 10, 11, 12 | Headless route-following bot |
| 15 | [level-1-first-line](issues/15-level-1-first-line.md) | P3 | 13, 14 | Level 1 data, validated and bot-completed |
| 16 | [level-2-crosswind](issues/16-level-2-crosswind.md) | P3 | 15 | Level 2 data, validated and bot-completed |
| 17 | [level-3-the-riser](issues/17-level-3-the-riser.md) | P3 | 15 | Level 3 data with tide, validated and bot-completed |
| 18 | [level-4-summit](issues/18-level-4-summit.md) | P3 | 16, 17 | Level 4 data, validated and bot-completed; full-suite gate |

**Phase exit criteria**

- **P0 (01–05):** a headless sim moves a player around a test level with the measured envelope of §6.5.
- **P1 (06–12):** every archetype and loop rule in §6.4 and §6.6 passes its unit tests.
- **P2 (13–14):** the validator and the bot run on a scratch level.
- **P3 (15–18):** all four levels validate and the bot finishes each with `takes ≤ 3`; `npm test` green.

---

## 8. Risks & mitigations

| # | Risk | Mitigation |
|---|---|---|
| R1 | No renderer in this phase, so no human playtest of feel | Numbers are verified by tests, levels by validator and bot; a debug viewer and a feel pass are the first work of the camera/input phase |
| R2 | Sequence breaks via the 9.54 m expert chain | Beacons are mandatory; validator prints a skip report so the designer knows what can be skipped |
| R3 | Mover carry bugs (jitter, riders falling through fast pistons) | Carry applied before the rider's own motion; piston speed capped at 3 m/s (0.025 m per tick); tests at extreme parameters |
| R4 | Safe spot below the tide in L3 | Tide catches always respawn at the checkpoint, never the safe spot |
| R5 | Authoring 140 platforms by hand | Pure data + helpers; the validator gives exact feedback; Level 1 first as the vertical slice |
| R6 | The collision baseline is provisional | Controller depends only on the query interface; a later solver swap must keep the ticket 04 tests green |
| R7 | Archetype combinations that are not supported (crumbling mover, moving seal) | Schema forbids `motion` on non-movers and `delay` on non-crumbles; the validator rejects them |
| R8 | The bot cannot finish a level because of bot limitations, not level faults | The bot waits for movers and retries edges; if it fails, the level ticket must show the failure is in the level (validator output) before changing the bot |
| R9 | Blueprint drift between this spec and the authored levels | The validator compares tier counts against §6.3; any change must update the spec and the ticket in the same change |

---

## 9. Open questions (deferred decisions)

- Final title, theme and fiction (art / theme domains). *Highline* is a placeholder.
- Whether marks should unlock anything (meta-progression, domain 16).
- Par times and medals (pacing, domain 17) — need playtests.
- Whether the tide should return in a harder form in Level 4 — currently no (P5).
- Dash direction when the stick is neutral on the ground: facing (current rule) vs camera forward. Current rule matches G3.

---

## Appendix A — Evidence index

| Claim | Source |
|---|---|
| G1 envelope constants | `reference-games/1/src/game/physics/character.ts` — `TUNE` |
| G1 jump cut, hang, dash exit, jump-cancels-dash, lift into jump, crest hug, stairs | same file — `step`, `ride`, `stairs` |
| G1 respawn at knob, ligature rollback, death beat 1.9 s, hurt rules | `reference-games/1/src/game/game.ts` — `respawn`, `touchKnob`, `die`, `hurt` |
| G1 thread progress, hint windows, breakable trigger box, knob radius, goo, killY | same file — `triggers`, `update`; `stages/stage1.ts` |
| G1 pursuer modes, attention, strike, rubber-band climb | `reference-games/1/src/game/actors/nineteen.ts` — `HerMode`, `look`, `update`; `stages/stage2.ts`–`stage4.ts` `her` |
| G1 belt | `reference-games/1/src/game/stages/machines.ts` — `belt` |
| G3 envelope constants, step order, dash rule, updraft rule, wall slowdown | `reference-games/3/src/game/actors/player.ts` |
| G3 fixed step, knock / door / suit / fall rules, `caught`, landing mark | `reference-games/3/src/game/Game.ts` |
| G3 hive timings, crumble timings, dynamic platforms, mover, smoker defaults | `reference-games/3/src/game/world/entities.ts` |
| G3 rider carry | `reference-games/3/src/game/core/physics.ts` — `Carrier` |
| G3 Reel One layout | `reference-games/3/src/game/reels/stubble.ts` |
| G3 tide formula and holds | `reference-games/3/src/game/reels/comb.ts` — `script`, `open`, `onTold`, `onRespawn` |
| G6 envelope constants, step order, ledge tolerances, safe spot | `reference-games/6/src/game/sim/controller.ts` |
| G6 layout, route, pickups, tower/mere/bell | `reference-games/6/src/game/sim/layout.ts` |
| G6 mover carry, planks, spline segments, world build | `reference-games/6/src/game/sim/world.ts` |
| G6 footprint, ground probe, ceiling probe, raycast | `reference-games/6/src/game/sim/collision.ts` |
| G6 wick, lamps, tears, urns, bell, fall / safe-spot / death, plank rules | `reference-games/6/src/game/Game.ts` |
| G6 suspicion and strike | `reference-games/6/src/game/enemy/seamstress.ts` — `step` |
| Target baseline: no game exists | `git ls-files` (0 files under `games/`), working tree listing |

## Appendix B — Analysis output (verbatim)

### B.1 `node analysis/envelope.mjs`

```
Derived envelope (running start, flat ground, dt = 1/240 s)

model   run   apex   t_apex airtime held_reach tap_apex tap_reach dash_dist jump+dash  reach@+0.5 reach@+1.0 reach@+1.5
G1       6.4   2.42   0.47    0.85       5.44     0.89      2.67      3.04       9.45       5.20       4.91       4.59
G3       5.2   2.00   0.52    0.94       4.90     1.04      2.53      2.47       7.37       4.64       4.31       3.90
G6       4.7   1.39   0.39    0.70       3.31     0.79      1.94      2.15       5.65       3.02       2.62       1.86
TARGET   5.6   1.92   0.50    0.86       4.83     1.04      2.68      2.43       7.28       4.55       4.20       3.76

Target reach at rise (held jump, no dash):
  +0.0 m -> 4.83 m
  +0.6 m -> 4.48 m
  +1.0 m -> 4.20 m
  +1.2 m -> 4.04 m
  +1.5 m -> 3.76 m
  +1.6 m -> 3.64 m
  +1.7 m -> 3.50 m
  +1.8 m -> 3.34 m
Target reach at rise (held jump + air dash at apex):
  +0.0 m -> 7.28 m
  +0.6 m -> 6.93 m
  +1.0 m -> 6.67 m
  +1.2 m -> 6.51 m
  +1.5 m -> 6.20 m
  +1.6 m -> 6.09 m

Target expert chain (ground dash -> dash-jump -> air dash): 9.54 m total, of which dash-jump alone 6.01 m
```

### B.2 `node analysis/gaps.mjs`

```

G6 NEEDLEDARK — main route (layout.ts ROUTE)
  from            to              gap(m)  rise(m)
  start           mound             0.20  +0.40
  mound           books1            1.32  +0.45
  books1          spool1            1.28  +0.40
  spool1          thimble1          1.38  +0.35
  thimble1        button1           1.20  -0.05
  button1         books2            0.86  +0.45
  books2          root             -0.53  +0.11
  root            balcony1         -0.56  -0.11
  balcony1        roof1             0.32  +0.50
  roof1           chim1             1.72  +0.80
  chim1           roof2             1.74  +0.30
  roof2           plank1            0.93  +0.15
  plank1          plank2            0.00  +0.00
  plank2          plank3            0.00  +0.00
  plank3          roof3             0.99  +0.65
  roof3           gutter            0.22  +0.30
  gutter          sign              1.10  +0.50
  sign            roof4             0.54  +0.70
  roof4           chim2             0.46  +1.00
  chim2           roof5             3.76  +0.40
  roof5           plank4            0.19  +0.80
  plank4          plank5            0.09  +0.00
  plank5          roof6             0.68  +0.80
  roof6           balcony2          0.63  +1.00
  balcony2        gear1             1.58  +0.80
  gear1           gear2             0.65  +0.90
  gear2           piston1           1.18  +0.70
  piston1         ledge1            1.12  +1.20
  ledge1          swing1            1.49  +0.60
  swing1          swing2            1.57  +0.70
  swing2          beam              0.98  +0.40
  beam            gear3             3.55  +0.60
  gear3           piston2           1.46  +1.10
  piston2         ledge2            0.97  +1.30
  ledge2          balcony3          0.68  +1.00
  balcony3        step1             0.11  +1.00
  step1           step2             0.72  +1.00
  step2           step3             0.72  +1.00
  step3           step4             0.72  +1.00
  step4           step5             1.22  +0.70
  step5           step6             1.06  +0.90
  step6           crown             0.02  +0.80
  n=42  gap min/med/p90/max = -0.56 / 0.93 / 1.58 / 3.76   rise max = 1.30  rise min = -0.11

G3 Nobody Told the Bees — Reel One chains (stubble.ts)
  from            to              gap(m)  rise(m)
  hub             east1             0.73  +0.45
  east1           east2             1.65  +0.80
  east2           east3             2.02  +0.85
  east3           east4             1.16  +0.65
  hub             west1             3.00  +0.75
  west1           west2             3.46  +0.95
  west2           west3             3.61  +0.80
  west3           west4             2.61  +0.50
  west4           west5             1.04  +0.40
  west5           bridge(near)     -0.34  +0.04
  bridge(far)     doorPillar       -0.25  -0.04
  smoker top      tree deck         1.69  -1.75
  n=12  gap min/med/p90/max = -0.34 / 1.69 / 3.46 / 3.61   rise max = 0.95  rise min = -1.75
```

Notes: negative gaps are overlapping footprints (walkable transitions). The G3 "smoker top → tree deck" row is the updraft edge: the deck sits 1.75 m below the top of the column and 1.69 m to its side, which is the precedent for the updraft-edge rule in §6.3.
