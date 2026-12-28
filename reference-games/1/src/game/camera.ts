import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { angDelta, clamp, damp, lerp, noise3, smooth, V } from './core/math';
import { newHit, type PhysWorld } from './physics/world';

/** Alexa 65 open gate. */
const SENSOR = 54.12;
/** Lens maths treats the set as built at puppet scale: one unit is 190 mm on the stage. */
const MM = 190;

interface Lens { focal: number; stop: number }
export const LENS: Record<'third' | 'first' | 'title', Lens> = {
  third: { focal: 40, stop: 2.8 },
  first: { focal: 28, stop: 2.8 },
  title: { focal: 75, stop: 2.4 },
};

const hit = newHit(), e = new Euler(0, 0, 0, 'YXZ'), q = new Quaternion();
const fwd = V(), right = V(), up = V(), want = V(), eye = V(), d = V(), o = V(), tp = V();

/**
 * Two rigs, one body: a collision-aware chase arm and an eye-level head, sharing
 * a heading so the cut between them is a move rather than a jump. Focus is pulled
 * from raycasts with the slight lag of a human focus puller.
 */
export class CineCamera {
  cam = new PerspectiveCamera(50, 1, 0.06, 320);
  yaw = 0;
  pitch = -0.2;
  mode: 'third' | 'first' = 'third';
  /** 0 chase … 1 eye level. */
  blend = 0;
  focus = 6;
  focal = 40;
  stop = 2;
  /** CoC diameter at infinity, as a fraction of frame width. */
  coc = 0.01;
  arm = 5.8;
  /** Overrides both rigs while set: title and cutscenes. */
  shot: { pos: Vector3; look: Vector3; lens: Lens; focus: number } | null = null;
  shakeScale = 1;
  private pivot = V();
  private reach = 5.8;
  private fv = 0;
  private kick = V();
  private kv = V();
  private trauma = 0;
  private t = 0;
  private step = 0;

  constructor() { this.cam.filmGauge = SENSOR; }

  toggle() { this.mode = this.mode === 'third' ? 'first' : 'third'; }

  /** Physical shove: an impulse into the head's spring plus decaying rattle. */
  impulse(v: Vector3, rattle = 0) {
    this.kv.addScaledVector(v, this.shakeScale);
    this.trauma = Math.min(1, this.trauma + rattle * this.shakeScale);
  }

  snap(p: Vector3, yaw: number) {
    this.yaw = yaw; this.pitch = -0.2; this.pivot.copy(p); this.pivot.y += 0.95; this.reach = this.arm;
    this.kick.set(0, 0, 0); this.kv.set(0, 0, 0); this.trauma = 0;
  }

  update(dt: number, w: PhysWorld, s: { pos: Vector3; vel: Vector3; grounded: boolean; lookX: number; lookY: number; idle: number; moveX: number; bob: number; aspect: number }) {
    this.t += dt;
    this.yaw -= s.lookX;
    this.pitch = clamp(this.pitch - s.lookY, -1.32, 1.32);
    // chase arm drifts round behind the direction of travel when the hand is off the mouse
    if (this.mode === 'third' && s.idle > 1.1 && Math.abs(s.moveX) > 0.2) this.yaw -= s.moveX * dt * 0.95 * smooth(1.1, 2, s.idle);
    if (this.mode === 'third' && s.idle > 2.5 && Math.hypot(s.vel.x, s.vel.z) > 2) this.pitch = damp(this.pitch, -0.24, 0.8, dt);

    this.blend = clamp(this.blend + (this.mode === 'first' ? dt : -dt) / 0.62, 0, 1);
    const b = this.blend * this.blend * this.blend * (this.blend * (this.blend * 6 - 15) + 10);

    const py = this.pitch;
    e.set(py, this.yaw, 0); q.setFromEuler(e);
    fwd.set(0, 0, -1).applyQuaternion(q); right.set(1, 0, 0).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q);

    // --- chase rig
    this.pivot.x = damp(this.pivot.x, s.pos.x + s.vel.x * 0.045, 16, dt);
    this.pivot.z = damp(this.pivot.z, s.pos.z + s.vel.z * 0.045, 16, dt);
    this.pivot.y = damp(this.pivot.y, s.pos.y + 0.95, s.grounded ? 9 : 5.5, dt);
    if (Math.abs(this.pivot.y - s.pos.y - 0.95) > 2.6) this.pivot.y = damp(this.pivot.y, s.pos.y + 0.95, 14, dt);
    // looking up brings the arm in low so the ground does not swallow it
    const arm = this.arm * lerp(1, 0.62, smooth(0.05, 0.9, this.pitch));
    want.copy(this.pivot).addScaledVector(fwd, -arm).addScaledVector(right, 0.42);
    want.y += 0.34;
    d.subVectors(want, this.pivot);
    const L = d.length();
    d.divideScalar(L);
    let free = L;
    for (let i = 0; i < 5; i++) {
      o.copy(this.pivot);
      if (i) o.addScaledVector(right, (i & 1 ? 1 : -1) * 0.22).addScaledVector(up, (i & 2 ? 1 : -1) * 0.18);
      if (w.raycast(o, d, L + 0.3, hit)) free = Math.min(free, Math.max(0.55, hit.d - 0.32));
    }
    this.reach = free < this.reach ? damp(this.reach, free, 26, dt) : damp(this.reach, free, 3.2, dt);
    tp.copy(this.pivot).addScaledVector(d, Math.min(this.reach, L));

