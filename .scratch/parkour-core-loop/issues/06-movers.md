# 06 — Movers

Status: open
Phase: P1
Depends on: 05
Spec refs: §6.4, §6.5, §6.6

## Goal

Add kinematic moving platforms that really carry their riders — translation and yaw — and hand a rising platform's lift to a jump.

## Scope

**In**

- `Mover` in `src/game/sim/world.ts`, implementing `Ride`:
  - `slide`: position `lerp(at, to, e(u))` with `e` = smoothstep and `u` a ping-pong phase over `period` (one A→B→A cycle); optional `pause` seconds held at each end; `phase` offset in [0, 1).
  - `spin`: yaw = initial yaw + `speed · t`.
  - `piston`: `y = at.y + amp · sin(2π t / period + phase)`; peak speed `amp · 2π / period` is capped at 3 m/s by the schema (ticket 02).
  - Each tick stores the previous pose, advances, and writes the new pose into its collider.
  - `carry(p)`: rotate the rider's offset from the platform centre by the yaw delta, then add the translation delta. `lift = Δy / TICK`.
- Tick order in `Sim.tick`: movers advance first, then the controller runs (its ride step applies the carry).
- `tests/movers.test.ts`.

**Out**

- Dynamic / physics platforms (rope-hung tables, plank bridges, pendulums). G3's `Hung` and `Bridge` are the precedent for *not* doing this: they are hard to land on.
- Moving crumbles or moving seals (forbidden by the schema).
- Belts (G1) and any other movement modifier.

## Affected files

- `games/highline/src/game/sim/world.ts`
- `games/highline/src/game/sim/sim.ts`
- `games/highline/tests/movers.test.ts`

## Acceptance criteria

1. **Slide carry:** a player standing still on a slide mover for 5 s ends within 1e-6 m of the platform's delta and never loses ground contact.
2. **Spin carry:** a rider at radius 1 m on a spinning mover keeps that radius (within 1e-6) for a full revolution; the heading is unchanged.
3. **Piston carry:** a rider on a piston stays at `top` (|y − top| < 1e-6) through 10 s of motion, including the turnaround points.
4. **Jump lift:** jumping from a piston moving up at 2 m/s adds exactly 2 m/s to `vy`; from a piston moving up at 5 m/s adds 4 m/s (the cap); from a falling piston adds 0.
5. **Walking off:** a rider walking off a mover transitions to airborne with the mover's motion no longer applied.
6. **Stepping on:** landing on a mover from the air grounds the player on it on the next tick and carry starts on the following tick (no teleport of more than one tick's delta).
7. **No rider:** movers move identically whether or not anyone stands on them.
8. **Reset:** `world.reset()` puts every mover back at phase 0; a fall respawn does **not** reset movers (spec §6.6).
9. `npm test` and `npm run typecheck` pass.

## Notes

Carry is applied before the rider's own movement, as in all three references (`Carrier.carry` in G3, `Mover.carry` in G1 and G6). Game 1's `min(5, lift)` is the precedent for lift into the jump; the target caps at 4 m/s so a piston cannot turn a jump into a sequence break.
