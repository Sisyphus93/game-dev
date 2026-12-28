// Builds the simulation world (colliders, moving platforms, breakable planks) from the layout.
import { Euler, Quaternion, Vector3 } from "three";
import { polar } from "../math";
import { CollisionWorld, makeBox, makeCyl, type BoxCollider, type Collider, type CylCollider } from "./collision";
import { HEADSTONES, PLATFORMS, TABLE, TOWER, splinePoint, type PlatformDef, type Vec3Tuple } from "./layout";
import { RigidBody, RigidWorld } from "./rigid";

export const SWING_LENGTH = 3.2;
const UP = new Vector3(0, 1, 0);

export class Mover {
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly prevPos = new Vector3();
  readonly prevQuat = new Quaternion();
  body: RigidBody | null = null;
  angle = 0;
  private restY = 0;
  private radial = new Vector3();
  private tangent = new Vector3();

  constructor(
    readonly def: PlatformDef,
    readonly collider: BoxCollider | CylCollider,
    rigid: RigidWorld,
  ) {
    const yaw = def.yaw ?? 0;
    this.pos.set(def.x, def.y - def.h / 2, def.z);
    this.quat.setFromAxisAngle(UP, yaw);
    this.restY = this.pos.y;
    this.radial.set(def.x, 0, def.z).normalize();
    this.tangent.set(Math.cos(yaw), 0, -Math.sin(yaw));
    if (def.motion?.kind === "swing") {
      const L = SWING_LENGTH;
      const amp = def.motion.amp * (Math.cos(def.motion.phase) >= 0 ? 1 : -1);
      const body = new RigidBody(8, def.w, def.h, def.d);
      body.linearDrag = 0.01;
      body.angularDrag = 3;
      body.pos.copy(this.pos).addScaledVector(this.tangent, amp);
      body.pos.y += L - Math.sqrt(L * L - amp * amp);
      body.quat.copy(this.quat);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const local = new Vector3(sx * def.w * 0.44, def.h / 2, sz * def.d * 0.44);
          const anchor = local.clone().applyQuaternion(this.quat).add(this.pos);
          anchor.y += L;
          rigid.ropes.push({ body, local, anchor, length: L, compliance: 0 });
        }
      }
      this.body = rigid.add(body);
      this.pos.copy(body.pos);
    }
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.syncCollider();
  }

  update(t: number, dt: number) {
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    const m = this.def.motion!;
    if (m.kind === "spin") {
      this.angle = m.speed * t;
      this.quat.setFromAxisAngle(UP, (this.def.yaw ?? 0) + this.angle);
    } else if (m.kind === "piston") {
      const s = Math.max(-1, Math.min(1, Math.sin(m.speed * t + m.phase) * 1.35));
      this.pos.y = this.restY + s * m.amp;
    } else if (this.body) {
      const b = this.body;
      // clockwork escapement: keep pendulum energy constant, bleed off radial drift
      const L = SWING_LENGTH;
      const target = b.gravity * (L - Math.sqrt(L * L - m.amp * m.amp));
      const energy = 0.5 * b.vel.lengthSq() + b.gravity * (b.pos.y - this.restY);
      if (energy < target * 0.95) {
        if (b.vel.lengthSq() < 0.01) b.vel.addScaledVector(this.tangent, 0.3 * dt);
        else b.vel.multiplyScalar(1 + 0.7 * dt);
      } else if (energy > target * 1.1) {
        b.vel.multiplyScalar(1 - 0.9 * dt);
      }
      const vr = b.vel.dot(this.radial);
      b.vel.addScaledVector(this.radial, -vr * Math.min(1, 2.5 * dt));
      this.pos.copy(b.pos);
      this.quat.copy(b.quat);
    }
    this.syncCollider();
  }

  private syncCollider() {
    const c = this.collider;
    const half = this.def.h / 2;
    c.cx = this.pos.x;
    c.cz = this.pos.z;
    c.top = this.pos.y + half;
    if (c.type === "box") {
      const e = _e.setFromQuaternion(this.quat, "YXZ");
      c.cos = Math.cos(e.y);
      c.sin = Math.sin(e.y);
      const n = _v.set(0, 1, 0).applyQuaternion(this.quat);
      c.sx = -n.x / Math.max(0.3, n.y);
      c.sz = -n.z / Math.max(0.3, n.y);
    }
  }

  /** Move a rider by this tick's platform delta. */
  carry(p: { x: number; y: number; z: number }) {
    _v.set(p.x, p.y, p.z).sub(this.prevPos).applyQuaternion(_q.copy(this.prevQuat).invert()).applyQuaternion(this.quat).add(this.pos);
    p.x = _v.x;
    p.y = _v.y;
    p.z = _v.z;
  }
}

const _v = new Vector3();
const _q = new Quaternion();
const _e = new Euler();

export interface PlankState {
  def: PlatformDef;
  collider: Collider;
  stand: number;
  broken: boolean;
  timer: number;
}

export interface SimWorld {
  collision: CollisionWorld;
  rigid: RigidWorld;
  movers: Mover[];
  moverById: Map<string, Mover>;
  planks: PlankState[];
}

export interface SplineSegment {
  a: Vec3Tuple;
  b: Vec3Tuple;
}

