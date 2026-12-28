import { Color, Matrix4, Quaternion, Euler, Vector3 } from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const angDelta = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

export type Rng = () => number;
export function rng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function h3(x: number, y: number, z: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

/** Trilinear value noise in [-1, 1]. */
export function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = lerp(h3(xi, yi, zi), h3(xi + 1, yi, zi), u);
  const b = lerp(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u);
  const c = lerp(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u);
  const d = lerp(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u);
  return lerp(lerp(a, b, v), lerp(c, d, v), w);
}

/** Planckian locus (Kim et al.) to linear sRGB. */
function planck(T: number): [number, number, number] {
  const x = T < 4000
    ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991
    : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
  const y = T < 2222
    ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
    : T < 4000
      ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  const X = x / y, Z = (1 - x - y) / y;
  return [
    Math.max(0.003, 3.2406 * X - 1.5372 - 0.4986 * Z),
    Math.max(0.003, -0.9689 * X + 1.8758 + 0.0415 * Z),
    Math.max(0.003, 0.0557 * X - 0.204 + 1.057 * Z),
  ];
}

/** Every lamp in the set is declared in Kelvin and seen through a stock balanced for this white point. */
const WHITE_BALANCE = 4500;
const WB = planck(WHITE_BALANCE);
export function kelvin(T: number): Color {
  const c = planck(clamp(T, 1700, 20000));
  const r = c[0] / WB[0], g = c[1] / WB[1], b = c[2] / WB[2];
  const m = Math.max(r, g, b);
  return new Color().setRGB(r / m, g / m, b / m);
}

const _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();
/** Compose a transform: translate · yaw · pitch · roll · scale. */
export function xf(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s: number | [number, number, number] = 1) {
  _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
  if (typeof s === 'number') _s.set(s, s, s); else _s.set(s[0], s[1], s[2]);
  return new Matrix4().compose(_p.set(x, y, z), _q, _s);
}

/** Semi-implicit spring used for sway, focus pull and secondary motion. */
export class Spring3 {
  x = new Vector3();
  v = new Vector3();
  step(target: Vector3, freq: number, zeta: number, dt: number) {
    const k = freq * freq, c = 2 * zeta * freq;
    this.v.x += (k * (target.x - this.x.x) - c * this.v.x) * dt;
    this.v.y += (k * (target.y - this.x.y) - c * this.v.y) * dt;
    this.v.z += (k * (target.z - this.x.z) - c * this.v.z) * dt;
    this.x.addScaledVector(this.v, dt);
    return this.x;
  }
}

export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const UP = new Vector3(0, 1, 0);
export const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));
