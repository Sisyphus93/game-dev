/** Shared maths: rng, noise, damping, blackbody colour, and the stop-motion clock. */

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % TAU;
  return (a < 0 ? a + TAU : a) - Math.PI;
};
export const dampAngle = (a: number, b: number, lambda: number, dt: number) =>
  a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));

export type Rng = () => number;
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = new Uint8Array(512);
{
  const r = makeRng(6151);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const grad = (h: number, x: number, y: number, z: number) => {
  const g = h & 15;
  const u = g < 8 ? x : y;
  const v = g < 4 ? y : g === 12 || g === 14 ? x : z;
  return (g & 1 ? -u : u) + (g & 2 ? -v : v);
};
/** Perlin gradient noise, roughly -1..1 */
export function noise3(x: number, y: number, z: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  x -= X; y -= Y; z -= Z;
  const xi = X & 255, yi = Y & 255, zi = Z & 255;
  const u = x * x * x * (x * (x * 6 - 15) + 10);
  const v = y * y * y * (y * (y * 6 - 15) + 10);
  const w = z * z * z * (z * (z * 6 - 15) + 10);
  const A = PERM[xi] + yi, AA = PERM[A] + zi, AB = PERM[A + 1] + zi;
  const B = PERM[xi + 1] + yi, BA = PERM[B] + zi, BB = PERM[B + 1] + zi;
  return lerp(
    lerp(lerp(grad(PERM[AA], x, y, z), grad(PERM[BA], x - 1, y, z), u), lerp(grad(PERM[AB], x, y - 1, z), grad(PERM[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(PERM[AA + 1], x, y, z - 1), grad(PERM[BA + 1], x - 1, y, z - 1), u), lerp(grad(PERM[AB + 1], x, y - 1, z - 1), grad(PERM[BB + 1], x - 1, y - 1, z - 1), u), v),
    w,
  );
}
export function fbm(x: number, y: number, z: number, oct = 3): number {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x, y, z);
    x = x * 2.03 + 11.7; y = y * 2.03 + 3.1; z = z * 2.03 + 7.9;
    a *= 0.5;
  }
  return s;
}

/* ---------- Blackbody: integrate Planck's law against CIE 1931 (Wyman et al. fits) ---------- */
const lobe = (x: number, m: number, a: number, b: number) => {
  const t = (x - m) / (x < m ? a : b);
  return Math.exp(-0.5 * t * t);
};
const kCache = new Map<number, [number, number, number]>();
/** Linear-sRGB colour of a blackbody at K, normalised to luminance 1. */
export function kelvin(K: number): [number, number, number] {
  const hit = kCache.get(K);
  if (hit) return hit;
  let X = 0, Y = 0, Z = 0;
  for (let l = 380; l <= 780; l += 10) {
    const m = l * 1e-9;
    const B = 1e-30 / (Math.pow(m, 5) * (Math.exp(1.4388e-2 / (m * K)) - 1));
    X += B * (1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2));
    Y += B * (0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1));
    Z += B * (1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8));
  }
  X /= Y; Z /= Y;
  const r = Math.max(0, 3.2406 * X - 1.5372 - 0.4986 * Z);
  const g = Math.max(0, -0.9689 * X + 1.8758 + 0.0415 * Z);
  const b = Math.max(0, 0.0557 * X - 0.204 + 1.057 * Z);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const out: [number, number, number] = [r / y, g / y, b / y];
  kCache.set(K, out);
  return out;
}
/** Same, seen by a film stock balanced for `wb` Kelvin. */
export function kelvinWB(K: number, wb: number): [number, number, number] {
  const a = kelvin(K), w = kelvin(wb);
  const r = a[0] / w[0], g = a[1] / w[1], b = a[2] / Math.max(0.02, w[2]);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}

/** The film gate. Poses are only ever exposed on a tick: 12 = "on twos", 24 = "on ones". */
export class StopClock {
  fps = 12;
  tick = 0;
  ticked = false;
  /** quantised time */
  q = 0;
  t = 0;
  private acc = 0;
  advance(dt: number) {
    this.t += dt;
    this.acc += dt;
    const step = 1 / this.fps;
    this.ticked = false;
    if (this.acc >= step) {
      this.acc = Math.min(this.acc - step, step);
      this.tick++;
      this.q = this.t;
      this.ticked = true;
    }
  }
  get step() {
    return 1 / this.fps;
  }
}
