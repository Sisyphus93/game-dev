# 03 — Collision world

Status: open
Phase: P0
Depends on: 01
Spec refs: §6.5, §6.8

## Goal

Provide the analytic collision primitives the controller needs, behind the narrow interface of spec §6.8, so the solver can be replaced later without touching the controller.

## Scope

**In**

- `src/game/sim/collision.ts`:
  - `Collider` with `id`, `type: "box" | "cyl"`, centre `(cx, cz)`, `top`, `thick`, box half extents `(hx, hz)` with `cos`/`sin` of yaw, cylinder `r`, optional top slope `(sx, sz)`, `enabled`, `tag: "static" | "mover" | "crumble" | "seal"`.
  - `footprint(c, x, z, outNormal)`: signed distance to the footprint (negative inside), writing the outward normal.
  - `topAt(c, x, z)`: top height at the point clamped into the footprint (`top + sx·dx' + sz·dz'`).
  - `boundRadius(c)`.
  - `ground(x, z, hi, lo, tol)`: highest enabled top within `[lo, hi]` whose footprint distance ≤ `tol`.
  - `ceiling(x, z, prevHead, newHead, tol)`: lowest underside crossed by a rising head.
  - `resolveWalls(pos, radius, height, stepTol, vel)`: push the capsule out of any collider whose top is above `feet + stepTol` and whose underside is below the head; remove the velocity component into the wall; never block on a thin platform (thickness < 0.6 m) while the caller says the player is rising.
  - `raycastDown(x, y, z, max)`: nearest enabled top surface at or below `y` within `max`, footprint tolerance 0; returns `{ y, id, dist }` or `null`.
- `tests/collision.test.ts` covering every query.

**Out**

- Ribbon expansion (ticket 05 turns a ribbon into sloped box segments).
- Movers, crumble state, seals (tickets 06, 07, 09): this ticket only provides `enabled` and `tag`.
- Slopes on anything but ribbon segments; ramps and stairs are not part of the game.

## Affected files

- `games/highline/src/game/sim/collision.ts`
- `games/highline/tests/collision.test.ts`

## Acceptance criteria

1. **Edge grace:** with `tol = EDGE_GRACE` (0.18), a point 0.17 m outside a box footprint is ground and 0.19 m outside is not.
2. **Step tolerance:** `ground` with `hi = y + STEP_UP` finds a top 0.29 m above the feet and not one 0.31 m above.
3. **Rotated box:** footprint and normal are correct for yaw = 30°, 90° and 135° (checked against hand-computed values).
4. **Cylinder:** footprint, top and bound radius match the analytic values.
5. **Sloped top:** `topAt` on a segment with slope returns the interpolated height at both ends and the midpoint.
6. **Ceiling:** a head rising into an underside returns that underside; a head passing beside it does not.
7. **Walls:** a capsule moving into a wall is pushed out by exactly `radius − footprint` and loses only its into-wall velocity; a platform top within `stepTol` above the feet does not block; a 0.2 m thick platform does not block a rising player.
8. **raycastDown:** returns the nearest top below the origin with `dist` accurate to 1e-6, and `null` beyond `max` or over a void.
9. Disabled colliders are invisible to every query.
10. `npm test` and `npm run typecheck` pass; the purity test still passes.

## Notes

The semantics follow `reference-games/6/src/game/sim/collision.ts` (`footprint`, `topAt`, `ground`, `ceiling`), which is the closest analogue in the corpus. This is a provisional baseline: the physics study (domain 13) may replace it, but the interface above and the ticket 04 tests must survive.
