# 15 — Performance & Budgets

Inspect frame-time discipline, memory habits, rendering budgets, and startup speed across all reference games.

## Sub-topics

- **15.1 Geometry merging / instancing** — Static batching, MultiMesh/instanced props, shared materials, LOD/culling distances, and keeping draw calls flat as world detail grows.
- **15.2 Allocation & pooling** — Zero-alloc hot loops, pooled particles/debris/audio players, reused scratch vectors, and avoiding per-frame collision hull rebuilds.
- **15.3 Presentation-rate decoupling** — Separating fixed sim tick from render rate, stepped stop-motion animation updates, throttled secondary systems (fog, distant anims, HUD text), and background tab throttling.
- **15.4 Shadow / light budgets** — Max active shadow casters, OmniLight clustering/limits, baked vs dynamic lights, culling distant beacons, and quality-tier scaling.
- **15.5 Headless perf tests** — Automated frame-time/step-time budgets, allocation checks, entity/draw-call counters, and regression thresholds in CI.
- **15.6 Load / startup time** — Asset size budgets, lazy/progressive loading, shader pre-compilation/warm-up, texture compression, and instant-playable boot flow.

## Spec extras

Propose **explicit numeric budgets** (draw calls, active lights, special platforms, debris pool size, step time, startup time) tailored to the target engine.
