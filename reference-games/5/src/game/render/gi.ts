import { ClampToEdgeWrapping, Data3DTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';
import { TAU, makeRng } from '../core/math';
import type { BVH } from '../physics/bvh';

export interface GiLight {
  pos: Vector3;
  /** radiant intensity, linear rgb */
  col: [number, number, number];
  dir?: Vector3;
  /** cos of outer / inner cone */
  cosO?: number;
  cosI?: number;
  /** transmission of the gobo for a direction from the lamp */
  gobo?: (p: Vector3) => number;
  range?: number;
  /** soft radius: avoids fireflies next to practicals */
  soft?: number;
}

export interface GiJob {
  bvh: BVH;
  alb: Float32Array;
  skip: Uint8Array;
  lights: GiLight[];
  /** radiance of whatever is beyond the set */
  sky: (dx: number, dy: number, dz: number, out: Float64Array) => void;
}

/**
 * Irradiance volume traced on the CPU against the real set: every probe fires rays, shades what they hit
 * with shadow-tested lights, then a second pass bounces that light again. Stored as L1 spherical harmonics
 * in four half-float 3D textures (ambient, x, y, z).
 */
export class GiVolume {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly min: Vector3;
  readonly cell: number;
  readonly tex: Data3DTexture[];
  private cur: Float32Array;
  private valid: Uint8Array;
  rays = 0;

  constructor(min: Vector3, max: Vector3, cell: number) {
    this.min = min.clone(); this.cell = cell;
    this.nx = Math.ceil((max.x - min.x) / cell) + 1;
    this.ny = Math.ceil((max.y - min.y) / cell) + 1;
    this.nz = Math.ceil((max.z - min.z) / cell) + 1;
    const n = this.nx * this.ny * this.nz;
    this.cur = new Float32Array(n * 12);
    this.valid = new Uint8Array(n);
    this.tex = [0, 1, 2, 3].map(() => {
      const t = new Data3DTexture(new Uint16Array(n * 4), this.nx, this.ny, this.nz);
      t.format = RGBAFormat; t.type = HalfFloatType;
      t.minFilter = t.magFilter = LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping;
      t.unpackAlignment = 1; t.needsUpdate = true;
      return t;
    });
  }

  private lookup(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float64Array) {
    const { cell, min } = this;
    const fx = Math.min(this.nx - 1.001, Math.max(0, (x - min.x) / cell)), fy = Math.min(this.ny - 1.001, Math.max(0, (y - min.y) / cell)), fz = Math.min(this.nz - 1.001, Math.max(0, (z - min.z) / cell));
    const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k;
    out[0] = out[1] = out[2] = 0;
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = c >> 2;
      const q = (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w);
      if (q < 1e-4) continue;
      const o = (i + a + this.nx * (j + b + this.ny * (k + d))) * 12, C = this.cur;
      for (let s = 0; s < 3; s++) out[s] += q * Math.max(0, C[o + s] + C[o + 3 + s] * nx + C[o + 6 + s] * ny + C[o + 9 + s] * nz);
    }
  }

  /** Time-sliced bake. Yields 0..1 so the loading card can keep moving. */
  *bake(job: GiJob, raysA: number, raysB: number, slice = 18): Generator<number> {
    const { bvh, alb, skip, lights, sky } = job;
    const n = this.nx * this.ny * this.nz, rng = makeRng(77);
    const E = new Float64Array(3), S = new Float64Array(3), D = new Vector3();
    let t0 = performance.now();
    const total = n * (raysA + raysB);
    let done = 0;
    for (let pass = 0; pass < 2; pass++) {
      const R = pass ? raysB : raysA, next = new Float32Array(n * 12);
      this.valid.fill(0);
      let p = 0;
      for (let k = 0; k < this.nz; k++) for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++, p++) {
        const px = this.min.x + i * this.cell, py = this.min.y + j * this.cell, pz = this.min.z + k * this.cell;
        // random rotation of a spherical Fibonacci set
        const a1 = rng() * TAU, ca = Math.cos(a1), sa = Math.sin(a1), tilt = rng() * Math.PI, ct = Math.cos(tilt), st = Math.sin(tilt);
        let back = 0, o = p * 12;
        for (let r = 0; r < R; r++) {
          const y = 1 - (2 * r + 1) / R, q = Math.sqrt(1 - y * y), f = r * 2.399963;
          const x0 = Math.cos(f) * q, z0 = Math.sin(f) * q;
          const x1 = x0 * ca - z0 * sa, z1 = x0 * sa + z0 * ca;
          const dx = x1, dy = y * ct - z1 * st, dz = y * st + z1 * ct;
          const t = bvh.raycast(px, py, pz, dx, dy, dz, 140);
          let lr = 0, lg = 0, lb = 0;
          if (t < 0) { sky(dx, dy, dz, S); lr = S[0]; lg = S[1]; lb = S[2]; }
          else {
            const h = bvh.hit, m = h * 3;
            const nx = bvh.nrm[m], ny = bvh.nrm[m + 1], nz = bvh.nrm[m + 2];
            if (nx * dx + ny * dy + nz * dz > 0) { back++; continue; }
            const hx = px + dx * t + nx * 0.03, hy = py + dy * t + ny * 0.03, hz = pz + dz * t + nz * 0.03;
            let er = 0, eg = 0, eb = 0;
            for (const l of lights) {
              const vx = l.pos.x - hx, vy = l.pos.y - hy, vz = l.pos.z - hz, d2 = vx * vx + vy * vy + vz * vz;
              if (l.range && d2 > l.range * l.range) continue;
              const d = Math.sqrt(d2), nl = (nx * vx + ny * vy + nz * vz) / d;
              if (nl <= 0) continue;
              let g = nl / (d2 + (l.soft ?? 0.3));
              if (l.dir) {
                const cs = -(vx * l.dir.x + vy * l.dir.y + vz * l.dir.z) / d;
                if (cs < l.cosO!) continue;
                g *= Math.min(1, (cs - l.cosO!) / Math.max(1e-4, l.cosI! - l.cosO!));
              }
              if (l.gobo) g *= l.gobo(D.set(hx, hy, hz));
              if (g < 1e-5) continue;
              this.rays++;
              if (bvh.raycast(hx, hy, hz, vx / d, vy / d, vz / d, d - 0.25, skip, true) >= 0) continue;
              er += l.col[0] * g; eg += l.col[1] * g; eb += l.col[2] * g;
            }
            if (pass) { this.lookup(hx + nx * 0.4, hy + ny * 0.4, hz + nz * 0.4, nx, ny, nz, E); er += E[0]; eg += E[1]; eb += E[2]; }
            const s = bvh.id[h] * 3, k1 = 1 / Math.PI;
            lr = er * alb[s] * k1; lg = eg * alb[s + 1] * k1; lb = eb * alb[s + 2] * k1;
          }
          this.rays++;
          next[o] += lr; next[o + 1] += lg; next[o + 2] += lb;
          next[o + 3] += lr * dx; next[o + 4] += lg * dx; next[o + 5] += lb * dx;
          next[o + 6] += lr * dy; next[o + 7] += lg * dy; next[o + 8] += lb * dy;
          next[o + 9] += lr * dz; next[o + 10] += lg * dz; next[o + 11] += lb * dz;
        }
        const w0 = Math.PI / R, w1 = (2 * Math.PI) / R;
        for (let c = 0; c < 3; c++) next[o + c] *= w0;
        for (let c = 3; c < 12; c++) next[o + c] *= w1;
        this.valid[p] = back < R * 0.22 ? 1 : 0;
        done += R;
        if (performance.now() - t0 > slice) { yield done / total; t0 = performance.now(); }
      }
      this.dilate(next);
      this.cur = next;
    }
    this.upload();
    yield 1;
  }

  /** Probes buried in geometry borrow from open neighbours so walls never leak black. */
  private dilate(d: Float32Array) {
    const { nx, ny, nz } = this;
    for (let it = 0; it < 4; it++) {
      const v = this.valid.slice();
      let p = 0;
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, p++) {
        if (v[p]) continue;
        let c = 0;
        const acc = new Float64Array(12);
        for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const a = i + dx, b = j + dy, e = k + dz;
          if (a < 0 || b < 0 || e < 0 || a >= nx || b >= ny || e >= nz) continue;
          const q = a + nx * (b + ny * e);
          if (!v[q]) continue;
          for (let s = 0; s < 12; s++) acc[s] += d[q * 12 + s];
          c++;
        }
        if (c) { for (let s = 0; s < 12; s++) d[p * 12 + s] = acc[s] / c; this.valid[p] = 1; }
        else if (it === 3) for (let s = 0; s < 12; s++) d[p * 12 + s] = 0;
      }
    }
  }

  private upload() {
    const n = this.nx * this.ny * this.nz;
    for (let b = 0; b < 4; b++) {
      const a = this.tex[b].image.data as unknown as Uint16Array;
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) a[i * 4 + c] = DataUtils.toHalfFloat(Math.max(-60000, Math.min(60000, this.cur[i * 12 + b * 3 + c])));
        a[i * 4 + 3] = DataUtils.toHalfFloat(1);
      }
      this.tex[b].needsUpdate = true;
    }
  }

  /** Irradiance at a point, for CPU-side decisions (particles, exposure). */
  sample(p: Vector3, n: Vector3, out: Float64Array) {
    this.lookup(p.x, p.y, p.z, n.x, n.y, n.z, out);
  }

  dispose() { this.tex.forEach((t) => t.dispose()); }
}
