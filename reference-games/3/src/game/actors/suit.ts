/**
 * The Suit. The best black, pressed for a burial, worn by the hive.
 * Shot on fours: it holds each drawing twice as long as the puppet does, so
 * it never quite moves, it is only ever somewhere nearer.
 */
import * as THREE from "three";
import { clamp, damp, dampAngle, rng, smooth, TAU, v3 } from "../core/math";
import { type Physics, Q_STATIC } from "../core/physics";
import type { StopClock } from "../core/stopmotion";
import type { Materials } from "../render/materials";
import { chunk, type G, merge, place, sphere, stack } from "../world/geo";
import { aim, ik2, Rig } from "./rig";
import type { BeeGroup, Swarm } from "./swarm";

const TH = 0.8,
  SN = 0.8,
  UP = 0.7,
  FO = 0.7,
  HIP = 1.72;
export const SUIT_H = 3.2;

interface Leg {
  s: "L" | "R";
  x: number;
  foot: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  held: boolean;
}

export type SuitMode = "still" | "hunt" | "rise" | "gone";

export class Suit {
  rig = new Rig();
  pos = v3(0, -80, 0);
  yaw = 0;
  mode: SuitMode = "gone";
  /** 1 = tailored, 0 = nothing but bees */
  form = 0;
  private formT = 0;
  speed = 0;
  reach = 0;
  private legs: Leg[];
  private vel = v3();
  private dest: { p: THREE.Vector3; yaw: number } | null = null;
  private g: { head: BeeGroup; cuffL: BeeGroup; cuffR: BeeGroup; loose: BeeGroup } | null = null;
  private seeds: THREE.Vector4[] = [];
  private r = rng(404);
  private stride = 0;
  private bow = 0;
  /** keeps the body out of chimneys and off centre lines */
  constrain: ((p: THREE.Vector3) => void) | null = null;
  target = v3();

