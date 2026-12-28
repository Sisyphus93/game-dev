import { Vector3 } from 'three';
import type { Rng } from '../core/math';
import type { Geo } from './kit';

interface Face { p: Vector3[]; cut: boolean }

export interface Shard {
  /** centroid in the parent's space */
  c: Vector3;
  /** hull vertices relative to the centroid */
  hull: Vector3[];
  geo: Geo;
  half: Vector3;
}

function clip(faces: Face[], n: Vector3, d: number): Face[] {
  const out: Face[] = [], cap: Vector3[] = [];
  for (const f of faces) {
    const q: Vector3[] = [];
    for (let i = 0; i < f.p.length; i++) {
      const a = f.p[i], b = f.p[(i + 1) % f.p.length], da = n.dot(a) - d, db = n.dot(b) - d;
      if (da <= 1e-7) q.push(a);
      if ((da < -1e-7 && db > 1e-7) || (da > 1e-7 && db < -1e-7)) { const x = a.clone().lerp(b, da / (da - db)); q.push(x); cap.push(x); }
      else if (Math.abs(da) <= 1e-7) cap.push(a);
    }
    if (q.length >= 3) out.push({ p: q, cut: f.cut });
  }
  if (cap.length >= 3 && out.length) {
    const u: Vector3[] = [];
    for (const c of cap) if (!u.some((k) => k.distanceToSquared(c) < 1e-8)) u.push(c);
    if (u.length >= 3) {
      const m = new Vector3(); u.forEach((c) => m.add(c)); m.multiplyScalar(1 / u.length);
      const t = Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
      const e1 = t.cross(n).normalize(), e2 = new Vector3().crossVectors(n, e1), v = new Vector3();
      const ang = new Map(u.map((c) => { v.subVectors(c, m); return [c, Math.atan2(v.dot(e2), v.dot(e1))]; }));
      u.sort((a, b) => ang.get(a)! - ang.get(b)!);
      out.push({ p: u, cut: true });
    }
  }
  return out;
}

/** Voronoi-shatter a box: each cell is the box clipped by the bisector planes to every other seed. */
export function fractureBox(w: number, h: number, d: number, count: number, rng: Rng, gap = 0.012): Shard[] {
  const x = w / 2, y = h / 2, z = d / 2;
  const c = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]].map((p) => new Vector3(p[0], p[1], p[2]));
  const box: Face[] = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]].map((f) => ({ p: f.map((i) => c[i]), cut: false }));
  // jittered grid seeds give plate-like dried-clay shards instead of slivers
  const cols = Math.max(2, Math.round(Math.sqrt((count * w) / d))), rows = Math.max(2, Math.round(count / cols));
  const seeds: Vector3[] = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++)
    seeds.push(new Vector3(-x + ((i + 0.5 + (rng() - 0.5) * 0.85) / cols) * w, (rng() - 0.5) * h * 0.7, -z + ((j + 0.5 + (rng() - 0.5) * 0.85) / rows) * d));
  const out: Shard[] = [], n = new Vector3(), m = new Vector3();
  for (let i = 0; i < seeds.length; i++) {
    let f = box;
    for (let j = 0; j < seeds.length && f.length; j++) {
      if (i === j) continue;
      n.subVectors(seeds[j], seeds[i]).normalize();
      m.addVectors(seeds[i], seeds[j]).multiplyScalar(0.5);
      f = clip(f, n.clone(), n.dot(m) - gap);
    }
    if (f.length < 4) continue;
    const s = shardFrom(f);
    if (s) out.push(s);
  }
  return out;
}

