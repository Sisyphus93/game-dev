import { clamp, noise3, rng } from '../core/math';
import { ellipsoid, smax, smin, type SDF } from './sdf';
import { crown, SHAPE, type ToothKind } from './teeth';

/** A point on a dental arch with its tangent, by signed arc length from the midline. */
export class Arch {
  pts: { x: number; z: number; s: number }[] = [];
  length: number;
  constructor(public w: number, public d: number, public legs: number, public zOff: number) {
    const raw: { x: number; z: number }[] = [];
    for (let i = 4; i >= 1; i--) raw.push({ x: -w, z: zOff - (legs * i) / 4 });
    for (let i = 0; i <= 36; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 36;
      raw.push({ x: w * Math.sin(a), z: zOff + d * Math.cos(a) });
    }
    for (let i = 1; i <= 4; i++) raw.push({ x: w, z: zOff - (legs * i) / 4 });
    let s = 0;
    raw.forEach((p, i) => {
      if (i) s += Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z);
      this.pts.push({ ...p, s });
    });
    this.length = s;
    for (const p of this.pts) p.s -= s / 2;
  }
  at(s: number) {
    const P = this.pts;
    let i = 0;
    while (i < P.length - 2 && P[i + 1].s < s) i++;
    const a = P[i], b = P[i + 1], t = clamp((s - a.s) / (b.s - a.s), 0, 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, a: Math.atan2(-(b.z - a.z), b.x - a.x) };
  }
  dist(x: number, z: number) {
    let best = 1e9;
    const P = this.pts;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const q = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
      if (q < best) best = q;
    }
    return Math.sqrt(best);
  }
}

const HALF: ToothKind[] = ['i1', 'i2', 'c', 'm1', 'm2'];

export interface JawSpec {
  upper: boolean;
  seed: number;
  /** Tooth slots (0–9, left to right) broken off or never cast. */
  missing: number[];
  /** Horseshoe: no floor inside the arch, so it can be walked through on end. */
  open?: boolean;
}

/** Overall footprint of a cast, used by stage layout. */
export const JAW = { w: 7.1, d: 6, top: 2.28, gum: 1.5 };

/**
 * A trimmed orthodontic study model: angled plaster base, gum roll, ten milk teeth.
 * Column-dependent work is cached because the mesher walks y innermost.
 */
