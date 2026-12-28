/**
 * Raytraced global illumination.
 *
 * A grid of probes is path traced against the same colliders the puppet walks
 * on. Every ray that hits the set gathers sun (with a shadow ray), nearby
 * flames and the previous pass's irradiance, so each pass adds a bounce. The
 * result is first-order spherical harmonics in three half-float 3D textures.
 * One coarse pass runs before the curtain; the rest refine during play.
 */
import * as THREE from "three";
import type { Physics } from "../core/physics";
import { rng } from "../core/math";
import { shared } from "./materials";

export interface GiEnv {
  min: THREE.Vector3;
  max: THREE.Vector3;
  res: [number, number, number];
  sunDir: THREE.Vector3;
  /** sun irradiance on a facing surface */
  sun: THREE.Color;
  sky: (d: THREE.Vector3, out: THREE.Color) => void;
  lamps: { p: THREE.Vector3; c: THREE.Color }[];
  gain: number;
}

const F0 = new THREE.Color(0.2, 0.18, 0.16);

export class IrradianceVolume {
  private n: number;
  private acc: Float32Array;
  private cur: Float32Array;
  private bad: Uint8Array;
  private weight = 0;
  private tex: THREE.Data3DTexture[] = [];
  private raw: Uint16Array<ArrayBuffer>[] = [];
  private cell = new THREE.Vector3();
  passes = 0;
  rays = 0;

  constructor(
    private env: GiEnv,
    private phys: Physics,
  ) {
    const [nx, ny, nz] = env.res;
    this.n = nx * ny * nz;
    this.acc = new Float32Array(this.n * 12);
    this.cur = new Float32Array(this.n * 12);
    this.bad = new Uint8Array(this.n);
    this.cell.set((env.max.x - env.min.x) / nx, (env.max.y - env.min.y) / ny, (env.max.z - env.min.z) / nz);
    for (let i = 0; i < 3; i++) {
      const raw = new Uint16Array(this.n * 4);
      const t = new THREE.Data3DTexture(raw, nx, ny, nz);
      t.format = THREE.RGBAFormat;
      t.type = THREE.HalfFloatType;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
      this.tex.push(t);
      this.raw.push(raw);
    }
  }

  bind() {
    const e = this.env;
    shared.tGiR.value = this.tex[0];
    shared.tGiG.value = this.tex[1];
    shared.tGiB.value = this.tex[2];
    shared.uGiMin.value.copy(e.min);
    shared.uGiInv.value.set(1 / (e.max.x - e.min.x), 1 / (e.max.y - e.min.y), 1 / (e.max.z - e.min.z));
    shared.uGiGain.value = e.gain;
  }

  private gather(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float32Array) {
    const e = this.env,
      [rx, ry, rz] = e.res;
    const i = Math.min(rx - 1, Math.max(0, Math.floor((x - e.min.x) / this.cell.x)));
    const j = Math.min(ry - 1, Math.max(0, Math.floor((y - e.min.y) / this.cell.y)));
    const k = Math.min(rz - 1, Math.max(0, Math.floor((z - e.min.z) / this.cell.z)));
    const o = (i + rx * (j + ry * k)) * 12,
      c = this.cur;
    for (let q = 0; q < 3; q++) out[q] = Math.max(0, c[o + q * 4] * nx + c[o + q * 4 + 1] * ny + c[o + q * 4 + 2] * nz + c[o + q * 4 + 3]);
  }

