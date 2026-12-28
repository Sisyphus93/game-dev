import { Vector3 } from 'three';
import { Contact, type DynCollider, type PhysWorld } from './world';

/** Movement is tuned in one place so the level bot and the game agree on what is reachable. */
export const MOVE = {
  radius: 0.32,
  height: 1.25,
  run: 6.2,
  tip: 2.3,
  groundAccel: 58,
  groundDecel: 46,
  airAccel: 27,
  airDecel: 9,
  jumpHeight: 2.15,
  apexTime: 0.36,
  fallMul: 1.36,
  cutMul: 2.7,
  hang: 0.55,
  maxFall: 26,
  coyote: 0.12,
  buffer: 0.15,
  dashSpeed: 15.5,
  dashTime: 0.19,
  dashExit: 0.41,
  dashCooldown: 0.42,
  slope: 0.62,
};
const G_UP = (2 * MOVE.jumpHeight) / (MOVE.apexTime * MOVE.apexTime);
const JUMP_V = G_UP * MOVE.apexTime;

export interface MoveInput {
  /** desired planar direction in world space, length 0..1 */
  x: number;
  z: number;
  jump: boolean;
  jumpHeld: boolean;
  dash: boolean;
  tip: boolean;
  /** unit dash vector in world space, already camera-relative */
  dashDir: Vector3;
}

export type MoveEvent =
  | { t: 'jump' }
  | { t: 'land'; impact: number; drop: number }
  | { t: 'dash'; dir: Vector3 }
  | { t: 'step'; tip: boolean }
  | { t: 'updraft' };

const P = new Vector3(), D = new Vector3(), DOWN = new Vector3(0, -1, 0);

export class Controller {
  readonly pos = new Vector3();
  readonly prev = new Vector3();
  readonly vel = new Vector3();
  readonly carry = new Vector3();
  readonly groundN = new Vector3(0, 1, 0);
  readonly dashVec = new Vector3();
  grounded = false;
  groundCol: DynCollider | null = null;
  groundMat = 0;
  /** yaw added this step by a turning platform */
  carryYaw = 0;
  coyote = 0;
  buffer = 0;
  dashT = 0;
  dashCd = 0;
  dashReady = true;
  apexY = 0;
  airTime = 0;
  stride = 0;
  canDash = true;
  events: MoveEvent[] = [];
  private readonly c = new Contact();

  teleport(x: number, y: number, z: number) {
    this.pos.set(x, y, z); this.prev.copy(this.pos);
    this.vel.set(0, 0, 0); this.carry.set(0, 0, 0);
    this.grounded = false; this.groundCol = null;
    this.coyote = this.buffer = this.dashT = this.dashCd = this.airTime = 0;
    this.dashReady = true; this.apexY = y;
  }

