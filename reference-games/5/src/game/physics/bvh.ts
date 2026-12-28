/**
 * Flat binned-SAH triangle BVH. Used for everything that asks a question of the set:
 * character collision, camera sweep, autofocus rays, debris contacts and the GI path tracer.
 */
const STACK = new Int32Array(128);
const TS = new Float64Array(128);

export class BVH {
  readonly count: number;
  /** v0, e1, e2 per triangle in leaf order */
  readonly tris: Float32Array;
  readonly nrm: Float32Array;
  /** leaf order -> source triangle */
  readonly id: Uint32Array;
  private readonly lo: Float32Array;
  private readonly hi: Float32Array;
  private readonly first: Int32Array;
  private readonly num: Int32Array;
  /** leaf-order index of the last ray hit */
  hit = -1;

  constructor(pos: ArrayLike<number>, idx: ArrayLike<number>) {
    const n = (this.count = Math.floor(idx.length / 3));
    const cen = new Float32Array(n * 3), tlo = new Float32Array(n * 3), thi = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const a = pos[idx[i * 3] * 3 + k], b = pos[idx[i * 3 + 1] * 3 + k], c = pos[idx[i * 3 + 2] * 3 + k];
        const l = Math.min(a, b, c), h = Math.max(a, b, c);
        tlo[i * 3 + k] = l; thi[i * 3 + k] = h; cen[i * 3 + k] = (l + h) * 0.5;
      }
    }
    const id = (this.id = new Uint32Array(n));
    for (let i = 0; i < n; i++) id[i] = i;
    const cap = Math.max(2, n * 2);
    const lo = (this.lo = new Float32Array(cap * 3));
    const hi = (this.hi = new Float32Array(cap * 3));
    const first = (this.first = new Int32Array(cap));
    const num = (this.num = new Int32Array(cap));
    let nodes = 1;
    const BINS = 12;
    const bc = new Int32Array(BINS), bl = new Float64Array(BINS * 3), bh = new Float64Array(BINS * 3);
    const areaR = new Float64Array(BINS);
    const st: number[] = n ? [0, 0, n] : [];
    while (st.length) {
      const end = st.pop()!, start = st.pop()!, node = st.pop()!;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
      for (let i = start; i < end; i++) {
        const t = id[i] * 3;
        if (tlo[t] < x0) x0 = tlo[t]; if (tlo[t + 1] < y0) y0 = tlo[t + 1]; if (tlo[t + 2] < z0) z0 = tlo[t + 2];
        if (thi[t] > x1) x1 = thi[t]; if (thi[t + 1] > y1) y1 = thi[t + 1]; if (thi[t + 2] > z1) z1 = thi[t + 2];
        if (cen[t] < cx0) cx0 = cen[t]; if (cen[t + 1] < cy0) cy0 = cen[t + 1]; if (cen[t + 2] < cz0) cz0 = cen[t + 2];
        if (cen[t] > cx1) cx1 = cen[t]; if (cen[t + 1] > cy1) cy1 = cen[t + 1]; if (cen[t + 2] > cz1) cz1 = cen[t + 2];
      }
      const N = node * 3;
      lo[N] = x0; lo[N + 1] = y0; lo[N + 2] = z0; hi[N] = x1; hi[N + 1] = y1; hi[N + 2] = z1;
      const cnt = end - start;
      if (cnt <= 4) { first[node] = start; num[node] = cnt; continue; }
      const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0;
      const ax = ex > ey ? (ex > ez ? 0 : 2) : ey > ez ? 1 : 2;
      const c0 = ax === 0 ? cx0 : ax === 1 ? cy0 : cz0;
      const ext = ax === 0 ? ex : ax === 1 ? ey : ez;
      let mid = (start + end) >> 1;
      if (ext > 1e-7) {
        bc.fill(0); bl.fill(Infinity); bh.fill(-Infinity);
        const sc = (BINS * 0.99999) / ext;
        for (let i = start; i < end; i++) {
          const t = id[i] * 3;
          const b = ((cen[t + ax] - c0) * sc) | 0;
          bc[b]++;
          for (let k = 0; k < 3; k++) {
            if (tlo[t + k] < bl[b * 3 + k]) bl[b * 3 + k] = tlo[t + k];
            if (thi[t + k] > bh[b * 3 + k]) bh[b * 3 + k] = thi[t + k];
          }
        }
        let a0 = Infinity, a1 = Infinity, a2 = Infinity, b0 = -Infinity, b1 = -Infinity, b2 = -Infinity, c = 0;
        for (let b = BINS - 1; b > 0; b--) {
          a0 = Math.min(a0, bl[b * 3]); a1 = Math.min(a1, bl[b * 3 + 1]); a2 = Math.min(a2, bl[b * 3 + 2]);
          b0 = Math.max(b0, bh[b * 3]); b1 = Math.max(b1, bh[b * 3 + 1]); b2 = Math.max(b2, bh[b * 3 + 2]);
          c += bc[b];
          const dx = b0 - a0, dy = b1 - a1, dz = b2 - a2;
          areaR[b] = c ? (dx * dy + dy * dz + dz * dx) * c : 0;
        }
        a0 = a1 = a2 = Infinity; b0 = b1 = b2 = -Infinity; c = 0;
        let best = Infinity, bi = -1;
        for (let b = 0; b < BINS - 1; b++) {
          a0 = Math.min(a0, bl[b * 3]); a1 = Math.min(a1, bl[b * 3 + 1]); a2 = Math.min(a2, bl[b * 3 + 2]);
          b0 = Math.max(b0, bh[b * 3]); b1 = Math.max(b1, bh[b * 3 + 1]); b2 = Math.max(b2, bh[b * 3 + 2]);
          c += bc[b];
          if (!c || c === cnt) continue;
          const dx = b0 - a0, dy = b1 - a1, dz = b2 - a2;
          const cost = (dx * dy + dy * dz + dz * dx) * c + areaR[b + 1];
          if (cost < best) { best = cost; bi = b; }
        }
        if (bi >= 0) {
          let i = start, j = end - 1;
          while (i <= j) {
            const b = ((cen[id[i] * 3 + ax] - c0) * sc) | 0;
            if (b <= bi) i++;
            else { const t = id[i]; id[i] = id[j]; id[j] = t; j--; }
          }
          if (i > start && i < end) mid = i;
        }
      }
      const left = nodes;
      nodes += 2;
      first[node] = left; num[node] = 0;
      st.push(left, start, mid, left + 1, mid, end);
    }
    const tris = (this.tris = new Float32Array(n * 9));
    const nrm = (this.nrm = new Float32Array(n * 3));
    for (let i = 0; i < n; i++) {
      const s = id[i] * 3, a = idx[s] * 3, b = idx[s + 1] * 3, c = idx[s + 2] * 3, o = i * 9;
      const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
      const ux = pos[b] - ax, uy = pos[b + 1] - ay, uz = pos[b + 2] - az;
      const vx = pos[c] - ax, vy = pos[c + 1] - ay, vz = pos[c + 2] - az;
      tris[o] = ax; tris[o + 1] = ay; tris[o + 2] = az;
      tris[o + 3] = ux; tris[o + 4] = uy; tris[o + 5] = uz;
      tris[o + 6] = vx; tris[o + 7] = vy; tris[o + 8] = vz;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l;
    }
  }

  /** Nearest hit distance or -1. `skip` flags source triangles that rays pass through. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number, skip: Uint8Array | null = null, any = false): number {
    this.hit = -1;
    if (!this.count) return -1;
    const { lo, hi, first, num, tris, id } = this;
    const ix = 1 / (Math.abs(dx) < 1e-12 ? 1e-12 : dx), iy = 1 / (Math.abs(dy) < 1e-12 ? 1e-12 : dy), iz = 1 / (Math.abs(dz) < 1e-12 ? 1e-12 : dz);
    let best = tMax, hit = -1, sp = 0, node = 0;
    for (;;) {
      const c = num[node];
      if (c > 0) {
        for (let i = first[node], e = i + c; i < e; i++) {
          const o = i * 9;
          const ux = tris[o + 3], uy = tris[o + 4], uz = tris[o + 5], vx = tris[o + 6], vy = tris[o + 7], vz = tris[o + 8];
          const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
          const det = ux * px + uy * py + uz * pz;
          if (det > -1e-10 && det < 1e-10) continue;
          const inv = 1 / det;
          const sx = ox - tris[o], sy = oy - tris[o + 1], sz = oz - tris[o + 2];
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          const t = (vx * qx + vy * qy + vz * qz) * inv;
          if (t > 1e-5 && t < best) {
            if (skip && skip[id[i]]) continue;
            best = t; hit = i;
            if (any) { this.hit = i; return t; }
          }
        }
      } else {
        const l = first[node], r = l + 1, L = l * 3, R = r * 3;
        let a = (lo[L] - ox) * ix, b = (hi[L] - ox) * ix;
        let n0 = a < b ? a : b, f0 = a < b ? b : a;
        a = (lo[L + 1] - oy) * iy; b = (hi[L + 1] - oy) * iy;
        if (a > b) { const t = a; a = b; b = t; } if (a > n0) n0 = a; if (b < f0) f0 = b;
        a = (lo[L + 2] - oz) * iz; b = (hi[L + 2] - oz) * iz;
        if (a > b) { const t = a; a = b; b = t; } if (a > n0) n0 = a; if (b < f0) f0 = b;
        const tl = f0 >= n0 && f0 >= 0 && n0 < best ? n0 : Infinity;
        a = (lo[R] - ox) * ix; b = (hi[R] - ox) * ix;
        n0 = a < b ? a : b; f0 = a < b ? b : a;
        a = (lo[R + 1] - oy) * iy; b = (hi[R + 1] - oy) * iy;
        if (a > b) { const t = a; a = b; b = t; } if (a > n0) n0 = a; if (b < f0) f0 = b;
        a = (lo[R + 2] - oz) * iz; b = (hi[R + 2] - oz) * iz;
        if (a > b) { const t = a; a = b; b = t; } if (a > n0) n0 = a; if (b < f0) f0 = b;
        const tr = f0 >= n0 && f0 >= 0 && n0 < best ? n0 : Infinity;
        if (tl <= tr) {
          if (tr !== Infinity) { STACK[sp] = r; TS[sp++] = tr; }
          if (tl !== Infinity) { node = l; continue; }
        } else {
          if (tl !== Infinity) { STACK[sp] = l; TS[sp++] = tl; }
          node = r; continue;
        }
      }
      let found = false;
      while (sp > 0) {
        sp--;
        if (TS[sp] < best) { node = STACK[sp]; found = true; break; }
      }
      if (!found) break;
    }
    this.hit = hit;
    return hit < 0 ? -1 : best;
  }

  /** Collect leaf-order triangle indices whose nodes overlap an AABB. */
  overlap(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, out: Int32Array): number {
    if (!this.count) return 0;
    const { lo, hi, first, num } = this;
    let sp = 0, n = 0;
    STACK[sp++] = 0;
    while (sp > 0) {
      const node = STACK[--sp], N = node * 3;
      if (lo[N] > x1 || hi[N] < x0 || lo[N + 1] > y1 || hi[N + 1] < y0 || lo[N + 2] > z1 || hi[N + 2] < z0) continue;
      const c = num[node];
      if (c > 0) {
        for (let i = first[node], e = i + c; i < e && n < out.length; i++) out[n++] = i;
      } else { STACK[sp++] = first[node]; STACK[sp++] = first[node] + 1; }
    }
    return n;
  }
}

