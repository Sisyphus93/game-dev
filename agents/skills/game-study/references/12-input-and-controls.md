# 12 — Input & Controls

Inspect responsiveness, buffering, forgiveness windows, and cross-device input handling.

## Sub-topics

- **12.1 Input buffering & edge consumption** — Jump/dash/interact buffer durations, single-use edge consumption (no accidental double-trigger), buffer clearing on respawn/pause, and held-vs-pressed separation.
- **12.2 Coyote & forgiveness windows** — Ledge coyote time, coyote-on-collapse, late-jump cutoff, lip/edge inset tolerance, and tuning relative to framerate/fixed timestep.
- **12.3 Camera-relative input (deadzone, sensitivity, key layout)** — Analog stick radial deadzone, response curve, mouse sensitivity/smoothing, pointer lock handling, key layout ergonomics, and diagonal normalization.
- **12.4 First/third-person toggle UX** — Toggle binding, transition blend vs cut, cursor/aim preservation, dash-direction consistency across modes, and remembering user preference.
- **12.5 Touch / mobile controls** — Virtual stick vs drag-look, button placement/sizing, multi-touch reliability, haptics, and visibility gating when desktop input is active.
- **12.6 Pause & focus handling** — Window blur/tab switch auto-pause, pointer-lock release recovery, stuck-key clearing on focus loss, and unpause grace timer.

## Spec extras

Include a **timing & forgiveness table** comparing all buffers and windows in milliseconds across every reference game.
