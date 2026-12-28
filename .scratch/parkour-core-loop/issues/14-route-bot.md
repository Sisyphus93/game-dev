# 14 — Route bot

Status: open
Phase: P2
Depends on: 06, 07, 08, 09, 10, 11, 12
Spec refs: §6.9, §8 (R8)

## Goal

Prove that levels are completable without a human: a headless bot that plays a level through the same `ControlFrame` interface a future input layer will use.

## Scope

**In**

- `tools/route-bot.ts`: `runBot(level: LevelDef, opts?): BotResult` with `BotResult = { level, completed, seconds, takes, marks, failedEdge?, reason? }`, and a CLI (`npm run bot -- <level-id>`) that prints one summary line.
- The bot uses only `Sim`'s public state and the level's `route` plus the validator's tier classifier:
  - **Target:** the next route platform (its current pose for movers).
  - **Approach:** run toward the launch point — the point on the current platform's footprint boundary nearest to the target's nearest boundary point. Never wait on a crumble.
  - **Movers:** if the target is a mover, wait at the launch point and re-evaluate every 0.1 s until the target's predicted pose at arrival is inside the edge's tier budget.
  - **Updraft edges:** steer into the column, ride it until `y ≥ target.y + 0.3`, then steer to the target.
  - **Jump:** press on the tick the centre crosses the edge; hold. For D edges (or when the bot predicts it will fall short) press dash at the apex.
  - **Retry:** after a respawn, re-plan from the nearest route index at or after the current progress.
  - **Give up:** 20 s on one edge, or 10 minutes of level time → `completed: false` with the edge index and reason.
- `tests/route-bot.test.ts` with `expectBotCompletes(level, { maxTakes })` and a scratch level containing one of each archetype (static, crumble, slide / spin / piston mover, ribbon, updraft, D gap, beacon, goal).

**Out**

- Marks and seals: the bot follows the main line only.
- Any rendering or recording of the run.
- Machine learning, search or planning beyond the route-following rules above.

## Affected files

- `games/highline/tools/route-bot.ts`
- `games/highline/tests/route-bot.test.ts`
- `games/highline/tests/fixtures/scratch-level.ts`

## Acceptance criteria

1. The bot completes the scratch level with `takes ≤ 1`.
2. The bot's inputs go through `Sim.tick(ControlFrame)` only; it never writes to `Sim` or `Controller` state.
3. `npm run bot -- <id>` prints `level=<id> completed=<bool> seconds=<n> takes=<n> marks=<n>/<total>` and exits 0 on completion, 1 otherwise.
4. An unknown level id exits 1 with a clear message.
5. A deliberately impossible level (one edge of 12 m) makes the bot report `completed: false` with the failing edge index within 20 s of sim time.
6. The bot handles all three mover kinds, crumbles and updrafts without special-casing by level id.
7. `npm test` and `npm run typecheck` pass.

## Notes

If the bot cannot finish a level, the level is wrong until proven otherwise: check the validator output first (risk R8). The bot is a regression tool for the whole core loop — every later change to the envelope or to a level should be judged by whether `npm run bot` still finishes all four levels.
