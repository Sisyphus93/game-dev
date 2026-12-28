/**
 * Two heads, one body. Both rigs sit on a 15-perf 65 mm gate: a 50 mm on the
 * following rig and a 40 mm behind the mask, blended as a single dolly-in
 * with the focal length changing underway.
 */
import * as THREE from "three";
import { clamp, damp, dampAngle, lerp, noise3, smooth, Spring, v3, wrapAngle } from "./core/math";
import { type Physics, Q_STATIC, Q_WALK } from "./core/physics";
import { GATE_MM } from "./render/pipeline";

export type CamMode = "third" | "first";
export const LENS = { third: { f: 50, N: 9 }, first: { f: 40, N: 5.6 } } as const;

export class CameraRig {
  cam = new THREE.PerspectiveCamera(55, 1, 0.055, 460);
  yaw = 0;
  pitch = -0.16;
  mode: CamMode = "third";
  /** 0 = following, 1 = behind the mask */
  blend = 0;
  focus = 4.5;
  focal = 50;
  fstop = 9;
  trauma = 0;
  private dist = 4.4;
  private pivotY = 0;
  private pull = new Spring(64, 11, 4.5);
  private idle = 0;
  private dir = v3();
  private piv = v3();
  private third = v3();
  private eye = v3();
  private snap = true;
  aspect = 1;

  toggle() {
    this.mode = this.mode === "third" ? "first" : "third";
  }
  look(dx: number, dy: number) {
    if (dx || dy) this.idle = 0;
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.38, 1.2);
  }
  cut(yaw: number, y: number) {
    this.yaw = yaw;
    this.pitch = -0.16;
    this.pivotY = y;
    this.snap = true;
    this.trauma = 0;
  }
  shake(a: number) {
    this.trauma = Math.min(1, this.trauma + a);
  }
  get forward() {
    return this.dir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** vertical field of view of the gate through a given focal length, widened for tall screens */
  private fov(f: number) {
    const v = 2 * Math.atan(GATE_MM / 2 / f),
      minH = 0.98;
    const h = 2 * Math.atan(Math.tan(v / 2) * this.aspect);
    const vv = h < minH ? 2 * Math.atan(Math.tan(minH / 2) / this.aspect) : v;
    return clamp((vv * 180) / Math.PI, 20, 88);
  }

  update(dt: number, p: THREE.Vector3, vel: THREE.Vector3, bob: THREE.Vector3, phys: Physics, tick24: number) {
    this.blend = damp(this.blend, this.mode === "first" ? 1 : 0, 7.5, dt);
    if (Math.abs(this.blend - (this.mode === "first" ? 1 : 0)) < 0.004) this.blend = this.mode === "first" ? 1 : 0;
    const b = smooth(0, 1, this.blend);
    this.idle += dt;
    const sp = Math.hypot(vel.x, vel.z);
    // nobody is steering the head: let it drift round behind the puppet
    if (this.mode === "third" && this.idle > 1.5 && sp > 2) {
      const a = Math.atan2(-vel.x, -vel.z),
        off = wrapAngle(a - this.yaw);
      if (Math.abs(off) < 2.5) this.yaw = dampAngle(this.yaw, a, 0.95 * Math.min(1, Math.abs(Math.sin(off)) + 0.1), dt);
      this.pitch = damp(this.pitch, -0.2, 0.7, dt);
    }
    // the following rig cannot crane as far as a neck can
    const pT = clamp(this.pitch, -1.12, 0.62),
      pitch = lerp(pT, this.pitch, b);
    if (this.mode === "third" && this.blend < 0.5) this.pitch = damp(this.pitch, pT, 12, dt);

    const cp = Math.cos(pitch),
      d = v3(-Math.sin(this.yaw) * cp, Math.sin(pitch), -Math.cos(this.yaw) * cp),
      right = v3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.pivotY = this.snap ? p.y : damp(this.pivotY, p.y, Math.abs(p.y - this.pivotY) > 1.2 ? 14 : 8, dt);
    this.piv.set(p.x, this.pivotY + 1.04, p.z).addScaledVector(right, 0.26);
    const want = 4.5 + 0.5 * smooth(-0.3, -1, pitch);
    const back = d.clone().negate();
    const hit = phys.sphereCast(this.piv, back, want, 0.2, Q_STATIC);
    const lim = hit ? Math.max(0.75, hit.dist - 0.04) : want;
    this.dist = this.snap ? lim : damp(this.dist, lim, lim < this.dist ? 26 : 3.6, dt);
    this.third.copy(this.piv).addScaledVector(back, this.dist);

    this.eye.set(p.x + d.x * 0.07 + right.x * bob.x, p.y + 0.975 + bob.y, p.z + d.z * 0.07 + right.z * bob.x);
    const c = this.cam;
    c.position.lerpVectors(this.third, this.eye, b);

    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const t = this.trauma * this.trauma,
      n = tick24 * 0.61;
    c.quaternion.setFromEuler(new THREE.Euler(pitch + noise3(n, 1, 5) * t * 0.07, this.yaw + noise3(n, 7, 2) * t * 0.06, noise3(n, 3, 9) * t * 0.09 + bob.x * 0.25 * b, "YXZ"));
    c.position.y += noise3(n, 11, 4) * t * 0.09;

    this.focal = lerp(LENS.third.f, LENS.first.f, b);
    this.fstop = lerp(LENS.third.N, LENS.first.N, b);
    c.fov = this.fov(this.focal);
    c.aspect = this.aspect;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);

    // autofocus: a ray down the axis; the following rig biases to the puppet
    const h = phys.ray(c.position, d, 70, Q_WALK);
    const subj = c.position.distanceTo(v3(p.x, p.y + 0.8, p.z));
    const far = h ? h.dist : 16;
    const target = lerp(lerp(subj, clamp(far, subj * 0.85, subj * 2.5), 0.32), clamp(far, 0.55, 30), b);
    // focus is pulled in dioptres, the way a hand on a lens ring feels
    const q = this.pull.step(1 / target, dt);
    if (this.snap) this.pull.set(1 / target);
    this.focus = clamp(1 / Math.max(0.02, this.snap ? 1 / target : q), 0.45, 45);
    this.snap = false;
  }
}
