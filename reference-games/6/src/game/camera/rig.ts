// Dual-mode large-format cinema camera: collision-aware chase/orbit ("CAM A") and puppet-eye ("CAM B").
import * as THREE from "three";
import { angleDiff, clamp, damp, lerp, noise3, smoothstep } from "../math";
import type { CollisionWorld } from "../sim/collision";

export type CameraMode = "third" | "first";

export const SENSOR_H = 25.6; // mm, large-format 65 mm
export const LENSES = {
  third: { focal: 35, f: 1.8 },
  first: { focal: 22, f: 2.0 },
};

export interface CameraSubject {
  pos: THREE.Vector3; // feet
  vel: THREE.Vector3;
  grounded: boolean;
  dashing: boolean;
  dead: boolean;
}

export interface Focusable {
  center: THREE.Vector3;
  radius: number;
}

const _dir = new THREE.Vector3();
const _v = new THREE.Vector3();

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.04, 260);
  mode: CameraMode = "third";
  blend = 0;
  yaw = 0;
  pitch = -0.2;
  distance = 5.4;
  focus = 6;
  private curDist = 5.4;
  private target = new THREE.Vector3();
  private trauma = 0;
  private dip = 0;
  private dipVel = 0;
  private fovKick = 0;
  private bobPhase = 0;
  private bob = new THREE.Vector2();
  private idleLook = 10;
  private time = 0;
  private initialized = false;
  private third = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  private first = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };

  toggle() {
    this.mode = this.mode === "third" ? "first" : "third";
    this.pitch = this.mode === "first" ? clamp(this.pitch + 0.12, -1.3, 1.25) : clamp(this.pitch - 0.12, -1.1, 0.65);
  }

  look(dx: number, dy: number) {
    if (dx === 0 && dy === 0) return;
    this.idleLook = 0;
    this.yaw -= dx;
    this.pitch -= dy;
  }

  addTrauma(v: number) {
    this.trauma = clamp(this.trauma + v, 0, 1);
  }

  impulse(land: number) {
    this.dipVel -= land * 0.14;
  }

  kick() {
    this.fovKick = 1;
  }

  snap(subject: CameraSubject, yaw: number) {
    this.yaw = yaw;
    this.pitch = this.mode === "third" ? -0.22 : -0.05;
    this.target.copy(subject.pos).y += 0.82;
    this.curDist = this.distance;
    this.trauma = 0;
    this.initialized = true;
  }

  get focalLength() {
    return lerp(LENSES.third.focal, LENSES.first.focal, smoothstep(0, 1, this.blend));
  }

  get fNumber() {
    return lerp(LENSES.third.f, LENSES.first.f, this.blend);
  }

  update(dt: number, s: CameraSubject, world: CollisionWorld, stepped: boolean, focusables: Focusable[], aspect: number, autoFollow: boolean) {
    this.time += dt;
    this.idleLook += dt;
    const first = this.mode === "first";
    this.pitch = clamp(this.pitch, first ? -1.32 : -1.15, first ? 1.3 : 0.62);
    this.blend = clamp(this.blend + (first ? 1 : -1) * dt * 2.6, 0, 1);
    const speed = Math.hypot(s.vel.x, s.vel.z);

    // gently fall in behind the direction of travel when the player is not steering the camera
    if (autoFollow && !first && this.idleLook > 1.4 && speed > 1.6 && !s.dead) {
      const move = Math.atan2(-s.vel.x, -s.vel.z);
      const d = angleDiff(this.yaw, move);
      if (Math.abs(d) < 2.3) this.yaw += d * Math.min(1, dt * 0.75);
      this.pitch = damp(this.pitch, -0.24, 0.6, dt);
    }

    // follow target with softer vertical tracking
    const tx = s.pos.x;
    const tz = s.pos.z;
    const ty = s.pos.y + 0.82;
    if (!this.initialized) {
      this.target.set(tx, ty, tz);
      this.initialized = true;
    }
    this.target.x = damp(this.target.x, tx, 18, dt);
    this.target.z = damp(this.target.z, tz, 18, dt);
    const vy = s.grounded ? 9 : ty < this.target.y ? 10 : Math.abs(ty - this.target.y) > 1.1 ? 8 : 2.5;
    this.target.y = damp(this.target.y, ty, vy, dt);
    if (this.target.distanceToSquared(_v.set(tx, ty, tz)) > 36) this.target.set(tx, ty, tz);

    // landing spring
    this.dipVel += (-this.dip * 140 - this.dipVel * 14) * dt;
    this.dip += this.dipVel * dt;
    this.fovKick = Math.max(0, this.fovKick - dt * 3.2);

    const cp = Math.cos(this.pitch);
    _dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);

    // ── chase rig with sphere-cast collision ──
    const wantDist = this.distance * (aspect < 1 ? 1.18 : 1);
    let hit = wantDist;
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = new THREE.Vector3().crossVectors(right, _dir).normalize();
    const back = _dir.clone().negate();
    for (const [ox, oy] of [
      [0, 0],
      [0.24, 0],
      [-0.24, 0],
      [0, 0.2],
      [0, -0.2],
    ]) {
      const origin = this.target.clone().addScaledVector(right, ox).addScaledVector(up, oy);
      const t = world.raycast(origin.x, origin.y, origin.z, back.x, back.y, back.z, wantDist);
      if (t < hit) hit = t;
    }
    const safe = Math.max(0.7, hit - 0.22);
    this.curDist = safe < this.curDist ? damp(this.curDist, safe, 28, dt) : damp(this.curDist, safe, 3.2, dt);
    this.third.pos.copy(this.target).addScaledVector(back, this.curDist);
    this.third.pos.y = Math.max(-0.65, this.third.pos.y + this.dip * 0.6);
    const lookAt = this.target.clone();
    lookAt.y += 0.14 * (this.curDist / wantDist);
    const m = new THREE.Matrix4().lookAt(this.third.pos, lookAt, new THREE.Vector3(0, 1, 0));
    this.third.quat.setFromRotationMatrix(m);

    // ── puppet-eye rig ──
    if (s.grounded && speed > 0.6) this.bobPhase += dt * speed * 2.35;
    if (stepped) {
      const k = s.grounded ? Math.min(1, speed / 4.5) : 0;
      this.bob.set(Math.cos(this.bobPhase) * 0.018 * k, Math.abs(Math.sin(this.bobPhase)) * 0.038 * k);
    }
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.first.pos.set(s.pos.x, s.pos.y + 0.93 + this.bob.y + this.dip + (s.dead ? -0.5 : 0), s.pos.z);
    this.first.pos.addScaledVector(fwd, 0.1).addScaledVector(right, this.bob.x);
    this.first.quat.setFromEuler(new THREE.Euler(this.pitch, this.yaw, s.dead ? 0.5 : -this.bob.x * 0.5, "YXZ"));

    const b = smoothstep(0, 1, this.blend);
    this.camera.position.lerpVectors(this.third.pos, this.first.pos, b);
    this.camera.quaternion.slerpQuaternions(this.third.quat, this.first.quat, b);

    // trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const sh = this.trauma * this.trauma;
    if (sh > 0.0001) {
      const t = this.time * 28;
      const n = (k: number) => noise3(t, k * 13.7, 0) * 2 - 1;
      this.camera.position.x += n(1) * sh * 0.14;
      this.camera.position.y += n(2) * sh * 0.14;
      this.camera.rotateX(n(3) * sh * 0.05);
      this.camera.rotateY(n(4) * sh * 0.05);
      this.camera.rotateZ(n(5) * sh * 0.07);
    }
    // handheld breathing of an animator's rig
    this.camera.rotateX((noise3(this.time * 0.6, 1, 0) - 0.5) * 0.006);
    this.camera.rotateY((noise3(this.time * 0.5, 2, 0) - 0.5) * 0.006);

    const vfov = 2 * Math.atan(SENSOR_H / 2 / this.focalLength);
    const wide = aspect < 1.25 ? 2 * Math.atan(Math.tan(vfov / 2) * Math.min(1.55, 1.25 / aspect)) : vfov;
    this.camera.fov = (wide * 180) / Math.PI + this.fovKick * 6;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);

    this.autofocus(dt, world, focusables);
  }

  /** Raycast autofocus through the centre of frame. */
  autofocus(dt: number, world: CollisionWorld, focusables: Focusable[]) {
    const o = this.camera.getWorldPosition(new THREE.Vector3());
    const d = this.camera.getWorldDirection(new THREE.Vector3());
    let t = world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, 40);
    for (const f of focusables) {
      const oc = f.center.clone().sub(o);
      const proj = oc.dot(d);
      if (proj <= 0) continue;
      const miss2 = oc.lengthSq() - proj * proj;
      if (miss2 < f.radius * f.radius && proj < t) t = proj;
    }
    if (!isFinite(t)) t = 30;
    this.focus = damp(this.focus, clamp(t, 0.55, 40), 7, dt);
  }
}