  constructor(
    scene: THREE.Object3D,
    private phys: () => Physics,
    private swarm: Swarm,
    mats: Materials,
  ) {
    const r = this.rig;
    r.bone("hips", null, [0, HIP, 0]);
    r.bone("spine", "hips", [0, 1.98, 0]);
    r.bone("chest", "spine", [0, 2.3, 0]);
    r.bone("neck", "chest", [0, 2.7, 0]);
    for (const [s, x] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      r.bone("sh" + s, "chest", [0.39 * x, 2.6, 0]);
      r.bone("el" + s, "sh" + s, [0.39 * x, 2.6 - UP, 0]);
      r.bone("ha" + s, "el" + s, [0.39 * x, 2.6 - UP - FO, 0]);
      r.bone("th" + s, "hips", [0.16 * x, 1.7, 0]);
      r.bone("kn" + s, "th" + s, [0.16 * x, 1.7 - TH, 0]);
      r.bone("ft" + s, "kn" + s, [0.16 * x, 1.7 - TH - SN, 0]);
    }
    const body = r.chain([["chest", 9], ["spine", 2.22], ["hips", 1.92]], 0.1);
    r.skin("wool", "all", stack([[0.35, 1.36, 0.255], [0.345, 1.5, 0.245], [0.315, 1.74, 0.215], [0.292, 1.96, 0.188], [0.315, 2.14, 0.195], [0.36, 2.36, 0.205], [0.4, 2.54, 0.18], [0.36, 2.65, 0.15], [0.16, 2.72, 0.12]], 24, { amp: 0.075, seed: 3 }), body);
    for (const [s, x] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      const X = 0.39 * x,
        Y = 2.6;
      r.skin("wool", "all", place(stack([[0.092, Y - 1.36], [0.094, Y - 1.2], [0.088, Y - 0.9], [0.1, Y - 0.72], [0.098, Y - 0.6], [0.108, Y - 0.3], [0.13, Y - 0.05], [0.09, Y + 0.05], [0.03, Y + 0.075]], 14, { amp: 0.17, seed: x * 5 }), [X, 0, 0]), r.chain([["sh" + s, 9], ["el" + s, Y - UP]], 0.09));
      r.rigid("glove", "all", place(stack([[0.088, 0], [0.084, 0.075]], 12, { amp: 0.04 }), [X, Y - 1.43, 0]), "el" + s);
      // pallbearer's gloves
      const fing: G[] = [place(chunk(0.055, 0.15, 0.12, { r: 0.025, amp: 0.01, freq: 6 }), [X, Y - 1.5, 0])];
      for (let i = 0; i < 4; i++) {
        const z = -0.045 + i * 0.03;
        fing.push(place(chunk(0.024, 0.11, 0.024, { r: 0.011, amp: 0.004, seed: i }), [X - x * 0.004, Y - 1.62, z], [0, 0, x * 0.08]), place(chunk(0.022, 0.1, 0.022, { r: 0.01, amp: 0.004, seed: i + 4 }), [X - x * 0.022, Y - 1.72, z], [0, 0, x * 0.28]));
      }
      fing.push(place(chunk(0.026, 0.12, 0.026, { r: 0.011, amp: 0.004 }), [X - x * 0.01, Y - 1.53, 0.075], [-0.55, 0, 0]));
      r.rigid("glove", "all", merge(fing), "ha" + s);
      const lx = 0.16 * x;
      r.skin("wool", "all", place(stack([[0.115, 0.1], [0.112, 0.3], [0.108, 0.7], [0.12, 0.92], [0.118, 1.05], [0.145, 1.4], [0.165, 1.72]], 14, { amp: 0.13, seed: x * 7 }), [lx, 0, 0]), r.chain([["th" + s, 9], ["kn" + s, 1.7 - TH], ["ft" + s, 0.1]], 0.08));
      r.rigid("boot", "all", merge([place(chunk(0.17, 0.11, 0.44, { r: 0.05, amp: 0.01, seed: x }), [lx, 0.065, 0.09]), place(chunk(0.175, 0.03, 0.45, { r: 0.01, amp: 0.004 }), [lx, 0.015, 0.09])]), "ft" + s);
      // lapels
      r.rigid("wool", "all", place(chunk(0.1, 0.46, 0.022, { r: 0.008, amp: 0.008, taper: 1.5, seed: x }), [0.098 * x, 2.42, 0.196], [-0.06, x * 0.32, x * 0.24]), "chest");
    }
    r.rigid("glove", "all", place(chunk(0.055, 0.46, 0.02, { r: 0.006, amp: 0.004, taper: 3.4 }), [0, 2.44, 0.186], [-0.1, 0, 0]), "chest");
    r.rigid("glove", "all", place(stack([[0.128, 2.69, 0.108], [0.122, 2.74, 0.104], [0.128, 2.79, 0.11]], 18, { caps: false }), [0, 0, 0.005]), "chest");
    r.rigid("hole", "all", place(stack([[0.118, 2.7, 0.1], [0.118, 2.735, 0.1]], 16), [0, 0, 0.005]), "chest");
    r.rigid("crepe", "all", merge([place(chunk(0.05, 0.06, 0.035, { r: 0.012 }), [0, 2.685, 0.122]), place(chunk(0.062, 0.4, 0.016, { r: 0.006, amp: 0.01, taper: 0.6 }), [0.004, 2.47, 0.206], [-0.1, 0, 0.02])]), "chest");
    r.rigid("boot", "all", merge([2.16, 2.02].map((y) => place(sphere(0.018, 8, 6), [0.012, y, 0.196]))), "spine");
    const petals: G[] = [];
    for (let i = 0; i < 8; i++) petals.push(place(chunk(0.045, 0.014, 0.026, { r: 0.005, amp: 0.004, seed: i }), [0.185 + Math.cos(i) * 0.024, 2.5 + Math.sin(i) * 0.024, 0.2], [0.4, 0, i]));
    r.rigid("petal", "all", merge(petals), "chest");
    r.build(mats, { dissolve: true, hero: 1.05 });
    for (const x of r.meshes) x.m.castShadow = true;
    r.root.visible = false;
    scene.add(r.root);
    this.legs = [
      { s: "L", x: 0.17, foot: v3(), from: v3(), to: v3(), t: 1, held: false },
      { s: "R", x: -0.17, foot: v3(), from: v3(), to: v3(), t: 1, held: false },
    ];
    for (let i = 0; i < 900; i++) {
      const u = this.r() * 2 - 1,
        a = this.r() * TAU,
        s = Math.sqrt(1 - u * u),
        k = Math.cbrt(this.r());
      this.seeds.push(new THREE.Vector4(Math.cos(a) * s * k, u * k, Math.sin(a) * s * k, this.r()));
    }
  }

