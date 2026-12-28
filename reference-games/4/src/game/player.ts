import * as THREE from "three";
import { dampAngle } from "./math";
import type { Collider, CollisionWorld, Contact } from "./physics";

export const PLAYER_HEIGHT = 1.05;
const RADIUS = 0.25;
const COYOTE = 0.12;
const BUFFER = 0.14;
const JUMP_V = 8.55;
const DASH_TIME = 0.17;
const DASH_SPEED = 13.5;

export interface Intent {
  x: number;
  y: number;
  jumpHeld: boolean;
  cup: boolean;
}

export type PlayerEvent = { type: "jump" } | { type: "land"; impact: number } | { type: "dash"; dir: THREE.Vector3 };

export class Player {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  facing = 0;
  onGround = false;
  cupped = false;
  dashReady = true;
  dashTime = 0;
  flame = 100;
  invuln = 0;
  sinceHurt = 10;
  ground: Collider | null = null;
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  readonly wish = new THREE.Vector3();
  intent: Intent = { x: 0, y: 0, jumpHeld: false, cup: false };
  events: PlayerEvent[] = [];
  private coyote = 0;
  private jumpBuffer = 0;
  private dashBuffer = 0;
  private dashCooldown = 0;
  private jumping = false;
  private stepT = 0;
  private groundLocal = new THREE.Vector3();
  private contacts: Contact[] = [];

  reset(pos: THREE.Vector3, yaw: number) {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.facing = yaw;
    this.onGround = false;
    this.ground = null;
    this.dashTime = 0;
    this.dashReady = true;
    this.jumpBuffer = this.dashBuffer = this.coyote = 0;
    this.invuln = 1;
  }

  queueJump() {
    this.jumpBuffer = BUFFER;
  }
  queueDash() {
    this.dashBuffer = 0.12;
  }

  get center() {
    return new THREE.Vector3(this.position.x, this.position.y + PLAYER_HEIGHT * 0.52, this.position.z);
  }

  /** Ride moving platforms (called once per frame after colliders sync). */
  carry() {
    const g = this.ground;
    if (!g || !g.object || !this.onGround || !g.enabled) return;
    const now = this.groundLocal.clone().applyMatrix4(g.matrix);
    const before = this.groundLocal.clone().applyMatrix4(g.prevMatrix);
    const delta = now.sub(before);
    if (delta.lengthSq() < 1) this.position.add(delta);
  }

  hurt(amount: number, knock: THREE.Vector3 | null) {
    this.flame = Math.max(0, this.flame - amount);
    this.sinceHurt = 0;
    if (knock) {
      this.velocity.copy(knock);
      this.onGround = false;
      this.ground = null;
      this.coyote = 0;
      this.dashTime = 0;
      this.invuln = 0.7;
    }
  }

