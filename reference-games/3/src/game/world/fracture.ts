/**
 * Voronoi fracture. The solid is a convex polyhedron; each cell is that
 * polyhedron clipped by the bisecting plane against every other seed.
 */
import * as THREE from "three";
import type { Rand } from "../core/math";
import { v3 } from "../core/math";
import { ensure, type G, type RGB } from "./geo";

type Poly = { pts: THREE.Vector3[]; inner: boolean };

function clip(faces: Poly[], n: THREE.Vector3, d: number): Poly[] {
  const out: Poly[] = [],
    cap: THREE.Vector3[] = [];
  for (const f of faces) {
    const keep: THREE.Vector3[] = [];
    for (let i = 0; i < f.pts.length; i++) {
      const a = f.pts[i],
        b = f.pts[(i + 1) % f.pts.length];
      const da = n.dot(a) - d,
        db = n.dot(b) - d;
      if (da <= 0) keep.push(a);
      if (da < 0 !== db < 0 && Math.abs(da - db) > 1e-9) {
        const p = a.clone().lerp(b, da / (da - db));
        keep.push(p);
        cap.push(p);
      }
    }
    if (keep.length >= 3) out.push({ pts: keep, inner: f.inner });
  }
  if (cap.length >= 3) {
    const c = cap.reduce((s, p) => s.add(p), v3()).divideScalar(cap.length);
    const u = v3(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize(),
      w = n.clone().cross(u);
    const seen: THREE.Vector3[] = [];
    for (const p of cap) if (!seen.some((q) => q.distanceToSquared(p) < 1e-8)) seen.push(p);
    seen.sort((a, b) => Math.atan2(a.clone().sub(c).dot(w), a.clone().sub(c).dot(u)) - Math.atan2(b.clone().sub(c).dot(w), b.clone().sub(c).dot(u)));
    if (seen.length >= 3) out.push({ pts: seen, inner: true });
  }
  return out;
}

export interface Shard {
  geo: G;
  /** hull points relative to the centre */
  points: Float32Array;
  centre: THREE.Vector3;
}

export function shatter(outline: [number, number][], h: number, count: number, rnd: Rand, tint: RGB = [1, 1, 1], inner: RGB = [0.75, 0.7, 0.62]): Shard[] {
  const top = outline.map(([x, z]) => v3(x, h / 2, z)),
    bot = outline.map(([x, z]) => v3(x, -h / 2, z));
  const area = outline.reduce((s, [x, z], i) => {
    const [x2, z2] = outline[(i + 1) % outline.length];
    return s + x * z2 - x2 * z;
  }, 0);
  const solid: Poly[] = [
    { pts: area > 0 ? [...top].reverse() : top, inner: false },
    { pts: area > 0 ? bot : [...bot].reverse(), inner: false },
    ...outline.map((_, i) => {
      const j = (i + 1) % outline.length;
      return { pts: area > 0 ? [top[i], top[j], bot[j], bot[i]] : [top[j], top[i], bot[i], bot[j]], inner: false };
    }),
  ];
  const R = Math.max(...outline.map((p) => Math.hypot(...p)));
  const inside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, zi] = outline[i],
        [xj, zj] = outline[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const seeds: THREE.Vector3[] = [];
  let guard = 0;
  while (seeds.length < count && guard++ < 4000) {
    const x = (rnd() * 2 - 1) * R,
      z = (rnd() * 2 - 1) * R;
    if (inside(x, z)) seeds.push(v3(x, (rnd() - 0.5) * h * 0.8, z));
  }
  const shards: Shard[] = [];
  const mid = v3(),
    n = v3();
  for (let i = 0; i < seeds.length; i++) {
    let faces = solid;
    for (let j = 0; j < seeds.length && faces.length; j++) {
      if (i === j) continue;
      n.copy(seeds[j]).sub(seeds[i]).normalize();
      mid.copy(seeds[i]).add(seeds[j]).multiplyScalar(0.5);
      faces = clip(faces, n, n.dot(mid));
    }
    if (faces.length < 4) continue;
    const all = faces.flatMap((f) => f.pts);
    const c = all.reduce((s, p) => s.add(p), v3()).divideScalar(all.length);
    const P: number[] = [],
      C: number[] = [];
    for (const f of faces) {
      // orient away from the centroid
      const a = f.pts[0],
        nn = f.pts[1].clone().sub(a).cross(f.pts[2].clone().sub(a));
      const flip = nn.dot(a.clone().sub(c)) < 0;
      const col = f.inner ? inner : tint;
      for (let k = 1; k < f.pts.length - 1; k++) {
        const tri = flip ? [a, f.pts[k + 1], f.pts[k]] : [a, f.pts[k], f.pts[k + 1]];
        for (const p of tri) {
          P.push((p.x - c.x) * 0.985, p.y - c.y, (p.z - c.z) * 0.985);
          C.push(...col, 0);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(C, 4));
    g.computeVertexNormals();
    shards.push({ geo: ensure(g), points: new Float32Array(all.flatMap((p) => [(p.x - c.x) * 0.95, (p.y - c.y) * 0.95, (p.z - c.z) * 0.95])), centre: c });
  }
  return shards;
}
