import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { rng } from '../core/math';

interface Face { v: Vector3[]; inner: boolean }
type Poly = Face[];

const boxPoly = (h: Vector3): Poly => {
  const c = (x: number, y: number, z: number) => new Vector3(x * h.x, y * h.y, z * h.z);
  return [
    { inner: false, v: [c(1, -1, -1), c(1, 1, -1), c(1, 1, 1), c(1, -1, 1)] },
    { inner: false, v: [c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1), c(-1, -1, -1)] },
    { inner: false, v: [c(-1, 1, 1), c(1, 1, 1), c(1, 1, -1), c(-1, 1, -1)] },
    { inner: false, v: [c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1)] },
    { inner: false, v: [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)] },
    { inner: false, v: [c(1, -1, -1), c(-1, -1, -1), c(-1, 1, -1), c(1, 1, -1)] },
  ];
};

/** Keep the half-space n·x <= d, capping the cut with a new face. */
function clip(poly: Poly, n: Vector3, d: number, inner: boolean): Poly {
  const out: Poly = [];
  const cut: Vector3[] = [];
  for (const f of poly) {
    const v: Vector3[] = [];
    for (let i = 0; i < f.v.length; i++) {
      const a = f.v[i], b = f.v[(i + 1) % f.v.length];
      const da = n.dot(a) - d, db = n.dot(b) - d;
      if (da <= 0) v.push(a);
      if (da < 0 !== db < 0 && Math.abs(da - db) > 1e-9) {
        const p = a.clone().lerp(b, da / (da - db));
        v.push(p); cut.push(p);
      }
    }
    if (v.length >= 3) out.push({ v, inner: f.inner });
  }
  if (cut.length >= 3) {
    const c = cut.reduce((s, p) => s.add(p), new Vector3()).divideScalar(cut.length);
    const u = new Vector3(Math.abs(n.x) < 0.8 ? 1 : 0, Math.abs(n.x) < 0.8 ? 0 : 1, 0).cross(n).normalize();
    const w = new Vector3().crossVectors(n, u);
    const uniq: { p: Vector3; a: number }[] = [];
    for (const p of cut) {
      if (uniq.some((q) => q.p.distanceToSquared(p) < 1e-8)) continue;
      const r = p.clone().sub(c);
      uniq.push({ p, a: Math.atan2(r.dot(w), r.dot(u)) });
    }
    if (uniq.length >= 3) out.push({ inner, v: uniq.sort((a, b) => a.a - b.a).map((q) => q.p) });
  }
  return out;
}

export interface Cell { center: Vector3; hull: Vector3[]; half: Vector3 }

/**
 * Pre-scored plaster: a hewn block split into Voronoi cells. Returned as one
 * geometry whose vertices are rigidly weighted to one bone per cell, so the
 * intact block and all of its pieces are a single skinned draw.
 */
export function fracture(half: Vector3, count: number, seed: number): { geometry: BufferGeometry; cells: Cell[] } {
  const r = rng(seed);
  let body = boxPoly(half);
  // chop the corners and long edges so it reads as hand-trimmed plaster
  for (let i = 0; i < 9; i++) {
    const n = new Vector3(r() - 0.5, (r() - 0.5) * 0.9, r() - 0.5);
    n.set(Math.sign(n.x) * (0.4 + Math.abs(n.x)), n.y * 1.4, Math.sign(n.z) * (0.4 + Math.abs(n.z))).normalize();
    const reach = Math.abs(n.x) * half.x + Math.abs(n.y) * half.y + Math.abs(n.z) * half.z;
    body = clip(body, n, reach * (0.8 + r() * 0.1), false);
  }
  const seeds: Vector3[] = [];
  for (let i = 0; i < count; i++) {
    // cluster toward the middle so the break reads as an impact
    const k = 0.35 + 0.6 * r();
    seeds.push(new Vector3((r() * 2 - 1) * half.x * k, (r() * 2 - 1) * half.y * 0.92, (r() * 2 - 1) * half.z * k));
  }
  const pos: number[] = [], nor: number[] = [], bake: number[] = [], si: number[] = [], sw: number[] = [];
  const cells: Cell[] = [];
  const e1 = new Vector3(), e2 = new Vector3(), n = new Vector3();
  for (let i = 0; i < count; i++) {
    let p = body;
    for (let j = 0; j < count && p.length; j++) {
      if (j === i) continue;
      const m = seeds[j].clone().sub(seeds[i]);
      const l = m.length();
      m.divideScalar(l);
      p = clip(p, m, m.dot(seeds[i]) + l / 2, true);
    }
    if (p.length < 4) continue;
    const hull: Vector3[] = [];
    for (const f of p) for (const v of f.v) if (!hull.some((q) => q.distanceToSquared(v) < 1e-6)) hull.push(v);
    const center = hull.reduce((s, v) => s.add(v), new Vector3()).divideScalar(hull.length);
    const lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9);
    for (const v of hull) { lo.min(v); hi.max(v); }
    const id = cells.length;
    cells.push({ center, hull: hull.map((v) => v.clone().sub(center)), half: hi.sub(lo).multiplyScalar(0.5).max(new Vector3(0.05, 0.05, 0.05)) });
    for (const f of p) {
      for (let k = 1; k < f.v.length - 1; k++) {
        e1.subVectors(f.v[k], f.v[0]); e2.subVectors(f.v[k + 1], f.v[0]);
        n.crossVectors(e1, e2);
        if (n.lengthSq() < 1e-12) continue;
        n.normalize();
        for (const v of [f.v[0], f.v[k], f.v[k + 1]]) {
          pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z);
          bake.push(255, 255, f.inner ? 160 : 128, f.inner ? 0 : 255);
          si.push(id, 0, 0, 0); sw.push(1, 0, 0, 0);
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('bake', new BufferAttribute(new Uint8Array(bake), 4, true));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(si), 4));
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(sw), 4));
  return { geometry: g, cells };
}
