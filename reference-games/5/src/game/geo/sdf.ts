import type { Geo } from './kit';

/** Signed-distance sculpting: houses, moulds, figures and the hand are modelled as clay, then surface-netted into a "scan". */
export type Sdf = (x: number, y: number, z: number) => number;

export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export const sphere = (cx: number, cy: number, cz: number, r: number): Sdf => (x, y, z) => Math.hypot(x - cx, y - cy, z - cz) - r;
export const ell = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Sdf => (x, y, z) => {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = Math.hypot(a, b, c);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  return (k0 * (k0 - 1)) / Math.hypot(a / rx, b / ry, c / rz);
};
export const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r = 0): Sdf => (x, y, z) => {
  const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
/** capsule with a linearly varying radius */
export const cone = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r1: number, r2 = r1): Sdf => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, dd = dx * dx + dy * dy + dz * dz || 1e-9;
  return (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / dd));
    return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (r1 + (r2 - r1) * t);
  };
};
/** vertical cylinder */
export const cyl = (cx: number, cy: number, cz: number, r: number, h: number, rd = 0): Sdf => (x, y, z) => {
  const a = Math.hypot(x - cx, z - cz) - r + rd, b = Math.abs(y - cy) - h + rd;
  return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - rd;
};
/** gable roof prism: ridge along z */
export const gable = (cx: number, y0: number, cz: number, hw: number, h: number, hd: number): Sdf => {
  const nl = Math.hypot(h, hw), nx = h / nl, ny = hw / nl;
  return (x, y, z) => Math.max(Math.abs(x - cx) * nx + (y - y0 - h) * ny, y0 - y, Math.abs(z - cz) - hd);
};

/**
 * Naive surface nets with a Newton snap onto the surface and per-face box-projected UV islands.
 * Coarse blocks far from the surface are skipped.
 */
export function surfaceNets(f: Sdf, min: [number, number, number], max: [number, number, number], cell: number): Geo {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1, ny = Math.ceil((max[1] - min[1]) / cell) + 1, nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const val = new Float32Array(nx * ny * nz), B = 4, half = B * cell * 0.5, lim = half * 1.7321 * 1.35;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const c = f(min[0] + i0 * cell + half, min[1] + j0 * cell + half, min[2] + k0 * cell + half);
    const far = Math.abs(c) > lim;
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++)
      val[at(i, j, k)] = far ? c : f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  }
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const P: number[] = [], N: number[] = [];
  const e = cell * 0.35;
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const o = at(i, j, k);
    const v = [val[o], val[o + 1], val[o + nx], val[o + nx + 1], val[o + nx * ny], val[o + nx * ny + 1], val[o + nx * ny + nx], val[o + nx * ny + nx + 1]];
    let m = 0;
    for (let q = 0; q < 8; q++) if (v[q] < 0) m |= 1 << q;
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, c = 0;
    const edge = (a: number, b: number) => {
      if (v[a] < 0 === v[b] < 0) return;
      const t = v[a] / (v[a] - v[b]);
      const ax = a & 1, ay = (a >> 1) & 1, az = a >> 2, bx = b & 1, by = (b >> 1) & 1, bz = b >> 2;
      sx += ax + (bx - ax) * t; sy += ay + (by - ay) * t; sz += az + (bz - az) * t; c++;
    };
    edge(0, 1); edge(2, 3); edge(4, 5); edge(6, 7); edge(0, 2); edge(1, 3); edge(4, 6); edge(5, 7); edge(0, 4); edge(1, 5); edge(2, 6); edge(3, 7);
    let x = min[0] + (i + sx / c) * cell, y = min[1] + (j + sy / c) * cell, z = min[2] + (k + sz / c) * cell;
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    const d = Math.max(-cell * 0.5, Math.min(cell * 0.5, f(x, y, z)));
    x -= gx * d; y -= gy * d; z -= gz * d;
    vid[o] = P.length / 3;
    P.push(x, y, z); N.push(gx, gy, gz);
  }
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const split = new Map<number, number>();
  const vert = (v: number, ax: number) => {
    const key = v * 3 + ax;
    let r = split.get(key);
    if (r === undefined) {
      r = pos.length / 3; split.set(key, r);
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      pos.push(x, y, z); nor.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
      if (ax === 0) uv.push(z, y); else if (ax === 1) uv.push(x, z); else uv.push(x, y);
    }
    return r;
  };
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const nX = Math.abs(N[a * 3] + N[b * 3] + N[c * 3] + N[d * 3]), nY = Math.abs(N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1] + N[d * 3 + 1]), nZ = Math.abs(N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2] + N[d * 3 + 2]);
    const ax = nX > nY ? (nX > nZ ? 0 : 2) : nY > nZ ? 1 : 2;
    const A = vert(a, ax), Bv = vert(b, ax), C = vert(c, ax), D = vert(d, ax);
    if (flip) idx.push(A, C, Bv, A, D, C); else idx.push(A, Bv, C, A, C, D);
  };
  const Y = nx, Z = nx * ny;
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const o = at(i, j, k), s = val[o] < 0;
    if (s !== val[o + 1] < 0) quad(vid[o - Y - Z], vid[o - Z], vid[o], vid[o - Y], !s);
    if (s !== val[o + Y] < 0) quad(vid[o - Z - 1], vid[o - 1], vid[o], vid[o - Z], !s);
    if (s !== val[o + Z] < 0) quad(vid[o - 1 - Y], vid[o - Y], vid[o], vid[o - 1], !s);
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
}

/* -------------------------------------------------------------------------- */

export interface BoneDef { name: string; parent: number; x: number; y: number; z: number }
/** One lump of clay owned by a bone. */
export interface Lump { b: number; f: Sdf; k?: number }

/**
 * Sculpt a figure as smooth-blended lumps, mesh it, and derive skin weights from each lump's distance.
 * `carve` cuts (eye holes, seams, dents) after blending.
 */
export function sculptRig(lumps: Lump[], blend: number, min: [number, number, number], max: [number, number, number], cell: number, carve?: (d: number, x: number, y: number, z: number) => number, soft = 0.05) {
  const f: Sdf = (x, y, z) => {
    let d = 1e3;
    for (const l of lumps) d = d > 900 ? l.f(x, y, z) : smin(d, l.f(x, y, z), l.k ?? blend);
    return carve ? carve(d, x, y, z) : d;
  };
  const g = surfaceNets(f, min, max, cell);
  const n = g.pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const acc = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const x = g.pos[i * 3], y = g.pos[i * 3 + 1], z = g.pos[i * 3 + 2];
    acc.clear();
    let best = Infinity;
    const ds = lumps.map((l) => { const d = l.f(x, y, z); if (d < best) best = d; return d; });
    lumps.forEach((l, j) => { const w = Math.exp(-(ds[j] - best) / soft); if (w > 0.02) acc.set(l.b, Math.max(acc.get(l.b) ?? 0, w)); });
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, b) => a + b[1], 0);
    top.forEach(([b, w], j) => { si[i * 4 + j] = b; sw[i * 4 + j] = w / s; });
  }
  return { g, si, sw };
}
