import * as THREE from "three";
import { clamp, v3, wrapAngle } from "../core/math";
import { type Carrier, Physics, Q_WALK, RAPIER } from "../core/physics";
import type { PlayerView, Updraft } from "../world/builder";

export const RUN = 5.2;
const JUMP_V = 8.55,
  G_UP = 18.5,
  G_CUT = 46,
  G_DOWN = 28,
  G_APEX = 10.5;
const COYOTE = 0.12,
  BUFFER = 0.14;
export const DASH_TIME = 0.19,
  DASH_V = 13,
  DASH_CD = 0.5;
const HALF = 0.27,
  RAD = 0.255;

export interface Intent {
  /** world-space wish direction, length 0..1 */
  x: number;
  z: number;
  jump: boolean;
  held: boolean;
  dash: boolean;
}
export type Ev = "jump" | "land" | "dash" | "lift";

export class Player implements PlayerView {
  /** feet */
  pos = v3();
  prev = v3();
  vel = v3();
  yaw = 0;
  grounded = false;
  airTime = 0;
  impact = 0;
  lifted = 0;
  events: Ev[] = [];
  dashT = 0;
  dashCd = 0;
  private airDash = true;
  private coyote = 0;
  private buffer = 0;
  private noSnap = 0;
  private dir = v3();
  private ride: Carrier | null = null;
  private col: RAPIER.Collider;
  private kcc: RAPIER.KinematicCharacterController;
  private tmp = v3();
  private move = v3();
  private down = v3(0, -1, 0);

  constructor(
    private phys: Physics,
    private tread: Map<number, (p: THREE.Vector3) => void>,
    private updrafts: Updraft[],
  ) {
    const w = phys.world;
    this.col = w.createCollider(RAPIER.ColliderDesc.capsule(HALF, RAD).setCollisionGroups(((2 << 16) | 0) >>> 0).setSolverGroups(0));
    const k = (this.kcc = w.createCharacterController(0.014));
    k.setSlideEnabled(true);
    k.enableAutostep(0.34, 0.12, true);
    k.setMaxSlopeClimbAngle((54 * Math.PI) / 180);
    k.setMinSlopeSlideAngle((58 * Math.PI) / 180);
    k.enableSnapToGround(0.24);
    k.setApplyImpulsesToDynamicBodies(false);
  }

