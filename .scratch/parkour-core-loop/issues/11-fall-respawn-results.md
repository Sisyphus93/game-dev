# 11 — Fall, respawn, results

Status: open
Phase: P1
Depends on: 05, 10
Spec refs: §6.6, §6.9

## Goal

Close the loop: falling below the kill plane costs a `take` and seconds, never progress; respawn is at the last safe spot when possible and at the checkpoint otherwise; results are time, takes and marks.

## Scope

**In**

- **Fall:** `player.y < level.killY` → `fall` event, `takes + 1`, then respawn.
- **Respawn target:** the controller's safe spot if it is still valid — a ground probe at the remembered position (`y + 0.1` down to `y − 0.4`, tolerance 0.05) still hits a `static` collider — otherwise the checkpoint. Heading faces the next route platform from the respawn point when one exists, else the checkpoint yaw.
- **Respawn:** `controller.teleport`, zero velocity, dash state cleared, air dash restored, buffer and coyote cleared; the controller is frozen for `RESPAWN_HOLD` 0.45 s; then `respawn { at: "safe" | "checkpoint" }`. The clock keeps running during the hold.
- **Persistence** exactly as the §6.6 matrix: beacons, marks and broken seals persist; crumbles are restored to `whole`; movers are not reset; `takes` increments; clock keeps running.
- **Results:** `stats = { seconds, takes, marks, marksTotal }`, frozen at completion.
- `restart()`: full reset (world `reset()`, player to `level.start`, clock and takes to 0).
- `tests/fall-respawn.test.ts`.

**Out**

- Fade / gate transitions, camera cuts, sound (later phases). The 0.45 s hold is the sim-side placeholder for them.
- Tide catch (ticket 12), which reuses `respawnAtCheckpoint`.
- Level select, menus, saving.

## Affected files

- `games/highline/src/game/sim/sim.ts`
- `games/highline/src/game/sim/world.ts`
- `games/highline/tests/fall-respawn.test.ts`

## Acceptance criteria

1. Dropping below `killY` emits `fall`, increments `takes` by 1 and respawns within the same tick.
2. With a valid safe spot the player respawns there (`respawn { at: "safe" }`); a safe spot is never recorded on a mover or a crumble.
3. When no safe spot has been recorded (the player walked off the start platform without stopping 0.15 s inside it) the respawn is at the checkpoint, which is `level.start` before any beacon and the last lit beacon afterwards.
4. When the safe spot's ground no longer exists the respawn falls back to the checkpoint (construct the case by clearing the collider through the world API).
5. During the 0.45 s hold the player does not move and input is ignored; after it, control resumes and the clock has advanced by the hold.
6. After a fall: lit beacons, taken marks and broken seals are unchanged; every crumble is `whole`; movers are at the phase they would have reached anyway.
7. `stats.seconds` equals the number of ticks × `TICK` until completion; `stats.takes` counts falls and tide catches; `stats.marks` counts taken marks.
8. `restart()` yields a state bit-identical to a fresh `Sim` for the same level.
9. Falling after completion does nothing.
10. `npm test` and `npm run typecheck` pass.

## Notes

Safe-spot respawn is G6's rule (`reference-games/6/src/game/sim/controller.ts`, `safe`; `Game.ts`, `fall`): static ground, 0.2 m inset, 0.15 s, validated at respawn time. G1 and G3 respawn at checkpoints only; the corpus's longest checkpoint gap (G6, 16 platforms) is tolerable only because of the safe spot, which is why the target keeps both.
