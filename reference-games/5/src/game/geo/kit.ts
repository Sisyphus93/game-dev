import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Matrix3, Matrix4, Sphere, Vector3 } from 'three';
import { TAU, clamp, makeRng, noise3 } from '../core/math';

/** Scan layers: index into the photogrammetry texture arrays. */
export const LY = { WET: 0, DRY: 1, BRICK: 2, WOOD: 3, CLOTH: 4, PLASTER: 5, SKIN: 6, IRON: 7, GLAZE: 8 } as const;
export const LAYER_COUNT = 9;
/** texture repeats per world unit (u, v) */
export const LAYER_UV: [number, number][] = [[0.24, 0.24], [0.21, 0.21], [0.096, 0.165], [0.15, 0.21], [0.34, 0.34], [0.2, 0.2], [0.16, 0.16], [0.2, 0.2], [0.32, 0.32]];
/** mean linear albedo per layer, used by the light tracer */
export const LAYER_ALB: [number, number, number][] = [
  [0.18, 0.205, 0.235], [0.61, 0.58, 0.53], [0.17, 0.075, 0.04], [0.34, 0.255, 0.17], [0.42, 0.32, 0.205],
  [0.62, 0.61, 0.59], [0.43, 0.25, 0.2], [0.095, 0.056, 0.04], [0.3, 0.45, 0.35],
];

/** Raw mesh. uv is in world units; the builder applies per-layer texel density. */
export interface Geo {
  pos: Float32Array;
  nor: Float32Array;
  uv: Float32Array;
  idx: Uint32Array;
}

export interface Surf {
  l: number;
  /** linear tint multiplied over the scan */
  c?: [number, number, number];
  /** tint variance */
  v?: number;
  wet?: number;
  sss?: number;
  em?: number;
  uv?: number;
}

/** Weld by position and average face normals, so split UV islands still shade as one lump. */
export function smoothNormals(g: Geo, eps = 0.002) {
  const n = g.pos.length / 3, map = new Map<number, number>(), group = new Uint32Array(n);
  let c = 0;
  for (let i = 0; i < n; i++) {
    const key = (Math.round(g.pos[i * 3] / eps) + 65536) + (Math.round(g.pos[i * 3 + 1] / eps) + 65536) * 131072 + (Math.round(g.pos[i * 3 + 2] / eps) + 65536) * 17179869184;
    let k = map.get(key);
    if (k === undefined) { k = c++; map.set(key, k); }
    group[i] = k;
  }
  const acc = new Float32Array(c * 3);
  for (let t = 0; t < g.idx.length; t += 3) {
    const a = g.idx[t] * 3, b = g.idx[t + 1] * 3, d = g.idx[t + 2] * 3;
    const ux = g.pos[b] - g.pos[a], uy = g.pos[b + 1] - g.pos[a + 1], uz = g.pos[b + 2] - g.pos[a + 2];
    const vx = g.pos[d] - g.pos[a], vy = g.pos[d + 1] - g.pos[a + 1], vz = g.pos[d + 2] - g.pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [g.idx[t], g.idx[t + 1], g.idx[t + 2]]) { const k = group[v] * 3; acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const k = group[i] * 3, l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
    g.nor[i * 3] = acc[k] / l; g.nor[i * 3 + 1] = acc[k + 1] / l; g.nor[i * 3 + 2] = acc[k + 2] / l;
  }
}

export interface Sculpt {
  seed?: number;
  /** surface lumpiness */
  amp?: number;
  freq?: number;
  /** whole-object wonk */
  warp?: number;
  /** thumb dents pressed into it */
  dents?: number;
  dentR?: number;
  /** amplitude multiplier on walkable tops */
  top?: number;
}