    // --- eye-level rig, bob held on twos
    eye.copy(s.pos); eye.y += 0.83;
    const bobW = s.grounded ? smooth(0.5, 5, Math.hypot(s.vel.x, s.vel.z)) : 0;
    eye.y += Math.abs(Math.sin(s.bob * Math.PI * 2)) * 0.045 * bobW;
    eye.addScaledVector(right, Math.sin(s.bob * Math.PI * 2) * 0.022 * bobW);
    eye.x += -Math.sin(this.yaw) * 0.03; eye.z += -Math.cos(this.yaw) * 0.03;

    const cam = this.cam;
    cam.position.lerpVectors(tp, eye, b);

    // --- shake: spring for the shove, exposure-stepped noise for the rattle
    this.kv.addScaledVector(this.kick, -190 * dt).multiplyScalar(Math.exp(-11 * dt));
    this.kick.addScaledVector(this.kv, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    this.step = Math.floor(this.t * 24);
    const r = this.trauma * this.trauma, n = (k: number) => noise3(this.step * 0.9 + k * 13.7, k * 5.1, 0);
    cam.position.addScaledVector(right, this.kick.x + n(1) * r * 0.16).addScaledVector(up, this.kick.y + n(2) * r * 0.16).addScaledVector(fwd, this.kick.z);
    e.set(py + this.kick.y * 0.05 + n(3) * r * 0.04, this.yaw + this.kick.x * 0.05 + n(4) * r * 0.04, n(5) * r * 0.06 + (s.bob ? Math.sin(s.bob * Math.PI * 2) * 0.006 * bobW * b : 0));
    cam.quaternion.setFromEuler(e);

    // --- autofocus
    let target: number;
    d.copy(s.pos); d.y += 0.7; d.sub(cam.position);
    const subject = Math.max(0.4, d.dot(fwd));
    const probe = (dx: number, dy: number, far: number) => {
      o.copy(fwd).addScaledVector(right, dx).addScaledVector(up, dy).normalize();
      return w.raycast(cam.position, o, far, hit) ? hit.d * o.dot(fwd) : far;
    };
    const centre = probe(0, 0, 60);
    if (this.mode === 'third') {
      // hold T, breathing slightly toward whatever is behind the marks
      target = lerp(subject, clamp(centre, subject * 0.8, subject * 2.2), 0.16);
    } else {
      const set = [centre, probe(0.06, 0.02, 60), probe(-0.06, 0.02, 60), probe(0, -0.07, 60), probe(0, 0.06, 60)].sort((x, y) => x - y);
      target = clamp(set[2], 0.9, 42);
    }
    let focal = lerp(LENS.third.focal, LENS.first.focal, b), stop = lerp(LENS.third.stop, LENS.first.stop, b);
    if (s.aspect < 1) focal *= 0.74;

    if (this.shot) {
      cam.position.copy(this.shot.pos);
      cam.lookAt(this.shot.look);
      cam.position.addScaledVector(up, n(6) * 0.004 + n(2) * r * 0.1);
      focal = this.shot.lens.focal * (s.aspect < 1 ? 0.62 : 1); stop = this.shot.lens.stop; target = this.shot.focus;
      this.focus = target;
    }
    // focus puller: critically damped in log distance
    const lf = Math.log(this.focus), lt = Math.log(Math.max(0.3, target));
    this.fv += ((lt - lf) * 90 - this.fv * 17) * dt;
    this.focus = Math.exp(lf + this.fv * dt);
    this.focal = damp(this.focal, focal, 20, dt); this.stop = stop;
    if (this.shot) this.focal = focal;

    cam.aspect = s.aspect;
    // lens breathing: a longer throw tightens the field a touch
    cam.setFocalLength(this.focal * (1 + 0.012 / Math.max(0.5, this.focus)));
    cam.updateMatrixWorld(true);

    const F = this.focus * MM;
    this.coc = ((this.focal / this.stop) * this.focal) / Math.max(20, F - this.focal) / SENSOR;
  }

  /** Planar basis for camera-relative control. */
  basis(f: Vector3, r: Vector3) {
    f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }
  turnTo(yaw: number, k: number, dt: number) { this.yaw += angDelta(this.yaw, yaw) * (1 - Math.exp(-k * dt)); }
}
