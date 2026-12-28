import { Group } from 'three';
import { rng, V, xf } from '../core/math';
import { Surf } from '../physics/world';
import { block, cyl, instrument, merge, placed, ring, spline, sweep, turned } from '../scan/props';
import type { P3, StageDef } from './builder';
import { belt, burHazard, carousel, pan, polar, slidingDrawer, spin } from './machines';

const D = Math.PI / 180, R = 16;

/**
 * III — Extraction. A well of drawers round the mast of a treadle drill.
 * Up, in every direction, with her coming up behind.
 */
export const stage3: StageDef = {
  id: 2,
  roman: 'III',
  name: 'Extraction',
  line: 'She has heard you on the plaster. Go up.',
  look: {
    key: { pos: [9, 104, 5], target: [0, 10, 0], kelvin: 5600, lux: 8.5, angle: 0.24, penumbra: 0.45 },
    practicals: [
      { pos: [0, 17, 6], kelvin: 2700, cd: 34, flicker: 0.05 },
      { pos: [-8, 31, 4], kelvin: 7600, cd: 52 },
      { pos: [3, 43, -7], kelvin: 2900, cd: 46, flicker: 0.05 },
    ],
    fog: { density: 0.0155, base: 30, fall: 0.012, albedo: [0.8, 0.96, 0.92], g: 0.55, ambient: 0.62 },
    exposure: 1.12, shade: [0.72, 0.98, 0.95], room: 1.4, roomGain: 0.6, glow: [2.2, 3.1, 3.9],
  },
  gi: { min: [-18, -26, -18], max: [18, 66, 18], cell: 3.6 },
  her: { mode: 'climb', from: 0.075, radius: 15.6, start: -17, speed: 1.12, patience: 1.7 },
  hints: [[0.075, 'Do not stop climbing.', 'Do not stop climbing.']],

  build(b, s) {
    const r = rng(303), E = Surf.Enamel;
    const wall = (deg: number, y: number, open: number) => { const p = polar(R - open, deg, y); return xf(p.x, y, p.z, deg * D + Math.PI); };
    // cabinet carcass: twelve bays
    for (let i = 0; i < 12; i++) {
      const p = polar(R + 0.9, i * 30), q = polar(R + 0.1, i * 30 + 15);
      b.box(9.4, 96, 1, xf(p.x, 22, p.z, i * 30 * D), 'enamel', E, { r: 0.1, wob: 0 });
      b.box(1.5, 96, 1.1, xf(q.x, 22, q.z, (i * 30 + 15) * D), 'enamel', E, { r: 0.24, wob: 0 });
    }
    // the mast, its collars and cords
    b.add(turned([[0, -26], [1.15, -26], [1.15, 58], [0, 58]], 28), 'brass', xf(), Surf.Brass);
    for (let y = -20; y < 56; y += 7.6) b.add(turned([[1.1, 0], [1.6, 0.1], [1.75, 0.5], [1.6, 0.9], [1.1, 1]], 28), 'iron', xf(0, y, 0), Surf.Brass);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; b.add(sweep(spline(Array.from({ length: 9 }, (_, k) => [Math.sin(a + k * 0.55) * 1.42, -22 + k * 9.6, Math.cos(a + k * 0.55) * 1.42] as P3)), 0.09, 90, 6), 'rubber'); }

    const used = new Set<string>();
    const key = (deg: number, y: number) => `${((deg % 360) + 360) % 360}|${Math.round(y / 3.1)}`;
    const claim = (deg: number, y: number) => { for (let k = -1; k <= 1; k++) used.add(key(deg, y + k * 1.5)); };
    let id = 0;
    /** Open drawer whose standing height is y. */
    const drawer = (deg: number, y: number, open = 5.6) => { claim(deg, y - 1); b.use('drawer' + (id++ % 5), wall(deg, y - 1, open)); };
    const slider = (deg: number, y: number, period: number, phase: number, max = 6) => { claim(deg, y - 1); slidingDrawer(b, 'drawer' + (id++ % 5), polar(R, deg, y - 1), polar(-1, deg), deg * D + Math.PI, 0.9, max, period, phase); };

    // --- 1. a stair of drawers
    drawer(0, 0, 6.6);
    s.knob(...(polar(13.6, -7, 0).toArray() as P3), Math.PI + 0.9);
    drawer(30, 1.5); drawer(60, 3.1); slider(90, 4.7, 5, 0.1); drawer(120, 6.3); slider(150, 7.9, 5, 0.55); drawer(180, 9.5);
    s.lig('J', ...(polar(12.4, 120, 6.3).toArray() as P3), [0, 60, 0]);
    drawer(210, 11.1, 6.6);
    s.knob(...(polar(13.8, 217, 11.1).toArray() as P3), 217 * D + Math.PI - 1.2);

    // --- 2. drive wheels
    const wheel = (id2: 'pulley' | 'pulleyS', p: P3, k: number, w: number) => {
      const g = new Group(), geo = b.kit.p[id2].parts[0].geo.clone().scale(k, 1, k), h = id2 === 'pulley' ? 0.9 : 0.7;
      g.add(b.mesh(geo, id2 === 'pulley' ? 'brass' : 'steel')); g.position.set(p[0], p[1] - h, p[2]);
      spin(b, g, [{ geo, surf: Surf.Brass }], w);
      return g;
    };
    const bracket = (deg: number, y: number, rr: number) => { const p = polar((R + rr) / 2, deg, y - 1.2); b.box(0.5, 0.5, R - rr, xf(p.x, p.y, p.z, deg * D), 'iron', Surf.Brass, { r: 0.08 }); };
    wheel('pulleyS', polar(7.6, 226, 12.5).toArray() as P3, 1.32, 0.9); bracket(226, 12.5, 7.6);
    const big = wheel('pulley', [0, 14.1, 0], 1.42, -0.62);
    burHazard(b, s, big, 3.1, 0.9, 0.4, 0, 0.44, 0.66); burHazard(b, s, big, -2.6, 0.9, -2.0, 1, 0.44, 0.66);
    wheel('pulleyS', polar(7.7, 318, 15.9).toArray() as P3, 1.32, -1.1); bracket(318, 15.9, 7.7);
    wheel('pulleyS', polar(8, 100, 15.7).toArray() as P3, 1.2, 1.3); bracket(100, 15.7, 8);
    s.lig('K', ...(polar(8, 100, 15.8).toArray() as P3), [0, 60, 0]);
    drawer(330, 17.4, 6.2);

    // --- 3. against the belt
    drawer(0, 18.6, 5.4);
    belt(b, s, polar(11.4, 22, 18.4), polar(11.4, 84, 24.2), 2.7, -2.3);
    drawer(90, 24.4, 6.6);
    s.knob(...(polar(14, 97, 24.4).toArray() as P3), 97 * D + Math.PI + 1.1);
    s.vial(...(polar(14.6, 85, 24.4).toArray() as P3));

    // --- 4. instruments driven into the wall
    [116, 141, 166, 191, 216].forEach((deg, i) => {
      const y = 25.9 + i * 1.62, p = polar(R + 1, deg, y - 0.42);
      const g = instrument((i % 2 ? 2 : 0) as 0 | 2, 13.5).scale(1.25, 1, 1.25);
      b.add(g, 'steel', xf(p.x, p.y, p.z, deg * D, -Math.PI / 2 - 0.02), Surf.Steel, { col: cyl(0.44, 0.44, 11, 10).translate(0, 5.4, 0) });
    });
    s.lig('L', ...(polar(7.2, 166, 29.35).toArray() as P3), [0, 60, 0]);
    drawer(240, 33.9, 6.6);
    s.knob(...(polar(13.9, 247, 33.9).toArray() as P3), 247 * D + Math.PI - 1.2);

    // --- 5. carousels, then thread
    carousel(b, 35.0, 3, 6.6, 0.5, 0.5);
    carousel(b, 37.3, 3, 6.2, -0.62, 1.2);
    drawer(30, 38.4, 5.8);
    s.lig('M', ...(polar(13.4, 30, 38.4).toArray() as P3), [0, 60, 0]);
    pan(b, s, ...(polar(8.6, 120, 60).toArray() as P3), 21, 1.9, { x: 1.1, z: 1.1, period: 5.4, phase: 0.1 });
    pan(b, s, ...(polar(9, 165, 62).toArray() as P3), 21.2, 1.9, { x: 1.2, z: 0.8, period: 6, phase: 0.6 });
    slider(210, 42.6, 5.2, 0.2, 6.6); drawer(240, 44.4, 6); slider(270, 46, 5.2, 0.6, 6.4);
    s.lig('N', ...(polar(13.2, 240, 44.4).toArray() as P3), [0, 60, 0]);

    // --- the lamp head
    b.add(turned([[1, 46.6], [4.9, 46.6], [5.4, 46.9], [5.4, 47.3], [5.1, 47.5], [1, 47.5]], 44), 'enamel', xf(), E);
    b.add(turned([[1, 46.62], [4.2, 46.3], [3.6, 45.4], [1.4, 44.8]], 40), 'brass');
    s.knob(2.2, 47.5, -2.4, 2.4, true);

    s.thread([
      polar(12.4, 6, 0), polar(12.6, 30, 1.5), polar(12.6, 60, 3.1), polar(12.6, 90, 4.7), polar(12.6, 120, 6.3), polar(12.6, 150, 7.9), polar(12.6, 180, 9.5), polar(12.2, 208, 11.1),
      polar(7.6, 226, 12.5), polar(2.8, 270, 14.1), polar(7.7, 318, 15.9), polar(12.2, 330, 17.4), polar(12.4, 357, 18.6), polar(11.4, 24, 18.7), polar(10.2, 53, 21.6), polar(11.4, 82, 24.4), polar(12, 94, 24.4),
      polar(9.6, 116, 25.9), polar(9.4, 141, 27.5), polar(9.4, 166, 29.1), polar(9.4, 191, 30.8), polar(10, 216, 32.4), polar(12.4, 240, 33.9),
      polar(8.6, 262, 35.3), polar(8, 330, 35.4), polar(7.6, 20, 37.6), polar(8, 80, 37.7), polar(8.6, 120, 39.3), polar(9, 165, 41), polar(12.4, 208, 42.6), polar(12.4, 240, 44.4), polar(11.6, 268, 46), polar(4.4, 262, 47.5), V(1.2, 47.5, -1),
    ].map((p) => p.toArray() as P3));

    // --- light boxes, then every other drawer in the building
    for (const [deg, y] of [[60, 10.5], [270, 5], [240, 20.5], [30, 28.5], [300, 28], [150, 36.5], [330, 41.5], [90, 45]]) {
      claim(deg, y); claim(deg, y + 2.2); claim(deg, y - 2.2);
      const p = polar(R - 0.1, deg, y); b.use('lightbox', xf(p.x, y, p.z, deg * D + Math.PI, 0, 0, 0.8));
    }
    for (let i = 0; i < 12; i++) for (let y = -24.8; y < 62; y += 3.1) {
      if (used.has(key(i * 30, y))) continue;
      const near = r() < 0.12 ? 0.8 + r() * 1.6 : r() < 0.3 ? r() * 0.5 : 0.04;
      b.use('drawer' + Math.floor(r() * 5), wall(i * 30, y, near), near > 0.6);
      if (near > 1.6) b.use('l0far', xf(polar(R - 0.3, i * 30).x, y + 0.92, polar(R - 0.3, i * 30).z, r() * 6, 0, 0, 0.42), false);
    }
    // cords strung across the well
    for (let i = 0; i < 9; i++) {
      const a = r() * 360, y = 4 + i * 5.2, p = polar(R, a, y), q = polar(R, a + 120 + r() * 100, y + 3 + r() * 5);
      b.add(sweep(spline([p.toArray() as P3, [(p.x + q.x) * 0.5, (p.y + q.y) / 2 - 2.4, (p.z + q.z) * 0.5], q.toArray() as P3]), 0.05, 30, 5), 'thread', xf(), null, { over: { glow: 0.08 } });
    }
    b.add(merge([placed(ring(12, 0.3, 60, 8), xf(0, 60, 0, 0, Math.PI / 2)), placed(block(24, 0.5, 0.5, 0.1), xf(0, 60, 0)), placed(block(0.5, 0.5, 24, 0.1), xf(0, 60, 0))]), 'iron', xf());
    s.killY = -19;
  },
};
