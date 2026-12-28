// Procedural, tileable PBR texture sets (albedo + normal + roughness) and canvas decals.
import * as THREE from "three";
import { clamp, mulberry32, smoothstep } from "../math";

export interface PBRSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

interface Texel {
  r: number;
  g: number;
  b: number;
  h: number;
  rough: number;
}

function hash(x: number, y: number, s: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147001325);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pnoise(u: number, v: number, freq: number, seed: number) {
  const x = u * freq;
  const y = v * freq;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = ((xi % freq) + freq) % freq;
  const y0 = ((yi % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, freq: number, oct: number, seed: number) {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += pnoise(u, v, freq << i, seed + i * 17) * a;
    n += a;
    a *= 0.5;
  }
  return s / n;
}

/** Returns [f1, f2, cellId]. */
function worley(u: number, v: number, cells: number, seed: number): [number, number, number] {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = (((xi + i) % cells) + cells) % cells;
      const cy = (((yi + j) % cells) + cells) % cells;
      const px = xi + i + hash(cx, cy, seed);
      const py = yi + j + hash(cx, cy, seed + 1);
      const d = Math.hypot(px - x, py - y);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash(cx, cy, seed + 2);
      } else if (d < f2) f2 = d;
    }
  }
  return [f1, f2, id];
}

function dataTexture(data: Uint8Array<ArrayBuffer>, size: number, srgb: boolean) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function build(size: number, strength: number, fn: (u: number, v: number, o: Texel) => void): PBRSet {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const o: Texel = { r: 0, g: 0, b: 0, h: 0, rough: 1 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      fn(x / size, y / size, o);
      const i = y * size + x;
      albedo[i * 4] = clamp(o.r, 0, 1) * 255;
      albedo[i * 4 + 1] = clamp(o.g, 0, 1) * 255;
      albedo[i * 4 + 2] = clamp(o.b, 0, 1) * 255;
      albedo[i * 4 + 3] = 255;
      const ro = clamp(o.rough, 0, 1) * 255;
      rough[i * 4] = ro;
      rough[i * 4 + 1] = ro;
      rough[i * 4 + 2] = ro;
      rough[i * 4 + 3] = 255;
      height[i] = o.h;
    }
  }
  const normal = new Uint8Array(size * size * 4);
  const H = (x: number, y: number) => height[(((y + size) % size) * size + ((x + size) % size)) | 0];
  const k = (strength * size) / 256;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8;
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8;
      let nx = -dx * k;
      let ny = -dy * k;
      const len = Math.hypot(nx, ny, 1);
      nx /= len;
      ny /= len;
      const i = (y * size + x) * 4;
      normal[i] = (nx * 0.5 + 0.5) * 255;
      normal[i + 1] = (ny * 0.5 + 0.5) * 255;
      normal[i + 2] = (1 / len) * 0.5 * 255 + 127;
      normal[i + 3] = 255;
    }
  }
  return { map: dataTexture(albedo, size, true), normalMap: dataTexture(normal, size, false), roughnessMap: dataTexture(rough, size, false) };
}

const set = (o: Texel, r: number, g: number, b: number, h: number, rough: number) => {
  o.r = r;
  o.g = g;
  o.b = b;
  o.h = h;
  o.rough = rough;
};

