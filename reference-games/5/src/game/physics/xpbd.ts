import { Quaternion, Vector3 } from 'three';
import type { PhysWorld } from './world';

const A = new Vector3(), B = new Vector3(), C = new Vector3(), E = new Vector3(), R = new Vector3(), T = new Vector3();
const Q = new Quaternion(), QI = new Quaternion();

/** Rigid body for the extended-position-based solver (Müller et al. 2020). */
export class Body {
  readonly p = new Vector3();
  readonly q = new Quaternion();
  readonly v = new Vector3();
  readonly w = new Vector3();
  readonly pp = new Vector3();
  readonly pq = new Quaternion();
  readonly f = new Vector3();
  readonly tq = new Vector3();
  im: number;
  /** inverse inertia, local diagonal */
  readonly ii = new Vector3();
  /** local points tested against the set; empty = no contacts */
  pts: Vector3[] = [];
  drag = 0.4;
  spinDrag = 0.8;
  gravity = 24;
  asleep = false;
  still = 0;

  constructor(mass: number, hx: number, hy: number, hz: number) {
    this.im = 1 / mass;
    const k = 3 / mass;
    this.ii.set(k / (hy * hy + hz * hz), k / (hx * hx + hz * hz), k / (hx * hx + hy * hy));
  }
  /** world-space I^-1 * v, in place */
  applyII(v: Vector3) {
    QI.copy(this.q).conjugate();
    return v.applyQuaternion(QI).multiply(this.ii).applyQuaternion(this.q);
  }
  /** generalised inverse mass at world offset r along n */
  gim(r: Vector3, n: Vector3) {
    E.crossVectors(r, n);
    const x = E.x, y = E.y, z = E.z;
    this.applyII(E);
    return this.im + x * E.x + y * E.y + z * E.z;
  }
  /** positional impulse P at world offset r */
  push(P: Vector3, r: Vector3) {
    this.p.addScaledVector(P, this.im);
    E.crossVectors(r, P);
    this.applyII(E);
    Q.set(E.x * 0.5, E.y * 0.5, E.z * 0.5, 0).multiply(this.q);
    this.q.set(this.q.x + Q.x, this.q.y + Q.y, this.q.z + Q.z, this.q.w + Q.w).normalize();
  }
  /** external force at a world point, applied on the next step */
  forceAt(F: Vector3, at: Vector3) {
    this.f.add(F);
    this.tq.add(E.subVectors(at, this.p).cross(F));
    this.asleep = false; this.still = 0;
  }
  impulse(J: Vector3, at: Vector3) {
    this.v.addScaledVector(J, this.im);
    E.subVectors(at, this.p).cross(J);
    this.applyII(E);
    this.w.add(E);
    this.asleep = false; this.still = 0;
  }
}

/** Point on a body tied to a fixed anchor. len = 0 is a ball joint, len > 0 an inextensible rope. */
export interface Tie { body: Body; local: Vector3; anchor: Vector3; len: number; compliance: number }

export class Solver {
  bodies: Body[] = [];
  ties: Tie[] = [];

  step(dt: number, sub: number, world: PhysWorld | null) {
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (const b of this.bodies) {
        if (b.asleep || b.im === 0) continue;
        b.pp.copy(b.p); b.pq.copy(b.q);
        b.v.addScaledVector(b.f, b.im * h);
        b.v.y -= b.gravity * h;
        b.v.multiplyScalar(Math.exp(-b.drag * h));
        E.copy(b.tq); b.applyII(E);
        b.w.addScaledVector(E, h).multiplyScalar(Math.exp(-b.spinDrag * h));
        b.p.addScaledVector(b.v, h);
        Q.set(b.w.x * 0.5 * h, b.w.y * 0.5 * h, b.w.z * 0.5 * h, 0).multiply(b.q);
        b.q.set(b.q.x + Q.x, b.q.y + Q.y, b.q.z + Q.z, b.q.w + Q.w).normalize();
      }
      for (const t of this.ties) {
        const b = t.body;
        if (b.asleep) continue;
        R.copy(t.local).applyQuaternion(b.q);
        A.copy(b.p).add(R).sub(t.anchor);
        const l = A.length(), c = l - t.len;
        if (c <= 0 || l < 1e-9) continue;
        A.multiplyScalar(1 / l);
        const lam = -c / (b.gim(R, A) + t.compliance / (h * h));
        b.push(B.copy(A).multiplyScalar(lam), R);
      }
      if (world) for (const b of this.bodies) if (!b.asleep && b.pts.length) this.contacts(b, world, h);
      for (const b of this.bodies) {
        if (b.asleep || b.im === 0) continue;
        b.v.subVectors(b.p, b.pp).multiplyScalar(1 / h);
        QI.copy(b.pq).conjugate();
        Q.copy(b.q).multiply(QI);
        const sg = Q.w < 0 ? -2 / h : 2 / h;
        b.w.set(Q.x * sg, Q.y * sg, Q.z * sg);
      }
    }
    for (const b of this.bodies) {
      b.f.set(0, 0, 0); b.tq.set(0, 0, 0);
      if (b.pts.length && !b.asleep) {
        if (b.v.lengthSq() < 0.06 && b.w.lengthSq() < 0.25) { b.still += dt; if (b.still > 0.4) b.asleep = true; } else b.still = 0;
      }
    }
  }

  /** Cast from the centre of mass to every hull point; anything poking through the set is pushed back with friction. */
  private contacts(b: Body, world: PhysWorld, h: number) {
    const bvh = world.bvh;
    for (const pt of b.pts) {
      R.copy(pt).applyQuaternion(b.q);
      const L = R.length();
      if (L < 1e-5) continue;
      const t = bvh.raycast(b.p.x, b.p.y, b.p.z, R.x / L, R.y / L, R.z / L, L);
      if (t < 0) continue;
      const i = bvh.hit * 3;
      A.set(bvh.nrm[i], bvh.nrm[i + 1], bvh.nrm[i + 2]);
      if (A.dot(R) > 0) A.negate();
      const depth = -(L - t) * (A.dot(R) / L);
      if (depth <= 0) continue;
      const w = b.gim(R, A);
      const lam = depth / w;
      b.push(B.copy(A).multiplyScalar(lam), R);
      // friction: cancel tangential slip of this point, limited by the normal push
      C.copy(pt).applyQuaternion(b.pq).add(b.pp);
      T.copy(pt).applyQuaternion(b.q).add(b.p).sub(C);
      T.addScaledVector(A, -T.dot(A));
      const s = T.length();
      if (s > 1e-6) {
        T.multiplyScalar(1 / s);
        const wt = b.gim(R, T);
        b.push(B.copy(T).multiplyScalar(-Math.min(s / wt, lam * 0.75)), R);
      }
    }
    void h;
  }
}

