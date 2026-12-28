import { Data3DTexture, DataUtils, DoubleSide, HalfFloatType, LinearFilter, Ray, RGBAFormat, Vector3, type Color } from 'three';
import { clamp, rng, TAU } from '../core/math';
import type { Solid } from '../physics/world';
import { Surf } from '../physics/world';
import { ALBEDO, shared } from './materials';

export interface GILight {
  pos: Vector3;
  /** Colour times candela. */
  power: Vector3;
  /** Spot cone; omit for omni. */
  dir?: Vector3;
  cosOuter?: number;
  cosInner?: number;
  range: number;
}

const ray = new Ray(), o = new Vector3(), n = new Vector3(), h = new Vector3(), l = new Vector3(), E = new Vector3(), L = new Vector3(), e = new Vector3();

/**
 * Path-traced irradiance volume. Rays are cast on the CPU against the same BVH the
 * player collides with; every pass feeds the previous one back in as another
 * bounce. Probes store first-order spherical harmonics and are sampled by every
 * material and by the fog.
 */
export class IrradianceVolume {
  dims = [2, 2, 2];
  min = new Vector3();
  cell = 3;
  passes = 0;
  busy = false;
  private acc = new Float32Array(0);
  private sum = 0;
  private out = new Float32Array(0);
  private bad = new Float32Array(0);
  private tex: Data3DTexture[] = [];

  setup(min: Vector3, max: Vector3, cell: number) {
    this.cell = cell;
    this.min.copy(min);
    this.dims = [max.x - min.x, max.y - min.y, max.z - min.z].map((s) => Math.max(2, Math.ceil(s / cell) + 1));
    const c = this.dims[0] * this.dims[1] * this.dims[2];
    this.acc = new Float32Array(c * 12); this.out = new Float32Array(c * 12); this.bad = new Float32Array(c);
    this.sum = 0; this.passes = 0;
    for (const t of this.tex) t.dispose();
    this.tex = [0, 1, 2].map(() => {
      const t = new Data3DTexture(new Uint16Array(c * 4) as never, this.dims[0], this.dims[1], this.dims[2]);
      t.format = RGBAFormat; t.type = HalfFloatType; t.minFilter = t.magFilter = LinearFilter; t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    });
    shared.uGI0.value = this.tex[0]; shared.uGI1.value = this.tex[1]; shared.uGI2.value = this.tex[2];
    // texel centres sit on probes
    const [nx, ny, nz] = this.dims;
    (shared.uGIMin.value as Vector3).copy(min).addScalar(-cell / 2);
    (shared.uGIInv.value as Vector3).set(1 / (nx * cell), 1 / (ny * cell), 1 / (nz * cell));
  }

