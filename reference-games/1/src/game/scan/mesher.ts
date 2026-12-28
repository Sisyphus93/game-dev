import { BufferAttribute, BufferGeometry } from 'three';
import { clamp } from '../core/math';
import type { SDF } from './sdf';

export interface ScanOptions {
  min: [number, number, number];
  max: [number, number, number];
  /** Scan resolution in world units. */
  cell: number;
  /** Cavity radius for the baked occlusion channel. */
  ao?: number;
  /** Probe depth for the baked translucency channel. */
  thick?: number;
  /** Geometry only, for collision hulls and light transport. */
  plain?: boolean;
}

const EDGES: [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * The "photogrammetry" step: polygonise a sculpt with surface nets, pull each
 * vertex back onto the true surface, then bake what a scan would have captured —
 * cavity occlusion, wall thickness and curvature — into one packed attribute.
 *
 *   bake.x  cavity occlusion    bake.y  thickness
 *   bake.z  curvature (0.5 flat, >0.5 worn edge, <0.5 crease)
 */
export function scan(sdf: SDF, o: ScanOptions): BufferGeometry {
  const { min, max, cell } = o;
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const sxy = nx * ny;
  const f = new Float32Array(sxy * nz);
  // y is innermost so sculpts can cache per-column work
  for (let k = 0; k < nz; k++) {
    const z = min[2] + k * cell;
    for (let i = 0; i < nx; i++) {
      const x = min[0] + i * cell;
      for (let j = 0; j < ny; j++) f[i + nx * j + sxy * k] = sdf(x, min[1] + j * cell, z);
    }
  }

  const vid = new Int32Array(f.length).fill(-1);
  const pos: number[] = [];
  const c = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const b = i + nx * j + sxy * k;
        let mask = 0;
        for (let q = 0; q < 8; q++) {
          const v = f[b + (q & 1) + ((q >> 1) & 1) * nx + (q >> 2) * sxy];
          c[q] = v;
          if (v < 0) mask |= 1 << q;
        }
        if (mask === 0 || mask === 255) continue;
        let px = 0, py = 0, pz = 0, n = 0;
        for (const [a, e] of EDGES) {
          if ((((mask >> a) ^ (mask >> e)) & 1) === 0) continue;
          const t = c[a] / (c[a] - c[e]);
          px += (a & 1) + ((e & 1) - (a & 1)) * t;
          py += ((a >> 1) & 1) + (((e >> 1) & 1) - ((a >> 1) & 1)) * t;
          pz += (a >> 2) + ((e >> 2) - (a >> 2)) * t;
          n++;
        }
        vid[b] = pos.length / 3;
        pos.push(min[0] + (i + px / n) * cell, min[1] + (j + py / n) * cell, min[2] + (k + pz / n) * cell);
      }

  const idx: number[] = [];
  const quad = (a: number, b: number, d: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || d < 0 || e < 0) return;
    if (flip) idx.push(a, d, b, a, e, d);
    else idx.push(a, b, d, a, d, e);
  };
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const b = i + nx * j + sxy * k;
        const s = f[b] < 0;
        if (j > 0 && k > 0 && s !== f[b + 1] < 0) quad(vid[b - nx - sxy], vid[b - sxy], vid[b], vid[b - nx], !s);
        if (i > 0 && k > 0 && s !== f[b + nx] < 0) quad(vid[b - sxy - 1], vid[b - 1], vid[b], vid[b - sxy], !s);
        if (i > 0 && j > 0 && s !== f[b + sxy] < 0) quad(vid[b - 1 - nx], vid[b - nx], vid[b], vid[b - 1], !s);
      }

  const n = pos.length / 3;
  const P = new Float32Array(pos);
  const g = new BufferGeometry();
  g.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
  g.setAttribute('position', new BufferAttribute(P, 3));

  const N = new Float32Array(n * 3);
  const B = new Uint8Array(n * 4);
  const e = cell * 0.4;
  const R = o.ao ?? cell * 6, T = o.thick ?? 0.4;
  const rounds = 1;
  // baked channels read the distance grid; only position and normal need the exact sculpt
  const field = (x: number, y: number, z: number) => {
    const gx = clamp((x - min[0]) / cell, 0, nx - 1.001), gy = clamp((y - min[1]) / cell, 0, ny - 1.001), gz = clamp((z - min[2]) / cell, 0, nz - 1.001);
    const i = gx | 0, j = gy | 0, k = gz | 0, u = gx - i, v = gy - j, w = gz - k, b = i + nx * j + sxy * k;
    const a0 = f[b] + (f[b + 1] - f[b]) * u, a1 = f[b + nx] + (f[b + nx + 1] - f[b + nx]) * u;
    const c0 = f[b + sxy] + (f[b + sxy + 1] - f[b + sxy]) * u, c1 = f[b + sxy + nx] + (f[b + sxy + nx + 1] - f[b + sxy + nx]) * u;
    const p0 = a0 + (a1 - a0) * v, p1 = c0 + (c1 - c0) * v;
    return p0 + (p1 - p0) * w;
  };
  for (let v = 0; v < n; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let gx = 0, gy = 1, gz = 0;
    for (let it = 0; it <= rounds; it++) {
      const a = sdf(x + e, y - e, z - e), b = sdf(x - e, y - e, z + e);
      const d = sdf(x - e, y + e, z - e), h = sdf(x + e, y + e, z + e);
      gx = a - b - d + h; gy = -a - b + d + h; gz = -a + b - d + h;
      const l = Math.hypot(gx, gy, gz) || 1;
      if (it < rounds) {
        // Newton step; gradient magnitude corrects sculpts that are not true distances
        const dist = clamp((a + b + d + h) * 0.25 / Math.max(0.35, l / (4 * e)), -cell * 0.6, cell * 0.6);
        x -= (gx / l) * dist; y -= (gy / l) * dist; z -= (gz / l) * dist;
      }
      gx /= l; gy /= l; gz /= l;
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N[v * 3] = gx; N[v * 3 + 1] = gy; N[v * 3 + 2] = gz;
    if (o.plain) { B[v * 4] = 255; B[v * 4 + 1] = 255; B[v * 4 + 2] = 128; continue; }

    let occ = 0;
    for (let s = 1; s <= 4; s++) {
      const h = (R * s) / 4;
      occ += clamp((h - field(x + gx * h, y + gy * h, z + gz * h)) / h, 0, 1) * (0.42 - s * 0.055);
    }
    let thick = 0;
    for (let s = 1; s <= 3; s++) {
      const h = (T * s) / 3;
      thick += clamp((-2 * field(x - gx * h, y - gy * h, z - gz * h)) / h, 0, 1) / 3;
    }
    // tangent frame for curvature
    const ax = Math.abs(gx) < 0.8 ? 1 : 0, az = 1 - ax;
    let tx = gy * az, ty = gz * ax - gx * az, tz = -gy * ax;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    const bx = gy * tz - gz * ty, by = gz * tx - gx * tz, bz = gx * ty - gy * tx;
    const r = cell * 1.6;
    const cv =
      (field(x + tx * r, y + ty * r, z + tz * r) + field(x - tx * r, y - ty * r, z - tz * r) +
        field(x + bx * r, y + by * r, z + bz * r) + field(x - bx * r, y - by * r, z - bz * r)) / (4 * r);
    B[v * 4] = clamp(1 - occ, 0, 1) * 255;
    B[v * 4 + 1] = thick * 255;
    B[v * 4 + 2] = clamp(0.5 + cv * 1.1, 0, 1) * 255;
    B[v * 4 + 3] = 255;
  }
  g.setAttribute('normal', new BufferAttribute(N, 3));
  g.setAttribute('bake', new BufferAttribute(B, 4, true));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
