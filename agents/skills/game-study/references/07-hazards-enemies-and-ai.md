# 07 — Hazards, Enemies & AI

Inspect how reference games build tension, stealth, environmental danger, and fair chase/evasion loops around platforming.

## Sub-topics

- **7.1 Stealth enemies (state machines & telegraphs)** — States (patrol, listen/investigate, stalk, windup/telegraph, hunt/lunge, search, reset), sight cones/hearing checks, telegraph durations, and escape rules.
- **7.2 Noise economy** — Actions that emit noise (run, jump, land hard, dash, crumble break, seal shatter), radius/falloff, quiet/hush movement mode, and how sound travels vertically.
- **7.3 Shelter / safe zones** — How safe pockets are signaled (light, architecture, height), enemy behavior at safe boundaries, grace periods after checkpoint/rest, and anti-camping trade-offs.
- **7.4 Environmental hazards** — Periodic/cycled hazards (bites, pendulums, burners, bursts, falling debris), readable warning windows, hitboxes smaller than visuals, and recovery.
- **7.5 Hazard ↔ platform interaction** — Whether hazards push, knock back, disable platforms, block landing lines, or combine with movers/crumbles — and how to prevent unfair overlaps.
- **7.6 Chase pressure curves** — Escalation vs breather rhythm, catch-up/rubber-banding bounds, distance readability, and when chase should pause (cinematics, checkpoints, rests).
- **7.7 Enemy readability UI** — Diegetic cues (eye glow, posture, lantern color, audio hum, cone sweep) vs minimal HUD indicators (threat needle, vignette pulse, directional edge).
- **7.8 Witness / ambient presence** — Non-lethal watchers, distant silhouettes, or atmospheric patrols that build dread and telegraph upcoming threats without killing the player.
- **7.9 Enemy reset & checkpoint rules** — Exact state restored on respawn (position, patrol phase, alert level, chase grace timer) so players never respawn into an unavoidable hit.

## Spec extras

Include a **state transition diagram** and an explicit **fairness contract** (minimum telegraph time, respawn safety buffer, safe-zone rules).