  /** Irradiance at a point for a given normal, from the last resolved pass. */
  sample(p: Vector3, nrm: Vector3 | null, res: Vector3) {
    const [nx, ny, nz] = this.dims;
    const x = clamp((p.x - this.min.x) / this.cell, 0, nx - 1.001), y = clamp((p.y - this.min.y) / this.cell, 0, ny - 1.001), z = clamp((p.z - this.min.z) / this.cell, 0, nz - 1.001);
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
    res.set(0, 0, 0);
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = c >> 2;
      const w = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (d ? fz : 1 - fz);
      const i = (xi + a + nx * (yi + b + ny * (zi + d))) * 12, q = this.out;
      const s = (k: number) => q[i + k] + (nrm ? q[i + k + 1] * nrm.x + q[i + k + 2] * nrm.y + q[i + k + 3] * nrm.z : 0);
      res.x += w * s(0); res.y += w * s(4); res.z += w * s(8);
    }
    res.x = Math.max(0, res.x); res.y = Math.max(0, res.y); res.z = Math.max(0, res.z);
    return res;
  }

  private direct(solid: Solid, lights: GILight[], p: Vector3, nrm: Vector3, r: () => number, res: Vector3) {
    res.set(0, 0, 0);
    const extra = lights.length - 1;
    // the key every time, one practical at random
    const pick = extra > 0 ? 1 + Math.floor(r() * extra) : -1;
    for (const i of pick > 0 ? [0, pick] : [0]) {
      const q = lights[i];
      if (!q) continue;
      l.subVectors(q.pos, p);
      const d = l.length();
      if (d > q.range || d < 1e-3) continue;
      l.divideScalar(d);
      const c = l.dot(nrm);
      if (c <= 0) continue;
      let k = c / (d * d + 0.2);
      if (q.dir) {
        const a = -l.dot(q.dir);
        if (a < q.cosOuter!) continue;
        k *= clamp((a - q.cosOuter!) / Math.max(1e-4, q.cosInner! - q.cosOuter!), 0, 1);
      }
      ray.origin.copy(p); ray.direction.copy(l);
      if (solid.bvh.raycastFirst(ray, DoubleSide, 0.02, d - 0.3)) continue;
      res.addScaledVector(q.power, k * (i ? extra : 1));
    }
    return res;
  }

  /** One refinement pass over every probe. Yields so callers can time-slice it. */
  *pass(solid: Solid, lights: GILight[], glow: Color, sky: (d: Vector3, res: Vector3) => Vector3, rays: number): Generator<number> {
    const [nx, ny, nz] = this.dims, r = rng(1337 + this.passes * 977);
    const w = this.passes + 1, total = nx * ny * nz;
    const rot = r() * TAU, jy = r();
    for (let i = 0; i < total; i++) {
      const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
      o.set(this.min.x + x * this.cell, this.min.y + y * this.cell, this.min.z + z * this.cell);
      let back = 0;
      const a = i * 12, A = this.acc;
      for (let k = 0; k < rays; k++) {
        const cy = 1 - (2 * (k + jy)) / rays, s = Math.sqrt(Math.max(0, 1 - cy * cy)), f = k * 2.399963 + rot + i * 0.7;
        const dx = Math.cos(f) * s, dz = Math.sin(f) * s;
        ray.origin.copy(o); ray.direction.set(dx, cy, dz);
        const q = solid.bvh.raycastFirst(ray, DoubleSide, 0, 400);
        if (!q) sky(ray.direction, L);
        else {
          n.copy(q.face!.normal);
          const face = q.faceIndex!;
          if (n.x * dx + n.y * cy + n.z * dz > 0) { back++; n.negate(); if (q.distance < 1.5) continue; }
          const surf = solid.surfOf(face);
          if (surf === Surf.Light) L.set(glow.r, glow.g, glow.b);
          else {
            h.copy(q.point).addScaledVector(n, 0.03);
            this.direct(solid, lights, h, n, r, E);
            if (this.passes) E.add(this.sample(h.addScaledVector(n, 0.5), n, e));
            const b = ALBEDO[surf];
            L.set((E.x * b[0]) / Math.PI, (E.y * b[1]) / Math.PI, (E.z * b[2]) / Math.PI);
          }
        }
        // E(n) = π·mean(L) + 2π·mean(L·ω)·n
        const c0 = (Math.PI * w) / rays, c1 = (2 * Math.PI * w) / rays;
        A[a] += L.x * c0; A[a + 1] += L.x * dx * c1; A[a + 2] += L.x * cy * c1; A[a + 3] += L.x * dz * c1;
        A[a + 4] += L.y * c0; A[a + 5] += L.y * dx * c1; A[a + 6] += L.y * cy * c1; A[a + 7] += L.y * dz * c1;
        A[a + 8] += L.z * c0; A[a + 9] += L.z * dx * c1; A[a + 10] += L.z * cy * c1; A[a + 11] += L.z * dz * c1;
      }
      this.bad[i] = Math.max(this.bad[i], back / rays);
      yield i / total;
    }
    this.sum += w;
    this.passes++;
    this.resolve();
  }

  private resolve() {
    const [nx, ny, nz] = this.dims, c = nx * ny * nz, Q = this.out;
    for (let i = 0; i < c * 12; i++) Q[i] = this.acc[i] / this.sum;
    // probes buried in plaster borrow from their neighbours instead of leaking black
    const ok = new Uint8Array(c);
    for (let i = 0; i < c; i++) ok[i] = this.bad[i] > 0.3 ? 0 : 1;
    for (let it = 0; it < 3; it++) {
      const next = ok.slice();
      for (let i = 0; i < c; i++) {
        if (ok[i]) continue;
        const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
        let m = 0;
        const s = new Float32Array(12);
        const add = (j: number) => { if (ok[j]) { m++; for (let k = 0; k < 12; k++) s[k] += Q[j * 12 + k]; } };
        if (x > 0) add(i - 1); if (x < nx - 1) add(i + 1);
        if (y > 0) add(i - nx); if (y < ny - 1) add(i + nx);
        if (z > 0) add(i - nx * ny); if (z < nz - 1) add(i + nx * ny);
        if (m) { for (let k = 0; k < 12; k++) Q[i * 12 + k] = s[k] / m; next[i] = 1; }
      }
      ok.set(next);
    }
    for (let ch = 0; ch < 3; ch++) {
      const d = this.tex[ch].image.data as unknown as Uint16Array;
      for (let i = 0; i < c; i++) for (let k = 0; k < 4; k++) d[i * 4 + k] = DataUtils.toHalfFloat(clamp(Q[i * 12 + ch * 4 + k], -6e4, 6e4));
      this.tex[ch].needsUpdate = true;
    }
  }
}
