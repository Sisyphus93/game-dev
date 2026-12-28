import { Line3, Vector3 } from 'three';
import { newHit, PhysWorld, Surf, type Mover } from './world';

export const TUNE = {
  run: 6.4, accel: 62, decel: 50, air: 29,
  gravUp: 27, gravDown: 41, jump: 11.4, cut: 0.42, maxFall: 25,
  coyote: 0.13, buffer: 0.15,
  dash: 18, dashTime: 0.17, dashCooldown: 0.55, dashExit: 0.46,
};

export interface Intent {
  /** World-space planar direction, length 0..1. */
  move: Vector3;
  jump: boolean;
  held: boolean;
  dash: boolean;
  dashDir: Vector3;
}

const seg = new Line3(), save = new Vector3(), dir = new Vector3(), o = new Vector3(), down = new Vector3(0, -1, 0);
const hit = newHit(), carry = new Vector3();

/** Capsule controller with coyote time, buffered jumps, variable height and an air dash. */
export class Character {
  pos = new Vector3();
  vel = new Vector3();
  r = 0.29;
  h = 1.02;
  grounded = false;
  normal = new Vector3(0, 1, 0);
  surf: Surf = Surf.Plaster;
  mover: Mover | null = null;
  airTime = 0;
  dashT = 0;
  dashCd = 0;
  dashDir = new Vector3();
  frozen = false;
  /** Multiplies run speed (sinking, hurt stagger). */
  drag = 1;
  onJump?: (air: boolean) => void;
  onLand?: (speed: number) => void;
  onDash?: () => void;
  private coyote = 0;
  private buffer = 0;
  private jumping = false;
  private airDash = true;
  private touched = false;
  private lift = 0;

  constructor(private w: PhysWorld) {}

  get dashReady() { return this.dashT > 0 ? 0 : 1 - Math.max(0, this.dashCd) / TUNE.dashCooldown; }

  place(p: Vector3) {
    this.pos.copy(p); this.vel.set(0, 0, 0);
    this.grounded = false; this.mover = null; this.dashT = 0; this.dashCd = 0; this.airTime = 0; this.airDash = true; this.drag = 1;
  }

  launch(v: Vector3) {
    this.vel.copy(v); this.grounded = false; this.mover = null; this.coyote = 0; this.jumping = false; this.dashT = 0;
  }

  /** Ride whatever we are standing on. Call once per frame after movers have been synced. */
  ride(dt: number) {
    if (!this.grounded || !this.mover) return;
    this.mover.carry(this.pos, carry);
    // a jaw can drop faster than anyone could stand on it
    if (carry.lengthSq() < 4 && carry.y > -0.45) this.pos.add(carry); else if (carry.y <= -0.45) this.grounded = false;
    if (this.mover.belt) this.pos.addScaledVector(this.mover.belt, dt);
    this.mover.loaded = true;
    this.lift = Math.max(0, carry.y / Math.max(dt, 1e-3));
  }

