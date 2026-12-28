/**
 * The Teller. Eleven centimetres of linen, straw and wire: a mourner in the
 * woven face plate that old beekeepers wore, carrying the house key.
 */
import * as THREE from "three";
import { clamp, damp, rng, Spring, v3, wrapAngle } from "../core/math";
import type { Physics } from "../core/physics";
import { blendPose, CHANNELS, CLIPS, expose, JOINTS, type Pose, type StopClock } from "../core/stopmotion";
import { shared, type Materials, type MatKey } from "../render/materials";
import { Cloth, outOfCapsule } from "../world/cloth";
import { chunk, coil, type G, merge, place, sphere, stack, torus, tube, line } from "../world/geo";
import { ik2, Rig } from "./rig";

const D = { hips: 0.45, spine: 0.55, chest: 0.66, head: 0.82, sh: 0.735, shx: 0.128, el: 0.585, wr: 0.435, hx: 0.075, hy: 0.43, kn: 0.245, an: 0.065 };
const THIGH = D.hy - D.kn,
  SHIN = D.kn - D.an;

export function wicker(R: number, turns: number): G {
  const g = coil((t) => [R * (1 - t * 0.985), 0.052 * (R / 0.185) * (1 - (1 - t) ** 2)], turns, 30, 17);
  return g.rotateX(Math.PI / 2) as G;
}

/** the house key: wrought iron, far too big, warm from being held */
export function keyParts(s = 1): [MatKey, G][] {
  const g = merge([
    place(torus(0.052, 0.012, 8, 18), [0, 0.045, 0]),
    place(torus(0.024, 0.009, 6, 12), [0.034, 0.09, 0]),
    place(torus(0.024, 0.009, 6, 12), [-0.034, 0.09, 0]),
    tube(line([0, -0.005, 0], [0, -0.33, 0]), (t) => 0.0125 + (t < 0.06 ? 0.008 : 0) + (t > 0.95 ? 0.004 : 0), 16, 8),
    place(torus(0.017, 0.007, 6, 12), [0, -0.035, 0], [Math.PI / 2, 0, 0]),
    place(chunk(0.07, 0.022, 0.016, { r: 0.003, amp: 0.002 }), [0.045, -0.255, 0]),
    place(chunk(0.058, 0.02, 0.016, { r: 0.003, amp: 0.002 }), [0.04, -0.285, 0]),
    place(chunk(0.076, 0.022, 0.016, { r: 0.003, amp: 0.002 }), [0.048, -0.315, 0]),
    place(chunk(0.02, 0.085, 0.016, { r: 0.003, amp: 0.002 }), [0.08, -0.285, 0]),
  ]);
  return [["iron", place(g, [0, 0, 0], [0, 0, 0], s)]];
}

export interface PuppetState {
  pos: THREE.Vector3;
  yaw: number;
  vel: THREE.Vector3;
  grounded: boolean;
  dashing: boolean;
  airTime: number;
  knockAt: THREE.Vector3 | null;
  look: THREE.Vector3 | null;
}

export class Puppet {
  rig = new Rig();
  /** first-person hands, parented to the camera */
  view = new THREE.Group();
  private hand = new THREE.Group();
  private skirt: Cloth;
  private tails: Cloth[] = [];
  private cur: Pose = new Float32Array(CHANNELS);
  private tmp: Pose = new Float32Array(CHANNELS);
  phase = 0;
  private clipT = 0;
  private clip = "idle";
  private landT = 9;
  private knockT = 9;
  private acc = 0;
  private r = rng(17);
  private last = v3();
  private shot = new THREE.Matrix4();
  private offL = 0;
  private offR = 0;
  bob = v3();
  private bobT = v3();
  private swX = new Spring(90, 13);
  private swY = new Spring(90, 13);
  private swP = new Spring(120, 12);
  private first = false;
  private fresh = true;
  private headYaw = 0;
  private headPitch = 0;

