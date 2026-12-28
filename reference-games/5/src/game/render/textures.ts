import { ClampToEdgeWrapping, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType } from 'three';
import { TAU, clamp, clamp01, makeRng, noise3, smooth } from '../core/math';
import { LAYER_COUNT, LY } from '../geo/kit';
import type { Cookie } from '../types';
import brick from '../../assets/scan/brick.jpg';
import cloth from '../../assets/scan/cloth.jpg';
import dry from '../../assets/scan/dry.jpg';
import iron from '../../assets/scan/iron.jpg';
import plaster from '../../assets/scan/plaster.jpg';
import skin from '../../assets/scan/skin.jpg';
import wet from '../../assets/scan/wet.jpg';
import wood from '../../assets/scan/wood.jpg';

export interface Scans { alb: DataArrayTexture; nrm: DataArrayTexture; thumb: DataTexture; noise: DataTexture }

/** How each photograph is read back into a surface: relief depth, fine/broad balance, roughness base and swing. */
const READ: { url: string; l: number; k: number; broad: number; r: number; rv: number }[] = [
  { url: wet, l: LY.WET, k: 5.2, broad: 0.75, r: 0.5, rv: 0.3 },
  { url: dry, l: LY.DRY, k: 6.4, broad: 0.55, r: 0.93, rv: 0.12 },
  { url: brick, l: LY.BRICK, k: 4.2, broad: 0.7, r: 0.84, rv: 0.22 },
  { url: wood, l: LY.WOOD, k: 3.6, broad: 0.4, r: 0.76, rv: 0.22 },
  { url: cloth, l: LY.CLOTH, k: 4.4, broad: 0.25, r: 0.94, rv: 0.08 },
  { url: plaster, l: LY.PLASTER, k: 4.6, broad: 0.5, r: 0.8, rv: 0.2 },
  { url: skin, l: LY.SKIN, k: 5.0, broad: 0.6, r: 0.62, rv: 0.3 },
  { url: iron, l: LY.IRON, k: 4.2, broad: 0.55, r: 0.62, rv: 0.34 },
];

const load = (url: string) =>
  new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('scan failed to load')); i.src = url; });

/** wrapped separable box blur, run twice for a tent */
function blur(src: Float32Array, n: number, r: number): Float32Array {
  let a = src, b = new Float32Array(src.length);
  const w = 1 / (2 * r + 1);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < n; y++) { let s = 0; const o = y * n; for (let i = -r; i <= r; i++) s += a[o + ((i + n) % n)]; for (let x = 0; x < n; x++) { b[o + x] = s * w; s += a[o + ((x + r + 1) % n)] - a[o + ((x - r + n) % n)]; } }
    const c = new Float32Array(src.length);
    for (let x = 0; x < n; x++) { let s = 0; for (let i = -r; i <= r; i++) s += b[((i + n) % n) * n + x]; for (let y = 0; y < n; y++) { c[y * n + x] = s * w; s += b[((y + r + 1) % n) * n + x] - b[((y - r + n) % n) * n + x]; } }
    a = c; b = new Float32Array(src.length);
  }
  return a;
}

function pack(rgb: Uint8ClampedArray, n: number, alb: Uint8Array, nrm: Uint8Array, at: number, k: number, broad: number, r0: number, rv: number, height?: Float32Array) {
  const N = n * n, lum = new Float32Array(N), s = n / 1024;
  for (let i = 0; i < N; i++) lum[i] = (rgb[i * 4] * 0.3 + rgb[i * 4 + 1] * 0.59 + rgb[i * 4 + 2] * 0.11) / 255;
  const wide = blur(lum, n, Math.max(2, Math.round(26 * s))), mid = blur(lum, n, Math.max(1, Math.round(4 * s)));
  const h = height ?? new Float32Array(N);
  if (!height) for (let i = 0; i < N; i++) h[i] = clamp(0.5 + (mid[i] - wide[i]) * 2.1 * broad + (lum[i] - mid[i]) * 1.5, 0, 1);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, l = y * n + ((x + n - 1) % n), r = y * n + ((x + 1) % n), u = ((y + n - 1) % n) * n + x, d = ((y + 1) % n) * n + x;
    const dx = (h[l] - h[r]) * k, dy = (h[d] - h[u]) * k, q = 1 / Math.sqrt(dx * dx + dy * dy + 1), o = at + i * 4;
    alb[o] = rgb[i * 4]; alb[o + 1] = rgb[i * 4 + 1]; alb[o + 2] = rgb[i * 4 + 2]; alb[o + 3] = h[i] * 255;
    nrm[o] = (dx * q * 0.5 + 0.5) * 255; nrm[o + 1] = (dy * q * 0.5 + 0.5) * 255;
    nrm[o + 2] = clamp01(r0 + (0.5 - h[i]) * rv + (lum[i] - wide[i]) * 0.25) * 255;
    nrm[o + 3] = clamp01(0.62 + (h[i] - 0.5) * 1.7) * 255;
  }
}