/** Hand-made-ness. Continuous in position so split seams stay closed. */
export function sculpt(g: Geo, o: Sculpt) {
  const seed = o.seed ?? 1, r = makeRng(seed * 7919 + 13);
  const ox = r() * 60, oy = r() * 60, oz = r() * 60, f = o.freq ?? 0.9, amp = o.amp ?? 0.05, warp = o.warp ?? 0, top = o.top ?? 0.45;
  const n = g.pos.length / 3, P = g.pos, N = g.nor;
  for (let i = 0; i < n; i++) {
    const k = i * 3, x = P[k], y = P[k + 1], z = P[k + 2];
    const up = N[k + 1] > 0.75 ? top : 1;
    const d = (noise3(x * f + ox, y * f + oy, z * f + oz) * 0.7 + noise3(x * f * 2.9 + oy, y * f * 2.9 + oz, z * f * 2.9 + ox) * 0.3) * amp * 1.6 * up;
    P[k] += N[k] * d; P[k + 1] += N[k + 1] * d; P[k + 2] += N[k + 2] * d;
    if (warp) {
      const wf = 0.23;
      P[k] += noise3(x * wf + oz, y * wf + 9, z * wf) * warp;
      P[k + 1] += noise3(x * wf + 31, y * wf + ox, z * wf + 5) * warp * 0.45;
      P[k + 2] += noise3(x * wf, y * wf + 17, z * wf + oy) * warp;
    }
  }
  const dn = o.dents ?? 0;
  for (let d = 0; d < dn; d++) {
    const v = Math.floor(r() * n) * 3, R = (o.dentR ?? 0.4) * (0.7 + r() * 0.7), off = R * (0.62 + r() * 0.2);
    const cx = P[v] + N[v] * off, cy = P[v + 1] + N[v + 1] * off, cz = P[v + 2] + N[v + 2] * off;
    if (N[v + 1] > 0.9) continue;
    for (let i = 0; i < n; i++) {
      const k = i * 3, x = P[k] - cx, y = P[k + 1] - cy, z = P[k + 2] - cz, q = x * x + y * y + z * z;
      if (q < R * R && q > 1e-9) { const s = R / Math.sqrt(q); P[k] = cx + x * s; P[k + 1] = cy + y * s; P[k + 2] = cz + z * s; }
    }
  }
  smoothNormals(g);
  return g;
}

function lines(h: number, r: number, seg: number): number[] {
  const out = [-h, -h + r * 0.42, -h + r], inner = 2 * (h - r), n = Math.max(1, Math.round(inner / seg));
  for (let i = 1; i < n; i++) out.push(-h + r + (inner * i) / n);
  out.push(h - r, h - r * 0.42, h);
  return out;
}

const FACES: [number, number, number, number][] = [[0, 2, 1, 1], [0, 2, 1, -1], [1, 0, 2, 1], [1, 0, 2, -1], [2, 0, 1, 1], [2, 0, 1, -1]];

/** Rounded, sculpted block centred on the origin. */
export function rbox(w: number, h: number, d: number, o: Sculpt & { r?: number; seg?: number } = {}): Geo {
  const H = [w / 2, h / 2, d / 2];
  const r = Math.min(o.r ?? 0.12, H[0] * 0.95, H[1] * 0.95, H[2] * 0.95), seg = o.seg ?? 0.42;
  const L = [lines(H[0], r, seg), lines(H[1], r, seg), lines(H[2], r, seg)];
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const [a, ua, va, s] of FACES) {
    const U = L[ua], Vv = L[va], base = pos.length / 3;
    for (const v of Vv) for (const u of U) {
      const p = [0, 0, 0];
      p[a] = H[a] * s; p[ua] = u; p[va] = v;
      const q = p.map((c, i) => clamp(c, -(H[i] - r), H[i] - r));
      const e = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], l = Math.hypot(e[0], e[1], e[2]) || 1;
      pos.push(q[0] + (e[0] / l) * r, q[1] + (e[1] / l) * r, q[2] + (e[2] / l) * r);
      nor.push(e[0] / l, e[1] / l, e[2] / l);
      uv.push(u, v);
    }
    const flip = (a === 2 ? 1 : -1) !== s, W = U.length;
    for (let j = 0; j + 1 < Vv.length; j++) for (let i = 0; i + 1 < W; i++) {
      const A = base + j * W + i, B = A + 1, C = A + W + 1, D = A + W;
      if (flip) idx.push(A, C, B, A, D, C); else idx.push(A, B, C, A, C, D);
    }
  }
  const g = { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  return sculpt(g, o);
}