  constructor(
    private scene: THREE.Object3D,
    private phys: () => Physics,
    mats: Materials,
  ) {
    const r = this.rig,
      B = (n: string, p: string | null, x: number, y: number, z = 0) => r.bone(n, p, [x, y, z]);
    B("hips", null, 0, D.hips);
    B("spine", "hips", 0, D.spine);
    B("chest", "spine", 0, D.chest);
    B("head", "chest", 0, D.head);
    for (const [s, x] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      B("sh" + s, "chest", D.shx * x, D.sh);
      B("el" + s, "sh" + s, D.shx * x, D.el);
      B("ha" + s, "el" + s, D.shx * x, D.wr);
      B("th" + s, "hips", D.hx * x, D.hy);
      B("kn" + s, "th" + s, D.hx * x, D.kn);
      B("ft" + s, "kn" + s, D.hx * x, D.an);
    }
    const torso = r.chain([["chest", 9], ["spine", 0.63], ["hips", 0.53]], 0.035);
    r.skin("linen", "body", stack([[0.15, 0.48, 0.125], [0.15, 0.55, 0.124], [0.142, 0.64, 0.115], [0.122, 0.72, 0.098], [0.08, 0.79, 0.074]], 18, { amp: 0.1, seed: 2 }), torso);
    r.skin("crepe", "body", stack([[0.156, 0.488, 0.131], [0.163, 0.515, 0.137], [0.157, 0.55, 0.131]], 18, { amp: 0.06, seed: 5 }), torso);
    r.rigid("linen", "body", stack([[0.208, 0.625, 0.18], [0.2, 0.665, 0.172], [0.168, 0.725, 0.146], [0.115, 0.79, 0.105]], 20, { amp: 0.13, seed: 9, tint: [0.86, 0.85, 0.84] }), "chest");
    for (const [s, x] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      const X = D.shx * x;
      const arm = r.chain([["sh" + s, 9], ["el" + s, D.el]], 0.028),
        leg = r.chain([["th" + s, 9], ["kn" + s, D.kn], ["ft" + s, D.an + 0.01]], 0.028);
      r.skin("linen", "arms", place(stack([[0.06, 0.44], [0.055, 0.5], [0.047, 0.585], [0.054, 0.67], [0.056, 0.74], [0.03, 0.772]], 12, { amp: 0.16, seed: x * 3 }), [X, 0, 0]), arm);
      r.rigid("clay", "arms", merge([place(chunk(0.056, 0.085, 0.044, { r: 0.02, amp: 0.006, freq: 12 }), [X, 0.398, 0.004]), place(chunk(0.02, 0.05, 0.022, { r: 0.009, amp: 0.004 }), [X, 0.41, 0.034], [0.5, 0, 0]), place(chunk(0.05, 0.03, 0.042, { r: 0.012, amp: 0.004 }), [X, 0.355, 0.016], [0.7, 0, 0])]), "ha" + s);
      r.skin("wool", "legs", place(stack([[0.037, 0.06], [0.044, 0.15], [0.04, 0.245], [0.053, 0.34], [0.06, 0.45]], 10, { amp: 0.1, seed: x }), [X * 0.586, 0, 0]), leg);
      r.rigid("boot", "legs", merge([place(chunk(0.098, 0.082, 0.19, { r: 0.034, amp: 0.008, freq: 9, seed: x }), [X * 0.586, 0.044, 0.03]), place(stack([[0.052, 0.05], [0.05, 0.1], [0.056, 0.125]], 10, { amp: 0.06 }), [X * 0.586, 0, -0.008]), place(chunk(0.1, 0.02, 0.195, { r: 0.006, amp: 0.003 }), [X * 0.586, 0.01, 0.03])]), "ft" + s);
    }
    // the mourning band, on the left sleeve
    r.skin("crepe", "arms", place(stack([[0.0585, 0.632], [0.061, 0.65], [0.0585, 0.678]], 12, { amp: 0.05 }), [D.shx, 0, 0]), r.chain([["shL", 9], ["elL", D.el]], 0.028));
    const hood = stack([[0.115, 0.785, 0.105], [0.172, 0.83, 0.16], [0.214, 0.9, 0.2], [0.225, 0.98, 0.212], [0.205, 1.06, 0.2], [0.155, 1.13, 0.16], [0.078, 1.18, 0.09], [0.018, 1.2, 0.02]], 22, { amp: 0.07, seed: 4 });
    const hp = hood.getAttribute("position");
    for (let i = 0; i < hp.count; i++) {
      const y = hp.getY(i);
      hp.setZ(i, hp.getZ(i) - 0.022 - Math.max(0, y - 1.0) * 0.55);
    }
    hood.computeVertexNormals();
    r.skin("linen", "head", hood, r.chain([["head", 9], ["chest", 0.8]], 0.03));
    r.rigid("linen", "head", place(torus(0.186, 0.026, 8, 26), [0, 0.962, 0.132], [-0.06, 0, 0], [1, 1.02, 0.9]), "head");
    r.rigid("straw", "head", place(wicker(0.182, 7), [0, 0.962, 0.14], [-0.06, 0, 0]), "head");
    for (const [k, g] of keyParts(1)) r.rigid(k, "arms", place(g, [-D.shx, 0.375, 0.02], [0.12, 0.3, 0]), "haR");
    r.build(mats, { boil: 0.035, hero: 1.22 });
    scene.add(r.root);

    const hips = r.bones.hips,
      v = v3();
    this.skirt = new Cloth(
      {
        cols: 20,
        rows: 6,
        closed: true,
        at: (c, row, o) => {
          const a = (c / 20) * Math.PI * 2,
            t = row / 5,
            R = 0.15 + 0.1 * t ** 0.8 + 0.016 * Math.sin(a * 5) * t;
          o.set(Math.cos(a) * R, 0.052 - 0.335 * t, Math.sin(a) * R * (0.85 + 0.1 * t)).applyMatrix4(hips.matrixWorld);
        },
        pinned: (_c, row) => row === 0,
        gravity: 7.5,
        damping: 0.955,
        iterations: 5,
        bend: 0.3,
        wind: 3,
      },
      mats.get("linen", "cloth", { hero: 1.22 }),
    );
    const L = [
      [v3(), v3()],
      [v3(), v3()],
      [v3(), v3()],
      [v3(), v3()],
    ];
    this.legs = L;
    this.skirt.collide = (p) => {
      outOfCapsule(p, L[0][0], L[0][1], 0.078);
      outOfCapsule(p, L[1][0], L[1][1], 0.066);
      outOfCapsule(p, L[2][0], L[2][1], 0.078);
      outOfCapsule(p, L[3][0], L[3][1], 0.066);
    };
    scene.add(this.skirt.mesh);
    for (const s of [-1, 1]) {
      const c = new Cloth(
        {
          cols: 3,
          rows: 9,
          at: (i, row, o) => o.set(s * 0.034 + (i - 1) * 0.026, 0.058 - row * 0.056, -0.142 - row * 0.012).applyMatrix4(hips.matrixWorld),
          pinned: (_i, row) => row === 0,
          gravity: 5,
          damping: 0.965,
          wind: 14,
          bend: 0.15,
          iterations: 4,
        },
        mats.get("crepe", "cloth"),
      );
      c.collide = (p) => outOfCapsule(p, v.setFromMatrixPosition(hips.matrixWorld), L[0][1], 0.15);
      this.tails.push(c);
      scene.add(c.mesh);
    }

    // first person: right hand and key; the weave of the face plate crowds the edge of sight
    const add = (parts: [MatKey, G][], to: THREE.Object3D, cast = false) => {
      for (const [k, g] of parts) {
        const m = new THREE.Mesh(g, mats.get(k, "rest", { boil: 0.035, hero: 1.2 }));
        m.receiveShadow = true;
        m.castShadow = cast;
        m.frustumCulled = false;
        to.add(m);
      }
    };
    add([["linen", stack([[0.078, -0.42], [0.066, -0.2], [0.058, -0.04], [0.063, 0]], 14, { amp: 0.16, seed: 3 })]], this.hand);
    add([["clay", merge([place(chunk(0.066, 0.092, 0.05, { r: 0.022, amp: 0.006, freq: 12 }), [0, 0.034, 0]), ...[0, 1, 2, 3].map((i) => place(chunk(0.016, 0.052, 0.024, { r: 0.007, amp: 0.003, seed: i }), [-0.024 + i * 0.016, 0.076, 0.024], [1.25, 0, 0])), place(chunk(0.02, 0.055, 0.022, { r: 0.009, amp: 0.004 }), [-0.034, 0.055, 0.02], [0.7, 0, -0.5])])]], this.hand);
    add(keyParts(1.15).map(([k, g]) => [k, place(g, [0, 0.085, 0.036], [Math.PI, 0.35, 0])]), this.hand);
    this.view.add(this.hand);
    const mask = new THREE.Group();
    add([["straw", merge([0, 1, 2].map((i) => place(torus(1, 0.05, 6, 64), [0, 0, i * -0.02], [0, 0, i], [0.183 + i * 0.013, 0.118 + i * 0.0125, 0.14])))]], mask);
    mask.position.z = -0.14;
    this.view.add(mask);
    this.mask = mask;
    this.view.visible = false;
  }
  private legs: THREE.Vector3[][];
  private mask: THREE.Group;