export function createTextures() {
  const stone = build(512, 5, (u, v, o) => {
    const n = fbm(u, v, 5, 5, 1);
    const fine = fbm(u, v, 48, 2, 2);
    const [f1, f2] = worley(u, v, 7, 3);
    const crack = smoothstep(0.015, 0.09, f2 - f1 + (fbm(u, v, 24, 2, 9) - 0.5) * 0.08);
    const moss = smoothstep(0.57, 0.7, fbm(u, v, 4, 5, 4));
    let l = 0.34 + n * 0.36 + (fine - 0.5) * 0.18;
    l *= 0.72 + 0.28 * crack;
    let r = l * 0.95;
    let g = l * 0.97;
    let b = l * 1.04;
    r = r + (0.2 + fine * 0.1 - r) * moss * 0.8;
    g = g + (0.29 + fine * 0.12 - g) * moss * 0.8;
    b = b + (0.14 + fine * 0.06 - b) * moss * 0.8;
    set(o, r, g, b, n * 0.55 + fine * 0.18 + crack * 0.25 + moss * fine * 0.2 - f1 * 0.05, 0.82 + moss * 0.12 - fine * 0.08);
  });

  const earth = build(256, 4, (u, v, o) => {
    const n = fbm(u, v, 6, 5, 11);
    const fine = fbm(u, v, 40, 3, 12);
    const [f1, , id] = worley(u, v, 18, 13);
    const pebble = smoothstep(0.34, 0.22, f1) * (id > 0.72 ? 1 : 0);
    const moss = smoothstep(0.42, 0.62, fbm(u, v, 5, 4, 14));
    let r = 0.21 + fine * 0.08 + n * 0.05;
    let g = 0.16 + fine * 0.06 + n * 0.04;
    let b = 0.11 + fine * 0.04;
    r += (0.19 + fine * 0.12 - r) * moss;
    g += (0.27 + fine * 0.16 - g) * moss;
    b += (0.11 + fine * 0.05 - b) * moss;
    const pc = 0.4 + id * 0.2;
    r += (pc - r) * pebble;
    g += (pc * 0.95 - g) * pebble;
    b += (pc * 0.92 - b) * pebble;
    set(o, r, g, b, fine * 0.5 + n * 0.3 + moss * fine * 0.4 + pebble * 0.6, 0.95 - pebble * 0.3);
  });

  const wood = build(256, 3, (u, v, o) => {
    const plank = Math.floor(v * 4);
    const ph = hash(plank, 3, 21);
    const warp = fbm(u, v, 4, 4, 22);
    const grain = Math.abs(Math.sin((v * 26 + warp * 3.2 + ph * 9) * Math.PI));
    const fine = fbm(u * 1, v, 64, 2, 23);
    const gap = smoothstep(0.0, 0.035, Math.min(v * 4 - plank, plank + 1 - v * 4));
    const [f1] = worley(u, v, 5, 24);
    const knot = smoothstep(0.16, 0.05, f1);
    let l = 0.62 + 0.3 * Math.pow(grain, 0.4) + (fine - 0.5) * 0.25 + (ph - 0.5) * 0.18;
    l *= 1 - knot * 0.45;
    l *= 0.45 + 0.55 * gap;
    set(o, 0.46 * l, 0.31 * l, 0.19 * l, grain * 0.18 + gap * 0.55 + fine * 0.12 - knot * 0.1, 0.66 + fine * 0.2);
  });

  const tableWood = build(512, 2, (u, v, o) => {
    const plank = Math.floor(v * 6);
    const ph = hash(plank, 9, 31);
    const warp = fbm(u, v, 3, 5, 32);
    const grain = Math.abs(Math.sin((v * 90 + warp * 9 + ph * 13) * Math.PI));
    const fine = fbm(u, v, 96, 2, 33);
    const gap = smoothstep(0.0, 0.02, Math.min(v * 6 - plank, plank + 1 - v * 6));
    const scratch = smoothstep(0.72, 0.76, pnoise(u + v * 0.3, v * 0.05, 160, 34)) * smoothstep(0.5, 0.7, fbm(u, v, 6, 3, 35));
    let l = 0.5 + 0.28 * Math.pow(grain, 0.5) + (fine - 0.5) * 0.2 + (ph - 0.5) * 0.22;
    l *= 0.5 + 0.5 * gap;
    l += scratch * 0.25;
    set(o, 0.34 * l, 0.2 * l, 0.13 * l, grain * 0.05 + gap * 0.4 - scratch * 0.1, 0.34 + fine * 0.2 + scratch * 0.3 + (1 - gap) * 0.3);
  });

  const slate = build(256, 6, (u, v, o) => {
    const row = Math.floor(v * 8);
    const fy = v * 8 - row;
    const off = (row % 2) * 0.5;
    const cx = u * 6 + off;
    const col = Math.floor(cx);
    const fx = cx - col;
    const id = hash((col + 6) % 6, row, 41);
    const fine = fbm(u, v, 32, 3, 42);
    const edge = smoothstep(0, 0.06, Math.min(fx, 1 - fx)) * smoothstep(0, 0.12, fy);
    const moss = smoothstep(0.6, 0.72, fbm(u, v, 5, 4, 43));
    const l = (0.28 + id * 0.18 + (fine - 0.5) * 0.14) * (0.55 + 0.45 * edge) * (1.08 - fy * 0.18);
    let r = l * 0.92;
    let g = l * 0.9;
    let b = l * 1.12;
    if (id > 0.82) {
      r = l * 1.25;
      g = l * 0.82;
      b = l * 0.78;
    }
    r += (0.18 - r) * moss * 0.7;
    g += (0.24 - g) * moss * 0.7;
    b += (0.14 - b) * moss * 0.7;
    set(o, r, g, b, (1 - fy) * 0.6 + edge * 0.3 + fine * 0.15, 0.6 + fine * 0.25 + moss * 0.2);
  });

  const brick = build(256, 5, (u, v, o) => {
    const row = Math.floor(v * 8);
    const off = (row % 2) * 0.5;
    const cx = u * 4 + off;
    const col = Math.floor(cx);
    const fx = cx - col;
    const fy = v * 8 - row;
    const id = hash((col + 4) % 4, row, 51);
    const fine = fbm(u, v, 40, 3, 52);
    const wob = (fbm(u, v, 16, 2, 53) - 0.5) * 0.08;
    const m = smoothstep(0.03, 0.07, Math.min(fx, 1 - fx) * 0.5 + wob) * smoothstep(0.07, 0.14, Math.min(fy, 1 - fy) + wob);
    const l = 0.75 + id * 0.45 + (fine - 0.5) * 0.35;
    const r = m * 0.36 * l + (1 - m) * 0.5;
    const g = m * 0.21 * l + (1 - m) * 0.47;
    const b = m * 0.18 * l + (1 - m) * 0.42;
    set(o, r, g, b, m * 0.55 + fine * 0.3, 0.88 - fine * 0.1);
  });

  const felt = build(256, 2.2, (u, v, o) => {
    const fiber = fbm(u, v, 64, 2, 61);
    const fiber2 = pnoise(u * 1 + v, v - u, 96, 62);
    const n = fbm(u, v, 6, 4, 63);
    const l = 0.72 + (fiber - 0.5) * 0.4 + (fiber2 - 0.5) * 0.18 + (n - 0.5) * 0.25;
    set(o, l, l, l, fiber * 0.6 + fiber2 * 0.4, 0.94);
  });

  const burlap = build(256, 3, (u, v, o) => {
    const wu = Math.sin(u * Math.PI * 2 * 44 + pnoise(u, v, 12, 71) * 3);
    const wv = Math.sin(v * Math.PI * 2 * 44 + pnoise(u, v, 12, 72) * 3);
    const weave = wu * wv;
    const n = fbm(u, v, 8, 4, 73);
    const fine = pnoise(u, v, 128, 74);
    const l = 0.82 + weave * 0.12 + (n - 0.5) * 0.35 + (fine - 0.5) * 0.18;
    set(o, 0.86 * l, 0.76 * l, 0.6 * l, weave * 0.35 + fine * 0.3, 0.93);
  });

  const porcelain = build(512, 1.6, (u, v, o) => {
    const du = (fbm(u, v, 8, 3, 81) - 0.5) * 0.08;
    const dv = (fbm(u, v, 8, 3, 82) - 0.5) * 0.08;
    const [f1, f2] = worley(u + du, v + dv, 5, 83);
    const [g1, g2] = worley(u + dv * 2, v + du * 2, 14, 84);
    const crack = smoothstep(0.03, 0.006, f2 - f1) * smoothstep(0.35, 0.6, fbm(u, v, 3, 3, 85));
    const hair = smoothstep(0.02, 0.003, g2 - g1) * smoothstep(0.55, 0.7, fbm(u, v, 4, 3, 86)) * 0.6;
    const n = fbm(u, v, 6, 4, 87);
    const l = 0.9 + (n - 0.5) * 0.12;
    const c = Math.max(crack, hair);
    set(o, l * (1 - c * 0.72), l * 0.96 * (1 - c * 0.78), l * 0.91 * (1 - c * 0.8), -c * 0.7 + n * 0.1 + f1 * 0.02 + g1 * 0, 0.22 + c * 0.6 + (n - 0.5) * 0.15);
  });

  const metal = build(256, 2, (u, v, o) => {
    const n = fbm(u, v, 5, 5, 91);
    const fine = fbm(u, v, 48, 2, 92);
    const rust = smoothstep(0.6, 0.74, fbm(u, v, 4, 5, 93)) * 0.7;
    const scratch = smoothstep(0.7, 0.75, pnoise(u * 0.2 + v, v * 0.04, 128, 94));
    const l = 0.75 + (n - 0.5) * 0.4 + scratch * 0.25;
    let r = 0.78 * l;
    let g = 0.66 * l;
    let b = 0.45 * l;
    r += (0.42 + fine * 0.2 - r) * rust;
    g += (0.2 + fine * 0.1 - g) * rust;
    b += (0.1 + fine * 0.06 - b) * rust;
    set(o, r, g, b, rust * fine * 0.6 + n * 0.1 - scratch * 0.15, 0.32 + rust * 0.5 + (fine - 0.5) * 0.15);
  });

  const dimple = build(256, 6, (u, v, o) => {
    const row = Math.floor(v * 14);
    const cx = u * 14 + (row % 2) * 0.5;
    const fx = cx - Math.floor(cx) - 0.5;
    const fy = v * 14 - row - 0.5;
    const d = Math.hypot(fx, fy);
    const dent = smoothstep(0.42, 0.15, d);
    const n = fbm(u, v, 8, 4, 95);
    const l = 0.72 + (n - 0.5) * 0.3 - dent * 0.12;
    set(o, l, l * 0.98, l * 0.95, -dent * 0.5 + n * 0.1, 0.3 + (1 - n) * 0.2);
  });

  const bark = build(256, 6, (u, v, o) => {
    const warp = fbm(u, v, 4, 4, 101) * 2;
    const ridge = Math.abs(Math.sin((u * 14 + warp + pnoise(u, v, 8, 102)) * Math.PI));
    const fine = fbm(u, v, 40, 3, 103);
    const l = 0.55 + ridge * 0.35 + (fine - 0.5) * 0.4;
    set(o, 0.3 * l, 0.22 * l, 0.17 * l, ridge * 0.7 + fine * 0.3, 0.92);
  });

  const paper = build(256, 1, (u, v, o) => {
    const fiber = fbm(u, v, 64, 3, 111);
    const stain = smoothstep(0.55, 0.75, fbm(u, v, 4, 5, 112));
    const lines = Math.abs(Math.sin(v * Math.PI * 64));
    const l = 0.86 + (fiber - 0.5) * 0.2 - stain * 0.2 - (lines < 0.25 ? 0.1 : 0);
    set(o, l, l * 0.92, l * 0.76, fiber * 0.4 + lines * 0.2, 0.9);
  });

  const wax = build(256, 2, (u, v, o) => {
    const n = fbm(u, v, 5, 4, 121);
    const drip = smoothstep(0.55, 0.7, fbm(u * 1, v * 0.25, 12, 3, 122));
    const l = 0.88 + (n - 0.5) * 0.15 + drip * 0.06;
    set(o, l, l * 0.9, l * 0.72, n * 0.2 + drip * 0.5, 0.42);
  });

  const thread = build(256, 4, (u, v, o) => {
    const wrap = Math.sin((v * 40 + (fbm(u, v, 6, 3, 131) - 0.5) * 1.2) * Math.PI * 2);
    const fine = pnoise(u, v, 96, 132);
    const l = 0.72 + wrap * 0.2 + (fine - 0.5) * 0.2;
    set(o, l, l, l, wrap * 0.5 + fine * 0.1, 0.55 + fine * 0.2);
  });

  const wallpaper = build(256, 1, (u, v, o) => {
    const stripe = Math.floor(u * 8) % 2 === 0 ? 1 : 0;
    const fx = (u * 4) % 1;
    const fy = (v * 4 + (Math.floor(u * 4) % 2) * 0.5) % 1;
    const d = Math.hypot(fx - 0.5, fy - 0.5);
    const a = Math.atan2(fy - 0.5, fx - 0.5);
    const flower = smoothstep(0.02, 0, d - 0.11 * (1 + 0.35 * Math.cos(a * 5)));
    const n = fbm(u, v, 8, 4, 141);
    const l = 0.55 + stripe * 0.1 + (n - 0.5) * 0.25;
    set(o, l * 0.55 + flower * 0.22, l * 0.52 + flower * 0.08, l * 0.68 + flower * 0.08, n * 0.2, 0.95);
  });

  const quilt = build(256, 4, (u, v, o) => {
    const cx = Math.floor(u * 6);
    const cy = Math.floor(v * 6);
    const fx = u * 6 - cx;
    const fy = v * 6 - cy;
    const id = hash(cx % 6, cy % 6, 151);
    const puff = Math.sin(fx * Math.PI) * Math.sin(fy * Math.PI);
    const stitch = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.05 && Math.floor((fx + fy) * 18) % 2 === 0 ? 1 : 0;
    const palette = [
      [0.5, 0.33, 0.4],
      [0.3, 0.38, 0.52],
      [0.62, 0.55, 0.45],
      [0.4, 0.47, 0.4],
    ][Math.floor(id * 4) % 4];
    const f = 0.85 + (fbm(u, v, 48, 2, 152) - 0.5) * 0.35;
    set(o, palette[0] * f + stitch * 0.3, palette[1] * f + stitch * 0.3, palette[2] * f + stitch * 0.25, puff * 0.6, 0.92);
  });

  return { stone, earth, wood, tableWood, slate, brick, felt, burlap, porcelain, metal, dimple, bark, paper, wax, thread, wallpaper, quilt };
}

