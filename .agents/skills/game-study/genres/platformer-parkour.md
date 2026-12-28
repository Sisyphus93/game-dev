# Genre Lens — Platformer / Parkour

Load alongside the relevant `references/*.md` file when studying a 2D or 3D platformer, precision platformer, or parkour game.

## Extra checks

- **Route & spatial structure** — Spiral around landmark, circular hub, vertical shaft, linear corridor, diorama table; gap/rise/radius envelope tiers; rest/checkpoint spacing; optional detour branches.
- **Platform archetypes** — Static, rest/beacon, bobbing, drifting, sinking, crumbling/brittle, sweeping/rotating, one-way ribbons/thin ledges, ramps/stairs, updraft vents, dash-breakable seals, rope-hung/physics platforms (and whether they actually carry riders).
- **Movement envelope** — Run speed, jump tap/hold, gravity up/down/cut, apex hang band, flat held-jump reach, dash speed/duration/cooldown/air-dash rule, coyote time, coyote-on-collapse, jump/dash buffers, step-up & snap-down, lip forgiveness, up-through thin platforms, platform carry (translation + yaw + jump lift).
- **Landing clarity** — Contact shadow vs airborne downward-ray landing marker, ledge edge inset tolerance, and safe-spot memory rules.
- **Anti-patterns to flag** — Cosmetic movers (visual spin without collider carry), camera-pitch-coupled dash, over-physical landing targets with tall colliders, monotone distance ramps without beats, stacked survival timers that add noise.