export function jawCast(spec: JawSpec): SDF {
  const r = rng(spec.seed);
  const arch = new Arch(2.62, 3.15, 1.35, -0.45);
  const k = 1.3;
  const teeth: { x: number; z: number; ca: number; sa: number; kind: ToothKind; y: number; tilt: number }[] = [];
  for (const side of [-1, 1]) {
    let s = 0;
    HALF.forEach((kind, i) => {
      const w = SHAPE[kind].w * 2 * k * 0.97;
      const p = arch.at(side * (s + w / 2));
      s += w;
      const slot = side < 0 ? 4 - i : 5 + i;
      const jy = (r() - 0.5) * 0.14, ja = (r() - 0.5) * 0.24, jt = (r() - 0.5) * 0.18;
      if (spec.missing.includes(slot)) return;
      const a = p.a + ja;
      teeth.push({ x: p.x, z: p.z, ca: Math.cos(a), sa: Math.sin(a), kind, y: JAW.gum - 0.06 + jy, tilt: jt });
    });
  }
  // trimmed base outline as half-planes
  const poly: [number, number][] = spec.upper
    ? [[-3.3, -2.5], [3.3, -2.5], [3.55, -1.3], [2.7, 1.7], [0, 3.35], [-2.7, 1.7], [-3.55, -1.3]]
    : [[-3.3, -2.5], [3.3, -2.5], [3.55, -1.3], [2.75, 1.7], [1.35, 3.1], [-1.35, 3.1], [-2.75, 1.7], [-3.55, -1.3]];
  const planes = poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const nx = q[1] - p[1], nz = p[0] - q[0], l = Math.hypot(nx, nz);
    return [nx / l, nz / l, (nx * p[0] + nz * p[1]) / l];
  });
  const ox = r() * 50;

  let cx = NaN, cz = NaN, da = 0, db = 0, inner = 0;
  let near: typeof teeth = [];
  return (x, y, z) => {
    if (x !== cx || z !== cz) {
      cx = x; cz = z;
      da = arch.dist(x, z);
      db = -1e9;
      for (const p of planes) db = Math.max(db, x * p[0] + z * p[1] - p[2]);
      const q = 1 - (x / arch.w) ** 2;
      const inside = Math.abs(x) < arch.w && z < arch.zOff + arch.d * Math.sqrt(Math.max(0, q));
      inner = (inside ? -da : da) + 0.98;
      near = teeth.filter((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 1.1);
    }
    let d = smax(db, Math.abs(y - 0.48) - 0.48, 0.1);
    const ridge = (Math.hypot(da / 0.78, (y - 0.92) / 0.68) - 1) * 0.68;
    d = smin(d, ridge, 0.34);
    if (spec.open) d = smax(d, -inner, 0.2);
    else if (spec.upper) d = smax(d, -ellipsoid(x, y, z, 0, 1.75, -0.7, 1.75, 1.35, 2.5), 0.22);
    for (const t of near) {
      const px = x - t.x, pz = z - t.z, py = y - t.y;
      const lx = (px * t.ca - pz * t.sa) / k, lz = (px * t.sa + pz * t.ca) / k;
      d = smin(d, crown(t.kind, lx + py * t.tilt * 0.4, py / k, -lz) * k, 0.055);
    }
    if (d < 0.25 && d > -0.25) {
      d += noise3(x * 1.1 + ox, y * 1.1, z * 1.1) * 0.035 + noise3(x * 4.7 + ox, y * 4.7, z * 4.7) * 0.012;
    }
    return d;
  };
}

/** Nineteen's gums: a hand-carved vulcanite denture base with empty sockets. */
export const MOUTH = { arch: new Arch(1.92, 2.25, 0.95, -0.2), k: 0.94 };

export function mouthSlots() {
  const out: { x: number; z: number; a: number; kind: ToothKind }[] = [];
  const { arch, k } = MOUTH;
  const half = HALF.map((kind) => ({ kind, w: SHAPE[kind].w * 2 * k * 0.99 }));
  const total = half.reduce((a, b) => a + b.w, 0);
  let s = -total;
  for (const h of [...half].reverse()) { const p = arch.at(s + h.w / 2); out.push({ x: p.x, z: p.z, a: p.a, kind: h.kind }); s += h.w; }
  for (const h of half) { const p = arch.at(s + h.w / 2); out.push({ x: p.x, z: p.z, a: p.a, kind: h.kind }); s += h.w; }
  return out;
}

export function denture(seed: number): SDF {
  const slots = mouthSlots();
  const { arch } = MOUTH;
  let cx = NaN, cz = NaN, da = 0, sock = 0;
  return (x, y, z) => {
    if (x !== cx || z !== cz) {
      cx = x; cz = z;
      da = arch.dist(x, z);
      sock = 1e9;
      for (const t of slots) sock = Math.min(sock, Math.hypot(x - t.x, z - t.z));
    }
    // bulging root eminences over each socket
    const swell = 0.1 * Math.exp(-(sock * sock) / 0.05);
    let d = (Math.hypot(da / (0.52 + swell), (y + 0.34) / 0.52) - 1) * 0.5;
    d = smin(d, (Math.hypot(da / 0.78, (y + 0.72) / 0.3) - 1) * 0.3, 0.3);
    d = smax(d, -(Math.hypot(sock, (y - 0.12) / 0.9) - 0.2), 0.08);
    return d + noise3(x * 2.4 + seed, y * 2.4, z * 2.4) * 0.03 + noise3(x * 8, y * 8 + seed, z * 8) * 0.008;
  };
}
