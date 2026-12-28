import * as THREE from 'three';
import { StopCurve, angleDamp, clamp, damp, easeInOut, lerp, noise3, saturate, type StopClock } from './core';
import { World } from './colliders';
import type { Player } from './player';

export type CamMode = 'third' | 'first';

/** 65mm large-format gate (ARRI ALEXA 65 open gate width). */
export const SENSOR_W = 54.12;
export const LENSES = {
  third: { focal: 40, fstop: 2.0 },
  first: { focal: 24, fstop: 2.8 },
};

const bobY = new StopCurve([[0, -0.012], [1 / 6, 0.028], [2 / 6, -0.012], [3 / 6, 0.028]], 8 / 12);
const bobX = new StopCurve([[0, 0], [1 / 6, 0.016], [2 / 6, 0], [3 / 6, -0.016]], 8 / 12);

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.06, 220);
  mode: CamMode = 'third';
  blend = 0;
  yaw = 0;
  orbitPitch = 0.3;
  eyePitch = -0.05;
  focus = 8;
  focal = LENSES.third.focal;
  fstop = LENSES.third.fstop;
  /** 1 → cinematic pose, 0 → gameplay pose. */
  cine = 1;
  private cineTarget = 1;
  private cineSpeed = 0.6;
  private cinePos = V(20, 12, 20);
  private cineLook = V(0, 6, 0);
  private cineFocal = 45;
  private cineAngle = 0.7;
  private victoryT = 0;
  private trauma = 0;
  private kickY = 0;
  private kickV = 0;
  private dist = 6.2;
  private target = V(0, 1, 16);
  private bobPhase = 0;
  private bob = V(0, 0, 0);
  private sinceLook = 10;
  private aspect = 16 / 9;

  toggle() {
    this.mode = this.mode === 'third' ? 'first' : 'third';
    if (this.mode === 'first') this.eyePitch = clamp(-this.orbitPitch * 0.35 + 0.05, -1.35, 1.35);
    else this.orbitPitch = clamp(-this.eyePitch * 0.8 + 0.25, -0.35, 1.2);
  }

  look(dx: number, dy: number) {
    if (dx === 0 && dy === 0) return;
    this.sinceLook = 0;
    this.yaw -= dx * 0.0025;
    if (this.mode === 'third') this.orbitPitch = clamp(this.orbitPitch + dy * 0.0022, -0.35, 1.2);
    else this.eyePitch = clamp(this.eyePitch - dy * 0.0023, -1.35, 1.35);
  }

  addTrauma(v: number) {
    this.trauma = Math.min(1, this.trauma + v);
  }

  kick(v: number) {
    this.kickV -= v;
  }

  resize(aspect: number) {
    this.aspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Vertical field of view for a focal length on the large-format gate. */
  fovFor(focal: number) {
    const tanH = SENSOR_W / (2 * focal);
    const ref = Math.max(this.aspect, 1.55);
    let v = 2 * Math.atan(tanH / ref);
    if (this.aspect < 1) v *= 1.35;
    return THREE.MathUtils.radToDeg(v);
  }

  snap(player: THREE.Vector3, yaw: number) {
    this.yaw = yaw;
    this.orbitPitch = 0.3;
    this.eyePitch = -0.05;
    this.dist = 6.2;
    this.target.set(player.x, player.y + 1.05, player.z);
  }

  setCinematic(on: boolean, speed = 0.55) {
    if (on) this.victoryT = 0;
    this.cineTarget = on ? 1 : 0;
    this.cineSpeed = speed;
  }

  /** Slow orbit for the title and victory shots. */
  orbitShot(dt: number, kind: 'title' | 'victory') {
    this.cineAngle += dt * (kind === 'title' ? 0.045 : 0.09);
    if (kind === 'title') {
      const a = Math.sin(this.cineAngle * 0.8) * 0.5 + 0.3;
      this.cinePos.set(Math.sin(a) * 26, 10.5 + Math.sin(this.cineAngle * 0.5) * 2, Math.cos(a) * 26);
      // Aim left of the tower so it sits in the right-hand third, clear of the title.
      const shift = this.aspect > 1.2 ? 7.5 : 0;
      this.cineLook.set(-Math.cos(a) * shift, 6.4, Math.sin(a) * shift);
      this.cineFocal = 34;
    } else {
      // Hold on the bell, then crane out to watch the whole village wake.
      this.victoryT += dt;
      const k = easeInOut(saturate((this.victoryT - 2.6) / 5));
      const radius = lerp(12, 29, k);
      this.cinePos.set(Math.sin(this.cineAngle) * radius, lerp(28.5, 25, k), Math.cos(this.cineAngle) * radius);
      this.cineLook.set(0, lerp(26.2, 9, k), 0);
      this.cineFocal = lerp(40, 30, k);
    }
  }

  update(dt: number, stop: StopClock, player: Player, world: World, autoAlign: boolean) {
    this.sinceLook += dt;
    const speed = player.horizontalSpeed;

    /* third person */
    const headY = player.pos.y + (player.hushing ? 0.8 : 1.05);
    this.target.x = damp(this.target.x, player.pos.x, 20, dt);
    this.target.z = damp(this.target.z, player.pos.z, 20, dt);
    this.target.y = damp(this.target.y, headY, player.grounded ? 9 : 6, dt);
    if (Math.abs(this.target.y - headY) > 2.5) this.target.y = headY;
    if (autoAlign && this.mode === 'third' && this.sinceLook > 1.4 && player.pos.y > 3) {
      const r = Math.hypot(player.pos.x, player.pos.z);
      if (r > 2.5 && r < 15) this.yaw = angleDamp(this.yaw, Math.atan2(player.pos.x, player.pos.z), speed > 0.5 ? 1.6 : 0.6, dt);
    }
    const cp = Math.cos(this.orbitPitch), sp = Math.sin(this.orbitPitch);
    const dir = V(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    const side = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = V(0, 1, 0);
    const want = 6.4;
    let hit = want;
    for (const [sx, sy] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.25], [0, -0.2]]) {
      const o = this.target.clone().addScaledVector(side, sx).addScaledVector(up, sy);
      hit = Math.min(hit, world.raycast(o, dir, want, true));
    }
    const goal = Math.max(1.15, hit - 0.25);
    this.dist = damp(this.dist, goal, goal < this.dist ? 22 : 3, dt);
    const third = this.target.clone().addScaledVector(dir, this.dist);
    const floor = world.groundAt(third.x, third.z, 0.2, third.y + 0.5);
    if (floor && third.y < floor.y + 0.3) third.y = floor.y + 0.3;
    if (third.y < -0.2) third.y = -0.2;
    const thirdLook = this.target.clone().add(V(0, 0.32, 0));

    /* first person */
    const fwd = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const eye = V(player.pos.x, player.pos.y + (player.hushing ? 0.74 : 0.99), player.pos.z).addScaledVector(fwd, 0.14);
    if (player.grounded && speed > 0.5) this.bobPhase += dt * (speed / 5.1) * 1.3;
    if (stop.stepped) {
      const k = player.grounded ? saturate(speed / 5.1) : 0;
      this.bob.set(bobX.at(this.bobPhase) * k, bobY.at(this.bobPhase) * k, 0);
    }
    eye.addScaledVector(side, this.bob.x);
    eye.y += this.bob.y;
    const cl = Math.cos(this.eyePitch);
    const fdir = V(-Math.sin(this.yaw) * cl, Math.sin(this.eyePitch), -Math.cos(this.yaw) * cl);
    const firstLook = eye.clone().add(fdir);

    /* blend */
    this.blend = clamp(this.blend + (this.mode === 'first' ? 1 : -1) * dt / 0.55, 0, 1);
    const s = easeInOut(this.blend);
    const m = new THREE.Matrix4();
    const q3 = new THREE.Quaternion().setFromRotationMatrix(m.lookAt(third, thirdLook, up));
    const q1 = new THREE.Quaternion().setFromRotationMatrix(m.lookAt(eye, firstLook, up));
    const pos = third.clone().lerp(eye, s);
    pos.y += Math.sin(s * Math.PI) * 0.35;
    const quat = q3.slerp(q1, s);
    let focal = lerp(LENSES.third.focal, LENSES.first.focal, s);
    this.fstop = lerp(LENSES.third.fstop, LENSES.first.fstop, s);

    /* raycast autofocus */
    const headPoint = player.head();
    const toHead = headPoint.clone().sub(pos);
    const headDist = toHead.length();
    let focusGoal = headDist;
    if (s > 0.5) {
      const ray = V(0, 0, -1).applyQuaternion(quat);
      const h = world.raycast(pos, ray, 30);
      focusGoal = h < 30 ? Math.max(0.7, h) : 14;
    }

    /* cinematic blend */
    this.cine = clamp(this.cine + Math.sign(this.cineTarget - this.cine) * dt * this.cineSpeed, 0, 1);
    if (this.cine > 0) {
      const c = easeInOut(this.cine);
      const cq = new THREE.Quaternion().setFromRotationMatrix(m.lookAt(this.cinePos, this.cineLook, up));
      pos.lerp(this.cinePos, c);
      pos.y += Math.sin(c * Math.PI) * 2;
      quat.slerp(cq, c);
      focal = lerp(focal, this.cineFocal, c);
      focusGoal = lerp(focusGoal, this.cinePos.distanceTo(this.cineLook) - 4, c);
    }
    this.focus = damp(this.focus, focusGoal, 9, dt);
    this.focal = focal;

    /* shake & impulses */
    this.trauma = Math.max(0, this.trauma - dt * 1.35);
    this.kickV += (-160 * this.kickY - 16 * this.kickV) * dt;
    this.kickY += this.kickV * dt;
    const sh = this.trauma * this.trauma;
    const t = stop.time * 17;
    const n = (k: number) => (noise3(t, k * 7.3, 0.5) - 0.5) * 2;
    pos.x += n(1) * sh * 0.14;
    pos.y += n(2) * sh * 0.14 + this.kickY;
    pos.z += n(3) * sh * 0.14;
    const shakeQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(n(4) * sh * 0.045, n(5) * sh * 0.045, n(6) * sh * 0.06));
    quat.multiply(shakeQ);

    this.camera.position.copy(pos);
    this.camera.quaternion.copy(quat);
    const fov = this.fovFor(focal);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }
}
