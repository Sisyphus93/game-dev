import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, damp, lerp, noise3, smooth, type StopClock } from './math';
import type { PhysWorld } from '../physics/world';
import type { Controller } from '../physics/controller';

/** 65 mm negative (54.12 mm wide), macro lenses, on a set where one world unit is 25 mm. */
export const SENSOR_W = 54.12, UNIT_MM = 25;
export const LENS = {
  chase: { f: 35, T: 8, label: 'Chase' },
  eye: { f: 24, T: 5.6, label: 'Eye' },
} as const;
export type CamMode = keyof typeof LENS;

const A = new Vector3(), B = new Vector3(), C = new Vector3(), UP = new Vector3(0, 1, 0);
const TAPS: [number, number][] = [[0, 0], [0.2, 0.14], [-0.2, 0.14], [0.2, -0.14], [-0.2, -0.14]];

export class CameraRig {
  readonly cam = new PerspectiveCamera(47, 1, 0.05, 240);
  mode: CamMode = 'chase';
  /** 0 = behind, 1 = inside the head */
  blend = 0;
  yaw = Math.PI;
  pitch = -0.16;
  dist = 6.2;
  readonly fwd = new Vector3(0, 0, 1);
  readonly right = new Vector3(-1, 0, 0);
  focus = 6;
  f = 35;
  T = 8;
  shakeScale = 1;
  private trauma = 0;
  private readonly kick = new Vector3();
  private readonly kickV = new Vector3();
  private readonly bob = new Vector3();
  private readonly bobT = new Vector3();
  private bobPh = 0;
  private dip = 0;
  private dipV = 0;
  private readonly pivot = new Vector3();
  private snap = true;
  readonly eye = new Vector3();

  toggle() { this.mode = this.mode === 'chase' ? 'eye' : 'chase'; }
  cut() { this.snap = true; }

  /** impulse-driven: trauma rattles the rig, the kick is a damped spring along the blow */
  shake(amount: number, from: Vector3 | null) {
    let k = amount;
    if (from) k *= clamp(1.25 - this.cam.position.distanceTo(from) / 26, 0, 1);
    this.trauma = Math.min(1, this.trauma + k * 0.75);
    if (from) A.subVectors(this.cam.position, from).normalize().multiplyScalar(k * 2.4); else A.set(0, k * 1.4, 0);
    this.kickV.add(A); this.kickV.y += k * 1.6;
  }
  land(v: number) { this.dipV -= v; }

