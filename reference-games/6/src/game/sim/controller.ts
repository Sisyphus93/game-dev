// Kinematic platformer controller: coyote time, input buffering, variable jump height,
// camera-relative 3D movement and dash, moving-platform carry, ledge forgiveness.
import { angleDiff, clamp } from "../math";
import { boundRadius, footprint, topAt, type Collider, type Normal2 } from "./collision";
import type { SimWorld } from "./world";

export const PHYS = {
  radius: 0.28,
  height: 1.02,
  run: 4.7,
  accelGround: 40,
  accelAir: 22,
  jumpV: 7.8,
  gravUp: 22,
  gravCut: 52,
  gravDown: 29,
  apexBand: 1.4,
  apexMul: 0.62,
  terminal: 17,
  coyote: 0.12,
  buffer: 0.15,
  dashSpeed: 12,
  dashTime: 0.18,
  dashCooldown: 0.4,
  step: 0.3,
  snap: 0.28,
};

export interface ControlFrame {
  mx: number;
  my: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  yaw: number;
  pitch: number;
  firstPerson: boolean;
}

export type ControllerEvent =
  | { type: "jump" }
  | { type: "land"; speed: number }
  | { type: "dash" }
  | { type: "step" }
  | { type: "bonk" };

const _n: Normal2 = { x: 0, z: 0 };

export class Controller {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  grounded = false;
  ground: Collider | null = null;
  coyote = 0;
  buffer = 0;
  jumping = false;
  dashT = 0;
  dashCd = 0;
  airDash = true;
  heading = Math.PI;
  airTime = 0;
  landTimer = 0;
  stepDist = 0;
  readonly dashDir = { x: 0, y: 0, z: -1 };
  readonly safe = { x: 0, y: 0, z: 0 };
  private safeTimer = 0;
  events: ControllerEvent[] = [];

  constructor(public world: SimWorld) {}

  teleport(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = this.vy = this.vz = 0;
    this.grounded = false;
    this.ground = null;
    this.dashT = 0;
    this.buffer = 0;
    this.coyote = 0;
    this.airDash = true;
    this.safe.x = x;
    this.safe.y = y;
    this.safe.z = z;
  }

  knockback(dx: number, dy: number, dz: number) {
    this.vx = dx;
    this.vy = dy;
    this.vz = dz;
    this.grounded = false;
    this.ground = null;
    this.dashT = 0;
  }

  update(dt: number, input: ControlFrame) {
    const col = this.world.collision;
    // ride moving platforms
    if (this.grounded && this.ground?.tag === "mover") {
      const m = this.world.moverById.get(this.ground.id);
      if (m) {
        const p = { x: this.x, y: this.y, z: this.z };
        m.carry(p);
        this.x = p.x;
        this.y = p.y;
        this.z = p.z;
      }
    }
    if (this.ground && !this.ground.enabled) {
      this.grounded = false;
      this.ground = null;
      this.coyote = PHYS.coyote;
    }

    // camera-relative wish direction
    const sy = Math.sin(input.yaw);
    const cy = Math.cos(input.yaw);
    let wx = cy * input.mx - sy * input.my;
    let wz = -sy * input.mx - cy * input.my;
    let wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
      wl = 1;
    }

    this.dashCd -= dt;
    this.landTimer -= dt;
    if (input.jumpPressed) this.buffer = PHYS.buffer;
    else this.buffer -= dt;
    if (this.grounded) {
      this.coyote = PHYS.coyote;
      this.airDash = true;
    } else this.coyote -= dt;

    // dash
    if (input.dashPressed && this.dashCd <= 0 && (this.grounded || this.airDash)) {
      let dx = wx;
      let dz = wz;
      let dy = 0.07;
      if (wl < 0.2) {
        if (input.firstPerson) {
          dx = -sy;
          dz = -cy;
        } else {
          dx = Math.sin(this.heading);
          dz = Math.cos(this.heading);
        }
      }
      if (input.firstPerson) dy = clamp(Math.sin(input.pitch) * 0.9, -0.55, 0.62);
      else if (input.pitch > 0.18) dy = clamp(Math.sin(input.pitch), 0.1, 0.45);
      const hl = Math.hypot(dx, dz) || 1;
      const h = Math.sqrt(1 - dy * dy);
      this.dashDir.x = (dx / hl) * h;
      this.dashDir.z = (dz / hl) * h;
      this.dashDir.y = dy;
      this.dashT = PHYS.dashTime;
      this.dashCd = PHYS.dashCooldown;
      if (!this.grounded) this.airDash = false;
      this.jumping = false;
      this.events.push({ type: "dash" });
    }

