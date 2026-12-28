/**
 * Model shop. Every generator returns an indexed, seam-free BufferGeometry
 * with position, normal and an RGBA colour attribute; the alpha channel holds
 * the grain axis (0 = y, 0.5 = x, 1 = z) that the scan material reads.
 */
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, fbm3, lerp, noise3, smooth, TAU, v3 } from "../core/math";

export type G = THREE.BufferGeometry;
export type RGB = [number, number, number];
export type Axis = 0 | 0.5 | 1;
export type V3 = THREE.Vector3;
export type P3 = [number, number, number];
export type Tint = RGB | ((x: number, y: number, z: number, ny: number) => RGB);

export function paint(g: G, c: Tint = [1, 1, 1], axis: Axis = 0): G {
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal");
  const out = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const k = typeof c === "function" ? c(p.getX(i), p.getY(i), p.getZ(i), n ? n.getY(i) : 1) : c;
    out[i * 4] = k[0];
    out[i * 4 + 1] = k[1];
    out[i * 4 + 2] = k[2];
    out[i * 4 + 3] = axis;
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 4));
  return g;
}

export function ensure(g: G): G {
  g.deleteAttribute("uv");
  if (!g.index) g.setIndex(Array.from({ length: g.getAttribute("position").count }, (_, i) => i));
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  if (!g.getAttribute("color")) paint(g);
  return g;
}

export function mat4(at: P3 | V3 = [0, 0, 0], rot: P3 | THREE.Quaternion = [0, 0, 0], s: number | P3 = 1): THREE.Matrix4 {
  const q = rot instanceof THREE.Quaternion ? rot : new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], "YXZ"));
  const p = at instanceof THREE.Vector3 ? at : v3(...at);
  const k = typeof s === "number" ? v3(s, s, s) : v3(...s);
  return new THREE.Matrix4().compose(p, q, k);
}
export const place = (g: G, at?: P3 | V3, rot?: P3 | THREE.Quaternion, s?: number | P3): G => ensure(g).applyMatrix4(mat4(at, rot, s));

