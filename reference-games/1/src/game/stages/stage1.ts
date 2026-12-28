import { rng, xf } from '../core/math';
import { Surf } from '../physics/world';
import { spline } from '../scan/props';
import type { P3, StageDef } from './builder';

const H = Math.PI / 2;

/**
 * I — Impression. A deep walnut drawer of casts, flooded with old alginate.
 * Mostly forward, low steps, one of everything the later stages will ask for.
 */
export const stage1: StageDef = {
  id: 0,
  roman: 'I',
  name: 'Impression',
  line: 'They tied a thread to you and slammed a door. You were meant for a pillow.',
  look: {
    key: { pos: [17, 62, -30], target: [-3, 0, -46], kelvin: 4000, lux: 6.8, angle: 0.8, penumbra: 0.35 },
    practicals: [
      { pos: [10, 8.5, -89], kelvin: 2200, cd: 46, flicker: 0.12 },
      { pos: [-14, 7, -14], kelvin: 10500, cd: 44 },
      { pos: [14.5, 6, -60], kelvin: 9500, cd: 40 },
    ],
    fog: { density: 0.0125, base: -1, fall: 0.045, albedo: [0.8, 0.95, 0.82], g: 0.55, ambient: 0.5 },
    exposure: 0.95, shade: [0.5, 0.78, 0.68], room: 2.2, roomGain: 1, glow: [1.2, 1.6, 2],
  },
  gi: { min: [-19, -4, -96], max: [19, 23, 12], cell: 3.3 },
  her: { mode: 'over', from: 0.52, patience: 1.7 },
  hints: [
    [0, 'WASD to walk. The red thread knows the way.', 'Left thumb walks. The red thread knows the way.'],
    [0.035, 'Space to jump. Hold it to carry further.', 'JUMP. Hold it to carry further.'],
    [0.1, 'Each taut line holds one of her teeth. Walk into the pin to cut it.', 'Each taut line holds one of her teeth. Walk into the pin to cut it.'],
    [0.205, 'Shift to dash. Old plaster gives way.', 'DASH. Old plaster gives way.'],
    [0.3, 'V to look out through your own cavity.', 'CAM to look out through your own cavity.'],
    [0.5, 'She is above you. Keep something between you and the mirror.', 'She is above you. Keep something between you and the mirror.'],
  ],

  build(b, s) {
    const r = rng(101);
    const wood = Surf.Wood;
    // the drawer
    b.box(1.6, 34, 112, xf(-19, 4, -42), 'woodZ', wood, { wob: 0.06 });
    b.box(1.6, 34, 112, xf(19, 4, -42), 'woodZ', wood, { wob: 0.06 });
    b.box(40, 34, 1.6, xf(0, 4, 13), 'woodX', wood, { wob: 0.06 });
    b.box(40, 30, 1.6, xf(0, 0, -97.4), 'woodX', wood, { wob: 0.06 });
    // the drawer above, cracked open: light falls through what is missing
    b.box(12.5, 1, 114, xf(-13.4, 21.4, -42), 'woodZ', wood);
    b.box(8.5, 1, 114, xf(15.6, 21.4, -42), 'woodZ', wood);
    for (let i = 0; i < 9; i++) b.box(42, 0.9, 3.2 + r() * 1.6, xf(0, 22.6, 6 - i * 13.2 + r() * 3, (r() - 0.5) * 0.06), 'woodX', wood);

    // --- start: a ledge and a doorknob
    b.box(12, 4.4, 9, xf(0, -2.2, 5), 'woodX', wood, { r: 0.16 });
    s.knob(-4.6, 0, 5.4, H);
    b.use('crumbs', xf(3, 0, 5), false).use('crumbs', xf(1, 0, 2, 2), false);
    b.use('silver', xf(4.1, 0, 7.2, 1), true).use('silver', xf(4.3, 0.3, 7.0, 2), true);

    const J = (id: string, x: number, y: number, z: number, ry: number, rx = 0, rz = 0) => b.use(id, xf(x, y, z, ry, rx, rz));
    J('l0', 0.4, -2.62, -4.3, Math.PI);
    J('l1', 3.1, -2.3, -11.9, 2.7);
    J('l0r', -1.4, -1.85, -18.6, -2.75);
    s.lig('A', 3.0, -1.35, -12.1);

    // --- first divider, with a notch sealed in plaster
    b.box(40, 6.2, 1.5, xf(0, -1.5, -25.6), 'woodX', wood);
    b.box(14, 5.6, 1.5, xf(-13.3, 4.4, -25.6), 'woodX', wood);
    b.box(20.5, 5.6, 1.5, xf(8.4, 4.4, -25.6), 'woodX', wood);
    J('u0', -4.2, -0.75, -22, -2.9);
    const seal = s.plaster(-4.05, 1.6, -25.6, [2.05, 1.75, 0.7], 0, 18, 'plasterWhite');
    J('l2', -4.4, -2.3, -30.4, Math.PI);
    s.lig('B', -4.4, 1.62, -26.1, [-6, 34, -28], seal);
    s.vial(-7.1, -0.75, -30.6);

    // --- an explorer lies across the gap: the first curved rail
    b.rail(spline([[-4.6, -0.5, -31.6], [-3.4, 0.25, -34.6], [-0.4, 0.75, -38.2], [3.4, 1.0, -41.6], [5.4, 1.25, -45.4], [4.4, 1.55, -49.6]]), (t) => 0.4 - 0.12 * Math.abs(t - 0.5), 'steel', Surf.Steel, 70, 14);
    J('l0', 8.9, -2.9, -39.4, 1.4);
    s.lig('C', 9.2, -0.4, -39.5);
    b.box(7.6, 5.8, 3.6, xf(4.1, -1.5, -51.2), 'woodX', wood, { r: 0.14 });
    s.knob(6.6, 1.4, -51.2, -1.15);
    b.box(16, 9, 1.4, xf(-7.6, 0.4, -51.4), 'woodX', wood);
    b.box(12, 9, 1.4, xf(13.9, 0.4, -51.4), 'woodX', wood);

    // --- a boxwood rule, through a tunnel of horseshoe casts
    J('u1', 2.8, -1.55, -56.8, 0.35);
    b.use('rule', xf(0.2, 0.9, -69.4, H - 0.09, 0, 0.012));
    [[-62.2, 0.02, 1.36], [-66.6, -0.08, 1.44], [-71.2, 0.06, 1.38], [-75.8, -0.04, 1.5]].forEach(([z, ry, k], i) => b.use(i % 2 ? 'h0r' : 'h0', xf(0.2 + (z + 69) * 0.09, 1.7, z, ry, -H, 0, k)));
    J('l1', 8.8, -1.15, -66.6, -1.2);
    J('u0', 11.6, 0.7, -73.4, -2);
    s.lig('D', 11.4, 2.15, -73.4);
    s.vial(-0.4, 1.1, -78.2);

    // --- the heap, and the way out
    J('l0', -3.2, -0.75, -83.2, 2.6);
    J('u1', 1.6, 1.0, -86.6, -2.2);
    J('l2r', -2.6, 2.7, -90.3, 2.9);
    J('l1', 4.2, -1.8, -84.4, 0.7);
    J('u0', -7.6, -0.6, -90, 1.1);
    b.box(14, 9.5, 3.6, xf(2.6, 1.2, -94.8), 'woodX', wood, { r: 0.14 });
    s.knob(3.8, 5.95, -95, 0.15, true);

    // --- the rest of the town
    const P: P3[] = [
      [-0.6, 0, 5], [0, 0, 1.4], [0.4, -0.4, -4.3], [3.0, 0, -11.9], [-1.2, 0.5, -18.6], [-4, 1.6, -22.4], [-4.05, 1.65, -25.6], [-4.4, 0, -30.2],
      [-3.4, 0.7, -34.6], [-0.4, 1.2, -38.2], [3.4, 1.4, -41.6], [5.3, 1.7, -45.6], [4.2, 1.5, -51], [2.8, 0.8, -56.6], [1.2, 1.1, -61], [0.2, 1.1, -69], [-0.8, 1.1, -79.4],
      [-3, 1.6, -83.2], [1.4, 3.2, -86.6], [-2.2, 5, -90.4], [0.8, 6, -94.4], [3.6, 6, -94],
    ];
    s.thread(P);
    const far = (x: number, z: number) => Math.min(...P.map((p, i) => {
      const q = P[Math.min(P.length - 1, i + 1)], dx = q[0] - p[0], dz = q[2] - p[2], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[2]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - p[0] - dx * t, z - p[2] - dz * t);
    }));
    const ids = ['l0', 'l1', 'l2', 'u0', 'u1'];
    for (let z = 8; z > -95; z -= 7.2) for (const x of [-14.2, -7.4, 7.6, 14.3]) {
      const px = x + (r() - 0.5) * 1.6, pz = z + (r() - 0.5) * 2, d = far(px, pz);
      if (d < 6.2 || Math.abs(pz + 25.6) < 4 || Math.abs(pz + 51.4) < 4) continue;
      if (Math.hypot(px - 8.9, pz + 39.4) < 7 || Math.hypot(px - 8.8, pz + 66.6) < 6.5 || Math.hypot(px - 11.6, pz + 73.4) < 6.5) continue;
      const id = ids[Math.floor(r() * 5)], tone = r() < 0.16 ? 'w' : r() < 0.2 ? 'r' : '', lod = d > 9.5 && !tone ? 'far' : tone;
      const y = -3.2 + r() * 0.9;
      b.use(id + lod, xf(px, y, pz, r() * 6.28, (r() - 0.5) * 0.12, (r() - 0.5) * 0.12));
      if (r() < 0.5 && Math.abs(px) > 10) b.use(ids[Math.floor(r() * 5)] + 'far', xf(px + (r() - 0.5), y + 2.1, pz + (r() - 0.5), r() * 6.28, (r() - 0.5) * 0.14, (r() - 0.5) * 0.14));
    }
    // casts shelved high along the walls, watching
    for (let z = 6; z > -92; z -= 6.4) for (const q of [-1, 1]) {
      if (r() < 0.25) continue;
      b.use(ids[Math.floor(r() * 5)] + 'far', xf(q * 16.6, 9.7, z + (r() - 0.5) * 2, -q * H + (r() - 0.5) * 0.7, 0.05, 0));
    }
    for (const q of [-1, 1]) b.box(5.4, 0.6, 108, xf(q * 16, 9.3, -42), 'woodZ', wood);
    b.use('tool1', xf(-13, 0.4, -40, 0.6, H - 0.15)).use('tool2', xf(12, 0.2, -12, -0.4, H - 0.2)).use('tool0', xf(-12, 1.4, -66, 0.3, -H + 0.3));
    b.use('bottle1', xf(-11.6, -3, -18.5, 1.1)).use('bottle0', xf(13, -3, -21, -0.8)).use('bottle2', xf(-12.5, -3, -58, 0.8));

    s.goo = { y: -2.15, kind: 'goo', mesh: null as never };
    s.killY = -4;
  },
};