export type TextureLib = ReturnType<typeof createTextures>;

// ── canvas textures ───────────────────────────────────────────────────

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export type ChalkKind = "needle" | "wake" | "bell" | "eye" | "girl" | "arrow";

export function chalkDecal(kind: ChalkKind, color = "#e9e2d0") {
  const rnd = mulberry32(kind.length * 977 + kind.charCodeAt(0));
  return canvasTexture(256, 256, (g) => {
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineCap = "round";
    const line = (pts: number[][], w = 4) => {
      for (let pass = 0; pass < 3; pass++) {
        g.globalAlpha = 0.45;
        g.lineWidth = w * (0.5 + rnd() * 0.7);
        g.beginPath();
        pts.forEach(([x, y], i) => {
          const jx = x + (rnd() - 0.5) * 5;
          const jy = y + (rnd() - 0.5) * 5;
          if (i === 0) g.moveTo(jx, jy);
          else g.lineTo(jx, jy);
        });
        g.stroke();
      }
    };
    const circle = (x: number, y: number, r: number, w = 4) => {
      const pts: number[][] = [];
      for (let i = 0; i <= 24; i++) pts.push([x + Math.cos((i / 24) * 6.4) * r, y + Math.sin((i / 24) * 6.4) * r]);
      line(pts, w);
    };
    if (kind === "needle") {
      circle(128, 80, 30);
      circle(118, 74, 6);
      line([[132, 72], [146, 86]]);
      line([[146, 72], [132, 86]]);
      for (let i = 0; i < 6; i++) {
        const s = i < 3 ? -1 : 1;
        const k = (i % 3) - 1;
        line([[128 + s * 10, 112], [128 + s * (50 + k * 8), 130 + k * 30], [128 + s * (90 + k * 10), 190 + k * 20]], 5);
      }
      line([[60, 40], [200, 220]], 3);
    } else if (kind === "wake") {
      g.globalAlpha = 0.85;
      g.font = "bold 62px Georgia, serif";
      g.textAlign = "center";
      g.fillText("WAKE", 128, 108);
      g.fillText("UP ADA", 128, 176);
      line([[40, 196], [216, 190]]);
    } else if (kind === "bell") {
      line([[70, 170], [90, 90], [128, 60], [166, 90], [186, 170]], 6);
      line([[55, 172], [200, 172]], 6);
      circle(128, 190, 10);
      for (const [a, b, c2, d] of [[40, 110, 14, 96], [216, 110, 242, 96], [44, 140, 16, 140], [212, 140, 240, 140]]) line([[a, b], [c2, d]]);
    } else if (kind === "eye") {
      line([[40, 128], [90, 90], [166, 90], [216, 128], [166, 166], [90, 166], [40, 128]], 5);
      circle(128, 128, 26, 6);
      for (let i = 0; i < 7; i++) line([[60 + i * 23, 92], [52 + i * 25, 62]], 3);
    } else if (kind === "girl") {
      circle(128, 70, 34);
      line([[128, 104], [128, 176]]);
      line([[128, 176], [96, 232]]);
      line([[128, 176], [160, 232]]);
      line([[128, 128], [80, 150]]);
      line([[128, 128], [190, 116]]);
      line([[112, 68], [122, 72]]);
      line([[138, 72], [148, 68]]);
      line([[114, 86], [142, 86]]);
      for (let i = 0; i < 9; i++) line([[96 + i * 8, 44], [80 + i * 12, 16 + (i % 2) * 8]], 2);
    } else {
      line([[50, 128], [200, 128]], 8);
      line([[160, 90], [206, 128], [160, 166]], 8);
    }
    g.globalAlpha = 1;
    // chalk grain
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 2600; i++) {
      g.globalAlpha = rnd() * 0.7;
      g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
    }
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
  });
}