  /** One full pass over the probes. Yields progress so callers can time-slice. */
  *pass(rays: number): Generator<number> {
    const e = this.env,
      ph = this.phys,
      [rx, ry, rz] = e.res;
    const rnd = rng(91 + this.passes * 17);
    const d = new THREE.Vector3(),
      sky = new THREE.Color();
    const E = new Float32Array(3),
      sh = new Float32Array(12);
    const GOLD = 2.399963;
    const first = this.passes === 0;
    const fresh = new Float32Array(this.n * 12);
    let idx = 0;
    for (let k = 0; k < rz; k++)
      for (let j = 0; j < ry; j++) {
        for (let i = 0; i < rx; i++, idx++) {
          if (this.bad[idx]) continue;
          const ox = e.min.x + (i + 0.5) * this.cell.x,
            oy = e.min.y + (j + 0.5) * this.cell.y,
            oz = e.min.z + (k + 0.5) * this.cell.z;
          sh.fill(0);
          const ph0 = rnd() * 6.283,
            jy = rnd();
          let back = 0;
          for (let r = 0; r < rays; r++) {
            const y = 1 - (2 * (r + jy)) / rays,
              s = Math.sqrt(Math.max(0, 1 - y * y)),
              a = ph0 + r * GOLD;
            d.set(Math.cos(a) * s, y, Math.sin(a) * s);
            const h = ph.bakeRay(ox, oy, oz, d.x, d.y, d.z, 90);
            let lr: number, lg: number, lb: number;
            if (!h) {
              e.sky(d, sky);
              lr = sky.r;
              lg = sky.g;
              lb = sky.b;
            } else {
              const t = h.timeOfImpact;
              if (t < 0.001) {
                back++;
                continue;
              }
              let nx = h.normal.x,
                ny = h.normal.y,
                nz = h.normal.z;
              const facing = nx * d.x + ny * d.y + nz * d.z;
              if (facing > 0) {
                nx = -nx;
                ny = -ny;
                nz = -nz;
              }
              const px = ox + d.x * t + nx * 0.04,
                py = oy + d.y * t + ny * 0.04,
                pz = oz + d.z * t + nz * 0.04;
              E[0] = E[1] = E[2] = 0;
              if (!first) this.gather(px + nx * 0.3, py + ny * 0.3, pz + nz * 0.3, nx, ny, nz, E);
              const ndl = nx * e.sunDir.x + ny * e.sunDir.y + nz * e.sunDir.z;
              if (ndl > 0 && (e.sun.r > 0 || e.sun.g > 0) && !ph.occluded(px, py, pz, e.sunDir, 90)) {
                E[0] += e.sun.r * ndl;
                E[1] += e.sun.g * ndl;
                E[2] += e.sun.b * ndl;
              }
              for (const l of e.lamps) {
                const lx = l.p.x - px,
                  ly = l.p.y - py,
                  lz = l.p.z - pz,
                  d2 = lx * lx + ly * ly + lz * lz;
                if (d2 > 60) continue;
                const nd = (nx * lx + ny * ly + nz * lz) / Math.sqrt(d2);
                if (nd <= 0) continue;
                const f = nd / Math.max(0.2, d2);
                E[0] += l.c.r * f;
                E[1] += l.c.g * f;
                E[2] += l.c.b * f;
              }
              const al = ph.albedo.get(h.collider.handle) ?? F0,
                gl = ph.glow.get(h.collider.handle);
              lr = (al.r * E[0]) / Math.PI + (gl ? gl.r : 0);
              lg = (al.g * E[1]) / Math.PI + (gl ? gl.g : 0);
              lb = (al.b * E[2]) / Math.PI + (gl ? gl.b : 0);
            }
            sh[0] += lr * d.x;
            sh[1] += lr * d.y;
            sh[2] += lr * d.z;
            sh[3] += lr;
            sh[4] += lg * d.x;
            sh[5] += lg * d.y;
            sh[6] += lg * d.z;
            sh[7] += lg;
            sh[8] += lb * d.x;
            sh[9] += lb * d.y;
            sh[10] += lb * d.z;
            sh[11] += lb;
          }
          this.rays += rays;
          if (back > rays * 0.5) {
            this.bad[idx] = 1;
            continue;
          }
          // radiance SH -> cosine-convolved irradiance: pi*c0, (2pi/3)*c1 with c1 = 3<L w>
          const w0 = Math.PI / rays,
            w1 = (2 * Math.PI) / rays;
          for (let q = 0; q < 3; q++) {
            const b = q * 4;
            const w = sh[b + 3] * w0;
            let x = sh[b] * w1,
              y = sh[b + 1] * w1,
              z = sh[b + 2] * w1;
            const len = Math.hypot(x, y, z);
            if (len > w && len > 0) {
              x *= w / len;
              y *= w / len;
              z *= w / len;
            }
            const o = idx * 12 + b;
            fresh[o] = x;
            fresh[o + 1] = y;
            fresh[o + 2] = z;
            fresh[o + 3] = w;
          }
        }
        yield idx / this.n;
      }
    // the first pass lacks bounce light: use it to seed, never average it in
    const W = first ? 0 : rays;
    if (first) this.acc.set(fresh);
    else {
      const t = this.weight + W;
      for (let i = 0; i < fresh.length; i++) this.acc[i] = this.weight ? (this.acc[i] * this.weight + fresh[i] * W) / t : fresh[i];
      this.weight = t;
    }
    this.passes++;
    this.resolve();
  }

  private resolve() {
    const [rx, ry, rz] = this.env.res;
    this.cur.set(this.acc);
    // probes buried in the set borrow from their neighbours so nothing leaks black
    let bad = this.bad.slice();
    for (let it = 0; it < 3; it++) {
      const next = bad.slice();
      for (let k = 0, idx = 0; k < rz; k++)
        for (let j = 0; j < ry; j++)
          for (let i = 0; i < rx; i++, idx++) {
            if (!bad[idx]) continue;
            let n = 0;
            const s = new Float32Array(12);
            const take = (q: number) => {
              if (bad[q]) return;
              n++;
              for (let c = 0; c < 12; c++) s[c] += this.cur[q * 12 + c];
            };
            if (i > 0) take(idx - 1);
            if (i < rx - 1) take(idx + 1);
            if (j > 0) take(idx - rx);
            if (j < ry - 1) take(idx + rx);
            if (k > 0) take(idx - rx * ry);
            if (k < rz - 1) take(idx + rx * ry);
            if (n) {
              for (let c = 0; c < 12; c++) this.cur[idx * 12 + c] = s[c] / n;
              next[idx] = 0;
            }
          }
      bad = next;
    }
    const half = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < this.n; i++)
      for (let q = 0; q < 3; q++) for (let c = 0; c < 4; c++) this.raw[q][i * 4 + c] = half(Math.max(-60, Math.min(60, this.cur[i * 12 + q * 4 + c])));
    this.tex.forEach((t) => (t.needsUpdate = true));
  }

  dispose() {
    this.tex.forEach((t) => t.dispose());
  }
}