  teleport(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p);
    this.prev.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.dashT = this.dashCd = this.lifted = 0;
    this.ride = null;
    this.airTime = 0;
    this.sync();
  }
  private sync() {
    this.col.setTranslation({ x: this.pos.x, y: this.pos.y + HALF + RAD, z: this.pos.z });
  }
  get dashReady() {
    return clamp(1 - this.dashCd / DASH_CD) * (this.airDash || this.grounded ? 1 : 0);
  }

  step(dt: number, i: Intent) {
    const v = this.vel,
      ev = this.events;
    ev.length = 0;
    this.prev.copy(this.pos);
    const wasGrounded = this.grounded;
    this.coyote = wasGrounded ? COYOTE : this.coyote - dt;
    this.buffer = i.jump ? BUFFER : this.buffer - dt;
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.noSnap -= dt;
    this.lifted = Math.max(0, this.lifted - dt);
    const wl = Math.hypot(i.x, i.z);

    if (i.dash && this.dashCd <= 0 && this.dashT <= 0 && (wasGrounded || this.coyote > 0 || this.airDash)) {
      if (wl > 0.15) this.dir.set(i.x / wl, 0, i.z / wl);
      else this.dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.dashT = DASH_TIME;
      this.dashCd = DASH_CD + DASH_TIME;
      if (!wasGrounded) this.airDash = false;
      this.noSnap = Math.max(this.noSnap, wasGrounded ? 0 : DASH_TIME);
      ev.push("dash");
    }

    if (this.dashT > 0) {
      this.dashT -= dt;
      v.set(this.dir.x * DASH_V, wasGrounded ? -1 : 0, this.dir.z * DASH_V);
      if (this.dashT <= 0) {
        v.x *= 0.5;
        v.z *= 0.5;
      }
    } else {
      const acc = (wasGrounded ? 52 : 25) * dt;
      const tx = i.x * RUN - v.x,
        tz = i.z * RUN - v.z,
        tl = Math.hypot(tx, tz);
      const k = tl > 0 ? Math.min(1, acc / tl) : 0;
      v.x += tx * k;
      v.z += tz * k;
      const g = v.y > 0 ? (this.lifted > 0 || i.held ? (v.y < 1.5 ? G_APEX : G_UP) : G_CUT) : v.y > -1.5 && i.held ? G_APEX * 1.5 : G_DOWN;
      v.y = Math.max(v.y - g * dt, -21);
    }

    for (const u of this.updrafts) {
      const h = this.pos.y - u.p.y;
      if (h < -0.4 || h > u.h || Math.hypot(this.pos.x - u.p.x, this.pos.z - u.p.z) > u.r) continue;
      const t = u.v * clamp((u.h - h) / 1.6, 0.05, 1);
      v.y += (t - v.y) * Math.min(1, 7.5 * dt);
      this.airDash = true;
      this.noSnap = 0.12;
      if (this.lifted <= 0) ev.push("lift");
      this.lifted = 0.35;
      this.coyote = Math.max(this.coyote, 0);
    }

    if (this.buffer > 0 && this.coyote > 0) {
      v.y = JUMP_V;
      this.buffer = this.coyote = 0;
      this.dashT = 0;
      this.noSnap = 0.14;
      ev.push("jump");
    }

    const m = this.move.copy(v).multiplyScalar(dt);
    if (this.ride && wasGrounded) m.add(this.phys.carry(this.ride, this.pos, this.tmp));
    if (wasGrounded && v.y <= 0) m.y = Math.min(m.y, -0.02);
    if (this.noSnap > 0 || v.y > 0.2) this.kcc.disableSnapToGround();
    else this.kcc.enableSnapToGround(0.24);

    this.kcc.computeColliderMovement(this.col, m, undefined, Q_WALK);
    const c = this.kcc.computedMovement();
    if (v.y > 0 && c.y < m.y * 0.4) v.y = Math.min(v.y, 0.4);
    // lose the speed a wall took from us
    if (this.dashT <= 0 && m.x * m.x + m.z * m.z > 1e-7) {
      const f = clamp((c.x * m.x + c.z * m.z) / (m.x * m.x + m.z * m.z));
      if (f < 0.6) {
        v.x *= 0.5 + f * 0.5;
        v.z *= 0.5 + f * 0.5;
      }
    }
    this.pos.x += c.x;
    this.pos.y += c.y;
    this.pos.z += c.z;
    this.sync();

    const g = this.kcc.computedGrounded() && v.y <= 0.05;
    if (g) {
      if (!wasGrounded && this.airTime > 0.1) {
        this.impact = -v.y;
        ev.push("land");
      }
      v.y = 0;
      this.airDash = true;
      this.airTime = 0;
    } else this.airTime += dt;
    this.grounded = g;

    this.ride = null;
    if (g) {
      const h = this.phys.sphereCast(this.tmp.copy(this.pos).setY(this.pos.y + 0.36), this.down, 0.42, 0.17, Q_WALK);
      if (h) {
        this.ride = this.phys.carriers.get(h.collider.handle) ?? null;
        this.tread.get(h.collider.handle)?.(this.pos);
      }
    }
    // turn to face travel
    if (wl > 0.1 || this.dashT > 0) {
      const want = this.dashT > 0 ? Math.atan2(this.dir.x, this.dir.z) : Math.atan2(i.x, i.z);
      this.yaw += wrapAngle(want - this.yaw) * (1 - Math.exp(-(g ? 15 : 9) * dt));
    }
  }
}
