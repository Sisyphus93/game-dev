# 04 — Controller (movement kernel)

Status: open
Phase: P0
Depends on: 03
Spec refs: §4.1, §6.5, §6.9

## Goal

Implement the three traversal verbs — run, variable-height jump, horizontal dash — with the forgiveness windows, chaining rules and constants of spec §6.5, and prove the envelope with tests.

## Scope

**In**

- `src/game/sim/constants.ts`: every constant in the §6.5 tables — the movement table (`TICK`, `RADIUS`, `HEIGHT`, `RUN`, `ACCEL_GROUND`, `ACCEL_AIR`, `ACCEL_AIR_IDLE`, `JUMP_V`, `GRAV_UP`, `GRAV_CUT`, `GRAV_DOWN`, `APEX_BAND`, `APEX_MUL`, `TERMINAL`, `COYOTE`, `BUFFER`, `DASH_V`, `DASH_TIME`, `DASH_CD`, `DASH_EXIT`, `AIR_DASHES`, `STEP_UP`, `LEDGE_ASSIST`, `SNAP_DOWN`, `EDGE_GRACE`, `CARRY_LIFT_MAX`, `SAFE_INSET`, `SAFE_TIME`, `LAND_PROBE`, `RESPAWN_HOLD`) and the updraft constants (`UPDRAFT_R`, `UPDRAFT_V`, `UPDRAFT_TAPER`, `UPDRAFT_RATE`, `UPDRAFT_LIFTED`).
- `src/game/sim/math.ts`: `clamp`, `lerp`, `smoothstep`, `wrapAngle`, `angleDiff`.
- `src/game/sim/types.ts`: `ControlFrame` (`mx`, `my`, `yaw`, `jumpPressed`, `jumpHeld`, `dashPressed`), `PlayerState`, `ControllerEvent` (`jump`, `land { speed }`, `dash`, `lift`, `bonk`), `Ride { carry(p): void; lift: number }`, `Updraft { x, y, z, r, h, v }`.
- `src/game/sim/controller.ts`: `Controller` with `constructor(collision, rides: Map<string, Ride>, updrafts: Updraft[])`, `state`, `events`, `teleport(x, y, z, heading)`, `setFrozen(on)`, `update(dt, input)` following the step order of §6.5.
- Tests in a flat synthetic world (a long runway and, where needed, one target platform).

**Out**

- Movers themselves (ticket 06 supplies `Ride` implementations), crumble (07), seals (09), beacons (10), respawn (11). The controller only exposes the hooks they need: `rides`, `updrafts`, `setFrozen`, the safe-spot fields.
- Camera, input devices, animation.

## Affected files

- `games/highline/src/game/sim/constants.ts`
- `games/highline/src/game/sim/math.ts`
- `games/highline/src/game/sim/types.ts`
- `games/highline/src/game/sim/controller.ts`
- `games/highline/tests/envelope.test.ts`
- `games/highline/tests/controller.test.ts`

## Acceptance criteria

**Envelope (within ±3 % of spec §6.5, running start, 120 Hz)**

1. Held-jump apex 1.92 m; time to apex 0.50 s; total air time 0.86 s.
2. Held-jump flat reach 4.83 m; tap-jump (release at 0.05 s) apex 1.04 m and reach 2.68 m.
3. Dash distance 2.43 m; jump + air dash at the apex 7.28 m; dash-jump (jump out of a ground dash) 6.01 m.
4. Reach at rise +1.0 m is 4.20 m held and 6.67 m with an air dash.

**Rules**

5. **Coyote:** a jump 0.11 s after running off an edge succeeds; 0.13 s after does not.
6. **Buffer:** a jump pressed 0.14 s before landing fires on landing; 0.16 s before does not.
7. **Variable height:** releasing the jump early yields a lower apex than holding it; the apex band is active only while held.
8. **Dash cooldown:** a second dash 0.64 s after the first is rejected; 0.66 s after is accepted.
9. **One air dash:** a second air dash is rejected until landing or until an updraft is entered.
10. **Dash direction:** horizontal only; wish direction if its length > 0.15, otherwise the facing heading; `ControlFrame` has no pitch field.
11. **Dash arrests a fall:** `vy = 0` for the whole air dash; on exit horizontal speed is `DASH_V · DASH_EXIT`.
12. **Jump cancels dash:** a jump during a dash ends the dash and keeps the dash's horizontal speed, which then decays toward `RUN` at `ACCEL_AIR`.
13. **Step-up / ledge assist:** a 0.29 m ledge is walked up when grounded; a 0.21 m ledge is cleared in the air when `vy ≤ 1.5`; a 0.31 m ledge blocks in both cases.
14. **Snap-down:** running over a 0.25 m drop keeps ground contact; a 0.30 m drop does not.
15. **Edge grace:** the player is grounded with the centre 0.17 m beyond an edge and not at 0.19 m.
16. **Walls:** running into a wall removes only the into-wall velocity component.
17. **Bonk:** jumping into an underside zeroes `vy` and emits `bonk`.
18. **Landing event:** emitted only when air time > 0.1 s, with `speed = −vy` at contact.
19. **Safe spot:** recorded only on `static` colliders, only when the centre is ≥ 0.20 m inside the footprint, and only after 0.15 s of such contact.
20. **Ride:** with a fake `Ride`, a grounded player is displaced by the ride's delta before their own motion, and a jump inherits `min(4.0, ride.lift)` when the lift is positive and nothing when it is negative.
21. **Updraft rule:** inside a column `vy` approaches `v · clamp((h − height)/1.6, 0.05, 1)` at rate 7.5 /s, the air dash is restored, `lifted = 0.35 s` keeps gravity at `GRAV_UP` with the jump released, and coyote is not granted.
22. **Frozen:** while frozen the controller ignores input, applies no gravity and does not move.
23. `npm test` and `npm run typecheck` pass; the purity test still passes.

## Notes

The reference implementations are `reference-games/6/src/game/sim/controller.ts` (step order, tolerances, safe spot) and `reference-games/3/src/game/actors/player.ts` (dash rule, updraft rule, landing event). `analysis/envelope.mjs` in the study folder is the model the envelope numbers come from; the tests must reproduce it with the real controller.
