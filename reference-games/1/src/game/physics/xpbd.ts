import { Quaternion, Vector3 } from 'three';
import { newHit, type PhysWorld } from './world';

const a = new Vector3(), b = new Vector3(), n = new Vector3(), t = new Vector3(), w = new Vector3(), rv = new Vector3();
const dq = new Quaternion(), iq = new Quaternion(), hit = newHit();

/** Rigid body with a diagonal local inertia and a hull used for world contacts. */
export class Body {
  p = new Vector3();
  q = new Quaternion();
  v = new Vector3();
  w = new Vector3();
  pp = new Vector3();
  pq = new Quaternion();
  im: number;
  ii: Vector3;
  friction = 0.6;
  bounce = 0.18;
  drag = 0.4;
  asleep = false;
  still = 0;
  /** Contacts are gathered once per frame and solved every substep. */
  contacts: { r: Vector3; p: Vector3; n: Vector3 }[] = [];
  constructor(mass: number, half: Vector3, public hull: Vector3[] = []) {
    this.im = mass > 0 ? 1 / mass : 0;
    const k = 3 * this.im;
    const x = half.x ** 2, y = half.y ** 2, z = half.z ** 2;
    this.ii = new Vector3(k / (y + z), k / (x + z), k / (x + y));
    if (hull.length > 8) this.hull = extremes(hull, 8);
  }
  toWorld(local: Vector3, out: Vector3) { return out.copy(local).applyQuaternion(this.q).add(this.p); }
  invInertia(x: Vector3, out: Vector3) {
    iq.copy(this.q).conjugate();
    return out.copy(x).applyQuaternion(iq).multiply(this.ii).applyQuaternion(this.q);
  }
  /** Generalised inverse mass along n at world offset r. */
  weight(r: Vector3, dir: Vector3) {
    a.crossVectors(r, dir);
    this.invInertia(a, b);
    return this.im + a.dot(b);
  }
  push(r: Vector3, imp: Vector3) {
    this.p.addScaledVector(imp, this.im);
    a.crossVectors(r, imp);
    this.invInertia(a, b);
    this.turn(b);
  }
  turn(rot: Vector3) {
    dq.set(rot.x * 0.5, rot.y * 0.5, rot.z * 0.5, 0).multiply(this.q);
    this.q.set(this.q.x + dq.x, this.q.y + dq.y, this.q.z + dq.z, this.q.w + dq.w).normalize();
  }
  impulse(point: Vector3, j: Vector3) {
    this.asleep = false; this.still = 0;
    this.v.addScaledVector(j, this.im);
    rv.subVectors(point, this.p);
    a.crossVectors(rv, j);
    this.invInertia(a, b);
    this.w.add(b);
  }
}

function extremes(h: Vector3[], k: number) {
  const out: Vector3[] = [];
  for (let i = 0; i < k; i++) {
    const y = 1 - (2 * (i + 0.5)) / k, r = Math.sqrt(1 - y * y), f = i * 2.399963;
    n.set(Math.cos(f) * r, y, Math.sin(f) * r);
    let best = h[0], d = -1e9;
    for (const v of h) if (v.dot(n) > d) { d = v.dot(n); best = v; }
    if (!out.includes(best)) out.push(best);
  }
  return out;
}

export type Joint = { solve(h: number): void; dead?: boolean };

/** Pin a point on a body to a world anchor at a fixed length: chains, threads, hangers. */
export class Tether implements Joint {
  dead = false;
  constructor(public body: Body, public local: Vector3, public anchor: Vector3, public length: number, public slackable = true, public compliance = 0) {}
  solve(h: number) {
    rv.copy(this.local).applyQuaternion(this.body.q);
    w.copy(this.body.p).add(rv).sub(this.anchor);
    const l = w.length();
    if (l < 1e-6 || (this.slackable && l <= this.length)) return;
    n.copy(w).divideScalar(l);
    const r = rv.clone();
    const k = this.body.weight(r, n);
    this.body.push(r, t.copy(n).multiplyScalar(-(l - this.length) / (k + this.compliance / (h * h))));
  }
}