export function merge(gs: G[]): G {
  let nv = 0,
    ni = 0;
  for (const g of gs) {
    ensure(g);
    nv += g.getAttribute("position").count;
    ni += g.index!.count;
  }
  const P = new Float32Array(nv * 3),
    N = new Float32Array(nv * 3),
    C = new Float32Array(nv * 4),
    I = new Uint32Array(ni);
  let v = 0,
    i = 0;
  for (const g of gs) {
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      c = g.getAttribute("color");
    P.set(p.array as Float32Array, v * 3);
    N.set(n.array as Float32Array, v * 3);
    C.set(c.array as Float32Array, v * 4);
    const idx = g.index!.array;
    for (let k = 0; k < idx.length; k++) I[i + k] = idx[k] + v;
    v += p.count;
    i += idx.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(P, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  out.setAttribute("color", new THREE.BufferAttribute(C, 4));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  return out;
}

export interface ChunkOpts {
  /** edge radius */
  r?: number;
  /** hand wobble amplitude and frequency */
  amp?: number;
  freq?: number;
  seed?: number;
  cell?: number;
  /** xz scale at the top */
  taper?: number;
  /** rounded head for gravestones */
  arch?: number;
  axis?: Axis;
  tint?: Tint;
}

/** A block that was cut, sanded and glued by hand: bevelled and never quite square. */
export function chunk(w: number, h: number, d: number, o: ChunkOpts = {}): G {
  const { amp = 0.014, freq = 1.4, seed = 0, cell = 0.5, taper = 1, arch = 0 } = o;
  const r = Math.min(o.r ?? 0.035, w * 0.45, h * 0.45, d * 0.45);
  const n = [w, h, d].map((s) => clamp(Math.ceil(s / cell) + 2, 3, 14));
  let g: G = new THREE.BoxGeometry(1, 1, 1, n[0], n[1], n[2]);
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  g = mergeVertices(g, 1e-4);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const H = [w / 2, h / 2, d / 2];
  const q = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    for (let a = 0; a < 3; a++) {
      const k = Math.round((p.getComponent(i, a) + 0.5) * n[a]);
      q[a] = k === 0 ? -H[a] : k === n[a] ? H[a] : lerp(-H[a] + r, H[a] - r, (k - 1) / (n[a] - 2));
    }
    const c = q.map((x, a) => clamp(x, -(H[a] - r), H[a] - r));
    const e = q.map((x, a) => x - c[a]);
    const l = Math.hypot(e[0], e[1], e[2]);
    if (l > 1e-6) for (let a = 0; a < 3; a++) q[a] = c[a] + (e[a] / l) * r;
    if (taper !== 1) {
      const t = lerp(1, taper, q[1] / h + 0.5);
      q[0] *= t;
      q[2] *= t;
    }
    if (arch && q[1] > 0) q[1] -= arch * ((2 * q[0]) / w) ** 2 * (q[1] / H[1]);
    const x = q[0] * freq + seed,
      y = q[1] * freq + seed * 1.7,
      z = q[2] * freq - seed;
    p.setXYZ(i, q[0] + noise3(x, y, z) * amp, q[1] + noise3(x + 31, y, z) * amp * 0.7, q[2] + noise3(x, y + 67, z) * amp);
  }
  g.computeVertexNormals();
  return paint(g, o.tint, o.axis ?? 0);
}

/** Convex or star-shaped outline in xz extruded in y with a softened rim. */
export function prism(outline: [number, number][], h: number, o: { bevel?: number; amp?: number; seed?: number; sub?: number; tint?: Tint } = {}): G {
  const { bevel = 0.05, amp = 0.02, seed = 0, sub = 3 } = o;
  const ring: [number, number][] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    for (let s = 0; s < sub; s++) ring.push([lerp(a[0], b[0], s / sub), lerp(a[1], b[1], s / sub)]);
  });
  const N = ring.length,
    P: number[] = [],
    I: number[] = [];
  const maxR = Math.max(...ring.map((p) => Math.hypot(...p)));
  const inset = (maxR - bevel) / maxR;
  const rows: [number, number][] = [
    [0.5, h / 2],
    [inset, h / 2],
    [1, h / 2 - bevel],
    [1, -h / 2 + bevel],
    [inset, -h / 2],
    [0.5, -h / 2],
  ];
  P.push(0, h / 2, 0);
  for (const [k, y] of rows)
    for (const [x, z] of ring) {
      const nx = noise3(x * 1.3 + seed, y, z * 1.3) * amp;
      P.push(x * k + nx, y + noise3(x + 9, y + seed, z) * amp * 0.5, z * k + noise3(x, y + seed + 4, z) * amp);
    }
  P.push(0, -h / 2, 0);
  const at = (r: number, i: number) => 1 + r * N + (i % N);
  for (let i = 0; i < N; i++) {
    I.push(0, at(0, i + 1), at(0, i));
    for (let r = 0; r < rows.length - 1; r++) I.push(at(r, i), at(r, i + 1), at(r + 1, i), at(r, i + 1), at(r + 1, i + 1), at(r + 1, i));
    I.push(P.length / 3 - 1, at(rows.length - 1, i), at(rows.length - 1, i + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  // winding follows the outline direction; flip if the top faces down
  g.computeVertexNormals();
  if (g.getAttribute("normal").getY(0) < 0) {
    for (let k = 0; k < I.length; k += 3) [I[k], I[k + 1]] = [I[k + 1], I[k]];
    g.setIndex(I);
    g.computeVertexNormals();
  }
  return paint(g, o.tint);
}

export const ngon = (n: number, r: number, rot = 0, wob = 0, seed = 0): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * TAU,
      k = r * (1 + wob * noise3(Math.cos(a) * 2 + seed, Math.sin(a) * 2, seed));
    return [Math.cos(a) * k, Math.sin(a) * k] as [number, number];
  });

export interface TubeOpts {
  amp?: number;
  freq?: number;
  seed?: number;
  tint?: Tint;
  axis?: Axis;
  /** flattens the cross-section along the frame normal */
  flat?: number;
}

