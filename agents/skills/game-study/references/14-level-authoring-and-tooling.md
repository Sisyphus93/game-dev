# 14 — Level Authoring Pipeline & Tooling

Inspect how each reference game builds, validates, iterates on, and tests its levels.

## Sub-topics

- **14.1 Code-as-level-authoring APIs** — Stage/beat/kit helpers (`slab`, `plank`, `ribbon`, `updraft`, `lantern`), typed parameters, coordinate conventions, and readability of authored beats.
- **14.2 Route documentation & validation** — Beat sheets, gap/rise/radius envelope checks, reachability assertions, checksum/anchor tests, and catching impossible jumps automatically.
- **14.3 Data-driven vs code-driven levels** — JSON/resource files vs scripts/scene files, hot-reload story, diffability in git, and keeping single sources of truth.
- **14.4 Asset pipeline (Blender → GLB → engine)** — Naming conventions, pivot/origin rules, scale/axis normalization, collision/proxy suffixes, material slots, and automated re-import checks.
- **14.5 Verification bots / audits** — Headless route/level walkers, solvability or reachability checks across dynamic elements and modifiers, camera-clipping checks, and CI exit codes.
- **14.6 Dev tooling** — Route dumpers, jump-envelope visualizers, checkpoint teleporters, seed override flags, and quick-capture snapshot scripts.

## Spec extras

Recommend concrete **automated checks** that fail loudly whenever an edit breaks reachability or asset conventions.