    // jump
    if (this.buffer > 0 && this.coyote > 0) {
      this.vy = PHYS.jumpV;
      this.grounded = false;
      this.ground = null;
      this.coyote = 0;
      this.buffer = 0;
      this.jumping = true;
      this.dashT = 0;
      this.events.push({ type: "jump" });
    }

    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vx = this.dashDir.x * PHYS.dashSpeed;
      this.vz = this.dashDir.z * PHYS.dashSpeed;
      if (!this.grounded || this.dashDir.y > 0.2) {
        this.vy = this.dashDir.y * PHYS.dashSpeed;
        if (this.dashDir.y > 0.2) {
          this.grounded = false;
          this.ground = null;
        }
      }
      if (this.dashT <= 0) {
        this.vx *= 0.42;
        this.vz *= 0.42;
        this.vy = Math.min(this.vy, 2.5) * 0.6;
      }
    } else {
      // horizontal acceleration toward wish velocity
      const tx = wx * PHYS.run;
      const tz = wz * PHYS.run;
      let accel = this.grounded ? PHYS.accelGround : PHYS.accelAir;
      if (!this.grounded && wl < 0.1) accel = 4;
      const ax = tx - this.vx;
      const az = tz - this.vz;
      const al = Math.hypot(ax, az);
      const maxd = accel * dt;
      if (al <= maxd) {
        this.vx = tx;
        this.vz = tz;
      } else {
        this.vx += (ax / al) * maxd;
        this.vz += (az / al) * maxd;
      }
      if (!this.grounded) {
        let g = this.vy > 0 ? (this.jumping && input.jumpHeld ? PHYS.gravUp : PHYS.gravCut) : PHYS.gravDown;
        if (this.jumping && input.jumpHeld && Math.abs(this.vy) < PHYS.apexBand) g *= PHYS.apexMul;
        if (!this.jumping && this.vy > 0) g = PHYS.gravUp;
        this.vy = Math.max(-PHYS.terminal, this.vy - g * dt);
      }
    }

    // facing
    if (this.dashT > 0) this.heading = Math.atan2(this.dashDir.x, this.dashDir.z);
    else if (input.firstPerson) this.heading = input.yaw + Math.PI;
    else if (wl > 0.15) {
      const target = Math.atan2(wx, wz);
      this.heading += angleDiff(this.heading, target) * Math.min(1, dt * 14);
    }

    const prevX = this.x;
    const prevZ = this.z;
    const prevY = this.y;

    // horizontal motion in substeps
    const mx = this.vx * dt;
    const mz = this.vz * dt;
    const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / (PHYS.radius * 0.45)));
    for (let i = 0; i < n; i++) {
      this.x += mx / n;
      this.z += mz / n;
      this.resolveWalls();
    }

    // vertical motion
    const wasGrounded = this.grounded;
    if (this.grounded || this.vy <= 0) {
      if (this.grounded) this.vy = 0;
      const newY = this.y + this.vy * dt;
      const assist = this.grounded ? PHYS.step : 0.2;
      const hi = Math.max(prevY, newY) + assist;
      const lo = newY - (wasGrounded ? PHYS.snap : 0.001);
      const hit = col.ground(this.x, this.z, hi, lo, PHYS.radius * 0.6);
      if (hit) {
        if (!wasGrounded) {
          const speed = -this.vy;
          this.events.push({ type: "land", speed });
          this.landTimer = speed > 5 ? 0.22 : 0.1;
          this.jumping = false;
        }
        this.y = hit.y;
        this.vy = 0;
        this.grounded = true;
        this.ground = hit.c;
      } else {
        this.y = newY;
        if (wasGrounded) {
          this.grounded = false;
          this.ground = null;
          this.coyote = PHYS.coyote;
        }
      }
    } else {
      const newY = this.y + this.vy * dt;
      const ceil = col.ceiling(this.x, this.z, this.y + PHYS.height, newY + PHYS.height, PHYS.radius * 0.35);
      if (ceil !== null) {
        this.y = ceil - PHYS.height - 0.001;
        this.vy = 0;
        this.jumping = false;
        this.events.push({ type: "bonk" });
      } else this.y = newY;
    }

    if (this.grounded) {
      this.airTime = 0;
      const moved = Math.hypot(this.x - prevX, this.z - prevZ);
      this.stepDist += moved;
      if (this.stepDist > 0.85) {
        this.stepDist = 0;
        this.events.push({ type: "step" });
      }
      // remember a stable, non-edge spot on static geometry
      if (this.ground && this.ground.tag === "solid" && footprint(this.ground, this.x, this.z, _n) < -0.2) {
        this.safeTimer += dt;
        if (this.safeTimer > 0.15) {
          this.safe.x = this.x;
          this.safe.y = this.y;
          this.safe.z = this.z;
        }
      } else this.safeTimer = 0;
    } else this.airTime += dt;
  }

  private resolveWalls() {
    const col = this.world.collision;
    const R = PHYS.radius;
    for (const c of col.colliders) {
      if (!c.enabled) continue;
      const br = boundRadius(c) + R;
      const dx = this.x - c.cx;
      const dz = this.z - c.cz;
      if (dx * dx + dz * dz > br * br) continue;
      const d = footprint(c, this.x, this.z, _n);
      if (d >= R) continue;
      const top = topAt(c, this.x, this.z);
      const bottom = top - c.thick;
      const tol = this.grounded ? PHYS.step : this.vy <= 1.5 ? 0.22 : 0.08;
      if (top <= this.y + tol || bottom >= this.y + PHYS.height - 0.03) continue;
      // don't snag on the underside of thin platforms while rising past them
      if (!this.grounded && d < 0 && c.thick < 0.6 && this.vy > 0) continue;
      const push = R - d;
      this.x += _n.x * push;
      this.z += _n.z * push;
      const vn = this.vx * _n.x + this.vz * _n.z;
      if (vn < 0) {
        this.vx -= vn * _n.x;
        this.vz -= vn * _n.z;
      }
    }
  }
}