/** celadon with crackle: two scales of Voronoi edges, tileable */
function glaze(n: number, alb: Uint8Array, nrm: Uint8Array, at: number) {
  const rgb = new Uint8ClampedArray(n * n * 4), h = new Float32Array(n * n);
  const net = (g: number, seed: number) => { const r = makeRng(seed), p = new Float32Array(g * g * 2).map(() => r()); return (u: number, v: number) => { const x = u * g, y = v * g, X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = (((Y + j + g) % g) * g + ((X + i + g) % g)) * 2, dx = X + i + p[q] - x, dy = Y + j + p[q + 1] - y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } return Math.sqrt(b) - Math.sqrt(a); }; };
  const A = net(9, 3), B = net(23, 8);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, w = Math.sin((u + v) * TAU * 2) * 0.012;
    const c1 = 1 - smooth(0.0, 0.05, A(u + w - Math.floor(u + w), v)), c2 = 1 - smooth(0.0, 0.07, B(u, v)), c = Math.max(c1, c2 * 0.45), i = y * n + x;
    const pool = Math.sin(u * TAU * 3) * Math.cos(v * TAU * 2) * 0.5;
    rgb[i * 4] = 136 + pool * 14 - c * 52; rgb[i * 4 + 1] = 172 + pool * 8 - c * 78; rgb[i * 4 + 2] = 150 + pool * 12 - c * 74; h[i] = 0.62 - c * 0.42;
  }
  pack(rgb, n, alb, nrm, at, 1.1, 0.4, 0.16, 0.2, h);
}

