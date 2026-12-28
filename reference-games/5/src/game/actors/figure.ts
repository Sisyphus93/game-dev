import { TAU, noise3 } from '../core/math';
import type { Geo } from '../geo/kit';
import { cone, cyl, ell, sculptRig, smax, smin, sphere, surfaceNets, type BoneDef, type Lump, type Sdf } from '../geo/sdf';

/**
 * No. 6. Pinch-pot torso, coil-built limbs, a slip-cast head with its mould seam left on,
 * and a hanging loop at the crown as if someone meant to string it up.
 * Faces +Z, feet at the origin, 1.3 units tall. Left is +X.
 */
export const BONES: BoneDef[] = [
  { name: 'hips', parent: -1, x: 0, y: 0.44, z: 0 },
  { name: 'spine', parent: 0, x: 0, y: 0.56, z: 0 },
  { name: 'chest', parent: 1, x: 0, y: 0.7, z: 0 },
  { name: 'head', parent: 2, x: 0, y: 0.86, z: 0 },
  { name: 'armL', parent: 2, x: 0.13, y: 0.775, z: 0 },
  { name: 'foreL', parent: 4, x: 0.285, y: 0.66, z: 0.0 },
  { name: 'handL', parent: 5, x: 0.41, y: 0.53, z: 0.01 },
  { name: 'armR', parent: 2, x: -0.13, y: 0.775, z: 0 },
  { name: 'foreR', parent: 7, x: -0.285, y: 0.66, z: 0.0 },
  { name: 'handR', parent: 8, x: -0.41, y: 0.53, z: 0.01 },
  { name: 'legL', parent: 0, x: 0.085, y: 0.42, z: 0 },
  { name: 'shinL', parent: 10, x: 0.095, y: 0.235, z: 0.006 },
  { name: 'footL', parent: 11, x: 0.1, y: 0.055, z: 0 },
  { name: 'legR', parent: 0, x: -0.085, y: 0.42, z: 0 },
  { name: 'shinR', parent: 13, x: -0.095, y: 0.235, z: 0.006 },
  { name: 'footR', parent: 14, x: -0.1, y: 0.055, z: 0 },
];
export const B = Object.fromEntries(BONES.map((b, i) => [b.name, i])) as Record<string, number>;

/** a limb wound from a clay coil: the ridges are the coil */
const coilLimb = (a: BoneDef, b: BoneDef, r1: number, r2: number, turns: number): Sdf => {
  const base = cone(a.x, a.y, a.z, b.x, b.y, b.z, r1, r2);
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, dd = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const t = ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / dd;
    const ang = Math.atan2(z - a.z - dz * t, x - a.x - dx * t);
    return base(x, y, z) - 0.0065 * Math.cos((t * turns + ang / TAU) * TAU);
  };
};

const J = (n: string) => BONES[B[n]];

export function bodyRig(cell = 0.0215) {
  const L: Lump[] = [
    { b: B.hips, f: ell(0, 0.47, 0, 0.165, 0.135, 0.145) },
    { b: B.spine, f: ell(0, 0.58, 0, 0.148, 0.13, 0.128) },
    { b: B.chest, f: cone(0, 0.67, 0, 0, 0.775, 0, 0.128, 0.088) },
    { b: B.head, f: cone(0, 0.8, 0, 0, 0.9, 0.004, 0.058, 0.06), k: 0.05 },
  ];
  for (const s of ['L', 'R']) {
    L.push({ b: B['arm' + s], f: coilLimb(J('arm' + s), J('fore' + s), 0.05, 0.044, 5), k: 0.045 });
    L.push({ b: B['fore' + s], f: coilLimb(J('fore' + s), J('hand' + s), 0.043, 0.038, 5), k: 0.03 });
    const h = J('hand' + s), sg = s === 'L' ? 1 : -1;
    L.push({ b: B['hand' + s], f: ell(h.x + 0.03 * sg, h.y - 0.03, h.z, 0.05, 0.055, 0.042), k: 0.03 });
    L.push({ b: B['hand' + s], f: cone(h.x + 0.012 * sg, h.y - 0.02, h.z + 0.02, h.x + 0.01 * sg, h.y - 0.05, h.z + 0.072, 0.019, 0.015), k: 0.02 });
    L.push({ b: B['leg' + s], f: coilLimb(J('leg' + s), J('shin' + s), 0.068, 0.056, 5), k: 0.055 });
    L.push({ b: B['shin' + s], f: coilLimb(J('shin' + s), J('foot' + s), 0.055, 0.05, 5), k: 0.03 });
    const f = J('foot' + s);
    L.push({ b: B['foot' + s], f: ell(f.x, 0.05, f.z + 0.042, 0.06, 0.05, 0.1), k: 0.035 });
  }
  // thumb dents where the pinch-pot torso was squeezed
  const dents = [[0.1, 0.6, 0.12, 0.07], [-0.12, 0.52, 0.1, 0.07], [0.02, 0.5, -0.16, 0.08], [-0.08, 0.66, -0.12, 0.06], [0.16, 0.5, -0.04, 0.06]];
  return sculptRig(L, 0.06, [-0.56, -0.02, -0.24], [0.56, 0.96, 0.26], cell, (d, x, y, z) => {
    for (const q of dents) d = smax(d, -(Math.hypot(x - q[0] * 1.32, y - q[1], z - q[2] * 1.32) - q[3]), 0.03);
    d = Math.max(d, -y + 0.004);
    return d + noise3(x * 13, y * 13, z * 13) * 0.0035;
  }, 0.03);
}

