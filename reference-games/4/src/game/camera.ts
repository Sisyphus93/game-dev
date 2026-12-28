import * as THREE from "three";
import { STOP_FPS, clamp, damp, dampAngle, easeInOutCubic, lerp, noise3, wrapAngle } from "./math";
import type { CollisionWorld } from "./physics";
import type { Player } from "./player";

export const SENSOR_W = 54.12; // 65mm large format
export const LENS = {
  third: { focal: 40, aperture: 2.0 },
  first: { focal: 24, aperture: 2.8 },
};

export type CamMode = "third" | "first";

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.04, 500);
  mode: CamMode = "third";
  blend = 0;
  yaw = 0;
  pitch = -0.24;
  distance = 4.9;
  focus = 5;
  focal = LENS.third.focal;
  aperture = LENS.third.aperture;
  private boom = 4.9;
  private trauma = 0;
  private idleLook = 0;
  private target = new THREE.Vector3();
  private bobPhase = 0;
  private dip = 0;
  private dipVel = 0;
  private snap = true;

  constructor() {
    this.camera.filmGauge = SENSOR_W;
    this.camera.layers.enable(1);
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.setFocalLength(this.focal);
  }

  toggle() {
    this.mode = this.mode === "third" ? "first" : "third";
    if (this.mode === "third") this.pitch = clamp(this.pitch, -1.0, 0.45);
  }

  shake(a: number) {
    this.trauma = Math.min(1, this.trauma + a);
  }

  land(impact: number) {
    this.dipVel -= Math.min(1.4, impact * 0.09);
    if (impact > 7) this.shake((impact - 7) * 0.04);
  }

  place(pos: THREE.Vector3, yaw: number) {
    this.yaw = yaw;
    this.pitch = -0.24;
    this.target.set(pos.x, pos.y + 0.95, pos.z);
    this.boom = this.distance;
    this.snap = true;
  }

  get isFirstVisual() {
    return easeInOutCubic(this.blend) > 0.82;
  }

  look(dx: number, dy: number, zoom: number) {
    this.yaw = wrapAngle(this.yaw - dx * 0.0023);
    this.pitch -= dy * 0.0021;
    this.pitch = this.mode === "first" ? clamp(this.pitch, -1.38, 1.32) : clamp(this.pitch, -1.2, 0.62);
    if (Math.abs(dx) + Math.abs(dy) > 0.5) this.idleLook = 0;
    if (zoom) this.distance = clamp(this.distance + zoom * 0.4, 3, 7.5);
  }

  update(dt: number, time: number, player: Player, world: CollisionWorld) {
    this.idleLook += dt;
    const v = player.velocity;
    const hs = Math.hypot(v.x, v.z);

    // gentle auto-follow when the look input is idle (keyboard & touch friendly)
    if (this.mode === "third" && this.idleLook > 1.4 && hs > 1.2) {
      const diff = Math.abs(wrapAngle(player.facing - this.yaw));
      if (diff < 2.3) this.yaw = dampAngle(this.yaw, player.facing, 0.85 * Math.min(1, (this.idleLook - 1.4) * 0.8), dt);
    }
    this.blend = clamp(this.blend + (this.mode === "first" ? 1 : -1) * (dt / 0.6));
    const e = easeInOutCubic(this.blend);

    const dir = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    // ----- third person boom with collision -----
    const goal = new THREE.Vector3(player.position.x, player.position.y + 0.98, player.position.z);
    if (this.snap) this.target.copy(goal);
    this.target.x = damp(this.target.x, goal.x, 16, dt);
    this.target.z = damp(this.target.z, goal.z, 16, dt);
    this.target.y = damp(this.target.y, goal.y, player.onGround ? 9 : 6, dt);
    if (Math.abs(this.target.y - goal.y) > 1.6) this.target.y = goal.y - Math.sign(goal.y - this.target.y) * 1.6;

    const back = dir.clone().negate();
    let allowed = this.distance;
    const up = new THREE.Vector3().crossVectors(right, dir).normalize();
    for (const [ox, oy] of [
      [0, 0],
      [0.22, 0],
      [-0.22, 0],
      [0, 0.18],
      [0, -0.18],
    ]) {
      const end = this.target.clone().addScaledVector(back, this.distance).addScaledVector(right, ox).addScaledVector(up, oy);
      const d = end.sub(this.target);
      const len = d.length();
      const hit = world.raycast(this.target, d.divideScalar(len), len);
      if (hit) allowed = Math.min(allowed, Math.max(0.55, hit.distance - 0.22));
    }
    this.boom = this.snap ? allowed : allowed < this.boom ? damp(this.boom, allowed, 28, dt) : damp(this.boom, allowed, 3.5, dt);
    const third = this.target.clone().addScaledVector(back, this.boom);
    third.y += 0.12;
    if (third.y < -1.1) third.y = -1.1;

    // ----- first person eye -----
    if (player.onGround && hs > 0.5) this.bobPhase += dt * hs * 0.72;
    const q = Math.floor(this.bobPhase * STOP_FPS) / STOP_FPS;
    const moving = clamp(hs / 4.7) * (player.onGround ? 1 : 0);
    const bobY = (Math.abs(Math.sin(q * Math.PI)) - 0.5) * 0.034 * moving;
    const bobX = Math.sin(q * Math.PI) * 0.016 * moving;
    this.dipVel += (-this.dip * 130 - this.dipVel * 14) * dt;
    this.dip += this.dipVel * dt;
    const first = new THREE.Vector3(player.position.x, player.position.y + (player.cupped ? 0.8 : 0.93) + bobY + this.dip, player.position.z)
      .addScaledVector(new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), 0.13)
      .addScaledVector(right, bobX);

    const cam = this.camera;
    cam.position.lerpVectors(third, first, e);
    cam.rotation.set(this.pitch, this.yaw, Math.sin(q * Math.PI) * 0.005 * moving * e, "YXZ");

    // impulse shake (trauma squared)
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const s = this.trauma * this.trauma;
    if (s > 0.0005) {
      cam.position.x += noise3(time * 23, 0, 0) * s * 0.16;
      cam.position.y += noise3(0, time * 27, 3) * s * 0.16;
      cam.rotation.x += noise3(time * 19, 5, 0) * s * 0.05;
      cam.rotation.z += noise3(7, time * 21, 1) * s * 0.06;
    }

    this.focal = lerp(LENS.third.focal, LENS.first.focal, e) - (player.dashTime > 0 ? 3 : 0);
    this.aperture = lerp(LENS.third.aperture, LENS.first.aperture, e);
    cam.setFocalLength(damp(cam.getFocalLength(), this.focal, 14, dt));
    this.snap = false;
    cam.updateMatrixWorld(true);

    // ----- raycast autofocus -----
    let want: number;
    if (e < 0.5) {
      const subject = player.center;
      subject.y += 0.25;
      const to = subject.sub(cam.position);
      const d = to.length();
      const hit = world.raycast(cam.position, to.divideScalar(d), d);
      want = hit && hit.distance > d * 0.75 ? hit.distance : d;
    } else {
      const fwd = cam.getWorldDirection(new THREE.Vector3());
      const hit = world.raycast(cam.position, fwd, 40);
      want = hit ? Math.max(0.7, hit.distance) : 22;
    }
    this.focus = damp(this.focus, want, 7, dt);
  }

  /** Slow orbiting establishing shot used on the title and ending screens. */
  cinematic(dt: number, center: THREE.Vector3, radius: number, height: number, angle: number, focal: number) {
    const cam = this.camera;
    cam.position.set(center.x + Math.sin(angle) * radius, center.y + height, center.z + Math.cos(angle) * radius);
    cam.lookAt(center);
    this.focal = focal;
    this.aperture = 2.0;
    cam.setFocalLength(focal);
    cam.updateMatrixWorld(true);
    this.focus = damp(this.focus, cam.position.distanceTo(center), 5, dt);
    this.snap = true;
  }
}