/** Sweep along a Catmull-Rom spline. Also used, unchanged, as the walkable collider. */
export function tube(curve: THREE.Curve<V3>, radius: number | ((t: number) => number), seg = 24, rad = 8, o: TubeOpts = {}): G {
  const { amp = 0, freq = 1.5, seed = 0, flat = 1 } = o;
  const fr = curve.computeFrenetFrames(seg, false);
  const P: number[] = [],
    I: number[] = [];
  const at = (i: number, j: number) => i * rad + (j % rad);
  const c = v3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, c);
    const R = typeof radius === "function" ? radius(t) : radius;
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * TAU,
        ca = Math.cos(a) * flat,
        sa = Math.sin(a);
      const nx = fr.normals[i].x * ca + fr.binormals[i].x * sa,
        ny = fr.normals[i].y * ca + fr.binormals[i].y * sa,
        nz = fr.normals[i].z * ca + fr.binormals[i].z * sa;
      const k = R * (1 + (amp ? amp * fbm3((c.x + nx) * freq + seed, (c.y + ny) * freq, (c.z + nz) * freq, 3) : 0));
      P.push(c.x + nx * k, c.y + ny * k, c.z + nz * k);
    }
    if (i < seg) for (let j = 0; j < rad; j++) I.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
  }
  const s = P.length / 3;
  curve.getPointAt(0, c);
  P.push(c.x, c.y, c.z);
  curve.getPointAt(1, c);
  P.push(c.x, c.y, c.z);
  for (let j = 0; j < rad; j++) {
    I.push(s, at(0, j + 1), at(0, j));
    I.push(s + 1, at(seg, j), at(seg, j + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return paint(g, o.tint, o.axis ?? 0);
}
export const spline = (pts: P3[], tension = 0.5) => new THREE.CatmullRomCurve3(pts.map((p) => v3(...p)), false, "catmullrom", tension);
export const line = (a: P3, b: P3) => new THREE.LineCurve3(v3(...a), v3(...b));

/** Flat banked road along a spline: crepe ribbons, aisle runners. */
export function ribbon(curve: THREE.Curve<V3>, width: number | ((t: number) => number), thick: number, bank: (t: number) => number, seg = 60, tint?: Tint): G {
  const cols = 5,
    P: number[] = [],
    I: number[] = [];
  const p = v3(),
    t = v3(),
    side = v3(),
    up = v3();
  const W = 2 * (cols + 1);
  for (let i = 0; i <= seg; i++) {
    const s = i / seg;
    curve.getPointAt(s, p);
    curve.getTangentAt(s, t);
    side.set(-t.z, 0, t.x).normalize();
    up.crossVectors(side, t).normalize();
    const b = bank(s),
      cb = Math.cos(b),
      sb = Math.sin(b);
    const sd = side.clone().multiplyScalar(cb).addScaledVector(up, sb),
      u = up.clone().multiplyScalar(cb).addScaledVector(side, -sb);
    const w = typeof width === "function" ? width(s) : width;
    for (let f = 0; f < 2; f++)
      for (let c = 0; c <= cols; c++) {
        const x = (c / cols - 0.5) * w;
        const e = Math.abs(c / cols - 0.5) * 2;
        const y = (f ? -thick / 2 : thick / 2) + 0.03 * noise3(s * 26, c * 0.9, 3) - 0.05 * e * e;
        P.push(p.x + sd.x * x + u.x * y, p.y + sd.y * x + u.y * y, p.z + sd.z * x + u.z * y);
      }
  }
  for (let i = 0; i < seg; i++) {
    const a = i * W,
      b = a + W;
    for (let c = 0; c < cols; c++) {
      I.push(a + c, a + c + 1, b + c, a + c + 1, b + c + 1, b + c);
      const k = cols + 1 + c;
      I.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
    }
    I.push(a, b, a + cols + 1, b, b + cols + 1, a + cols + 1);
    I.push(a + cols, a + W - 1, b + cols, b + cols, a + W - 1, b + W - 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  if (g.getAttribute("normal").getY(Math.floor(cols / 2)) < 0) {
    for (let k = 0; k < I.length; k += 3) [I[k], I[k + 1]] = [I[k + 1], I[k]];
    g.setIndex(I);
    g.computeVertexNormals();
  }
  return paint(g, tint);
}

/** Vertical stack of ellipses: vases, posts, bells. */
export function stack(rows: [number, number, number?][], rad = 14, o: { amp?: number; seed?: number; tint?: Tint; caps?: boolean } = {}): G {
  const P: number[] = [],
    I: number[] = [];
  const { amp = 0, seed = 0 } = o;
  rows.forEach(([r, y, rz]) => {
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * TAU,
        k = 1 + (amp ? noise3(Math.cos(a) * 1.7 + seed, y * 2.1, Math.sin(a) * 1.7) * amp : 0);
      P.push(Math.cos(a) * r * k, y, Math.sin(a) * (rz ?? r) * k);
    }
  });
  const at = (i: number, j: number) => i * rad + (j % rad);
  const updir = rows[rows.length - 1][1] >= rows[0][1];
  const tri = (a: number, b: number, c: number) => (updir ? I.push(a, c, b) : I.push(a, b, c));
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < rad; j++) {
      tri(at(i, j), at(i, j + 1), at(i + 1, j));
      tri(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
    }
  if (o.caps !== false) {
    const s = P.length / 3;
    P.push(0, rows[0][1], 0, 0, rows[rows.length - 1][1], 0);
    for (let j = 0; j < rad; j++) {
      tri(s, at(0, j + 1), at(0, j));
      tri(s + 1, at(rows.length - 1, j), at(rows.length - 1, j + 1));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return paint(g, o.tint);
}

/** One straw rope wound along a profile and stitched with bramble, exactly how a skep is made. */
export function coil(profile: (t: number) => [number, number], turns: number, per = 36, stitches = 21): G {
  // arc length parametrisation so every turn is one rope thick
  const M = 200,
    len = [0];
  let [pr, py] = profile(0);
  for (let i = 1; i <= M; i++) {
    const [r, y] = profile(i / M);
    len.push(len[i - 1] + Math.hypot(r - pr, y - py));
    pr = r;
    py = y;
  }
  const total = len[M],
    rope = total / turns / 2;
  const inv = (s: number) => {
    let a = 0,
      b = M;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (len[m] <= s) a = m;
      else b = m;
    }
    return (a + (s - len[a]) / Math.max(1e-6, len[b] - len[a])) / M;
  };
  const rad = 6,
    N = Math.round(turns * per),
    P: number[] = [],
    C: number[] = [],
    I: number[] = [];
  for (let i = 0; i <= N; i++) {
    const th = (i / per) * TAU,
      t = clamp(inv(clamp((i / N) * total, 0, total * 0.9999)), 0, 1);
    const [r, y] = profile(t),
      [r2, y2] = profile(Math.min(1, t + 0.01)),
      [r1, y1] = profile(Math.max(0, t - 0.01));
    let tr = r2 - r1,
      ty = y2 - y1;
    const l = Math.hypot(tr, ty) || 1;
    tr /= l;
    ty /= l;
    const nr = ty,
      ny = -tr;
    const st = Math.max(0, Math.sin(th * stitches * 0.5 + Math.floor(i / per) * 0.9)) ** 14;
    const wob = 1 + 0.05 * noise3(th * 2.1, i * 0.01, 2);
    const k = rope * 1.12 * wob * (1 - 0.13 * st);
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * TAU,
        cr = r + (Math.cos(a) * nr + Math.sin(a) * tr) * k,
        cy = y + (Math.cos(a) * ny + Math.sin(a) * ty) * k;
      P.push(Math.cos(th) * cr, cy, Math.sin(th) * cr);
      const dark = 0.62 + 0.38 * Math.max(0, Math.cos(a));
      C.push(dark * lerp(1, 0.52, st), dark * lerp(1, 0.4, st), dark * lerp(1, 0.32, st), 0);
    }
    if (i < N)
      for (let j = 0; j < rad; j++) {
        const a = i * rad + j,
          b = i * rad + ((j + 1) % rad);
        I.push(a, a + rad, b, b, a + rad, b + rad);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 4));
  g.setIndex(I);
  g.computeVertexNormals();
  // outward check on a mid vertex
  const m = Math.floor(N / 2) * rad;
  const n = g.getAttribute("normal");
  if (n.getX(m) * P[m * 3] + n.getZ(m) * P[m * 3 + 2] < 0) {
    for (let k = 0; k < I.length; k += 3) [I[k], I[k + 1]] = [I[k + 1], I[k]];
    g.setIndex(I);
    g.computeVertexNormals();
  }
  return g;
}

export interface Turf {
  geo: G;
  /** local surface height */
  height: (x: number, z: number) => number;
  radius: (a: number) => number;
}

/** A core sample of the field: stubble on top, then loam, clay, chalk, and the comb underneath. */
export function turf(o: { r: number; seed: number; depth?: number; bump?: number; hex?: number; taper?: number; flats?: [number, number, number][] }): Turf {
  const { r, seed, depth = 13, bump = 0.16, hex = 0.5, taper = 0.7, flats = [] } = o;
  const ns = clamp(Math.round(r * 11), 24, 72),
    nr = clamp(Math.round(r * 2), 4, 14),
    ny = 15;
  const radius = (a: number) => {
    const s = ((a % (TAU / 6)) + TAU / 6) % (TAU / 6);
    const hx = Math.cos(Math.PI / 6) / Math.cos(s - Math.PI / 6);
    return r * lerp(1, hx * 1.06, hex) * (1 + 0.055 * noise3(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, seed * 0.7) + 0.022 * noise3(Math.cos(a) * 5 + seed, Math.sin(a) * 5, 4));
  };
  const height = (x: number, z: number) => {
    let h = fbm3(x * 0.42 + seed * 3.1, seed, z * 0.42, 3) * bump;
    for (const [fx, fz, fr] of flats) h *= smooth(fr, fr * 1.7, Math.hypot(x - fx, z - fz));
    const rho = Math.hypot(x, z) / radius(Math.atan2(z, x));
    return h - 0.09 * smooth(0.86, 1.02, rho);
  };
  const P: number[] = [0, height(0, 0), 0],
    C: number[] = [1, 1, 1, 0],
    I: number[] = [];
  const row = (k: number, j: number) => 1 + k * ns + (j % ns);
  for (let i = 1; i <= nr; i++) {
    const f = Math.sqrt(i / nr) * 0.5 + (i / nr) * 0.5;
    for (let j = 0; j < ns; j++) {
      const a = (j / ns) * TAU,
        R = radius(a) * f,
        x = Math.cos(a) * R,
        z = Math.sin(a) * R;
      P.push(x, height(x, z), z);
      const m = 0.92 + 0.2 * noise3(x * 0.6 + seed, 0, z * 0.6);
      C.push(m, m, m * 0.97, 0);
    }
  }
  for (let k = 1; k <= ny; k++) {
    const t = k / ny,
      y = k === 1 ? -0.17 : -0.17 - (depth - 0.17) * ((k - 1) / (ny - 1)) ** 1.55;
    for (let j = 0; j < ns; j++) {
      const a = (j / ns) * TAU,
        ca = Math.cos(a),
        sa = Math.sin(a);
      const under = k === 1 ? 1.025 : k === 2 ? 0.95 : lerp(0.96, taper, t);
      const rough = k === 1 ? 0 : 0.075 * noise3(ca * r * 0.7 + seed, y * 0.85, sa * r * 0.7) + 0.035 * noise3(ca * r * 2.1, y * 2.3 + seed, sa * r * 2.1);
      const R = radius(a) * (under + rough);
      P.push(ca * R, y + 0.05 * noise3(ca * 3 + seed, k, sa * 3), sa * R);
      const d = -y + 0.35 * noise3(ca * 2.2 + seed, 1, sa * 2.2) + 0.12 * noise3(ca * 9, seed, sa * 9);
      const c: RGB = d < 0.3 ? [0.55, 0.44, 0.3] : d < 1.15 ? [0.4, 0.29, 0.21] : d < 2.1 ? [1.02, 0.6, 0.31] : d < 3 ? [1.55, 1.42, 1.18] : d < 3.5 ? [0.72, 0.42, 0.24] : [0.36, 0.24, 0.14];
      C.push(...c, 0);
    }
  }
  for (let j = 0; j < ns; j++) {
    I.push(0, row(0, j + 1), row(0, j));
    for (let k = 0; k < nr + ny - 1; k++) I.push(row(k, j), row(k, j + 1), row(k + 1, j), row(k, j + 1), row(k + 1, j + 1), row(k + 1, j));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 4));
  g.setIndex(I);
  g.computeVertexNormals();
  return { geo: g, height, radius };
}

/** Open wax cell, mouth on +z. Flat shaded; darkens towards the bottom of the cell. */
export function cell(r = 0.5, depth = 0.6, wall = 0.13): G {
  const P: number[] = [],
    C: number[] = [];
  const hx = (k: number, i: number, z: number) => {
    const a = (i / 6) * TAU + Math.PI / 6;
    return [Math.cos(a) * k, Math.sin(a) * k, z];
  };
  const quad = (a: number[], b: number[], c: number[], d: number[], s: number[]) => {
    const v = [a, b, c, a, c, d],
      sh = [s[0], s[1], s[2], s[0], s[2], s[3]];
    v.forEach((p, i) => {
      P.push(...p);
      C.push(sh[i], sh[i] * 0.95, sh[i] * 0.9, 0);
    });
  };
  const ri = r - wall;
  for (let i = 0; i < 6; i++) {
    quad(hx(r, i, 0), hx(r, i + 1, 0), hx(ri, i + 1, 0.03), hx(ri, i, 0.03), [1, 1, 1.15, 1.15]);
    quad(hx(ri, i, 0.03), hx(ri, i + 1, 0.03), hx(ri * 0.9, i + 1, -depth), hx(ri * 0.9, i, -depth), [0.9, 0.9, 0.22, 0.22]);
    const a = hx(ri * 0.9, i, -depth),
      b = hx(ri * 0.9, i + 1, -depth);
    [a, b, [0, 0, -depth - 0.08]].forEach((p) => {
      P.push(...p);
      C.push(0.16, 0.14, 0.12, 0);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 4));
  g.computeVertexNormals();
  return ensure(g);
}

export const sphere = (r: number, w = 12, h = 8): G => ensure(mergeVertices(new THREE.SphereGeometry(r, w, h).deleteAttribute("uv") as G, 1e-4));
export const torus = (R: number, r: number, a = 8, b = 20, arc = TAU): G => ensure(new THREE.TorusGeometry(R, r, a, b, arc));
