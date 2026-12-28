# 05 — Art Direction, Materials, Lighting & Rendering

Inspect the visual pipeline, shader craft, lighting hierarchy, and rendering budgets of each reference game.

## Sub-topics

- **5.1 Miniature / diorama aesthetic** — Scale illusion techniques, edge bevels, tactile imperfections, depth cues, framing/vignette, and color palette discipline.
- **5.2 Theme-driven materials** — Procedural vs baked textures, roughness/metallic contrast, world-space/triplanar mapping, emissive accents, wetness/wear, and how material reads platform behavior (solid vs crumble vs slippery vs rest).
- **5.3 Lighting design** — Key/fill/rim setup, per-act color temperature shifts, warm checkpoint beacons vs cool hazard/void light, shadow directionality, and light-as-guidance.
- **5.4 Fog, water, atmosphere & particles** — Distance vs height fog, animated water/void surfaces, volumetric shafts/motes, dust/sparks/steam, and readability of jump gaps through atmosphere.
- **5.5 Post-processing stack** — Tone mapping, bloom thresholds, color grading/LUT, SSAO/contact darkening, vignette, film grain, chromatic aberration, and toggles for performance/accessibility.
- **5.6 Procedural geometry toolkit** — Reusable builders (extruded splines/ribbons, beveled slabs, twisted roots, tapered pillars, steps, arches, rings) and UV/normal consistency.
- **5.7 Voronoi fracture & debris** — Pre-fractured vs runtime shatter, shard physics vs scripted playback, lifetime/fadeout, reform-in-reverse visuals, and pool caps.
- **5.8 Shadow budget & draw calls** — Shadow-casting vs receiving flags, cascade/map resolution, baked/static vs dynamic lights, instancing/merging, and mobile/low-end fallbacks.

## Spec extras

Include a **visual readability rule** tying every platform archetype and hazard to a distinct silhouette/material/light signal.