/** Verlet cloth pinned along its top edge. Capsules push through it; it is only *exposed* on ticks. */
export class ClothSim {
  readonly x: Float32Array;
  private readonly px: Float32Array;
  private readonly fixed: Uint8Array;
  private readonly con: Int32Array;
  private readonly rest: Float32Array;
  readonly nx: number;
  readonly ny: number;
  constructor(nx: number, ny: number, place: (u: number, v: number, out: Vector3) => void, pinned: (i: number, j: number) => boolean, slack = 1.02) {
    this.nx = nx; this.ny = ny;
    const n = nx * ny;
    this.x = new Float32Array(n * 3); this.fixed = new Uint8Array(n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      place(i / (nx - 1), j / (ny - 1), A);
      A.toArray(this.x, (j * nx + i) * 3);
      if (pinned(i, j)) this.fixed[j * nx + i] = 1;
    }
    this.px = this.x.slice();
    const con: number[] = [], rest: number[] = [];
    const link = (a: number, b: number, k = slack) => {
      con.push(a, b);
      rest.push(k * Math.hypot(this.x[a * 3] - this.x[b * 3], this.x[a * 3 + 1] - this.x[b * 3 + 1], this.x[a * 3 + 2] - this.x[b * 3 + 2]));
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i + 1 < nx) link(k, k + 1);
      if (j + 1 < ny) link(k, k + nx);
      if (i + 1 < nx && j + 1 < ny) { link(k, k + nx + 1, slack * 1.02); link(k + 1, k + nx, slack * 1.02); }
      if (i + 2 < nx) link(k, k + 2, slack * 1.04);
      if (j + 2 < ny) link(k, k + 2 * nx, slack * 1.03);
    }
    this.con = Int32Array.from(con); this.rest = Float32Array.from(rest);
  }
  step(dt: number, gravity: number, wind: Vector3, gust: number, caps: { a: Vector3; b: Vector3; r: number; v: Vector3 }[], iters = 7) {
    const { x, px, fixed, con, rest } = this;
    const n = this.nx * this.ny, k = Math.exp(-1.1 * dt), g = gravity * dt * dt;
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      const o = i * 3;
      const s = 1 + gust * Math.sin(i * 0.7 + px[o + 1] * 1.3);
      for (let c = 0; c < 3; c++) {
        const v = (x[o + c] - px[o + c]) * k;
        px[o + c] = x[o + c];
        x[o + c] += v + (c === 1 ? -g : 0) + wind.getComponent(c) * s * dt * dt;
      }
    }
    for (let it = 0; it < iters; it++) {
      for (let c = 0, m = 0; c < con.length; c += 2, m++) {
        const a = con[c], b = con[c + 1], oa = a * 3, ob = b * 3;
        const dx = x[ob] - x[oa], dy = x[ob + 1] - x[oa + 1], dz = x[ob + 2] - x[oa + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const long = c >= 0 && d < rest[m];
        if (long) continue;
        const wa = fixed[a] ? 0 : 1, wb = fixed[b] ? 0 : 1, w = wa + wb;
        if (!w) continue;
        const e = (d - rest[m]) / (d * w);
        x[oa] += dx * e * wa; x[oa + 1] += dy * e * wa; x[oa + 2] += dz * e * wa;
        x[ob] -= dx * e * wb; x[ob + 1] -= dy * e * wb; x[ob + 2] -= dz * e * wb;
      }
      for (const cp of caps) {
        const ex = cp.b.x - cp.a.x, ey = cp.b.y - cp.a.y, ez = cp.b.z - cp.a.z, ee = ex * ex + ey * ey + ez * ez || 1e-6;
        for (let i = 0; i < n; i++) {
          if (fixed[i]) continue;
          const o = i * 3;
          const rx = x[o] - cp.a.x, ry = x[o + 1] - cp.a.y, rz = x[o + 2] - cp.a.z;
          const t = Math.min(1, Math.max(0, (rx * ex + ry * ey + rz * ez) / ee));
          const qx = rx - ex * t, qy = ry - ey * t, qz = rz - ez * t, d2 = qx * qx + qy * qy + qz * qz;
          if (d2 < cp.r * cp.r && d2 > 1e-9) {
            const d = Math.sqrt(d2), s = (cp.r - d) / d;
            x[o] += qx * s; x[o + 1] += qy * s; x[o + 2] += qz * s;
            px[o] = x[o] - cp.v.x * dt * 0.4; px[o + 2] = x[o + 2] - cp.v.z * dt * 0.4;
          }
        }
      }
    }
  }
}