export function blotchDecal(r: number, gr: number, b: number, seed: number, drips = false) {
  const rnd = mulberry32(seed);
  return canvasTexture(128, 128, (g) => {
    for (let i = 0; i < 90; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.pow(rnd(), 0.6) * 44;
      const x = 64 + Math.cos(a) * d;
      const y = (drips ? 40 : 64) + Math.sin(a) * d * (drips ? 0.4 : 0.8);
      const rad = 3 + rnd() * 12 * (1 - d / 50);
      g.fillStyle = `rgba(${r},${gr},${b},${0.25 + rnd() * 0.5})`;
      g.beginPath();
      g.arc(x, y, Math.max(1, rad), 0, Math.PI * 2);
      g.fill();
    }
    if (drips) {
      for (let i = 0; i < 9; i++) {
        const x = 24 + rnd() * 80;
        const len = 20 + rnd() * 70;
        g.fillStyle = `rgba(${r},${gr},${b},0.85)`;
        g.fillRect(x, 40, 3 + rnd() * 3, len);
        g.beginPath();
        g.arc(x + 2.5, 40 + len, 3.5, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

export function grassTexture() {
  const rnd = mulberry32(5);
  return canvasTexture(128, 128, (g) => {
    for (let i = 0; i < 38; i++) {
      const x = 14 + rnd() * 100;
      const h = 45 + rnd() * 75;
      const bend = (rnd() - 0.5) * 44;
      g.strokeStyle = `rgb(${60 + rnd() * 50},${80 + rnd() * 60},${40 + rnd() * 30})`;
      g.lineWidth = 1.5 + rnd() * 2.5;
      g.beginPath();
      g.moveTo(x, 128);
      g.quadraticCurveTo(x + bend * 0.2, 128 - h * 0.6, x + bend, 128 - h);
      g.stroke();
    }
  });
}

export function webTexture() {
  const rnd = mulberry32(19);
  return canvasTexture(256, 256, (g) => {
    g.strokeStyle = "rgba(220,225,240,0.55)";
    g.lineWidth = 1;
    const spokes: number[] = [];
    for (let i = 0; i < 11; i++) spokes.push((i / 11) * Math.PI * 2 + rnd() * 0.3);
    for (const a of spokes) {
      g.beginPath();
      g.moveTo(128, 128);
      g.lineTo(128 + Math.cos(a) * 150, 128 + Math.sin(a) * 150);
      g.stroke();
    }
    for (let r = 14; r < 124; r += 9 + rnd() * 5) {
      for (let i = 0; i < spokes.length; i++) {
        if (rnd() < 0.18) continue;
        const a = spokes[i];
        const b = spokes[(i + 1) % spokes.length];
        g.beginPath();
        g.moveTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
        const m = (a + b + (b < a ? Math.PI * 2 : 0)) / 2;
        g.quadraticCurveTo(128 + Math.cos(m) * r * 0.82, 128 + Math.sin(m) * r * 0.82, 128 + Math.cos(b) * r, 128 + Math.sin(b) * r);
        g.stroke();
      }
    }
  });
}
