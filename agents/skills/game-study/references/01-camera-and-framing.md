# 01 — Camera & Framing

Inspect how each reference game keeps sightlines clear, frames platforming depth, and handles camera motion and orientation.

## Sub-topics

- **1.1 Boom collision & pull-in** — Ray/sphere-cast shapes, collision layers/proxies, pull-in speed vs push-out smoothing, minimum distance, and clipping behavior near landmarks, walls, and ceilings.
- **1.2 Pivot height, shoulder offset, look-ahead** — Anchor height relative to character, lateral shoulder offset, vertical/horizontal look-ahead from velocity or landing target, and damping curves.
- **1.3 Auto-align policy** — When (if ever) the camera drifts behind the player: idle timers, grounded vs airborne suppression, dash-aim suppression, manual-look cooldown, and turn rates.
- **1.4 First-person mode design** — Eye height, near-plane clipping, body/head visibility, head bob, jump/dash feedback in FP, and platform-edge readability when looking down.
- **1.5 Camera feel effects** — Landing dip, dash FOV kick/lag, subtle tilt/roll on strafe or speed, micro-shake budgets, and Reduced Motion fallbacks.
- **1.6 Lens choices & focal length** — Base FOV, aspect/resize handling, depth-of-field / miniature tilt-shift blur, and how lens choice affects jump-distance judging.
- **1.7 Camera-relative input & dash basis** — How movement and dash vectors derive from camera yaw/pitch, what breaks when switching modes, and whether dash should lock to yaw at press time.

## Spec extras

List explicit rules for **when camera motion is forbidden** (airborne, dash aim, manual look cooldown, Reduced Motion).
