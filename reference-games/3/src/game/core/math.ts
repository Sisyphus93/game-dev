import * as THREE from "three";

export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const dampAngle = (a: number, b: number, k: number, dt: number) => a + wrapAngle(b - a) * (1 - Math.exp(-k * dt));

export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export type Rand = () => number;
export function rng(seed: number): Rand {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- gradient noise ---------- */
const PERM = new Uint8Array(512);
{
  const r = rng(7331);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h: number, x: number, y: number, z: number) => {
  const g = h & 15;
  const u = g < 8 ? x : y;
  const v = g < 4 ? y : g === 12 || g === 14 ? x : z;
  return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
};
/** Perlin gradient noise, roughly -1..1 */
export function noise3(x: number, y: number, z: number) {
  const X = Math.floor(x) & 255,
    Y = Math.floor(y) & 255,
    Z = Math.floor(z) & 255;
  x -= Math.floor(x);
  y -= Math.floor(y);
  z -= Math.floor(z);
  const u = fade(x),
    v = fade(y),
    w = fade(z);
  const A = PERM[X] + Y,
    AA = PERM[A] + Z,
    AB = PERM[A + 1] + Z,
    B = PERM[X + 1] + Y,
    BA = PERM[B] + Z,
    BB = PERM[B + 1] + Z;
  return lerp(
    lerp(
      lerp(grad(PERM[AA], x, y, z), grad(PERM[BA], x - 1, y, z), u),
      lerp(grad(PERM[AB], x, y - 1, z), grad(PERM[BB], x - 1, y - 1, z), u),
      v,
    ),
    lerp(
      lerp(grad(PERM[AA + 1], x, y, z - 1), grad(PERM[BA + 1], x - 1, y, z - 1), u),
      lerp(grad(PERM[AB + 1], x, y - 1, z - 1), grad(PERM[BB + 1], x - 1, y - 1, z - 1), u),
      v,
    ),
    w,
  );
}
export function fbm3(x: number, y: number, z: number, oct = 4, gain = 0.5, lac = 2.03) {
  let a = 1,
    s = 0,
    n = 0;
  for (let i = 0; i < oct; i++) {
    s += noise3(x, y, z) * a;
    n += a;
    a *= gain;
    x = x * lac + 11.3;
    y = y * lac + 5.7;
    z = z * lac + 3.1;
  }
  return s / n;
}

/**
 * Colour temperature on the Planckian locus -> linear sRGB, normalised to
 * luminance 1 so that a light's intensity stays photometric at any Kelvin.
 */
export function kelvin(T: number, gain = 1): THREE.Color {
  const t = clamp(T, 1667, 25000),
    t2 = t * t,
    t3 = t2 * t;
  const x =
    t <= 4000
      ? -0.2661239e9 / t3 - 0.2343589e6 / t2 + 0.8776956e3 / t + 0.17991
      : -3.0258469e9 / t3 + 2.1070379e6 / t2 + 0.2226347e3 / t + 0.24039;
  const x2 = x * x,
    x3 = x2 * x;
  const y =
    t <= 2222
      ? -1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - 0.20219683
      : t <= 4000
        ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - 0.37001483;
  const X = x / y,
    Z = (1 - x - y) / y;
  const r = Math.max(0, 3.2404542 * X - 1.5371385 - 0.4985314 * Z);
  const g = Math.max(0, -0.969266 * X + 1.8760108 + 0.041556 * Z);
  const b = Math.max(0, 0.0556434 * X - 0.2040259 + 1.0572252 * Z);
  const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / gain;
  return new THREE.Color(r / l, g / l, b / l);
}

/** Sub-stepped damped spring. Used for spring bones, focus pull, viewmodel sway. */
export class Spring {
  x: number;
  v = 0;
  constructor(
    public k = 120,
    public c = 14,
    x = 0,
  ) {
    this.x = x;
  }
  step(target: number, dt: number) {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * this.k - this.v * this.c) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  set(x: number) {
    this.x = x;
    this.v = 0;
  }
}