/* ---------------- segment / triangle closest points (results in `CP`) ---------------- */
/** sx,sy,sz on segment; tx,ty,tz on triangle; d2 squared distance; cross=1 if the segment pierces the face */
export const CP = { sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0, d2: 0, cross: 0 };

function pointTri(px: number, py: number, pz: number, T: Float32Array, o: number) {
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const ux = T[o + 3], uy = T[o + 4], uz = T[o + 5], vx = T[o + 6], vy = T[o + 7], vz = T[o + 8];
  const wx = px - ax, wy = py - ay, wz = pz - az;
  const d1 = ux * wx + uy * wy + uz * wz, d2 = vx * wx + vy * wy + vz * wz;
  let s = 0, t = 0;
  if (d1 <= 0 && d2 <= 0) { /* a */ }
  else {
    const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz;
    const d3 = d1 - uu, d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - vv;
    if (d3 >= 0 && d4 <= d3) s = 1;
    else if (d6 >= 0 && d5 <= d6) t = 1;
    else {
      const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) s = d1 / (d1 - d3);
      else if (vb <= 0 && d2 >= 0 && d6 <= 0) t = d2 / (d2 - d6);
      else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); s = 1 - w; t = w; }
      else { const k = 1 / (va + vb + vc); s = vb * k; t = vc * k; }
    }
  }
  const x = ax + ux * s + vx * t, y = ay + uy * s + vy * t, z = az + uz * s + vz * t;
  const ex = px - x, ey = py - y, ez = pz - z, q = ex * ex + ey * ey + ez * ez;
  if (q < CP.d2) { CP.d2 = q; CP.sx = px; CP.sy = py; CP.sz = pz; CP.tx = x; CP.ty = y; CP.tz = z; }
}