function shardFrom(f: Face[]): Shard | null {
  const hull: Vector3[] = [];
  for (const k of f) for (const p of k.p) if (!hull.some((q) => q.distanceToSquared(p) < 1e-7)) hull.push(p.clone());
  const c = new Vector3();
  hull.forEach((p) => c.add(p)); c.multiplyScalar(1 / hull.length);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], n = new Vector3(), a = new Vector3(), b = new Vector3();
  for (const k of f) {
    a.subVectors(k.p[1], k.p[0]); b.subVectors(k.p[2], k.p[0]); n.crossVectors(a, b).normalize();
    if (n.dot(a.copy(k.p[0]).sub(c)) < 0) { n.negate(); k.p = [...k.p].reverse(); }
    const base = pos.length / 3, ax = Math.abs(n.x) > Math.abs(n.y) ? (Math.abs(n.x) > Math.abs(n.z) ? 0 : 2) : Math.abs(n.y) > Math.abs(n.z) ? 1 : 2;
    for (const p of k.p) {
      pos.push(p.x - c.x, p.y - c.y, p.z - c.z); nor.push(n.x, n.y, n.z);
      if (ax === 0) uv.push(p.z, p.y); else if (ax === 1) uv.push(p.x, p.z); else uv.push(p.x, p.y);
    }
    for (let i = 1; i + 1 < k.p.length; i++) idx.push(base, base + i, base + i + 1);
  }
  const half = new Vector3(0.05, 0.05, 0.05);
  hull.forEach((p) => { p.sub(c); half.x = Math.max(half.x, Math.abs(p.x)); half.y = Math.max(half.y, Math.abs(p.y)); half.z = Math.max(half.z, Math.abs(p.z)); });
  return { c, hull, half, geo: { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) } };
}

/**
 * Shatter a posed skin. Bone china figures are slip-cast hollow, so each Voronoi region of the surface
 * becomes a thin curved shell: outer skin, offset inner skin, and a rim where it broke.
 */
export function fractureShell(pos: Float32Array, nor: Float32Array, idx: ArrayLike<number>, count: number, thick: number, rng: Rng): Shard[] {
  const nTri = idx.length / 3, seeds: Vector3[] = [];
  for (let i = 0; i < count; i++) { const t = Math.floor(rng() * nTri) * 3; seeds.push(new Vector3().fromArray(pos, idx[t] * 3)); }
  const groups: number[][] = seeds.map(() => []);
  for (let t = 0; t < nTri; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const x = (pos[a] + pos[b] + pos[c]) / 3, y = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, z = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    let bi = 0, bd = Infinity;
    for (let s = 0; s < seeds.length; s++) { const q = seeds[s], d = (q.x - x) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; bi = s; } }
    groups[bi].push(t);
  }
  const out: Shard[] = [];
  for (const g of groups) {
    if (g.length < 3) continue;
    const map = new Map<number, number>(), src: number[] = [], edges = new Map<string, [number, number]>();
    const tri: number[] = [];
    for (const t of g) {
      const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]].map((i) => { let k = map.get(i); if (k === undefined) { k = src.length; map.set(i, k); src.push(i); } return k; });
      tri.push(v[0], v[1], v[2]);
      for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3], rev = `${b},${a}`; if (edges.has(rev)) edges.delete(rev); else edges.set(`${a},${b}`, [a, b]); }
    }
    const c = new Vector3();
    for (const i of src) { c.x += pos[i * 3]; c.y += pos[i * 3 + 1]; c.z += pos[i * 3 + 2]; }
    c.multiplyScalar(1 / src.length);
    const n = src.length, P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [];
    const half = new Vector3(0.03, 0.03, 0.03);
    for (let s = 0; s < 2; s++) for (const i of src) {
      const o = s ? thick : 0, x = pos[i * 3] - nor[i * 3] * o - c.x, y = pos[i * 3 + 1] - nor[i * 3 + 1] * o - c.y, z = pos[i * 3 + 2] - nor[i * 3 + 2] * o - c.z, q = s ? -1 : 1;
      P.push(x, y, z); N.push(nor[i * 3] * q, nor[i * 3 + 1] * q, nor[i * 3 + 2] * q); U.push(x + z * 0.5, y);
      half.x = Math.max(half.x, Math.abs(x)); half.y = Math.max(half.y, Math.abs(y)); half.z = Math.max(half.z, Math.abs(z));
    }
    for (let i = 0; i < tri.length; i += 3) { I.push(tri[i], tri[i + 1], tri[i + 2], tri[i] + n, tri[i + 2] + n, tri[i + 1] + n); }
    for (const [a, b] of edges.values()) I.push(b, a, a + n, b, a + n, b + n);
    const hull: Vector3[] = [], st = Math.max(1, Math.floor(n / 6));
    for (let i = 0; i < n; i += st) hull.push(new Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
    out.push({ c, hull, half, geo: { pos: Float32Array.from(P), nor: Float32Array.from(N), uv: Float32Array.from(U), idx: Uint32Array.from(I) } });
  }
  return out;
}
