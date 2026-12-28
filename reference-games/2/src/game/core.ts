import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const saturate = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = saturate((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const easeInOut = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function wrapAngle(a: number) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
export const angleDamp = (a: number, b: number, lambda: number, dt: number) =>
  a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashI(x: number, y: number, z: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise3(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const c = (dx: number, dy: number, dz: number) => hashI(ix + dx, iy + dy, iz + dz);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), ux), lerp(c(0, 1, 0), c(1, 1, 0), ux), uy),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), ux), lerp(c(0, 1, 1), c(1, 1, 1), ux), uy),
    uz,
  );
}

export function fbm3(x: number, y: number, z: number, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x, y, z);
    n += a;
    x *= 2.03; y *= 2.03; z *= 2.03;
    a *= 0.5;
  }
  return s / n;
}

/** Blackbody approximation (Tanner Helland), returned in linear working space. */
export function kelvin(k: number, target = new THREE.Color()): THREE.Color {
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return target.setRGB(clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255, THREE.SRGBColorSpace);
}

export const polar = (deg: number, r: number, y = 0) =>
  new THREE.Vector3(Math.cos(deg * DEG) * r, y, Math.sin(deg * DEG) * r);
/** rotation.y that aligns local +Z with the radial direction at azimuth `deg`. */
export const radialYaw = (deg: number) => Math.PI / 2 - deg * DEG;

/* ---------------------------------- Stop motion ---------------------------------- */

export const STOP_FPS = 12;

export class StopClock {
  time = 0;
  frame = 0;
  tq = 0;
  stepped = true;
  advance(dt: number) {
    this.time += dt;
    const f = Math.floor(this.time * STOP_FPS);
    this.stepped = f !== this.frame;
    this.frame = f;
    this.tq = f / STOP_FPS;
  }
}

/**
 * Authored keyframes are first interpolated as a smooth Hermite (Catmull-Rom) curve and then
 * baked into held samples at the stop-motion rate, producing true stepped "on twos" motion.
 */
export class StopCurve {
  private samples: number[] = [];
  readonly duration: number;
  readonly loop: boolean;

  constructor(keys: Array<[number, number]>, duration: number, loop = true) {
    this.duration = duration;
    this.loop = loop;
    const n = Math.max(1, Math.round(duration * STOP_FPS));
    for (let i = 0; i <= (loop ? n - 1 : n); i++) this.samples.push(this.smooth(keys, i / STOP_FPS));
  }

  private smooth(keys: Array<[number, number]>, t: number) {
    const n = keys.length;
    const key = (i: number): [number, number] => {
      if (!this.loop) return keys[clamp(i, 0, n - 1)];
      const w = Math.floor(i / n);
      const k = keys[((i % n) + n) % n];
      return [k[0] + w * this.duration, k[1]];
    };
    let i = -1;
    while (i < n - 1 && key(i + 1)[0] <= t) i++;
    const p0 = key(i - 1), p1 = key(i), p2 = key(i + 1), p3 = key(i + 2);
    const span = p2[0] - p1[0];
    if (span <= 1e-6) return p1[1];
    const u = saturate((t - p1[0]) / span);
    const m1 = ((p2[1] - p0[1]) / Math.max(1e-6, p2[0] - p0[0])) * span;
    const m2 = ((p3[1] - p1[1]) / Math.max(1e-6, p3[0] - p1[0])) * span;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p1[1] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2[1] + (u3 - u2) * m2;
  }

  at(t: number) {
    const d = this.duration;
    const tt = this.loop ? ((t % d) + d) % d : clamp(t, 0, d);
    return this.samples[Math.min(this.samples.length - 1, Math.floor(tt * STOP_FPS + 1e-4))];
  }
}