  reset(p: THREE.Vector3, yaw: number) {
    this.rig.root.position.copy(p);
    this.rig.root.rotation.y = yaw;
    this.rig.root.updateMatrixWorld(true);
    this.last.copy(p);
    this.skirt.reset();
    this.tails.forEach((t) => t.reset());
    this.fresh = true;
    this.landT = this.knockT = 9;
  }
  land() {
    this.landT = 0;
  }
  strike() {
    this.knockT = 0;
  }
  setFirst(on: boolean) {
    if (on === this.first) return;
    this.first = on;
    this.rig.proxy(["head", "arms"], on);
    this.view.visible = on;
  }

  update(dt: number, twos: StopClock, s: PuppetState) {
    const { rig } = this,
      root = rig.root,
      sp = Math.hypot(s.vel.x, s.vel.z);
    root.position.copy(s.pos);
    root.rotation.y = s.yaw;
    this.phase += (sp * dt) / 1.72;
    this.landT += dt;
    this.knockT += dt;
    this.clipT += dt;

    if (twos.fresh || this.fresh) {
      // choose a drawing
      let want: Pose;
      let name = "idle",
        k = 0.62;
      if (s.dashing) {
        name = "dash";
        k = 1;
      } else if (!s.grounded && s.airTime > 0.06) {
        name = s.vel.y > 0.6 ? "rise" : "fall";
        k = 0.7;
      } else if (this.landT < 0.3 && sp < 3.2) {
        name = "land";
        k = 1;
      } else if (sp > 0.35) name = "run";
      if (name !== this.clip) {
        this.clip = name;
        this.clipT = name === "land" ? this.landT : 0;
      }
      if (name === "run") {
        const amp = clamp(sp / 5);
        want = blendPose(expose(CLIPS.idle, twos.t), expose(CLIPS.run, this.phase * CLIPS.run.dur), 0.25 + 0.75 * amp, this.tmp);
      } else want = expose(CLIPS[name as "idle"], name === "idle" ? twos.t : this.clipT);
      blendPose(this.cur, want, this.fresh ? 1 : k, this.cur);
      const c = this.cur;
      const ks = s.knockAt ? expose(CLIPS.knock, Math.min(this.knockT, 0.6)) : null;
      root.position.y += 0;
      const j = () => (this.r() - 0.5) * 0.014; // the animator's hand
      JOINTS.forEach((n, i) => {
        const up = n === "spine" || n === "chest" || n === "head" || n.startsWith("sh") || n.startsWith("el") || n.startsWith("ha");
        const src = ks && up && !(n.endsWith("L") && n !== "chest") ? ks : c;
        rig.bones[n].rotation.set(src[i * 3] + j(), src[i * 3 + 1] + j(), src[i * 3 + 2] + j());
      });
      const hb = rig.bones.hips;
      hb.position.set(j() * 0.2, D.hips + c[CHANNELS - 2] + j() * 0.15, c[CHANNELS - 1]);

      // attention: the face plate turns towards the thing it is thinking about
      let hy = 0,
        hp = 0;
      if (s.look) {
        const dx = s.look.x - s.pos.x,
          dz = s.look.z - s.pos.z,
          dy = s.look.y - (s.pos.y + 0.95);
        const a = wrapAngle(Math.atan2(dx, dz) - s.yaw);
        if (Math.abs(a) < 2) {
          hy = clamp(a, -1.05, 1.05);
          hp = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.6, 0.45);
        }
      }
      this.headYaw = damp(this.headYaw, hy, 5, 1 / 12);
      this.headPitch = damp(this.headPitch, hp, 5, 1 / 12);
      rig.bones.head.rotation.y += this.headYaw * 0.72;
      rig.bones.chest.rotation.y += this.headYaw * 0.2;
      rig.bones.head.rotation.x += this.headPitch;
      root.updateMatrixWorld(true);
      if (s.grounded) this.plant(s);

      this.bobT.set(Math.sin(this.phase * Math.PI * 2) * 0.014, Math.abs(Math.cos(this.phase * Math.PI * 2)) * 0.026 - 0.013, 0).multiplyScalar(s.grounded ? clamp(sp / 5) : 0.2);
      if (this.landT < 0.22) this.bobT.y -= 0.055 * (1 - this.landT / 0.22);
      shared.uBoilV.value.set(this.r(), this.r(), this.r());
    } else root.updateMatrixWorld(true);
    this.bob.lerp(this.bobT, 1 - Math.exp(-dt * 34));