/** Head is separate so first person can swap it for a shadow-only proxy. Origin at the neck. */
export function headGeo(cell = 0.0165, faceless = false): Geo {
  const skull = ell(0, 0.235, 0.012, 0.205, 0.215, 0.198), jaw = ell(0, 0.13, 0.045, 0.135, 0.105, 0.125);
  const nose = cone(0, 0.225, 0.19, 0, 0.19, 0.228, 0.016, 0.024);
  const loop: Sdf = (x, y, z) => { const a = Math.hypot(x, y - 0.487) - 0.042; return Math.hypot(a, z) - 0.0135; };
  const eyeL = cone(0.076, 0.248, 0.13, 0.079, 0.25, 0.26, 0.026, 0.031), eyeR = cone(-0.078, 0.243, 0.13, -0.082, 0.244, 0.26, 0.027, 0.032);
  const mouth = cone(-0.026, 0.128, 0.19, 0.03, 0.123, 0.19, 0.0075, 0.009);
  const f: Sdf = (x, y, z) => {
    let d = smin(skull(x, y, z), jaw(x, y, z), 0.09);
    if (!faceless) d = smin(d, nose(x, y, z), 0.032);
    // mould seam: ear to ear over the crown
    d -= 0.0055 * Math.exp(-Math.pow((z - 0.0) / 0.007, 2)) * (y > 0.1 ? 1 : 0);
    if (faceless) {
      // what she does when it isn't right: one thumb, pressed until the face is gone
      const q = Math.hypot(x * 1.12, (y - 0.205) * 0.94, z - 0.315) - 0.176;
      d = smax(d, -q, 0.035);
      const rr = Math.hypot(x * 1.2, (y - 0.2) * 0.95), a = Math.atan2(y - 0.2, x);
      if (z > 0.04 && rr < 0.15) d += 0.0042 * Math.sin(rr * 330 + a * 2 + noise3(x * 9, y * 9, 3) * 3) * (1 - rr / 0.15);
    } else {
      d = smax(d, -eyeL(x, y, z), 0.008);
      d = smax(d, -eyeR(x, y, z), 0.008);
      d = smax(d, -mouth(x, y, z), 0.006);
    }
    d = smin(d, loop(x, y, z), 0.014);
    return d + noise3(x * 11, y * 11 + 4, z * 11) * 0.0028;
  };
  return surfaceNets(f, [-0.25, -0.02, -0.24], [0.25, 0.56, 0.28], cell);
}

/** Bodies of the five before. Dried where they stood. */
export function siblingGeo(pose: 0 | 1 | 2, cell = 0.034): Geo {
  const parts: [Sdf, number][] = [];
  const add = (f: Sdf, k = 0.05) => parts.push([f, k]);
  const drop = pose === 2 ? 0.17 : 0;
  add(ell(0, 0.47 - drop, 0, 0.17, 0.14, 0.15));
  add(ell(0, 0.6 - drop, 0, 0.145, 0.14, 0.125));
  add(cone(0, 0.68 - drop, 0, 0, 0.84 - drop, 0, 0.125, 0.062));
  const arm = (s: number, ex: number, ey: number, ez: number, hx: number, hy: number, hz: number) => {
    add(cone(0.13 * s, 0.77 - drop, 0, ex * s, ey - drop, ez, 0.05, 0.044), 0.045);
    add(cone(ex * s, ey - drop, ez, hx * s, hy - drop, hz, 0.043, 0.036), 0.03);
    add(ell(hx * s, hy - drop, hz, 0.045, 0.05, 0.045), 0.03);
  };
  if (pose === 0) { arm(1, 0.22, 0.58, 0.02, 0.24, 0.4, 0.06); arm(-1, 0.22, 0.58, 0.02, 0.24, 0.4, 0.06); }
  else if (pose === 1) { arm(1, 0.27, 0.72, 0.13, 0.2, 0.78, 0.37); arm(-1, 0.27, 0.69, 0.13, 0.17, 0.72, 0.37); }
  else { arm(1, 0.24, 0.66, 0.08, 0.1, 0.86, 0.19); arm(-1, 0.24, 0.66, 0.08, 0.1, 0.86, 0.19); }
  for (const s of [1, -1]) {
    if (pose === 2) { add(cone(0.09 * s, 0.26, 0.02, 0.13 * s, 0.075, 0.24, 0.07, 0.056)); add(cone(0.13 * s, 0.07, 0.24, 0.12 * s, 0.05, -0.02, 0.055, 0.045)); }
    else { add(cone(0.09 * s, 0.42, 0, 0.1 * s, 0.06, 0, 0.068, 0.052)); add(ell(0.105 * s, 0.045, 0.045, 0.06, 0.045, 0.1)); }
  }
  return surfaceNets((x, y, z) => {
    let d = 9;
    for (const [f, k] of parts) d = d > 8 ? f(x, y, z) : smin(d, f(x, y, z), k);
    return Math.max(d, -y + 0.004) + noise3(x * 8, y * 8, z * 8) * 0.006;
  }, [-0.42, -0.04, -0.3], [0.42, 1.0, 0.5], cell);
}