  steer(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, lerp(-1.25, -1.42, this.blend), lerp(0.85, 1.35, this.blend));
  }
  basis() {
    const cp = Math.cos(this.pitch);
    this.fwd.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    this.right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  resize(aspect: number) { this.cam.aspect = aspect; }

  update(dt: number, p: Vector3, body: Controller, world: PhysWorld, clock: StopClock) {
    this.blend = clamp(this.blend + (this.mode === 'eye' ? dt : -dt) / 0.6, 0, 1);
    const s = this.blend * this.blend * (3 - 2 * this.blend);
    this.basis();

    // chase: orbit a point over the shoulder, sweep five rays back so the lens never enters the set
    if (this.snap) this.pivot.set(p.x, p.y + 1.3, p.z);
    this.pivot.x = damp(this.pivot.x, p.x, 26, dt); this.pivot.z = damp(this.pivot.z, p.z, 26, dt);
    this.pivot.y = damp(this.pivot.y, p.y + 1.3, body.grounded ? 9 : 14, dt);
    if (Math.abs(this.pivot.y - p.y - 1.3) > 1.1) this.pivot.y = p.y + 1.3 + Math.sign(this.pivot.y - p.y - 1.3) * 1.1;
    let clear = 6.4 - 1.5 * smooth(0.1, -1.0, this.pitch) * 0 + 1.0 * smooth(-0.2, -1.1, this.pitch);
    const up = A.crossVectors(this.right, this.fwd).normalize();
    for (const [x, y] of TAPS) {
      B.copy(this.pivot).addScaledVector(this.right, x).addScaledVector(up, y);
      C.copy(this.fwd).negate();
      const h = world.ray(B, C, clear + 0.3);
      if (h) clear = Math.min(clear, Math.max(0.35, h.t - 0.24));
    }
    this.dist = this.snap ? clear : clear < this.dist ? damp(this.dist, clear, 30, dt) : damp(this.dist, clear, 3.2, dt);
    const chase = B.copy(this.pivot).addScaledVector(this.fwd, -this.dist);

    // eye: stepped head bob, exposed on ticks and only slightly softened
    const sp = Math.hypot(body.vel.x, body.vel.z);
    if (body.grounded) this.bobPh += dt * sp * 1.02;
    if (clock.ticked) { const k = body.grounded ? Math.min(1, sp / 6) : 0; this.bobT.set(Math.sin(this.bobPh * 2) * 0.026 * k, Math.abs(Math.cos(this.bobPh * 2)) * 0.05 * k, noise3(clock.tick * 0.37, 1, 1) * 0.004); }
    this.bob.lerp(this.bobT, 1 - Math.exp(-30 * dt));
    this.dipV += (-this.dip * 190 - this.dipV * 19) * dt; this.dip += this.dipV * dt;
    this.eye.set(p.x, p.y + 1.1, p.z).addScaledVector(C.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 0.07);
    C.copy(this.eye).addScaledVector(this.right, this.bob.x); C.y += this.bob.y - 0.03 + clamp(this.dip, -0.3, 0.1);

    this.cam.position.lerpVectors(chase, C, s);
    this.cam.position.y += clamp(this.dip, -0.4, 0.2) * 0.25 * (1 - s);

    // shake
    this.kickV.addScaledVector(this.kick, -260 * dt).multiplyScalar(Math.exp(-13 * dt)); this.kick.addScaledVector(this.kickV, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const t2 = this.trauma * this.trauma * this.shakeScale, q = clock.t * 17;
    this.cam.position.addScaledVector(this.kick, this.shakeScale * (1 - 0.5 * s));
    A.copy(this.cam.position).add(this.fwd);
    A.x += noise3(q, 0, 1) * t2 * 0.09; A.y += noise3(q, 5, 2) * t2 * 0.09; A.z += noise3(q, 9, 3) * t2 * 0.09;
    this.cam.up.copy(UP).addScaledVector(this.right, noise3(q, 3, 8) * t2 * 0.12);
    this.cam.lookAt(A);

    this.optics(dt, s, p, world);
    this.snap = false;
  }

  /** focal length, stop and focus pull. Autofocus rays run through the frame; the puller works in dioptres. */
  private optics(dt: number, s: number, p: Vector3, world: PhysWorld) {
    this.f = lerp(LENS.chase.f, LENS.eye.f, s); this.T = lerp(LENS.chase.T, LENS.eye.T, s);
    this.fov();
    const c = this.cam.position;
    let near = 40;
    for (const [x, y] of TAPS) { B.copy(this.fwd).addScaledVector(this.right, x * 0.32).addScaledVector(UP, y * 0.32).normalize(); const h = world.ray(c, B, 40); if (h) near = Math.min(near, h.t); }
    const subject = Math.max(0.6, A.set(p.x, p.y + 0.8, p.z).distanceTo(c));
    const chase = subject + clamp(near - subject, 0, 7) * 0.22;
    const want = clamp(lerp(chase, clamp(near, 1.5, 16), s), 0.5, 26);
    const d = 1 / this.focus;
    this.focus = this.snap ? want : 1 / damp(d, 1 / want, 7, dt);
  }
  fov() {
    const h = SENSOR_W / 2 / this.f;
    const v = clamp((Math.atan(h / this.cam.aspect) * 360) / Math.PI, 36, 74);
    if (Math.abs(this.cam.fov - v) > 0.01) this.cam.fov = v;
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);
  }
  /** thin-lens blur radius slope in frame widths */
  coc() { const s = this.focus * UNIT_MM; return (this.f * this.f) / (this.T * Math.max(14, s - this.f)) / SENSOR_W / 2; }
}
