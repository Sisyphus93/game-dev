// Compact XPBD rigid-body solver: distance (rope) constraints + contact constraints against static colliders.
import { Quaternion, Vector3 } from "three";
import { boundRadius, footprint, topAt, type Collider, type CollisionWorld, type Normal2 } from "./collision";

const _qi = new Quaternion();
const _t = new Vector3();
const _dq = new Quaternion();

export class RigidBody {
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly prevPos = new Vector3();
  readonly prevQuat = new Quaternion();
  readonly vel = new Vector3();
  readonly angVel = new Vector3();
  readonly invInertia = new Vector3();
  readonly invMass: number;
  points: Vector3[] = [];
  collide = false;
  gravity = 9.8;
  linearDrag = 0.05;
  angularDrag = 0.6;
  age = 0;
  life = Infinity;
  resting = 0;

  constructor(mass: number, w: number, h: number, d: number) {
    this.invMass = mass > 0 ? 1 / mass : 0;
    const k = mass > 0 ? 12 / mass : 0;
    this.invInertia.set(k / (h * h + d * d), k / (w * w + d * d), k / (w * w + h * h));
  }

  worldPoint(local: Vector3, out = new Vector3()) {
    return out.copy(local).applyQuaternion(this.quat).add(this.pos);
  }

  generalizedInvMass(r: Vector3, n: Vector3) {
    _t.crossVectors(r, n).applyQuaternion(_qi.copy(this.quat).invert());
    const I = this.invInertia;
    return this.invMass + _t.x * _t.x * I.x + _t.y * _t.y * I.y + _t.z * _t.z * I.z;
  }

  /** XPBD positional impulse P applied at world offset r. */
  applyPositional(P: Vector3, r: Vector3) {
    this.pos.addScaledVector(P, this.invMass);
    _t.crossVectors(r, P).applyQuaternion(_qi.copy(this.quat).invert()).multiply(this.invInertia).applyQuaternion(this.quat);
    _dq.set(_t.x, _t.y, _t.z, 0).multiply(this.quat);
    this.quat.set(
      this.quat.x + 0.5 * _dq.x,
      this.quat.y + 0.5 * _dq.y,
      this.quat.z + 0.5 * _dq.z,
      this.quat.w + 0.5 * _dq.w,
    );
    this.quat.normalize();
  }

  /** Velocity impulse at a world point. */
  applyImpulse(J: Vector3, at: Vector3) {
    this.vel.addScaledVector(J, this.invMass);
    _t.copy(at).sub(this.pos).cross(J).applyQuaternion(_qi.copy(this.quat).invert()).multiply(this.invInertia).applyQuaternion(this.quat);
    this.angVel.add(_t);
    this.resting = 0;
  }
}

export interface Rope {
  body: RigidBody;
  local: Vector3;
  anchor: Vector3;
  length: number;
  compliance: number;
}

const _p = new Vector3();
const _r = new Vector3();
const _n = new Vector3();
const _P = new Vector3();
const _pp = new Vector3();
const _n2: Normal2 = { x: 0, z: 0 };

export class RigidWorld {
  readonly bodies: RigidBody[] = [];
  readonly ropes: Rope[] = [];
  private cand: Collider[] = [];

  constructor(private collision: CollisionWorld) {}

  add(body: RigidBody) {
    this.bodies.push(body);
    return body;
  }

  remove(body: RigidBody) {
    const i = this.bodies.indexOf(body);
    if (i >= 0) this.bodies.splice(i, 1);
    for (let j = this.ropes.length - 1; j >= 0; j--) if (this.ropes[j].body === body) this.ropes.splice(j, 1);
  }

