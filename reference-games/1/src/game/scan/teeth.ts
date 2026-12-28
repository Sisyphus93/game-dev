import { clamp, noise3, rng, smooth } from '../core/math';
import { ball, ellipsoid, limb, smax, smin, superellipse, type SDF } from './sdf';

/** Universal numbering for the twenty milk teeth. T, the lower right second molar, is you. */
export const LETTERS = 'ABCDEFGHIJKLMNOPQRST'.split('');
export type ToothKind = 'm2' | 'm1' | 'c' | 'i2' | 'i1';
const ORDER: ToothKind[] = ['m2', 'm1', 'c', 'i2', 'i1', 'i1', 'i2', 'c', 'm1', 'm2'];
export const kindOf = (letter: string): ToothKind => ORDER[LETTERS.indexOf(letter) % 10];

interface Shape { w: number; d: number; h: number }
/** Half width, half depth, crown height. */
export const SHAPE: Record<ToothKind, Shape> = {
  i1: { w: 0.3, d: 0.2, h: 0.62 },
  i2: { w: 0.25, d: 0.19, h: 0.56 },
  c: { w: 0.29, d: 0.26, h: 0.68 },
  m1: { w: 0.38, d: 0.32, h: 0.54 },
  m2: { w: 0.44, d: 0.37, h: 0.56 },
};

/** Crown only. Cervix sits at y = 0, biting edge points up. */
export function crown(kind: ToothKind, x: number, y: number, z: number): number {
  const s = SHAPE[kind];
  const t = clamp(y / s.h, 0, 1);
  if (kind === 'i1' || kind === 'i2') {
    const hw = s.w * (0.72 + 0.28 * smooth(0, 0.7, t));
    const hd = s.d * (1 - 0.84 * Math.pow(t, 1.15));
    // labial face leans in as it rises
    const side = superellipse(x, z - 0.05 * t * t, hw, Math.max(0.03, hd), 2.7);
    return smax(smax(side, y - s.h + 0.05 * Math.pow(Math.abs(x) / s.w, 3), 0.05), -y - 0.12, 0.05);
  }
  if (kind === 'c') {
    const tip = 1 - 0.9 * Math.pow(smooth(0.42, 1.02, t), 1.1);
    const hw = s.w * (0.76 + 0.24 * smooth(0, 0.45, t)) * tip;
    const hd = s.d * (0.86 + 0.14 * smooth(0, 0.3, t)) * tip;
    return smax(smax(superellipse(x, z, Math.max(0.03, hw), Math.max(0.03, hd), 2.3), y - s.h, 0.05), -y - 0.12, 0.05);
  }
  const b = 0.77 + 0.23 * smooth(0, 0.4, t) - 0.13 * smooth(0.55, 1, t);
  const side = superellipse(x, z, s.w * b, s.d * b, 3);
  let top = s.h * 0.72;
  const u = x / s.w, v = z / s.d;
  const bump = (cx: number, cz: number, a: number, r: number) => a * Math.exp(-((u - cx) ** 2 + (v - cz) ** 2) / (r * r));
  top += s.h * (bump(-0.5, -0.5, 0.3, 0.42) + bump(0.5, -0.46, 0.27, 0.42) + bump(-0.52, 0.5, 0.28, 0.4) + bump(0.36, 0.55, 0.25, 0.36));
  if (kind === 'm2') top += s.h * bump(0.82, 0.12, 0.2, 0.32);
  top -= s.h * 0.1 * Math.exp(-(v * v) / 0.02) * smooth(0.9, 0.2, Math.abs(u));
  return smax(smax(side, y - top, 0.09), -y - 0.12, 0.05);
}