export function splineSegments(pts: Vec3Tuple[], step = 0.45): SplineSegment[] {
  let len = 0;
  let prev = splinePoint(pts, 0);
  for (let i = 1; i <= 40; i++) {
    const p = splinePoint(pts, i / 40);
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
    prev = p;
  }
  const n = Math.max(4, Math.ceil(len / step));
  const out: SplineSegment[] = [];
  for (let i = 0; i < n; i++) out.push({ a: splinePoint(pts, i / n), b: splinePoint(pts, (i + 1) / n) });
  return out;
}

export function buildSimWorld(): SimWorld {
  const collision = new CollisionWorld();
  const rigid = new RigidWorld(collision);
  const movers: Mover[] = [];
  const planks: PlankState[] = [];

  collision.add(makeCyl({ id: "table", cx: 0, cz: 0, r: TABLE.r, top: TABLE.top, thick: 1 }));
  // stone rim around the Black Mere
  const RIM = 36;
  for (let i = 0; i < RIM; i++) {
    const deg = (i / RIM) * 360 + 5;
    const [x, , z] = polar(16.75, deg);
    collision.add(makeBox({ id: "rim" + i, cx: x, cz: z, w: (Math.PI * 2 * 16.75) / RIM + 0.05, d: 0.45, yaw: (deg * Math.PI) / 180, top: -0.82, thick: 0.4 }));
  }
  collision.add(makeCyl({ id: "tower", cx: 0, cz: 0, r: TOWER.r, top: TOWER.top, thick: TOWER.top - TOWER.bottom, tag: "tower" }));
  // bell frame posts
  for (let i = 0; i < 4; i++) {
    const [x, , z] = polar(2.7, 45 + i * 90);
    collision.add(makeBox({ id: "post" + i, cx: x, cz: z, w: 0.35, d: 0.35, top: 32.6, thick: 3.6 }));
  }
  for (let i = 0; i < HEADSTONES.length; i++) {
    const [x, z, w, h, yaw] = HEADSTONES[i];
    collision.add(makeBox({ id: "stone" + i, cx: x, cz: z, w, d: 0.18, yaw, top: h, thick: h }));
  }

  for (const p of PLATFORMS) {
    const yaw = p.yaw ?? 0;
    if (p.motion) {
      let c: BoxCollider | CylCollider;
      if (p.r) c = makeCyl({ id: p.id, cx: p.x, cz: p.z, r: p.r, top: p.y, thick: p.h, tag: "mover" });
      else c = makeBox({ id: p.id, cx: p.x, cz: p.z, w: p.w, d: p.d, yaw, top: p.y, thick: p.h, tag: "mover" });
      collision.add(c);
      movers.push(new Mover(p, c, rigid));
      continue;
    }
    if (p.spline) {
      for (const seg of splineSegments(p.spline)) {
        const dx = seg.b[0] - seg.a[0];
        const dz = seg.b[2] - seg.a[2];
        const len = Math.hypot(dx, dz);
        const slope = (seg.b[1] - seg.a[1]) / len;
        collision.add(
          makeBox({
            id: p.id,
            cx: (seg.a[0] + seg.b[0]) / 2,
            cz: (seg.a[2] + seg.b[2]) / 2,
            w: p.w,
            d: len * 1.3,
            yaw: Math.atan2(dx, dz),
            top: (seg.a[1] + seg.b[1]) / 2,
            thick: p.h,
            sx: (slope * dx) / len,
            sz: (slope * dz) / len,
          }),
        );
      }
      continue;
    }
    if (p.style === "roof") {
      const rise = p.rise ?? 0;
      const slope = rise / (p.d / 2);
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      for (const half of [1, -1]) {
        const off = (half * p.d) / 4;
        const s = -half * slope;
        collision.add(
          makeBox({
            id: p.id,
            cx: p.x + off * sin,
            cz: p.z + off * cos,
            w: p.w,
            d: p.d / 2 + 0.02,
            yaw,
            top: p.y,
            thick: p.h + rise / 2,
            sx: s * sin,
            sz: s * cos,
          }),
        );
      }
      // attic under the roof
      collision.add(makeBox({ id: p.id + "_attic", cx: p.x, cz: p.z, w: p.w - 0.4, d: p.d - 0.5, yaw, top: p.y - rise / 2 - p.h, thick: 1.1 }));
      continue;
    }
    if (p.r) {
      collision.add(makeCyl({ id: p.id, cx: p.x, cz: p.z, r: p.r, top: p.y, thick: p.h }));
      continue;
    }
    const tag = p.style === "plank" ? "plank" : "solid";
    const c = collision.add(makeBox({ id: p.id, cx: p.x, cz: p.z, w: p.w, d: p.d, yaw, top: p.y, thick: p.h, tag }));
    if (p.style === "plank") planks.push({ def: p, collider: c, stand: 0, broken: false, timer: 0 });
  }

  return { collision, rigid, movers, moverById: new Map(movers.map((m) => [m.def.id, m])), planks };
}

/** Advance movers (XPBD pendulums first, then analytic motion). */
export function stepWorld(w: SimWorld, t: number, dt: number) {
  w.rigid.step(dt, 4);
  for (const m of w.movers) m.update(t, dt);
}