  step(dt: number, substeps = 4) {
    const h = dt / substeps;
    for (const b of this.bodies) {
      b.age += dt;
      if (b.resting > 0.6) continue;
      // broadphase once per step
      this.cand.length = 0;
      if (b.collide) {
        for (const c of this.collision.colliders) {
          if (!c.enabled) continue;
          const rad = boundRadius(c) + 1.2;
          const dx = b.pos.x - c.cx;
          const dz = b.pos.z - c.cz;
          if (dx * dx + dz * dz > rad * rad) continue;
          if (b.pos.y < c.top - c.thick - 1.2 || b.pos.y > c.top + 1.5) continue;
          this.cand.push(c);
        }
      }
      for (let s = 0; s < substeps; s++) this.substep(b, h);
      if (b.collide) {
        if (b.vel.lengthSq() < 0.02 && b.angVel.lengthSq() < 0.08) b.resting += dt;
        else b.resting = 0;
      }
    }
  }

  private substep(b: RigidBody, h: number) {
    b.prevPos.copy(b.pos);
    b.prevQuat.copy(b.quat);
    b.vel.y -= b.gravity * h;
    b.pos.addScaledVector(b.vel, h);
    const w = b.angVel;
    _dq.set(w.x, w.y, w.z, 0).multiply(b.quat);
    b.quat.set(b.quat.x + 0.5 * h * _dq.x, b.quat.y + 0.5 * h * _dq.y, b.quat.z + 0.5 * h * _dq.z, b.quat.w + 0.5 * h * _dq.w);
    b.quat.normalize();

    for (const rope of this.ropes) {
      if (rope.body !== b) continue;
      b.worldPoint(rope.local, _p);
      _n.copy(_p).sub(rope.anchor);
      const len = _n.length();
      const C = len - rope.length;
      if (C <= 0 || len < 1e-6) continue;
      _n.divideScalar(len);
      _r.copy(_p).sub(b.pos);
      const gim = b.generalizedInvMass(_r, _n);
      const lambda = -C / (gim + rope.compliance / (h * h));
      _P.copy(_n).multiplyScalar(lambda);
      b.applyPositional(_P, _r);
    }

    if (b.collide) this.contacts(b);

    b.vel.copy(b.pos).sub(b.prevPos).divideScalar(h);
    _dq.copy(b.quat).multiply(_qi.copy(b.prevQuat).invert());
    b.angVel.set(_dq.x, _dq.y, _dq.z).multiplyScalar(2 / h);
    if (_dq.w < 0) b.angVel.negate();
    b.vel.multiplyScalar(Math.max(0, 1 - b.linearDrag * h));
    b.angVel.multiplyScalar(Math.max(0, 1 - b.angularDrag * h));
  }

  private contacts(b: RigidBody) {
    for (const local of b.points) {
      for (const c of this.cand) {
        b.worldPoint(local, _p);
        const d = footprint(c, _p.x, _p.z, _n2);
        if (d >= 0) continue;
        const top = topAt(c, _p.x, _p.z);
        if (_p.y >= top || _p.y <= top - c.thick) continue;
        const up = top - _p.y;
        let pen: number;
        if (up <= -d + 0.08) {
          _n.set(0, 1, 0);
          pen = up;
        } else {
          _n.set(_n2.x, 0, _n2.z);
          pen = -d;
        }
        _r.copy(_p).sub(b.pos);
        const gim = b.generalizedInvMass(_r, _n);
        _P.copy(_n).multiplyScalar(pen / gim);
        b.applyPositional(_P, _r);
        // friction: cancel tangential motion of the contact point
        _pp.copy(local).applyQuaternion(b.prevQuat).add(b.prevPos);
        b.worldPoint(local, _p).sub(_pp);
        _p.addScaledVector(_n, -_p.dot(_n));
        const tl = _p.length();
        if (tl > 1e-6) {
          _p.divideScalar(tl);
          _r.copy(local).applyQuaternion(b.quat);
          const gt = b.generalizedInvMass(_r, _p);
          _P.copy(_p).multiplyScalar(-Math.min(tl, pen * 3) / gt);
          b.applyPositional(_P, _r);
        }
      }
    }
  }
}