  /** claim a share of the hive for this reel */
  dress() {
    const s = this.swarm;
    this.g = { head: s.group(0.17), cuffL: s.group(0.014), cuffR: s.group(0.014), loose: s.group(0.05) };
    this.bees(true);
  }
  put(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p);
    this.yaw = yaw;
    this.form = this.formT = 1;
    this.mode = "still";
    this.dest = null;
    this.reach = 0;
    this.vel.set(0, 0, 0);
    this.setFeet();
    this.pose(true);
    this.bees(true);
  }
  vanish() {
    this.mode = "gone";
    this.formT = 0;
    this.dest = null;
  }
  /** come apart, travel as bees, button up again somewhere else */
  goto(p: THREE.Vector3, yaw: number) {
    if (this.form < 0.05 && !this.dest) {
      this.pos.copy(p);
      this.yaw = yaw;
      this.setFeet();
      this.formT = 1;
      return;
    }
    this.dest = { p: p.clone(), yaw };
    this.formT = 0;
  }
  private setFeet() {
    for (const l of this.legs) {
      this.ideal(l, l.foot, 0);
      l.held = this.ground(l.foot);
      l.t = 1;
    }
  }
  private ideal(l: Leg, o: THREE.Vector3, lead: number) {
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw);
    return o.set(this.pos.x + c * l.x + this.vel.x * lead, this.pos.y, this.pos.z - s * l.x + this.vel.z * lead);
  }
  /** find real footing under an ideal foothold; false = nothing there, let the leg hang */
  private ground(p: THREE.Vector3) {
    const h = this.phys().ray(v3(p.x, this.pos.y + 1.1, p.z), v3(0, -1, 0), 2.4, Q_STATIC);
    if (h && h.normal.y > 0.35) {
      p.y = h.point.y;
      return true;
    }
    p.y = this.pos.y + 0.18;
    return false;
  }

  chest(o: THREE.Vector3) {
    return this.rig.world("chest", o);
  }

  fixed(dt: number) {
    this.form = damp(this.form, this.formT, this.formT > this.form ? 2.6 : 4.2, dt);
    if (this.dest && this.form < 0.06) {
      this.pos.copy(this.dest.p);
      this.yaw = this.dest.yaw;
      this.dest = null;
      this.vel.set(0, 0, 0);
      this.setFeet();
      this.formT = 1;
    }
    if (this.mode === "hunt" && !this.dest && this.form > 0.5) {
      const d = v3().subVectors(this.target, this.pos),
        flat = Math.hypot(d.x, d.z);
      const want = flat > 0.4 ? this.speed : 0;
      this.vel.x = damp(this.vel.x, (d.x / (flat || 1)) * want, 2.2, dt);
      this.vel.z = damp(this.vel.z, (d.z / (flat || 1)) * want, 2.2, dt);
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      const g = this.phys().ray(v3(this.pos.x, this.target.y + 1.4, this.pos.z), v3(0, -1, 0), 4.2, Q_STATIC);
      this.pos.y = damp(this.pos.y, g ? g.point.y : this.target.y, 1.8, dt);
      this.constrain?.(this.pos);
      if (flat > 0.3) this.yaw = dampAngle(this.yaw, Math.atan2(d.x, d.z), 3, dt);
      this.reach = damp(this.reach, smooth(5.2, 2.4, Math.hypot(flat, d.y)), 5, dt);
    } else if (this.mode !== "rise") {
      this.vel.multiplyScalar(Math.exp(-dt * 6));
      this.reach = damp(this.reach, 0, 4, dt);
    }
  }

  frame(fours: StopClock, twos: StopClock) {
    const u = this.rig;
    u.root.visible = this.form > 0.04 && this.mode !== "gone";
    if (twos.fresh) {
      const dis = clamp(1 - this.form) * 1.02;
      for (const x of u.meshes) (x.mat as THREE.MeshStandardMaterial).userData.u.uDis.value = dis < 0.03 ? 0 : dis;
    }
    if (fours.fresh) {
      if (u.root.visible) this.pose(false);
      this.bees(false);
    }
  }

  private pose(now: boolean) {
    const b = this.rig.bones,
      sp = Math.hypot(this.vel.x, this.vel.z);
    const fw = v3(Math.sin(this.yaw), 0, Math.cos(this.yaw)),
      rt = v3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.stride += sp / 6;
    // feet: one plants while the other steps, three drawings per step
    for (const l of this.legs) {
      const o = this.legs[l.s === "L" ? 1 : 0];
      const want = v3();
      this.ideal(l, want, 0.32);
      const g = this.ground(want);
      if (l.t >= 1) {
        if ((o.t >= 1 || now) && l.foot.distanceTo(want) > (sp > 0.2 ? 0.42 : 0.12)) {
          l.from.copy(l.foot);
          l.to.copy(want);
          l.t = 0;
          l.held = g;
        }
      } else {
        l.to.lerp(want, 0.5);
        l.held = g;
      }
      if (l.t < 1) {
        l.t = Math.min(1, l.t + (now ? 1 : 1 / 3));
        l.foot.lerpVectors(l.from, l.to, l.t);
        l.foot.y += Math.sin(l.t * Math.PI) * 0.34;
      }
    }
    const [L, R] = this.legs;
    const base = this.mode === "rise" ? this.pos.y : (L.held || R.held ? Math.min(L.held ? L.foot.y : 1e9, R.held ? R.foot.y : 1e9) : this.pos.y) * 0.6 + this.pos.y * 0.4;
    const root = this.rig.root;
    const j = () => (this.r() - 0.5) * 0.02;
    root.position.set(this.pos.x + j(), Math.max(base, this.pos.y - 0.8), this.pos.z + j());
    root.rotation.set(0, this.yaw, 0);
    const wilt = 1 - this.form;
    b.hips.position.y = HIP - 0.09 - Math.abs(Math.sin(this.stride * 2.2)) * 0.05 * clamp(sp) - wilt * 0.9;
    b.hips.rotation.set(0.05 * clamp(sp), Math.sin(this.stride * 2.2) * 0.12 * clamp(sp), 0);
    this.bow = damp(this.bow, this.reach, 6, 1 / 6);
    b.spine.rotation.set(0.08 + this.bow * 0.32 + wilt * 0.9 + j(), 0, j());
    b.chest.rotation.set(0.1 + this.bow * 0.3 + wilt * 0.7 + j(), -Math.sin(this.stride * 2.2) * 0.12 * clamp(sp), 0);
    b.neck.rotation.set(-0.1 - this.bow * 0.4, 0, 0);
    root.updateMatrixWorld(true);
    for (const l of this.legs) {
      const t = l.foot.clone();
      if (this.mode === "rise") t.set(root.position.x + rt.x * l.x * 1.2, root.position.y + 0.25, root.position.z + rt.z * l.x * 1.2);
      t.y += 0.1;
      ik2(b["th" + l.s], b["kn" + l.s], t, fw.clone().addScaledVector(rt, l.x * 0.5), TH, SN);
      aim(b["ft" + l.s], l.held ? v3(0, -1, 0) : v3(0, -1, 0).addScaledVector(fw, -0.5), fw);
    }
    // arms: hanging in the sleeves, or coming for you
    const sh = v3(),
      hand = v3();
    for (const l of this.legs) {
      const x = Math.sign(l.x);
      this.rig.world("sh" + l.s, sh);
      const sw = Math.sin(this.stride * 2.2 + (x > 0 ? 0 : Math.PI)) * 0.3 * clamp(sp);
      hand.copy(sh).addScaledVector(rt, x * 0.12).addScaledVector(fw, sw + 0.06);
      hand.y -= UP + FO - 0.05 - wilt * 0.7;
      if (this.reach > 0.02) {
        const goal = this.target.clone().addScaledVector(rt, x * 0.24);
        goal.y += this.mode === "rise" ? 0.25 : 0.75;
        goal.x += j() * 4;
        goal.y += j() * 4;
        hand.lerp(goal, this.reach);
      }
      ik2(b["sh" + l.s], b["el" + l.s], hand, v3(0, -0.6, 0).addScaledVector(rt, x * 0.9).addScaledVector(fw, -0.35), UP, FO);
      b["ha" + l.s].rotation.set(this.reach * -0.5 + j(), 0, this.reach * x * 0.25);
    }
    root.updateMatrixWorld(true);
  }

  private bees(now: boolean) {
    if (!this.g) return;
    const s = this.swarm,
      f = this.form,
      gone = this.mode === "gone";
    const c = v3(),
      q = this.rig.bones.neck.getWorldQuaternion(new THREE.Quaternion());
    if (gone && !now) {
      s.ball(this.g.head, this.pos.clone().setY(this.pos.y + 2), -1);
      s.ball(this.g.cuffL, this.pos, -1);
      s.ball(this.g.cuffR, this.pos, -1);
      s.ball(this.g.loose, this.pos, -1);
      return;
    }
    this.rig.world("neck", c);
    const v = v3(),
      dst = this.dest;
    s.each(this.g.head, (i, o) => {
      const k = this.seeds[i % this.seeds.length];
      if (f > 0.35 && !dst) {
        // a head, more or less: an egg with a jaw, boiling
        const yy = k.y > 0 ? k.y * 0.29 : k.y * 0.25,
          w = 0.215 * (1 - 0.28 * Math.max(0, -k.y));
        v.set(k.x * w, 0.36 + yy, k.z * w * 1.1 + 0.03).applyQuaternion(q).add(c);
        o.set(v.x, v.y, v.z, 0.055 + 0.05 * k.w);
      } else {
        const t = dst ? dst.p : this.pos;
        o.set(t.x + k.x * 0.7, t.y + 1.5 + k.y * 1.5, t.z + k.z * 0.7, 0.4);
      }
    });
    if (f > 0.35 && !dst) {
      s.ball(this.g.cuffL, this.rig.world("haL", v), 0.1);
      s.ball(this.g.cuffR, this.rig.world("haR", v), 0.1);
      this.chest(v);
      s.ball(this.g.loose, v, 1.15);
    } else {
      const t = (dst ? dst.p : this.pos).clone();
      t.y += 1.4;
      s.ball(this.g.cuffL, t, 0.8);
      s.ball(this.g.cuffR, t, 0.8);
      s.ball(this.g.loose, t, 1.2);
    }
  }
  dispose() {
    this.rig.dispose();
    this.rig.root.removeFromParent();
  }
}