function segSeg(px: number, py: number, pz: number, dx: number, dy: number, dz: number, qx: number, qy: number, qz: number, ex: number, ey: number, ez: number) {
  const rx = px - qx, ry = py - qy, rz = pz - qz;
  const a = dx * dx + dy * dy + dz * dz, e = ex * ex + ey * ey + ez * ez, f = ex * rx + ey * ry + ez * rz;
  let s = 0, t = 0;
  if (a > 1e-12) {
    const c = dx * rx + dy * ry + dz * rz;
    if (e <= 1e-12) s = Math.min(1, Math.max(0, -c / a));
    else {
      const b = dx * ex + dy * ey + dz * ez, den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  } else if (e > 1e-12) t = Math.min(1, Math.max(0, f / e));
  const x = px + dx * s, y = py + dy * s, z = pz + dz * s, u = qx + ex * t, v = qy + ey * t, w = qz + ez * t;
  const q = (x - u) ** 2 + (y - v) ** 2 + (z - w) ** 2;
  if (q < CP.d2) { CP.d2 = q; CP.sx = x; CP.sy = y; CP.sz = z; CP.tx = u; CP.ty = v; CP.tz = w; }
}

export function segTri(px: number, py: number, pz: number, qx: number, qy: number, qz: number, T: Float32Array, N: Float32Array, i: number) {
  const o = i * 9, m = i * 3;
  CP.d2 = Infinity; CP.cross = 0;
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const dx = qx - px, dy = qy - py, dz = qz - pz;
  const h0 = (px - ax) * N[m] + (py - ay) * N[m + 1] + (pz - az) * N[m + 2];
  const h1 = (qx - ax) * N[m] + (qy - ay) * N[m + 1] + (qz - az) * N[m + 2];
  if (h0 * h1 < 0) {
    const t = h0 / (h0 - h1);
    const x = px + dx * t, y = py + dy * t, z = pz + dz * t;
    pointTri(x, y, z, T, o);
    if (CP.d2 < 1e-8) { CP.cross = 1; CP.d2 = 0; return; }
    CP.d2 = Infinity;
  }
  pointTri(px, py, pz, T, o);
  pointTri(qx, qy, qz, T, o);
  const ux = T[o + 3], uy = T[o + 4], uz = T[o + 5], vx = T[o + 6], vy = T[o + 7], vz = T[o + 8];
  segSeg(px, py, pz, dx, dy, dz, ax, ay, az, ux, uy, uz);
  segSeg(px, py, pz, dx, dy, dz, ax, ay, az, vx, vy, vz);
  segSeg(px, py, pz, dx, dy, dz, ax + ux, ay + uy, az + uz, vx - ux, vy - uy, vz - uz);
}