  step(dt: number, inp: MoveInput, w: PhysWorld) {
    const { pos, vel } = this;
    this.prev.copy(pos);
    this.carryYaw = 0;

    // ride whatever we were standing on
    const gc = this.groundCol;
    if (this.grounded && gc && gc.on) {
      P.copy(pos).applyMatrix4(gc.prevInv).applyMatrix4(gc.m);
      this.carry.subVectors(P, pos).multiplyScalar(1 / dt);
      const e0 = gc.prev.elements, e1 = gc.m.elements;
      this.carryYaw = Math.atan2(e1[8], e1[0]) - Math.atan2(e0[8], e0[0]);
      if (Math.abs(this.carryYaw) > 1) this.carryYaw = 0;
      pos.copy(P);
      gc.stood = true;
    } else this.carry.multiplyScalar(Math.exp(-3 * dt));

    this.coyote = this.grounded ? MOVE.coyote : Math.max(0, this.coyote - dt);
    this.buffer = inp.jump ? MOVE.buffer : Math.max(0, this.buffer - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    if (this.grounded) this.dashReady = true;

    const wasGrounded = this.grounded;
    const mag = Math.hypot(inp.x, inp.z);

    if (inp.dash && this.dashReady && this.dashCd <= 0 && this.canDash) {
      this.dashT = MOVE.dashTime;
      this.dashCd = MOVE.dashCooldown + MOVE.dashTime;
      this.dashReady = false;
      this.dashVec.copy(inp.dashDir).normalize();
      if (this.grounded && this.dashVec.y < 0.12) { this.dashVec.y = 0; this.dashVec.normalize(); }
      this.events.push({ t: 'dash', dir: this.dashVec.clone() });
    }

    if (this.dashT > 0) {
      this.dashT -= dt;
      vel.copy(this.dashVec).multiplyScalar(MOVE.dashSpeed);
      if (this.dashT <= 0) { vel.multiplyScalar(MOVE.dashExit); vel.y *= 0.9; }
    } else {
      const max = inp.tip ? MOVE.tip : MOVE.run;
      const tx = inp.x * max, tz = inp.z * max;
      const accel = this.grounded ? (mag > 0.01 ? MOVE.groundAccel : MOVE.groundDecel) : mag > 0.01 ? MOVE.airAccel : MOVE.airDecel;
      const ex = tx - vel.x, ez = tz - vel.z, el = Math.hypot(ex, ez);
      if (el > 1e-5) {
        const k = Math.min(1, (accel * dt) / el);
        vel.x += ex * k; vel.z += ez * k;
      }
    }

    if (this.buffer > 0 && (this.grounded || this.coyote > 0)) {
      vel.y = JUMP_V + Math.max(0, this.carry.y);
      vel.x += this.carry.x * 0.85; vel.z += this.carry.z * 0.85;
      this.grounded = false; this.groundCol = null;
      this.coyote = 0; this.buffer = 0;
      if (this.dashT > 0) { this.dashT = 0; vel.x *= 0.62; vel.z *= 0.62; }
      this.apexY = pos.y;
      this.events.push({ t: 'jump' });
    }

    let lifted = false;
    for (const u of w.updrafts) {
      if (!u.on) continue;
      if ((pos.x - u.x) ** 2 + (pos.z - u.z) ** 2 < u.r * u.r && pos.y > u.y0 && pos.y < u.y1) {
        const top = Math.min(1, (u.y1 - pos.y) / 2.2);
        const target = u.v * top;
        if (vel.y < target) { vel.y += Math.min(target - vel.y, (G_UP * 1.7 + 14) * dt); lifted = true; }
        if (!this.dashReady) this.dashReady = true;
        if (this.airTime > 0.2 && !this.liftFlag) { this.liftFlag = true; this.events.push({ t: 'updraft' }); }
      }
    }
    if (!lifted) this.liftFlag = false;

    if (this.dashT <= 0 && !this.grounded) {
      let g = vel.y > 0 ? (inp.jumpHeld || lifted ? G_UP : G_UP * MOVE.cutMul) : G_UP * MOVE.fallMul;
      if (Math.abs(vel.y) < 1.7 && inp.jumpHeld) g *= MOVE.hang;
      vel.y = Math.max(-MOVE.maxFall, vel.y - g * dt);
    }

    const ox = pos.x, oz = pos.z;
    const fallV = vel.y;
    pos.x += vel.x * dt;
    pos.y += (this.grounded && this.dashT <= 0 ? -1.5 : vel.y) * dt;
    pos.z += vel.z * dt;

    this.grounded = false;
    let ground: DynCollider | null = null;
    const c = this.c;
    let wallX = 0, wallZ = 0;
    for (let it = 0; it < 6; it++) {
      if (!w.deepest(pos.x, pos.y, pos.z, MOVE.height, MOVE.radius, c) || c.depth < 1e-4) break;
      const walk = c.ny > MOVE.slope;
      if (walk && vel.y <= 0.01 + (wasGrounded ? 0.4 : 0)) {
        // stand straight up out of walkable ground so bumps never shove sideways
        pos.y += c.depth / c.ny;
        this.grounded = true; ground = c.col;
        this.groundN.set(c.nx, c.ny, c.nz); this.groundMat = c.mat;
      } else {
        pos.x += c.nx * c.depth; pos.y += c.ny * c.depth; pos.z += c.nz * c.depth;
        const vn = vel.x * c.nx + vel.y * c.ny + vel.z * c.nz;
        if (vn < 0) {
          if (Math.abs(c.ny) < 0.5) {
            const l = Math.hypot(c.nx, c.nz) || 1, hx = c.nx / l, hz = c.nz / l, hv = vel.x * hx + vel.z * hz;
            if (hv < 0) { vel.x -= hx * hv; vel.z -= hz * hv; }
            wallX = hx; wallZ = hz;
          } else { vel.x -= c.nx * vn; vel.y -= c.ny * vn; vel.z -= c.nz * vn; }
        }
      }
    }

    // forgive a lip: near-miss jumps onto a ledge are lifted over it
    if (!this.grounded && (wallX || wallZ) && vel.y < 3 && mag > 0.2 && inp.x * wallX + inp.z * wallZ < -0.3) {
      P.set(pos.x - wallX * 0.44, pos.y + 0.55, pos.z - wallZ * 0.44);
      const h = w.ray(P, DOWN, 0.55);
      if (h && h.normal.y > 0.75) {
        const y = h.point.y + 0.03;
        if (!w.deepest(pos.x - wallX * 0.2, y + 0.04, pos.z - wallZ * 0.2, MOVE.height, MOVE.radius, c) || c.depth < 0.12) {
          pos.set(pos.x - wallX * 0.2, y, pos.z - wallZ * 0.2);
          vel.y = 0; this.grounded = true; ground = h.col; this.groundMat = h.mat;
        }
      }
    }

    // stick to descending slopes and steps
    if (!this.grounded && wasGrounded && vel.y <= 0 && this.dashT <= 0) {
      P.set(pos.x, pos.y + 0.3, pos.z);
      const h = w.ray(P, DOWN, 0.58);
      if (h && h.normal.y > MOVE.slope) {
        pos.y = h.point.y + MOVE.radius * (1 / h.normal.y - 1);
        this.grounded = true; ground = h.col; this.groundN.copy(h.normal); this.groundMat = h.mat;
      }
    }

    if (this.grounded) {
      if (!wasGrounded) {
        const drop = Math.max(0, this.apexY - pos.y);
        this.events.push({ t: 'land', impact: Math.max(0, -fallV), drop });
        this.stride = 0.5;
      }
      vel.y = 0;
      if (ground) ground.stood = true;
      if (mag < 0.01 && wasGrounded && this.dashT <= 0 && Math.hypot(vel.x, vel.z) < 0.4 && !ground) { pos.x = ox; pos.z = oz; vel.x = vel.z = 0; }
      const sp = Math.hypot(vel.x, vel.z);
      this.stride += (sp * dt) / (inp.tip ? 0.8 : 1.55);
      if (this.stride >= 1) { this.stride -= 1; if (sp > 0.6) this.events.push({ t: 'step', tip: inp.tip }); }
      this.apexY = pos.y; this.airTime = 0;
    } else {
      this.airTime += dt;
      this.apexY = Math.max(this.apexY, pos.y);
    }
    this.groundCol = this.grounded ? ground : null;
    D.subVectors(pos, this.prev);
  }
  private liftFlag = false;
}