    // cloth: solve at 60, photograph on twos, ride with the body in between
    const L = this.legs;
    (["L", "R"] as const).forEach((n, i) => {
      rig.world("th" + n, L[i * 2][0]);
      rig.world("kn" + n, L[i * 2][1]);
      L[i * 2 + 1][0].copy(L[i * 2][1]);
      rig.world("ft" + n, L[i * 2 + 1][1]);
    });
    const mv = v3().subVectors(root.position, this.last);
    this.last.copy(root.position);
    if (mv.lengthSq() > 4) {
      this.skirt.reset();
      this.tails.forEach((t) => t.reset());
    } else {
      this.skirt.shift(mv.x * 0.72, mv.y * 0.55, mv.z * 0.72);
      this.tails.forEach((t) => t.shift(mv.x * 0.5, mv.y * 0.4, mv.z * 0.5));
    }
    this.acc = Math.min(this.acc + dt, 0.07);
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      this.skirt.step(1 / 60);
      this.tails.forEach((t) => t.step(1 / 60));
    }
    const cl = [this.skirt, ...this.tails];
    if (twos.fresh || this.fresh) {
      cl.forEach((c) => {
        c.expose();
        c.mesh.matrixAutoUpdate = false;
      });
      this.shot.copy(root.matrixWorld).invert();
    }
    const ride = new THREE.Matrix4().multiplyMatrices(root.matrixWorld, this.shot);
    cl.forEach((c) => {
      c.mesh.matrix.copy(ride);
      c.mesh.matrixWorldNeedsUpdate = true;
    });
    this.fresh = false;
  }

  /** drop each boot onto whatever is actually under it */
  private plant(s: PuppetState) {
    const ph = this.phys(),
      down = v3(0, -1, 0),
      fw = v3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    const f = [v3(), v3()],
      n = [v3(0, 1, 0), v3(0, 1, 0)];
    const off = (["L", "R"] as const).map((k, i) => {
      this.rig.world("ft" + k, f[i]);
      const h = ph.ray(v3(f[i].x, s.pos.y + 0.42, f[i].z), down, 0.85);
      if (!h) return 0;
      if (h.normal.y > 0.5) n[i].copy(h.normal);
      return clamp(h.point.y - s.pos.y, -0.24, 0.24);
    });
    this.offL = damp(this.offL, off[0], 18, 1 / 12);
    this.offR = damp(this.offR, off[1], 18, 1 / 12);
    const drop = Math.min(0, this.offL, this.offR);
    if (Math.abs(this.offL) + Math.abs(this.offR) < 0.004) return;
    this.rig.bones.hips.position.y += drop;
    this.rig.root.updateMatrixWorld(true);
    (["L", "R"] as const).forEach((k, i) => {
      const t = f[i];
      t.y += i ? this.offR : this.offL;
      const foot = this.rig.bones["ft" + k];
      const q = foot.getWorldQuaternion(new THREE.Quaternion());
      ik2(this.rig.bones["th" + k], this.rig.bones["kn" + k], t, fw, THIGH, SHIN);
      const tilt = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), n[i]);
      foot.quaternion.copy(tilt.multiply(q)).premultiply(foot.parent!.getWorldQuaternion(new THREE.Quaternion()).invert());
    });
    this.rig.root.updateMatrixWorld(true);
  }

  /** diegetic viewmodel: iron has weight, so the key arrives after the hand does */
  sway(dt: number, look: { x: number; y: number }, vel: THREE.Vector3, camYaw: number, twos: StopClock, knocking: boolean, pull: number) {
    const lx = clamp(look.x * 2.2, -0.35, 0.35),
      ly = clamp(look.y * 2.2, -0.3, 0.3);
    this.swX.step(lx, dt);
    this.swY.step(ly, dt);
    this.swP.step(clamp(-vel.y * 0.012, -0.09, 0.12), dt);
    if (!twos.fresh && !this.fresh) return;
    const side = Math.cos(camYaw) * vel.x - Math.sin(camYaw) * vel.z;
    const hit = knocking && this.knockT < 0.6 ? Math.sin(clamp(this.knockT / 0.26) * Math.PI) : 0;
    const j = () => (this.r() - 0.5) * 0.0016;
    this.hand.position.set(0.215 + this.swX.x * 0.09 - side * 0.0022 + this.bobT.x * 0.9 + j(), -0.215 - this.swY.x * 0.07 + this.swP.x * 0.6 + this.bobT.y * 1.1 + hit * 0.05 + j(), -0.4 - hit * 0.17);
    this.hand.rotation.set(-0.98 - this.swY.x * 0.5 + this.swP.x - hit * 0.42, 0.32 + this.swX.x * 0.7 + pull * 0.22, 0.2 + this.swX.x * 0.6 + side * 0.012 - pull * 0.1);
    this.mask.position.set(-this.swX.x * 0.018, this.swY.x * 0.014 + this.bobT.y * 0.12, -0.14);
  }

  dispose() {
    this.rig.dispose();
    this.scene.remove(this.rig.root, this.skirt.mesh, ...this.tails.map((t) => t.mesh));
    this.skirt.dispose();
    this.tails.forEach((t) => t.dispose());
    this.view.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}
export { sphere };
