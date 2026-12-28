# 03 — Character Animation, Rig & Presentation

Inspect how each reference game rigs, animates, and dresses its player character for charm and instant readability.

## Sub-topics

- **3.1 Stop-motion "on twos" animation** — Pose quantization rate (e.g. 12 fps / 15 fps stepped), what stays smooth (physics, camera, UI) vs stepped (rig pose), and toggle/accessibility options.
- **3.2 Procedural secondary motion** — Squash-and-stretch springs, lean/bank into turns, air tilt, coat/scarf/wick Verlet or spring chains, head look-at, and idle breathing.
- **3.3 Rig & IK approach** — Skeletal vs hierarchical procedural rig, foot IK/ground planting, hand reach, blend tree structure, and runtime cost.
- **3.4 Animation clip set** — Full inventory of states (idle, walk/run, sneak/hush, jump rise/apex/fall, land soft/hard, dash, crumble stumble, death, respawn, interact, victory) and transition rules.
- **3.5 Silhouette readability** — Shape language, high-value contrast against dark/moody backgrounds, rim/back lighting, glowing focal point (lantern/wick/eyes), and legibility in both close and wide shots.
- **3.6 Cosmetic progression** — Unlockable accessories, color palettes, emissive states, diegetic damage/wear states, and how cosmetics remain strictly readable.

## Spec extras

Include a **state → clip/procedural layer matrix** showing exact transitions and timing rules.
