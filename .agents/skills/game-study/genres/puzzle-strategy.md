# Genre Lens — Puzzle / Strategy / Tactics

Load alongside the relevant `references/*.md` file when studying a puzzle, tactics, turn-based, or strategy game.

## Extra checks

- **Clarity & affordance** — Board/grid readability, valid-move highlighting, action preview/projected outcome, undo/redo depth, and clear distinction between deterministic and probabilistic rules.
- **Difficulty & teaching** — "Aha" puzzle sequencing (introduce rule in isolation → twist → combine → synthesize), avoiding brute-force/pixel-hunt solutions, and optional mastery/par objectives.
- **Decision economy** — Meaningful trade-offs (no single dominant strategy), turn/action budget clarity, telegraphing enemy intent on the next turn, and pacing down long late-game turns.
- **Hint & recovery design** — Graduated hint ladders (nudge → concept → step), instant reset, state-diff clarity when reverting, and soft-lock detection/prevention.
- **Anti-patterns to flag** — Hidden rules discovered only by failing, irreversible mistakes without undo/warn, busy UI obscuring the board, artificial randomness ruining tactical planning.