  step(dt: number, i: Intent) {
    if (this.frozen) return;
    const T = TUNE, v = this.vel;
    this.buffer = i.jump ? T.buffer : Math.max(0, this.buffer - dt);
    this.coyote = this.grounded ? T.coyote : Math.max(0, this.coyote - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    if (this.grounded) this.airDash = true;

    if (i.dash && this.dashCd <= 0 && (this.grounded || this.airDash)) {
      this.dashDir.copy(i.dashDir).normalize();
      this.dashT = T.dashTime;
      this.dashCd = T.dashCooldown + T.dashTime;
      if (!this.grounded) this.airDash = false;
      this.jumping = false;
      this.onDash?.();
    }

    if (this.dashT > 0) {
      this.dashT -= dt;
      v.copy(this.dashDir).multiplyScalar(T.dash);
      if (this.dashT <= 0) { v.multiplyScalar(T.dashExit); v.y = Math.min(v.y, 5); }
    } else {
      const tx = i.move.x * T.run * this.drag, tz = i.move.z * T.run * this.drag;
      const dx = tx - v.x, dz = tz - v.z, l = Math.hypot(dx, dz);
      const moving = i.move.lengthSq() > 0.01;
      const a = (this.grounded ? (moving ? T.accel : T.decel) : moving ? T.air : T.air * 0.35) * dt;
      if (l > 0) { const k = Math.min(1, a / l); v.x += dx * k; v.z += dz * k; }
      if (!this.grounded) {
        // a small hang at the apex makes long gaps readable
        const hang = Math.abs(v.y) < 1.7 && i.held ? 0.55 : 1;
        v.y = Math.max(-T.maxFall, v.y - (v.y > 0 ? T.gravUp : T.gravDown) * hang * dt);
      } else v.y = -1.2;
      if (this.jumping && !i.held && v.y > 0) { v.y *= T.cut; this.jumping = false; }
      if (v.y <= 0) this.jumping = false;
    }

    if (this.buffer > 0 && this.coyote > 0) {
      const air = !this.grounded;
      this.buffer = 0; this.coyote = 0;
      v.y = T.jump * Math.sqrt(0.55 + 0.45 * this.drag) + Math.min(5, this.lift);
      if (this.dashT > 0) { this.dashT = 0; v.x *= 0.62; v.z *= 0.62; }
      this.jumping = true; this.grounded = false; this.mover = null; this.lift = 0;
      this.onJump?.(air);
    }

    const was = this.grounded, fall = -v.y;
    if (was) this.stairs(dt);
    this.pos.addScaledVector(v, dt);
    this.solve();
    if (was && !this.touched && !this.jumping && this.dashT <= 0 && v.y <= 0.5) {
      // hug the terrain over crests instead of skipping off them
      save.copy(this.pos);
      this.pos.y -= 0.24;
      this.solve();
      if (!this.touched) this.pos.copy(save);
    }
    this.grounded = this.touched && v.y <= 0.6 && this.dashT <= 0.05;
    if (this.grounded) {
      if (!was && this.airTime > 0.08) this.onLand?.(fall);
      this.airTime = 0;
    } else { this.airTime += dt; if (!this.touched) this.mover = null; }
  }

  /** Nudge up low ledges: the terrain is mostly teeth. */
  private stairs(dt: number) {
    dir.set(this.vel.x, 0, this.vel.z);
    const s = dir.length();
    if (s < 0.6) return;
    dir.divideScalar(s);
    o.copy(this.pos).addScaledVector(dir, this.r + 0.1); o.y += 0.5;
    if (!this.w.raycast(o, down, 0.5, hit)) return;
    const rise = 0.5 - hit.d;
    if (rise > 0.05 && rise < 0.46 && hit.n.y > 0.6) this.pos.y += Math.min(rise, dt * 7);
  }

  private solve() {
    seg.start.copy(this.pos); seg.start.y += this.r;
    seg.end.copy(this.pos); seg.end.y += this.h - this.r;
    this.touched = false;
    let best = 0;
    const v = this.vel;
    this.w.capsule(seg, this.r, (n, depth, surf, mover) => {
      if (n.y > 0.5) {
        const k = depth / n.y;
        if (mover) { seg.start.y += k; seg.end.y += k; }
        this.pos.y += k;
        this.touched = true;
        if (n.y > best) { best = n.y; this.normal.copy(n); this.surf = surf; this.mover = mover; }
        if (v.y < 0) v.y = 0;
      } else {
        if (mover) { seg.start.addScaledVector(n, depth); seg.end.addScaledVector(n, depth); }
        this.pos.addScaledVector(n, depth);
        const into = v.dot(n);
        if (into < 0) {
          if (n.y < -0.4) { if (v.y > 0) v.y = 0; } else { v.x -= n.x * into; v.z -= n.z * into; }
        }
      }
    });
  }
}