/** Thrown form: revolve a [radius, y] profile. Going up = outside, coming back down = inside. */
export function lathe(profile: [number, number][], o: Sculpt & { seg?: number; rings?: number; from?: number; to?: number } = {}): Geo {
  const seg = o.seg ?? 28, rows = profile.length, from = o.from ?? 0, to = o.to ?? TAU;
  const pos = new Float32Array(rows * (seg + 1) * 3), nor = new Float32Array(pos.length), uv = new Float32Array(rows * (seg + 1) * 2);
  let maxR = 0.01, arc = 0;
  for (const p of profile) maxR = Math.max(maxR, p[0]);
  const around = (to - from) * maxR * 0.8;
  const r0 = o.rings ?? 0;
  for (let i = 0; i < rows; i++) {
    const [r, y] = profile[i], a = profile[Math.max(0, i - 1)], b = profile[Math.min(rows - 1, i + 1)];
    if (i) arc += Math.hypot(r - a[0], y - a[1]);
    let nr = b[1] - a[1], ny = -(b[0] - a[0]);
    const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
    const R = Math.max(0, r + (r > 0.02 ? r0 * Math.sin(y * 19 + r * 3) : 0));
    for (let j = 0; j <= seg; j++) {
      const t = from + ((to - from) * (j % seg === 0 && to - from >= TAU - 1e-6 ? 0 : j)) / seg, c = Math.cos(t), s = Math.sin(t), k = i * (seg + 1) + j;
      pos[k * 3] = c * R; pos[k * 3 + 1] = y; pos[k * 3 + 2] = s * R;
      nor[k * 3] = c * nr; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = s * nr;
      uv[k * 2] = (around * j) / seg; uv[k * 2 + 1] = arc;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i + 1 < rows; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1, c = b + 1, d = a + 1;
    if (profile[i][0] > 1e-4) idx.push(a, b, d);
    if (profile[i + 1][0] > 1e-4) idx.push(b, c, d);
  }
  return sculpt({ pos, nor, uv, idx: Uint32Array.from(idx) }, o);
}

/** Hand-rolled coil along a spline: walkable, collidable, capped. `strands` twists it into rope. */
export function tube(pts: Vector3[], radius: number | ((t: number) => number), o: Sculpt & { seg?: number; rad?: number; strands?: number; twist?: number; closed?: boolean; tension?: number } = {}): Geo {
  const curve = new CatmullRomCurve3(pts, o.closed ?? false, 'centripetal', o.tension ?? 0.5);
  const len = curve.getLength(), R = typeof radius === 'number' ? () => radius : radius;
  const seg = o.seg ?? Math.max(4, Math.round(len / 0.45)), rad = o.rad ?? 12;
  const fr = curve.computeFrenetFrames(seg, o.closed ?? false);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const ring = (c: Vector3, n: Vector3, b: Vector3, r: number, u: number, s: number, bulge = 0, t?: Vector3) => {
    for (let j = 0; j <= rad; j++) {
      const a = ((j % rad) / rad) * TAU, k = o.strands ? 1 + 0.13 * Math.cos(a * o.strands + s * (o.twist ?? 5)) : 1;
      const x = Math.cos(a), y = Math.sin(a);
      const nx = n.x * x + b.x * y, ny = n.y * x + b.y * y, nz = n.z * x + b.z * y;
      pos.push(c.x + nx * r * k, c.y + ny * r * k, c.z + nz * r * k);
      if (t) nor.push(nx * (1 - bulge) + t.x * bulge, ny * (1 - bulge) + t.y * bulge, nz * (1 - bulge) + t.z * bulge);
      else nor.push(nx, ny, nz);
      uv.push(u, (j / rad) * TAU * r);
    }
  };
  const P = new Vector3(), T = new Vector3();
  const capRings = o.closed ? 0 : 3;
  let rows = 0;
  if (capRings) {
    curve.getPointAt(0, P); T.copy(fr.tangents[0]).negate();
    for (let i = capRings; i > 0; i--) { const a = (i / capRings) * Math.PI * 0.5, r = R(0); ring(P.clone().addScaledVector(T, Math.sin(a) * r * 0.8), fr.normals[0], fr.binormals[0], Math.max(0.002, Math.cos(a) * r), -Math.sin(a) * r, 0, Math.sin(a), T); rows++; }
  }
  for (let i = 0; i <= seg; i++) { const t = i / seg; curve.getPointAt(t, P); ring(P, fr.normals[i], fr.binormals[i], R(t), t * len, t * len); rows++; }
  if (capRings) {
    curve.getPointAt(1, P); T.copy(fr.tangents[seg]);
    for (let i = 1; i <= capRings; i++) { const a = (i / capRings) * Math.PI * 0.5, r = R(1); ring(P.clone().addScaledVector(T, Math.sin(a) * r * 0.8), fr.normals[seg], fr.binormals[seg], Math.max(0.002, Math.cos(a) * r), len + Math.sin(a) * r, len, Math.sin(a), T); rows++; }
  }
  for (let i = 0; i + 1 < rows; i++) for (let j = 0; j < rad; j++) {
    const a = i * (rad + 1) + j, d = a + 1, b = a + rad + 1, c = b + 1;
    idx.push(a, d, b, d, c, b);
  }
  const g = { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  return sculpt(g, { amp: 0.03, ...o });
}

export function transformGeo(g: Geo, m: Matrix4): Geo {
  const pos = new Float32Array(g.pos.length), nor = new Float32Array(g.nor.length), e = m.elements;
  const nm = new Matrix3().getNormalMatrix(m).elements;
  for (let i = 0; i < g.pos.length; i += 3) {
    const x = g.pos[i], y = g.pos[i + 1], z = g.pos[i + 2];
    pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    const a = g.nor[i], b = g.nor[i + 1], c = g.nor[i + 2];
    const nx = nm[0] * a + nm[3] * b + nm[6] * c, ny = nm[1] * a + nm[4] * b + nm[7] * c, nz = nm[2] * a + nm[5] * b + nm[8] * c, l = Math.hypot(nx, ny, nz) || 1;
    nor[i] = nx / l; nor[i + 1] = ny / l; nor[i + 2] = nz / l;
  }
  return { pos, nor, uv: g.uv, idx: g.idx };
}

export function mergeGeo(list: Geo[]): Geo {
  let v = 0, t = 0;
  for (const g of list) { v += g.pos.length / 3; t += g.idx.length; }
  const out: Geo = { pos: new Float32Array(v * 3), nor: new Float32Array(v * 3), uv: new Float32Array(v * 2), idx: new Uint32Array(t) };
  let a = 0, b = 0;
  for (const g of list) {
    out.pos.set(g.pos, a * 3); out.nor.set(g.nor, a * 3); out.uv.set(g.uv, a * 2);
    for (let i = 0; i < g.idx.length; i++) out.idx[b + i] = g.idx[i] + a;
    a += g.pos.length / 3; b += g.idx.length;
  }
  return out;
}

/** GPU geometry for the scan material, with per-vertex surface data baked in. */
export function toBuffer(g: Geo, s: Surf, seed = 0): BufferGeometry {
  const n = g.pos.length / 3, geo = new BufferGeometry();
  const tint = new Float32Array(n * 3), surf = new Float32Array(n * 4), uv = new Float32Array(n * 2);
  fillSurf(g, s, seed, tint, surf, uv, 0);
  geo.setAttribute('position', new BufferAttribute(g.pos, 3));
  geo.setAttribute('normal', new BufferAttribute(g.nor, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setAttribute('aTint', new BufferAttribute(tint, 3));
  geo.setAttribute('aSurf', new BufferAttribute(surf, 4));
  geo.setIndex(new BufferAttribute(g.idx, 1));
  return geo;
}

function fillSurf(g: Geo, s: Surf, seed: number, tint: Float32Array, surf: Float32Array, uv: Float32Array, at: number) {
  const n = g.pos.length / 3, c = s.c ?? [1, 1, 1], v = s.v ?? 0.12, d = LAYER_UV[s.l], k = s.uv ?? 1;
  const ou = (seed * 0.37) % 1, ov = (seed * 0.61) % 1;
  for (let i = 0; i < n; i++) {
    const x = g.pos[i * 3], y = g.pos[i * 3 + 1], z = g.pos[i * 3 + 2];
    const m = 1 + v * (noise3(x * 0.31 + seed, y * 0.31, z * 0.31) * 1.4 + noise3(x * 1.3, y * 1.3 + seed, z * 1.3) * 0.6);
    const j = at + i;
    tint[j * 3] = c[0] * m; tint[j * 3 + 1] = c[1] * m; tint[j * 3 + 2] = c[2] * m;
    surf[j * 4] = s.l; surf[j * 4 + 1] = s.sss ?? 0; surf[j * 4 + 2] = s.wet ?? 0; surf[j * 4 + 3] = s.em ?? 0;
    uv[j * 2] = g.uv[i * 2] * d[0] * k + ou; uv[j * 2 + 1] = g.uv[i * 2 + 1] * d[1] * k + ov;
  }
}

interface Piece { g: Geo; s: Surf; seed: number }
export interface AddOpts { collide?: boolean; draw?: boolean; /** light passes through: used for walls that would hide the key lamp */ ghost?: boolean }
export interface BuiltSet {
  /** shadow-casting set, chunked for culling */
  chunks: BufferGeometry[];
  /** shell geometry that receives but never casts */
  ghosts: BufferGeometry[];
  collider: { pos: Float32Array; idx: Uint32Array; mat: Uint8Array; skip: Uint8Array; alb: Float32Array };
  tris: number;
}

const CELL = 15;

/** Accumulates sculpted pieces and bakes them into a few big draw calls plus one collision/light-tracing mesh. */
export class SetBuilder {
  private cells = new Map<string, Piece[]>();
  private ghost: Piece[] = [];
  private cols: { g: Geo; s: Surf; ghost: boolean }[] = [];
  private seed = 1;

  add(g: Geo, m: Matrix4 | null, s: Surf, o: AddOpts = {}) {
    const w = m ? transformGeo(g, m) : g;
    const p = { g: w, s, seed: this.seed++ };
    if (o.draw !== false) {
      if (o.ghost) this.ghost.push(p);
      else {
        let x = 0, y = 0, z = 0;
        const n = w.pos.length / 3, st = Math.max(1, Math.floor(n / 24));
        let c = 0;
        for (let i = 0; i < n; i += st) { x += w.pos[i * 3]; y += w.pos[i * 3 + 1]; z += w.pos[i * 3 + 2]; c++; }
        const key = `${Math.floor(x / c / CELL)},${Math.floor(y / c / CELL)},${Math.floor(z / c / CELL)}`;
        const l = this.cells.get(key);
        if (l) l.push(p); else this.cells.set(key, [p]);
      }
    }
    if (o.collide !== false) this.cols.push({ g: w, s, ghost: !!o.ghost });
    return w;
  }

  private bake(list: Piece[]): BufferGeometry {
    let v = 0, t = 0;
    for (const p of list) { v += p.g.pos.length / 3; t += p.g.idx.length; }
    const pos = new Float32Array(v * 3), nor = new Float32Array(v * 3), uv = new Float32Array(v * 2), tint = new Float32Array(v * 3), surf = new Float32Array(v * 4), idx = new Uint32Array(t);
    let a = 0, b = 0;
    for (const p of list) {
      pos.set(p.g.pos, a * 3); nor.set(p.g.nor, a * 3);
      fillSurf(p.g, p.s, p.seed, tint, surf, uv, a);
      for (let i = 0; i < p.g.idx.length; i++) idx[b + i] = p.g.idx[i] + a;
      a += p.g.pos.length / 3; b += p.g.idx.length;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('aTint', new BufferAttribute(tint, 3));
    g.setAttribute('aSurf', new BufferAttribute(surf, 4));
    g.setIndex(new BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    if (!g.boundingSphere) g.boundingSphere = new Sphere();
    return g;
  }

  build(): BuiltSet {
    const chunks = [...this.cells.values()].map((l) => this.bake(l));
    const ghosts = this.ghost.length ? [this.bake(this.ghost)] : [];
    let v = 0, t = 0;
    for (const c of this.cols) { v += c.g.pos.length; t += c.g.idx.length; }
    const pos = new Float32Array(v), idx = new Uint32Array(t), mat = new Uint8Array(t / 3), skip = new Uint8Array(t / 3), alb = new Float32Array(t);
    let a = 0, b = 0;
    for (const c of this.cols) {
      pos.set(c.g.pos, a * 3);
      for (let i = 0; i < c.g.idx.length; i++) idx[b + i] = c.g.idx[i] + a;
      const L = LAYER_ALB[c.s.l], k = c.s.c ?? [1, 1, 1], wet = 1 - 0.45 * (c.s.wet ?? 0);
      mat.fill(c.s.l, b / 3, (b + c.g.idx.length) / 3);
      if (c.ghost) skip.fill(1, b / 3, (b + c.g.idx.length) / 3);
      for (let i = b; i < b + c.g.idx.length; i += 3) { alb[i] = Math.min(0.9, L[0] * k[0] * wet); alb[i + 1] = Math.min(0.9, L[1] * k[1] * wet); alb[i + 2] = Math.min(0.9, L[2] * k[2] * wet); }
      a += c.g.pos.length / 3; b += c.g.idx.length;
    }
    let tris = 0;
    for (const c of [...chunks, ...ghosts]) tris += c.index!.count / 3;
    return { chunks, ghosts, collider: { pos, idx, mat, skip, alb }, tris };
  }
}
