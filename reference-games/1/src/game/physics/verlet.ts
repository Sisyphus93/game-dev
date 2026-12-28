import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Vector3 } from 'three';
import { TAU } from '../core/math';

/** Position-Verlet chain. Thread, scarf ends, and the string of freed teeth. */
export class Rope {
  p: Vector3[] = [];
  o: Vector3[] = [];
  pinned = new Set<number>([0]);
  gravity = -22;
  damping = 0.965;
  constructor(public n: number, public seg: number, at = new Vector3()) {
    for (let i = 0; i < n; i++) {
      const v = at.clone(); v.y -= i * seg * 0.2; v.x += i * 0.02;
      this.p.push(v); this.o.push(v.clone());
    }
  }
  reset(at: Vector3) {
    for (let i = 0; i < this.n; i++) { this.p[i].copy(at); this.p[i].y -= i * 0.02; this.p[i].x += (i % 2) * 0.02; this.o[i].copy(this.p[i]); }
  }
  step(dt: number, iters = 8, collide?: (p: Vector3, i: number) => void, force?: (p: Vector3, i: number) => Vector3) {
    const g = this.gravity * dt * dt;
    for (let i = 0; i < this.n; i++) {
      if (this.pinned.has(i)) continue;
      const p = this.p[i], o = this.o[i];
      const vx = (p.x - o.x) * this.damping, vy = (p.y - o.y) * this.damping, vz = (p.z - o.z) * this.damping;
      o.copy(p);
      p.x += vx; p.y += vy + g; p.z += vz;
      if (force) p.addScaledVector(force(p, i), dt * dt);
    }
    for (let k = 0; k < iters; k++) {
      for (let i = 0; i < this.n - 1; i++) {
        const a = this.p[i], b = this.p[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const l = Math.hypot(dx, dy, dz) || 1e-6;
        if (l <= this.seg && k > 0) continue; // thread pulls, it never pushes
        const wa = this.pinned.has(i) ? 0 : 1, wb = this.pinned.has(i + 1) ? 0 : 1;
        if (wa + wb === 0) continue;
        const f = Math.max(0, l - this.seg) / l / (wa + wb);
        a.x += dx * f * wa; a.y += dy * f * wa; a.z += dz * f * wa;
        b.x -= dx * f * wb; b.y -= dy * f * wb; b.z -= dz * f * wb;
      }
    }
    if (collide) for (let i = 0; i < this.n; i++) if (!this.pinned.has(i)) collide(this.p[i], i);
  }
}

/** Tube skin for a rope, rebuilt on exposure ticks. */
export class RopeSkin {
  geometry = new BufferGeometry();
  private pos: BufferAttribute;
  private nor: BufferAttribute;
  private T = new Vector3();
  private N = new Vector3();
  private B = new Vector3();
  constructor(public n: number, public radius: number, public radial = 5) {
    const c = n * radial;
    this.pos = new BufferAttribute(new Float32Array(c * 3), 3).setUsage(DynamicDrawUsage);
    this.nor = new BufferAttribute(new Float32Array(c * 3), 3).setUsage(DynamicDrawUsage);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial);
      idx.push(a, b, b + radial, a, b + radial, a + radial);
    }
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('normal', this.nor);
    this.geometry.setAttribute('bake', new BufferAttribute(new Uint8Array(c * 4).fill(255).map((v, i) => (i % 4 === 2 ? 128 : v)), 4, true));
    this.geometry.setIndex(idx);
  }
  update(p: Vector3[], origin?: Vector3, taper = 0) {
    const { T, N, B, radial } = this;
    const ox = origin?.x ?? 0, oy = origin?.y ?? 0, oz = origin?.z ?? 0;
    for (let i = 0; i < this.n; i++) {
      T.subVectors(p[Math.min(i + 1, this.n - 1)], p[Math.max(0, i - 1)]);
      if (T.lengthSq() < 1e-10) T.set(0, 1, 0); else T.normalize();
      if (i === 0) N.set(Math.abs(T.y) < 0.9 ? 0 : 1, Math.abs(T.y) < 0.9 ? 1 : 0, 0);
      N.addScaledVector(T, -N.dot(T)).normalize();
      B.crossVectors(T, N);
      const r = this.radius * (1 - (taper * i) / this.n);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * TAU, c = Math.cos(a), s = Math.sin(a), k = i * radial + j;
        const nx = N.x * c + B.x * s, ny = N.y * c + B.y * s, nz = N.z * c + B.z * s;
        this.pos.setXYZ(k, p[i].x - ox + nx * r, p[i].y - oy + ny * r, p[i].z - oz + nz * r);
        this.nor.setXYZ(k, nx, ny, nz);
      }
    }
    this.pos.needsUpdate = true; this.nor.needsUpdate = true;
  }
}