/** Two-part plaster mould half with the figure pressed out of it, numbered. Cavity faces +Z. */
export function mouldHalf(num: number, cavity: boolean): Geo {
  const block: Sdf = (x, y, z) => {
    const a = Math.abs(x) - 1.02 + 0.14, b = Math.abs(y - 1.3) - 1.3 + 0.14, c = Math.abs(z + 0.3) - 0.44 + 0.1;
    return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - 0.12;
  };
  const S = 1.72, oy = 0.2;
  const fig: [Sdf, number][] = [
    [ell(0, oy + 0.55 * S, 0.14, 0.17 * S, 0.24 * S, 0.17 * S), 0.1], [ell(0, oy + 1.06 * S, 0.14, 0.215 * S, 0.225 * S, 0.21 * S), 0.06],
    [cone(0.12 * S, oy + 0.76 * S, 0.14, 0.42 * S, oy + 0.5 * S, 0.14, 0.09, 0.07), 0.05], [cone(-0.12 * S, oy + 0.76 * S, 0.14, -0.42 * S, oy + 0.5 * S, 0.14, 0.09, 0.07), 0.05],
    [cone(0.09 * S, oy + 0.42 * S, 0.14, 0.1 * S, oy + 0.05 * S, 0.14, 0.12, 0.1), 0.06], [cone(-0.09 * S, oy + 0.42 * S, 0.14, -0.1 * S, oy + 0.05 * S, 0.14, 0.12, 0.1), 0.06],
  ];
  const strokes = DIGITS[num] ?? [];
  const cuts: Sdf[] = [];
  for (const s of strokes) for (let i = 0; i + 1 < s.length; i++)
    cuts.push(cone(s[i][0] * 0.7 - 0.35, s[i][1] * 1.1 + 0.75, -0.74, s[i + 1][0] * 0.7 - 0.35, s[i + 1][1] * 1.1 + 0.75, -0.74, 0.075));
  const natch = [sphere(0.82, 2.35, 0.14, 0.09), sphere(-0.82, 2.35, 0.14, 0.09), sphere(0.82, 0.25, 0.14, 0.09), sphere(-0.82, 0.25, 0.14, 0.09)];
  return surfaceNets((x, y, z) => {
    let d = block(x, y, z);
    if (cavity) {
      let c = 9;
      for (const [f, k] of fig) c = c > 8 ? f(x, y, z) : smin(c, f(x, y, z), k);
      d = smax(d, -c, 0.03);
      for (const n of natch) d = smax(d, -n(x, y, z), 0.02);
    }
    for (const c of cuts) d = smax(d, -c(x, y, z), 0.03);
    return d + noise3(x * 2.4, y * 2.4, z * 2.4) * 0.018;
  }, [-1.2, -0.12, -0.92], [1.2, 2.75, 0.3], 0.072);
}

/** single-stroke numerals in a unit box, for stamping */
export const DIGITS: Record<number, [number, number][][]> = {
  1: [[[0.3, 0.8], [0.52, 1], [0.52, 0]]],
  2: [[[0.1, 0.78], [0.3, 0.98], [0.65, 0.98], [0.86, 0.76], [0.74, 0.5], [0.12, 0.02], [0.9, 0.02]]],
  3: [[[0.14, 0.9], [0.5, 1], [0.82, 0.8], [0.74, 0.58], [0.42, 0.52], [0.8, 0.42], [0.86, 0.18], [0.5, 0], [0.12, 0.1]]],
  4: [[[0.7, 0], [0.7, 1], [0.1, 0.32], [0.92, 0.32]]],
  5: [[[0.84, 1], [0.24, 1], [0.18, 0.56], [0.56, 0.62], [0.86, 0.36], [0.68, 0.04], [0.14, 0.06]]],
  6: [[[0.76, 0.96], [0.4, 0.8], [0.18, 0.4], [0.3, 0.04], [0.7, 0.04], [0.84, 0.3], [0.6, 0.52], [0.24, 0.42]]],
};

export { cyl };