/** Soft angular constraint that pulls a body axis toward a world axis (buoyant casts, balanced trays). */
export class Upright implements Joint {
  constructor(public body: Body, public local: Vector3, public world: Vector3, public compliance: number) {}
  solve(h: number) {
    w.copy(this.local).applyQuaternion(this.body.q);
    const err = t.crossVectors(w, this.world);
    const l = err.length();
    if (l < 1e-6) return;
    n.copy(err).divideScalar(l);
    this.body.invInertia(n, b);
    const k = n.dot(b);
    if (k > 0) this.body.turn(b.clone().multiplyScalar(l / (k + this.compliance / (h * h))));
  }
}

/** Extended position-based dynamics: a handful of substeps, no global solve, unconditionally stable. */
export class Solver {
  bodies: Body[] = [];
  joints: Joint[] = [];
  gravity = -24;
  constructor(private world: PhysWorld) {}

  step(dt: number, sub = 5) {
    if (!this.bodies.length) return;
    const h = dt / sub;
    for (const B of this.bodies) {
      B.contacts.length = 0;
      if (B.asleep || B.im === 0) continue;
      const reach = B.v.length() * dt + 0.06;
      for (const c of B.hull) {
        rv.copy(c).applyQuaternion(B.q);
        const l = rv.length();
        if (l < 1e-4) continue;
        n.copy(rv).divideScalar(l);
        if (this.world.raycast(B.p, n, l + reach, hit, false)) B.contacts.push({ r: c, p: hit.p.clone(), n: hit.n.clone() });
      }
    }
    for (let s = 0; s < sub; s++) {
      for (const B of this.bodies) {
        if (B.asleep || B.im === 0) continue;
        B.pp.copy(B.p); B.pq.copy(B.q);
        B.v.y += this.gravity * h;
        const k = Math.max(0, 1 - B.drag * h);
        B.v.multiplyScalar(k); B.w.multiplyScalar(k);
        B.p.addScaledVector(B.v, h);
        B.turn(w.copy(B.w).multiplyScalar(h));
      }
      for (const j of this.joints) if (!j.dead) j.solve(h);
      for (const B of this.bodies) {
        if (B.asleep || !B.contacts.length) continue;
        for (const c of B.contacts) {
          const r = c.r.clone().applyQuaternion(B.q);
          w.copy(B.p).add(r);
          const depth = -(w.x - c.p.x) * c.n.x - (w.y - c.p.y) * c.n.y - (w.z - c.p.z) * c.n.z;
          if (depth <= 0) continue;
          const lam = depth / B.weight(r, c.n);
          B.push(r, t.copy(c.n).multiplyScalar(lam));
          // Coulomb friction as a positional constraint against the pre-substep contact point
          const slip = c.r.clone().applyQuaternion(B.pq).add(B.pp).sub(w.copy(c.r).applyQuaternion(B.q).add(B.p));
          slip.addScaledVector(c.n, -slip.dot(c.n));
          const sl = slip.length();
          if (sl > 1e-6) {
            slip.divideScalar(sl);
            const k = B.weight(r, slip);
            B.push(r, slip.multiplyScalar(Math.min(sl / k, lam * B.friction)));
          }
        }
      }
      for (const B of this.bodies) {
        if (B.asleep || B.im === 0) continue;
        const vn = B.contacts.length ? B.v.y : 0;
        B.v.subVectors(B.p, B.pp).divideScalar(h);
        iq.copy(B.pq).conjugate();
        dq.copy(B.q).multiply(iq);
        const sg = dq.w < 0 ? -2 / h : 2 / h;
        B.w.set(dq.x * sg, dq.y * sg, dq.z * sg);
        if (vn < -2.5 && B.v.y > vn * 0.4) B.v.y += -vn * B.bounce;
      }
    }
    for (const B of this.bodies) {
      if (B.asleep || B.im === 0) continue;
      B.still = B.v.lengthSq() < 0.08 && B.w.lengthSq() < 0.5 && B.contacts.length ? B.still + dt : 0;
      if (B.still > 0.5) { B.asleep = true; B.v.set(0, 0, 0); B.w.set(0, 0, 0); }
    }
  }

  remove(bodies: Body[]) {
    this.bodies = this.bodies.filter((x) => !bodies.includes(x));
  }
}