/** Cloth sheet: structural and shear constraints, pinned along whatever you like. */
export class Cloth {
  p: Float32Array;
  o: Float32Array;
  pin: Uint8Array;
  geometry = new BufferGeometry();
  gravity = -16;
  damping = 0.975;
  private links: [number, number, number][] = [];
  constructor(public w: number, public h: number, sx: number, sy: number) {
    const n = w * h;
    this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3); this.pin = new Uint8Array(n);
    const uv = new Float32Array(n * 2), idx: number[] = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      this.p[k * 3] = (i / (w - 1) - 0.5) * sx; this.p[k * 3 + 1] = (-j / (h - 1)) * sy;
      uv[k * 2] = i / (w - 1); uv[k * 2 + 1] = 1 - j / (h - 1);
      const link = (m: number) => { const d = Math.hypot(this.p[k * 3] - this.p[m * 3], this.p[k * 3 + 1] - this.p[m * 3 + 1]); this.links.push([m, k, d]); };
      if (i) link(k - 1);
      if (j) link(k - w);
      if (i && j) link(k - w - 1);
      if (i < w - 1 && j) link(k - w + 1);
      if (i < w - 1 && j < h - 1) idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
    }
    this.o.set(this.p);
    this.geometry.setAttribute('position', new BufferAttribute(this.p, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    this.geometry.setAttribute('bake', new BufferAttribute(new Uint8Array(n * 4).map((_, i) => [255, 40, 128, 255][i % 4]), 4, true));
    this.geometry.setIndex(idx);
  }
  set(i: number, j: number, v: Vector3, pin = true) {
    const k = (j * this.w + i) * 3;
    this.p[k] = v.x; this.p[k + 1] = v.y; this.p[k + 2] = v.z;
    if (pin) { this.pin[k / 3] = 1; this.o[k] = v.x; this.o[k + 1] = v.y; this.o[k + 2] = v.z; }
  }
  step(dt: number, wind: (x: number, y: number, z: number, out: Vector3) => void, iters = 5, ball?: { c: Vector3; r: number }) {
    const { p, o, pin } = this, f = new Vector3(), dd = dt * dt;
    for (let i = 0; i < pin.length; i++) {
      if (pin[i]) continue;
      const k = i * 3;
      wind(p[k], p[k + 1], p[k + 2], f);
      for (let a = 0; a < 3; a++) {
        const v = (p[k + a] - o[k + a]) * this.damping;
        o[k + a] = p[k + a];
        p[k + a] += v + (a === 1 ? this.gravity + f.y : a ? f.z : f.x) * dd;
      }
      if (ball) {
        const dx = p[k] - ball.c.x, dy = p[k + 1] - ball.c.y, dz = p[k + 2] - ball.c.z, l = Math.hypot(dx, dy, dz);
        if (l < ball.r && l > 1e-4) { const q = ball.r / l; p[k] = ball.c.x + dx * q; p[k + 1] = ball.c.y + dy * q; p[k + 2] = ball.c.z + dz * q; }
      }
    }
    for (let it = 0; it < iters; it++) for (const [a, b, r] of this.links) {
      const i = a * 3, j = b * 3;
      const dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2];
      const l = Math.hypot(dx, dy, dz) || 1e-6;
      const wa = pin[a] ? 0 : 1, wb = pin[b] ? 0 : 1;
      if (!wa && !wb) continue;
      const q = (l - r) / l / (wa + wb);
      p[i] += dx * q * wa; p[i + 1] += dy * q * wa; p[i + 2] += dz * q * wa;
      p[j] -= dx * q * wb; p[j + 1] -= dy * q * wb; p[j + 2] -= dz * q * wb;
    }
  }
  /** Push to the GPU on an exposure. */
  expose() {
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.getAttribute('normal').needsUpdate = true;
  }
}