/** Her thumb: a pressed bowl with a displaced rim, and a spiral whorl of ridges broken by pores. rg slope, b depth, a ridge */
function thumbprint(n: number): DataTexture {
  const d = new Uint8Array(n * n * 4), H = new Float32Array(n * n), Rg = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x / (n - 1)) * 2 - 1, v = (y / (n - 1)) * 2 - 1, i = y * n + x;
    const r = Math.hypot(u * 1.12, v * 0.92), wob = noise3(u * 1.7, v * 1.7, 3) * 0.1;
    const w = Math.hypot(u * 1.05 + wob, (v + 0.12 + 0.16 * u * u) * 0.82), a = Math.atan2(v + 0.12, u);
    const ridge = Math.sin(w * 62 + a + noise3(u * 4, v * 4, 9) * 2.2) * 0.5 + 0.5, pore = smooth(0.35, 0.6, noise3(u * 26, v * 26, 1) * 0.5 + 0.5);
    const bowl = 1 - smooth(0.42, 0.88, r), rim = Math.exp(-Math.pow((r - 0.9) / 0.075, 2));
    const edge = 1 - smooth(0.55, 0.82, r);
    Rg[i] = ridge * edge * (0.75 + pore * 0.25);
    H[i] = -bowl * 0.55 + rim * 0.17 + ridge * edge * 0.03;
    d[i * 4 + 2] = clamp01(bowl) * 255; d[i * 4 + 3] = Rg[i] * 255;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, X = (q: number) => H[y * n + clamp(q, 0, n - 1)], Y = (q: number) => H[clamp(q, 0, n - 1) * n + x];
    const g = n / 11, dx = (X(x - 1) - X(x + 1)) * g, dy = (Y(y - 1) - Y(y + 1)) * g, q = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    d[i * 4] = (dx * q * 0.5 + 0.5) * 255; d[i * 4 + 1] = (dy * q * 0.5 + 0.5) * 255;
  }
  const t = new DataTexture(d, n, n, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = ClampToEdgeWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

function noiseTex(n: number): DataTexture {
  const d = new Uint8Array(n * n * 4), r = makeRng(9);
  const tile = (x: number, y: number, f: number, s: number) => { const a = (x / n) * TAU, b = (y / n) * TAU, R = f / TAU; return noise3(Math.cos(a) * R + s, Math.sin(a) * R + Math.cos(b) * R, Math.sin(b) * R + s * 2) * 0.5 + 0.5; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4; d[i] = tile(x, y, 5, 1) * 255; d[i + 1] = tile(x, y, 11, 7) * 255; d[i + 2] = tile(x, y, 23, 3) * 255; d[i + 3] = r() * 255; }
  const t = new DataTexture(d, n, n, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

/** Photographs in, PBR arrays out: albedo+height and normal+roughness+cavity, one layer per scanned material. */
export async function buildScans(size: number, aniso: number, progress: (p: number) => void): Promise<Scans> {
  const n = size, N = n * n * 4, alb = new Uint8Array(N * LAYER_COUNT), nrm = new Uint8Array(N * LAYER_COUNT);
  const cv = document.createElement('canvas'); cv.width = cv.height = n;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < READ.length; i++) {
    const q = READ[i], img = await load(q.url);
    cx.drawImage(img, 0, 0, n, n);
    pack(cx.getImageData(0, 0, n, n).data, n, alb, nrm, q.l * N, q.k * (n / 1024) ** 0.35, q.broad, q.r, q.rv);
    progress((i + 1) / (READ.length + 1));
    await new Promise((r) => setTimeout(r));
  }
  glaze(n, alb, nrm, LY.GLAZE * N);
  const mk = (d: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new DataArrayTexture(d, n, n, LAYER_COUNT);
    t.format = RGBAFormat; t.type = UnsignedByteType; if (srgb) t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
    return t;
  };
  progress(1);
  return { alb: mk(alb, true), nrm: mk(nrm, false), thumb: thumbprint(384), noise: noiseTex(128) };
}

/** Gobos. Defined as functions so the CPU light tracer sees the same pattern the GPU projects. */
export const COOKIE: Record<Cookie, (u: number, v: number) => number> = {
  none: () => 1,
  grate: (u, v) => { const x = (u - 0.5) * 2, y = (v - 0.5) * 2, r = Math.hypot(x, y); const bar = smooth(0.1, 0.24, Math.abs(((x * 4.4 + 100.5) % 1) - 0.5)) * 0.94 + 0.06, cross = smooth(0.03, 0.09, Math.abs(((y * 1.6 + 100.5) % 1) - 0.5)); return (1 - smooth(0.8, 0.98, r)) * bar * cross * (0.75 + 0.25 * noise3(x * 3, y * 3, 2)); },
  window: (u, v) => { const x = (u - 0.5) * 2, y = (v - 0.5) * 2; const X = x * 2.6, Y = y * 2.1; const mx = smooth(0.035, 0.085, Math.abs(((X + 100.5) % 1) - 0.5)), my = smooth(0.035, 0.085, Math.abs(((Y + 100.5) % 1) - 0.5)); const edge = (1 - smooth(0.82, 0.92, Math.abs(x))) * (1 - smooth(0.86, 0.96, Math.abs(y))); return (0.16 + 0.84 * mx * my) * edge * (0.82 + 0.3 * noise3(x * 2.2, y * 2.2, 5)); },
  lamp: (u, v) => { const x = (u - 0.5) * 2, y = (v - 0.5) * 2, r = Math.hypot(x, y); return (0.72 + 0.28 * Math.sin(r * 26 + noise3(x * 2, y * 2, 1) * 2) * (1 - r)) * (1 - 0.25 * smooth(0.05, 0.2, r) * (1 - smooth(0.2, 0.34, r))); },
};

export function cookieTexture(kind: Cookie, n = 256): DataTexture {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = clamp01(COOKIE[kind](x / (n - 1), y / (n - 1))) * 255, i = (y * n + x) * 4; d[i] = d[i + 1] = d[i + 2] = c; d[i + 3] = 255; }
  const t = new DataTexture(d, n, n, RGBAFormat, UnsignedByteType);
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
