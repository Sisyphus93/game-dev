import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { bakeAO } from "./geometry";
import { Rng } from "./math";

export interface Shard {
  geometry: THREE.BufferGeometry;
  center: THREE.Vector3;
  half: THREE.Vector3;
}

interface Plane {
  n: THREE.Vector3;
  d: number;
}

/** Exact Voronoi decomposition of a box: each cell is the intersection of bisector half-spaces. */
export function voronoiShards(size: THREE.Vector3, seeds: THREE.Vector3[], planarUV = false): Shard[] {
  const h = size.clone().multiplyScalar(0.5);
  const boxPlanes: Plane[] = [
    { n: new THREE.Vector3(1, 0, 0), d: h.x },
    { n: new THREE.Vector3(-1, 0, 0), d: h.x },
    { n: new THREE.Vector3(0, 1, 0), d: h.y },
    { n: new THREE.Vector3(0, -1, 0), d: h.y },
    { n: new THREE.Vector3(0, 0, 1), d: h.z },
    { n: new THREE.Vector3(0, 0, -1), d: h.z },
  ];
  const shards: Shard[] = [];
  const c23 = new THREE.Vector3();
  const c31 = new THREE.Vector3();
  const c12 = new THREE.Vector3();
  seeds.forEach((s, i) => {
    const planes = [...boxPlanes];
    seeds.forEach((o, j) => {
      if (i === j) return;
      const n = o.clone().sub(s);
      const len = n.length();
      if (len < 1e-5) return;
      n.divideScalar(len);
      planes.push({ n, d: n.dot(s.clone().add(o).multiplyScalar(0.5)) });
    });
    const verts: THREE.Vector3[] = [];
    const P = planes.length;
    for (let a = 0; a < P - 2; a++) {
      for (let b = a + 1; b < P - 1; b++) {
        for (let c = b + 1; c < P; c++) {
          const n1 = planes[a].n;
          const n2 = planes[b].n;
          const n3 = planes[c].n;
          c23.crossVectors(n2, n3);
          const den = n1.dot(c23);
          if (Math.abs(den) < 1e-7) continue;
          c31.crossVectors(n3, n1);
          c12.crossVectors(n1, n2);
          const p = c23
            .clone()
            .multiplyScalar(planes[a].d)
            .addScaledVector(c31, planes[b].d)
            .addScaledVector(c12, planes[c].d)
            .divideScalar(den);
          let inside = true;
          for (const pl of planes) {
            if (pl.n.dot(p) > pl.d + 1e-5) {
              inside = false;
              break;
            }
          }
          if (inside && !verts.some((v) => v.distanceToSquared(p) < 1e-6)) verts.push(p);
        }
      }
    }
    if (verts.length < 4) return;
    const center = verts.reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(verts.length);
    const local = verts.map((v) => v.clone().sub(center));
    const geometry = new ConvexGeometry(local);
    const box = new THREE.Box3().setFromPoints(local);
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    if (half.x < 0.01 || half.y < 0.01 || half.z < 0.005) return;
    if (planarUV) {
      const pos = geometry.getAttribute("position");
      const uv = new Float32Array(pos.count * 2);
      for (let k = 0; k < pos.count; k++) {
        uv[k * 2] = (pos.getX(k) + center.x) / size.x + 0.5;
        uv[k * 2 + 1] = (pos.getY(k) + center.y) / size.y + 0.5;
      }
      geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    }
    bakeAO(geometry, { ao: 0.15, tint: 0.2, seed: i + 1 });
    shards.push({ geometry, center, half });
  });
  return shards;
}

export function gridSeeds(size: THREE.Vector3, nx: number, ny: number, nz: number, seed: number) {
  const rng = new Rng(seed);
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++)
      for (let k = 0; k < nz; k++)
        out.push(
          new THREE.Vector3(
            ((i + rng.range(0.15, 0.85)) / nx - 0.5) * size.x,
            ((j + rng.range(0.15, 0.85)) / ny - 0.5) * size.y,
            ((k + rng.range(0.15, 0.85)) / nz - 0.5) * size.z,
          ),
        );
  return out;
}

/** Impact-weighted seeds: dense near the strike point, sparse toward the rim. */
export function radialSeeds(radius: number, count: number, impact: THREE.Vector2, seed: number) {
  const rng = new Rng(seed);
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = Math.pow(rng.next(), 1.4) * radius * 1.15;
    const x = THREE.MathUtils.clamp(impact.x + Math.cos(a) * r, -radius, radius);
    const y = THREE.MathUtils.clamp(impact.y + Math.sin(a) * r, -radius, radius);
    out.push(new THREE.Vector3(x, y, 0));
  }
  return out;
}