/** A whole extracted milk tooth, roots and all. Used on T's string and in Nineteen's gums. */
export function looseTooth(kind: ToothKind): SDF {
  const s = SHAPE[kind];
  return (x, y, z) => {
    let d = crown(kind, x, y, z);
    if (kind === 'm1' || kind === 'm2') {
      const k = s.w;
      for (const q of [-1, 1]) {
        d = smin(d, limb(x, y, z, q * k * 0.42, 0.02, 0, q * k * 0.78, -0.3, 0, k * 0.42, k * 0.27), 0.09);
        d = smin(d, limb(x, y, z, q * k * 0.78, -0.3, 0, q * k * 0.62, -0.62, 0, k * 0.27, k * 0.12), 0.05);
      }
    } else {
      d = smin(d, limb(x, y, z, 0, 0.02, 0, 0.03, -0.62, -0.03, s.w * 0.66, 0.06), 0.1);
    }
    return d + noise3(x * 7, y * 7, z * 7) * 0.006;
  };
}

/** Rig landmarks for T, in model space. Feet at y = 0, facing +z. */
export const RIG = {
  cervix: 0.5,
  eye: [0.075, 0.8, 0.33] as const,
  hip: [0.14, 0.5] as const,
  knee: [0.255, 0.275] as const,
  tip: [0.215, 0.04] as const,
};

/**
 * T: a lower second milk molar. Two splayed roots for legs and one cavity,
 * slightly off centre, that does the work of an eye.
 */
export const toothT: SDF = (x, y, z) => {
  const sc = 1.0;
  let d = crown('m2', x / sc, (y - RIG.cervix) / sc, z / sc) * sc;
  // a crown a little too heavy for its legs
  d = smin(d, ellipsoid(x, y, z, 0, RIG.cervix + 0.27, 0, 0.42, 0.26, 0.355), 0.06);
  for (const s of [-1, 1]) {
    const [hx, hy] = RIG.hip, [kx, ky] = RIG.knee, [tx, ty] = RIG.tip;
    let l = limb(x, y, z, s * hx, hy + 0.03, 0, s * kx, ky, 0.005, 0.158, 0.105);
    l = smin(l, limb(x, y, z, s * kx, ky, 0.005, s * tx, ty + 0.01, 0.015, 0.105, 0.05), 0.05);
    d = smin(d, l, 0.08);
  }
  const [ex, ey, ez] = RIG.eye;
  let hole = ball(x, y, z, ex, ey, ez + 0.02, 0.105);
  hole = smin(hole, ball(x, y, z, ex - 0.045, ey - 0.055, ez, 0.06), 0.05);
  hole = smin(hole, ball(x, y, z, ex - 0.01, ey, ez - 0.13, 0.075), 0.06);
  d = smax(d, -hole, 0.028);
  return d + noise3(x * 6, y * 6, z * 6) * 0.005;
};

/** One cell of a Voronoi shatter, intersected with any sculpt: real broken pieces, not decals. */
export function shard(sdf: SDF, seeds: [number, number, number][], i: number): SDF {
  const [ax, ay, az] = seeds[i];
  const planes = seeds.filter((_, j) => j !== i).map(([bx, by, bz]) => {
    const nx = bx - ax, ny = by - ay, nz = bz - az, l = Math.hypot(nx, ny, nz);
    return [nx / l, ny / l, nz / l, (nx * (ax + bx) + ny * (ay + by) + nz * (az + bz)) / (2 * l)];
  });
  return (x, y, z) => {
    let d = sdf(x, y, z);
    for (const p of planes) d = Math.max(d, x * p[0] + y * p[1] + z * p[2] - p[3] + 0.006);
    return d;
  };
}

export function toothSeeds(n: number, seed = 7): [number, number, number][] {
  const r = rng(seed);
  const out: [number, number, number][] = [[-0.21, 0.18, 0.01], [0.22, 0.2, 0.01]];
  while (out.length < n) {
    const p: [number, number, number] = [(r() - 0.5) * 0.7, 0.45 + r() * 0.6, (r() - 0.5) * 0.55];
    if (out.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 0.2)) out.push(p);
  }
  return out;
}