  update(dt: number, camYaw: number, world: CollisionWorld) {
    const it = this.intent;
    this.cupped = it.cup;
    this.invuln = Math.max(0, this.invuln - dt);
    this.sinceHurt += dt;
    if (this.sinceHurt > 5 && this.flame < 55) this.flame = Math.min(55, this.flame + dt * 2);

    const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    this.wish.set(0, 0, 0).addScaledVector(fwd, it.y).addScaledVector(right, it.x);
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    const wishLen = this.wish.length();
    if (wishLen > 0.12 && this.dashTime <= 0) this.facing = dampAngle(this.facing, Math.atan2(-this.wish.x, -this.wish.z), 14, dt);

    const speed = this.cupped ? 2.15 : 4.7;
    const v = this.velocity;
    this.jumpBuffer -= dt;
    this.dashBuffer -= dt;
    this.dashCooldown -= dt;

    // dash: camera-relative burst, one per airtime
    if (this.dashBuffer > 0 && this.dashReady && this.dashCooldown <= 0) {
      const dir = wishLen > 0.2 ? this.wish.clone().normalize() : new THREE.Vector3(-Math.sin(this.facing), 0, -Math.cos(this.facing));
      this.dashTime = DASH_TIME;
      this.dashReady = false;
      this.dashBuffer = 0;
      this.dashCooldown = 0.38;
      v.set(dir.x * DASH_SPEED, 0, dir.z * DASH_SPEED);
      this.facing = Math.atan2(-dir.x, -dir.z);
      this.jumping = false;
      this.events.push({ type: "dash", dir });
    }

    if (this.dashTime > 0) {
      this.dashTime -= dt;
      v.y = 0;
      if (this.dashTime <= 0) {
        v.x *= 0.42;
        v.z *= 0.42;
      }
    } else {
      const tx = this.wish.x * speed;
      const tz = this.wish.z * speed;
      let accel = this.onGround ? 42 : 19;
      // conserve dash momentum in the air instead of braking it instantly
      const hs = Math.hypot(v.x, v.z);
      if (!this.onGround && hs > speed + 0.2) accel = 7;
      const dx = tx - v.x;
      const dz = tz - v.z;
      const dl = Math.hypot(dx, dz);
      const step = accel * dt;
      if (dl <= step) {
        v.x = tx;
        v.z = tz;
      } else {
        v.x += (dx / dl) * step;
        v.z += (dz / dl) * step;
      }
      let g = v.y > 0 ? 22 : 31;
      if (Math.abs(v.y) < 1.4 && it.jumpHeld && this.jumping) g *= 0.6;
      v.y = Math.max(v.y - g * dt, -19);
    }

    if (this.jumpBuffer > 0 && (this.onGround || this.coyote > 0) && this.dashTime <= 0) {
      v.y = JUMP_V;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.onGround = false;
      this.ground = null;
      this.jumping = true;
      this.events.push({ type: "jump" });
    }
    // variable height: releasing early clips the rise
    if (this.jumping && !it.jumpHeld && v.y > 2) {
      v.y *= 0.52;
      this.jumping = false;
    }
    if (v.y <= 0) this.jumping = false;

    const wasGround = this.onGround;
    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    const fallSpeed = -v.y;
    this.position.addScaledVector(v, dt);

    const start = new THREE.Vector3(this.position.x, this.position.y + RADIUS, this.position.z);
    const end = new THREE.Vector3(this.position.x, this.position.y + PLAYER_HEIGHT - RADIUS, this.position.z);
    const orig = start.clone();
    this.contacts.length = 0;
    world.resolveCapsule(start, end, RADIUS, this.contacts);
    this.position.add(start.sub(orig));

    let grounded = false;
    let groundContact: Contact | null = null;
    let walled = false;
    for (const c of this.contacts) {
      const n = c.normal;
      if (n.y > 0.55 && v.y <= 1.5) {
        grounded = true;
        if (!groundContact || n.y > groundContact.normal.y) groundContact = c;
      } else if (n.y < -0.55) {
        v.y = Math.min(v.y, 0);
      } else if (Math.abs(n.y) <= 0.55) {
        walled = true;
        const nl = Math.hypot(n.x, n.z) || 1;
        const into = (v.x * n.x + v.z * n.z) / nl;
        if (into < 0) {
          v.x -= (n.x / nl) * into;
          v.z -= (n.z / nl) * into;
        }
      }
    }

    // step-up assist for low lips: climb, nudge forward and suspend snapping briefly
    this.stepT -= dt;
    if (walled && (wasGround || this.stepT > 0) && wishLen > 0.3 && v.y <= 0.5) {
      const ahead = this.wish.clone().normalize();
      const probe = this.position.clone().addScaledVector(ahead, 0.34);
      probe.y += 0.48;
      const hit = world.raycast(probe, new THREE.Vector3(0, -1, 0), 0.48);
      if (hit && hit.normal.y > 0.75) {
        const rise = hit.point.y - this.position.y;
        if (rise > 0.04 && rise < 0.36) {
          this.position.y += rise + 0.015;
          this.position.addScaledVector(ahead, 0.05);
          this.stepT = 0.11;
          grounded = true;
          v.y = 0;
        }
      }
    }
    if (this.stepT > 0 && !grounded) {
      grounded = true;
      v.y = Math.max(v.y, 0);
    }

    // snap to slopes and descending platforms
    if (!grounded && wasGround && v.y <= 0 && !this.jumping) {
      const o = this.position.clone();
      o.y += 0.35;
      const hit = world.raycast(o, new THREE.Vector3(0, -1, 0), 0.62);
      if (hit && hit.normal.y > 0.6) {
        this.position.y = hit.point.y;
        grounded = true;
        groundContact = { normal: hit.normal, collider: hit.collider, point: hit.point };
      }
    }

    if (grounded && !groundContact) {
      this.coyote = COYOTE;
    } else if (grounded && groundContact) {
      if (v.y < 0) v.y = 0;
      this.ground = groundContact.collider;
      this.groundNormal.copy(groundContact.normal);
      if (this.ground.object) this.groundLocal.copy(this.position).applyMatrix4(this.ground.inverse);
      if (wishLen < 0.05 && this.dashTime <= 0 && Math.hypot(v.x, v.z) < 0.15 && !walled) {
        this.position.x = beforeX;
        this.position.z = beforeZ;
      }
      this.coyote = COYOTE;
      const impact = wasGround ? 0 : Math.max(0, fallSpeed);
      if (!wasGround && impact > 2) this.events.push({ type: "land", impact });
      this.ground.onStand?.(groundContact.point, impact);
      if (this.dashTime <= 0) this.dashReady = true;
    } else {
      this.coyote -= dt;
      this.ground = null;
    }
    if (this.jumping) this.stepT = 0;
    this.onGround = grounded;
  }
}
