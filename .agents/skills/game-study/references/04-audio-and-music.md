# 04 — Audio Design & Music

Inspect procedural and sampled audio, spatialization, mixing, and adaptive music across all reference games.

## Sub-topics

- **4.1 Surface-specific audio** — Mapping platform/material tags to footstep, landing, scrape, and crumble audio layers (synthesis parameters or sample sets, variation/anti-repetition rules).
- **4.2 Mechanic audio cues & telegraphs** — Distinct sounds for mover dwell/tick, crumble crack progression, sinking ripple, updraft whoosh, dash-ready/recharge, seal shatter, checkpoint light, and hazard windup.
- **4.3 Dynamic / adaptive music** — Layer/stem structure, intensity drivers (height, act, chase proximity, danger, safe zone), crossfade timings, silence/breather usage, and ending stings.
- **4.4 Spatial audio** — 3D attenuation curves, stereo panning, occlusion/reverb zones, listener placement (camera vs character), and distance culling.
- **4.5 Mix & ducking** — Bus hierarchy (Master/Music/SFX/Ambience/UI), sidechain/ducking rules (death, hit-stop, stealth cues, pause), loudness targets, and clipping protection.
- **4.6 UI audio** — Hover, click, confirm, back, toggle, hint reveal, pause/unpause, and mute behavior (keeping UI crisp without fatigue).

## Spec extras

Include a **cue table** mapping game events → sound character, priority, bus, ducking, and spatial mode.
