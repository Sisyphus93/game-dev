import * as THREE from "three";
import type { BeeGroup } from "../actors/swarm";
import { clamp, lerp, rng, smooth, TAU, v3 } from "../core/math";
import { type Carrier, RAPIER } from "../core/physics";
import type { MatKey } from "../render/materials";
import type { Builder, Ctx, Entity, Lamp } from "./builder";
import { Cloth } from "./cloth";
import { shatter } from "./fracture";
import { chunk, coil, type G, merge, type P3, place, prism, type RGB, sphere, stack, torus } from "./geo";

/* ------------------------------------------------------------------ */
/* Hive                                                                 */
/* ------------------------------------------------------------------ */

let ringTex: THREE.CanvasTexture | null = null;
/** chalked knocking ring: two scuffed circles and six cells */
function chalkRing() {
  if (ringTex) return ringTex;
  const S = 512,
    c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!,
    r = rng(77);
  x.translate(S / 2, S / 2);
  x.strokeStyle = x.fillStyle = "#fff";
  x.lineCap = "round";
  const scuff = (R: number, w: number, keep: number) => {
    for (let i = 0; i < 520; i++) {
      if (r() > keep) continue;
      const a = (i / 520) * TAU,
        q = R + (r() - 0.5) * 3.5;
      x.globalAlpha = 0.25 + r() * 0.6;
      x.lineWidth = w * (0.5 + r());
      x.beginPath();
      x.arc(0, 0, q, a, a + 0.02 + r() * 0.02);
      x.stroke();
    }
  };
  scuff(236, 5, 0.9);
  scuff(214, 2.4, 0.7);
  for (let k = 0; k < 6; k++) {
    x.save();
    x.rotate((k / 6) * TAU + 0.2);
    x.translate(0, -225);
    x.globalAlpha = 0.8;
    x.lineWidth = 3;
    x.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * TAU;
      x.lineTo(Math.cos(a) * 15 + r() * 2, Math.sin(a) * 15 + r() * 2);
    }
    x.stroke();
    x.restore();
  }
  ringTex = new THREE.CanvasTexture(c);
  ringTex.colorSpace = THREE.SRGBColorSpace;
  ringTex.anisotropy = 4;
  return ringTex;
}

export const HIVE_R = 2.05;

export interface HiveSpec {
  at: P3;
  yaw?: number;
  line: string;
  /** straw by default; the last reel's hives are bare bone-white */
  pale?: boolean;
  /** no plinth where the prop already provides one */
  plinth?: MatKey | null;
}

export class Hive implements Entity {
  told = false;
  knocks = 0;
  readonly pos: THREE.Vector3;
  readonly top: THREE.Vector3;
  readonly line: string;
  private timer = 0.25;
  private away = 0;
  private cloth: Cloth | null = null;
  private bees: BeeGroup;
  private ring: THREE.Mesh;
  private glow: THREE.Group;
  lamp: Lamp;
  private since = 0;

  constructor(
    private ctx: Ctx,
    private b: Builder,
    s: HiveSpec,
  ) {
    this.pos = v3(...s.at);
    this.top = v3(s.at[0], s.at[1] + 1.05, s.at[2]);
    this.line = s.line;
    const yaw = s.yaw ?? 0,
      seed = b.rnd() * 40;
    const [x, y, z] = s.at;
    const pl = s.plinth === undefined ? "stone" : s.plinth;
    if (pl) b.put(pl, chunk(1.24, 0.24, 1.24, { seed, amp: 0.05, r: 0.05 }), { at: [x, y + 0.11, z], rot: [0, yaw + 0.12, 0], solid: "hull" });
    const prof = (t: number): [number, number] => {
      const a = t * Math.PI * 0.5;
      return [0.6 * Math.max(0.02, Math.cos(a) ** 0.55) * (1 + 0.04 * Math.sin(t * 7)), 1.14 * Math.sin(a) ** 1.12];
    };
    const sk = coil(prof, 12, 34, 23);
    const tint: RGB = s.pale ? [1.9, 2.05, 2.5] : [1, 1, 1];
    b.put("straw", sk, { at: [x, y + 0.27, z], rot: [0, yaw, 0], tint });
    b.put("straw", torus(0.1, 0.035, 6, 14), { at: [x, y + 1.46, z], rot: [0, yaw, 0.1], tint });
    b.solid(place(stack([[0.63, 0], [0.62, 0.5], [0.5, 0.86], [0.3, 1.08], [0.08, 1.16]], 12), [x, y + 0.24, z]), "hull", ctx.mats.albedo("straw"));
    // flight hole and landing board
    const f = (d: number, h: number, sx = 0): P3 => [x + Math.sin(yaw) * d + Math.cos(yaw) * sx, y + h, z + Math.cos(yaw) * d - Math.sin(yaw) * sx];
    b.put("hole", stack([[0.15, 0], [0.145, 0.07], [0.1, 0.15], [0.01, 0.19]], 12), { at: f(0.545, 0.25), s: [1, 1, 0.75], rot: [0, yaw, 0], shadow: false });
    b.put("wood", chunk(0.5, 0.045, 0.24, { seed: seed + 3, axis: 0.5 }), { at: f(0.72, 0.245), rot: [0.05, yaw, 0] });
    this.glow = b.prop([["combglow", place(sphere(0.12, 8, 6), [0, 0, 0], [0, 0, 0], [1, 1, 0.45])]]);
    this.glow.position.set(...f(0.585, 0.31));
    this.glow.rotation.y = yaw;
    this.glow.children[0].castShadow = false;
    this.lamp = b.candle(f(0.36, 0.23, 0.66), 0.3, 2.4, 1850);

    const m = ctx.mats.decal(chalkRing(), s.pale ? [0.01, 0.01, 0.012] : [0.72, 0.68, 0.58]);
    const pg = new THREE.PlaneGeometry(HIVE_R * 2, HIVE_R * 2);
    pg.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(pg, m);
    this.ring.position.set(x, y + 0.022, z);
    this.ring.receiveShadow = true;
    this.ring.renderOrder = 2;
    b.group.add(this.ring);

    this.bees = ctx.swarm.group(0.024);
    ctx.swarm.ball(this.bees, this.top, 1.05);
    b.entities.push(this);
  }

  inRange(p: THREE.Vector3) {
    return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < HIVE_R && Math.abs(p.y - this.pos.y) < 0.8;
  }

  /** Called while the puppet stands in the ring. Three knocks, evenly, like the old wives say. */
  advance(dt: number): "knock" | "told" | null {
    if (this.told) return null;
    this.away = 0;
    this.timer -= dt;
    if (this.timer > 0) return null;
    this.timer = 0.72;
    this.knocks++;
    this.ctx.swarm.blast.set(this.top.x, this.top.y, this.top.z, 46);
    this.ctx.puffs.emit({ p: this.top, n: 7, spread: 0.5, out: 0.7, up: 0.2, size: 0.16, life: 0.8 });
    if (this.knocks < 3) return "knock";
    this.tell();
    return "told";
  }

  private tell() {
    this.told = true;
    this.lamp.level = 0;
    const { x, y, z } = this.pos,
      N = 17,
      S = 2.5;
    this.cloth = new Cloth(
      {
        cols: N,
        rows: N,
        at: (c, r, o) => {
          const u = (c / (N - 1) - 0.5) * S,
            w = (r / (N - 1) - 0.5) * S;
          o.set(x + u, y + 2.35 + 0.18 * Math.sin(u * 2.4 + w), z + w);
        },
        gravity: 8,
        damping: 0.972,
        iterations: 5,
        bend: 0.12,
        wind: 5,
      },
      this.ctx.mats.get("crepe", "cloth"),
    );
    this.cloth.collide = (p) => {
      const lx = p.x - x,
        ly = p.y - y - 0.24,
        lz = p.z - z;
      if (p.y < y + 0.035) p.y = y + 0.035;
      const h = Math.max(0, ly / 1.27),
        q = (Math.hypot(lx, lz) / 0.7) ** 2.5 + h ** 2.5;
      if (q < 1 && q > 1e-5 && ly > -0.05) {
        const k = q ** (-1 / 2.5);
        p.x = x + lx * k;
        p.z = z + lz * k;
        if (h > 0) p.y = y + 0.24 + ly * k;
      } else if (ly < 0.02 && Math.abs(lx) < 0.64 && Math.abs(lz) < 0.64) p.y = y + 0.26;
    };
    this.b.group.add(this.cloth.mesh);
    this.ctx.swarm.ball(this.bees, v3(x, y + 0.6, z), -0.25);
    this.ctx.sound.told();
  }

  fixed(dt: number) {
    if (this.cloth && this.since < 5) {
      this.since += dt;
      this.cloth.step(dt);
    }
    if (!this.told && this.knocks > 0) {
      this.away += dt;
      if (this.away > 1.1) {
        // walk off mid-telling and the bees forget what you were saying
        this.knocks = 0;
        this.timer = 0.3;
      }
    }
  }
  frame(dt: number) {
    if (this.cloth && this.since < 5 && this.ctx.clocks.twos.fresh) this.cloth.expose();
    const mat = this.ring.material as THREE.MeshStandardMaterial;
    mat.opacity = lerp(mat.opacity, this.told ? 0 : 1, 1 - Math.exp(-dt * 3));
    this.ring.visible = mat.opacity > 0.01;
    this.glow.visible = !this.told;
  }
  dispose() {
    this.cloth?.dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Door                                                                 */
/* ------------------------------------------------------------------ */

export class Door implements Entity {
  open = false;
  private t = 0;
  private slab: THREE.Group;
  private col: RAPIER.Collider;
  readonly pos: THREE.Vector3;
  private inv = new THREE.Matrix4();
  private lamp: Lamp;
  constructor(
    private ctx: Ctx,
    b: Builder,
    at: P3,
    yaw: number,
    paper = false,
  ) {
    this.pos = v3(...at);
    const root = new THREE.Matrix4().compose(this.pos, new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), yaw), v3(1, 1, 1));
    this.inv.copy(root).invert();
    const W: MatKey = paper ? "ink" : "darkwood";
    const fix = (g: G, p: P3, rot: P3 = [0, 0, 0], solid = true) => {
      place(g, p, rot);
      g.applyMatrix4(root);
      b.put(W, g, { solid: solid ? "hull" : undefined });
    };
    fix(chunk(0.2, 2.75, 0.3, { seed: 3 }), [-0.83, 1.37, 0]);
    fix(chunk(0.2, 2.75, 0.3, { seed: 5 }), [0.83, 1.37, 0]);
    fix(chunk(2.05, 0.24, 0.36, { seed: 7, axis: 0.5 }), [0, 2.82, 0]);
    fix(chunk(2.25, 0.08, 0.46, { seed: 9, axis: 0.5 }), [0, 2.97, 0], [0, 0, 0.012], false);
    fix(chunk(1.6, 0.09, 0.42, { seed: 11, axis: 0.5 }), [0, 0.03, 0]);
    // the dark behind the door is a flat of black velvet, as on any table-top set
    const dark = place(chunk(1.5, 2.66, 0.02, { r: 0.004, amp: 0 }), [0, 1.37, -0.12]);
    dark.applyMatrix4(root);
    b.put("hole", dark, { shadow: false });

    const wood: G[] = [place(chunk(1.42, 2.62, 0.07, { seed: 21, amp: 0.01 }), [0.71, 1.31, 0])];
    for (const [px, py, ph] of [
      [0.38, 0.55, 0.72],
      [1.04, 0.55, 0.72],
      [0.38, 1.85, 1.25],
      [1.04, 1.85, 1.25],
    ])
      wood.push(place(chunk(0.5, ph, 0.05, { seed: px * 9 + py, r: 0.03 }), [px, py, 0.035]));
    const wreath: G[] = [];
    const r = rng(12);
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * TAU;
      wreath.push(place(chunk(0.13, 0.03, 0.055, { seed: i, amp: 0.02 }), [0.71 + Math.cos(a) * (0.24 + 0.04 * r()), 1.92 + Math.sin(a) * (0.24 + 0.04 * r()), 0.1], [r() * 2, r() * 2, a + 1.2]));
    }
    this.slab = b.prop([
      [W, merge(wood)],
      ["leaf", merge(wreath)],
      ["crepe", merge([place(chunk(0.1, 0.5, 0.02, { seed: 3, amp: 0.05 }), [0.64, 1.5, 0.1], [0, 0, 0.12]), place(chunk(0.1, 0.56, 0.02, { seed: 6, amp: 0.05 }), [0.79, 1.47, 0.1], [0, 0, -0.1])])],
      ["brass", merge([place(chunk(0.1, 0.2, 0.02, {}), [1.27, 1.2, 0.05]), place(sphere(0.05), [1.27, 1.36, 0.09])])],
    ]);
    this.hinge.compose(v3(-0.71, 0.06, 0.02), new THREE.Quaternion(), v3(1, 1, 1));
    this.root = root;
    this.slab.matrixAutoUpdate = false;
    this.col = ctx.phys.box(this.pos.clone().add(v3(0, 1.35, 0)), v3(0.72, 1.35, 0.06), new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), yaw), ctx.mats.albedo("darkwood"));
    this.lamp = b.candle([at[0] + Math.cos(yaw) * 1.25, at[1], at[2] - Math.sin(yaw) * 1.25], 0.5, 2.8, 1900);
    this.lamp.level = 0.25;
    this.pose(0);
    b.entities.push(this);
  }
  private root: THREE.Matrix4;
  private hinge = new THREE.Matrix4();
  private rot = new THREE.Matrix4();

  private pose(a: number) {
    this.slab.matrix.copy(this.root).multiply(this.hinge).multiply(this.rot.makeRotationY(-a));
    this.slab.matrixWorldNeedsUpdate = true;
  }
  local(p: THREE.Vector3) {
    return p.clone().applyMatrix4(this.inv);
  }
  unlock() {
    if (this.open) return;
    this.open = true;
    this.ctx.sound.unlock();
    this.col.setEnabled(false);
    this.lamp.level = 1.3;
  }
  entered(p: THREE.Vector3) {
    if (!this.open || this.t < 0.55) return false;
    const l = this.local(p);
    return Math.abs(l.x) < 0.75 && l.z < 0.34 && l.z > -1.2 && l.y > -0.6 && l.y < 1.8;
  }
  frame(dt: number) {
    if (!this.open || this.t >= 1.6) return;
    this.t += dt;
    // swings on threes
    const q = Math.floor(this.t * 8) / 8;
    this.pose(smooth(0.35, 1.4, q) * 1.9);
  }
}

/* ------------------------------------------------------------------ */
/* Crumbling slab                                                       */
/* ------------------------------------------------------------------ */

export interface CrumbleSpec {
  at: P3;
  outline: [number, number][];
  h: number;
  key: MatKey;
  tint?: RGB;
  inner?: RGB;
  yaw?: number;
  shards?: number;
  delay?: number;
}

export class Crumble implements Entity {
  private whole: THREE.Group;
  private col: RAPIER.Collider;
  private shards: { m: THREE.Mesh; body: RAPIER.RigidBody; home: THREE.Vector3; p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private state: "whole" | "cracking" | "broken" | "mending" = "whole";
  private t = 0;
  private base: THREE.Vector3;
  private yaw: THREE.Quaternion;
  constructor(
    private ctx: Ctx,
    b: Builder,
    private s: CrumbleSpec,
  ) {
    this.base = v3(...s.at);
    this.yaw = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), s.yaw ?? 0);
    const g = prism(s.outline, s.h, { seed: s.at[0] * 3 + s.at[1], tint: s.tint, bevel: Math.min(0.06, s.h * 0.35) });
    this.whole = b.prop([[s.key, g]]);
    this.whole.position.copy(this.base);
    this.whole.quaternion.copy(this.yaw);
    const world = g.clone().applyQuaternion(this.yaw).translate(...s.at);
    this.col = b.solid(world, "hull", b.meanAlbedo(s.key, g));
    b.tread.set(this.col.handle, () => this.stress());
    const r = rng(Math.floor(Math.abs(s.at[0] * 71 + s.at[1] * 13 + s.at[2] * 37)) + 5);
    for (const sh of shatter(s.outline, s.h, s.shards ?? 11, r, s.tint, s.inner)) {
      const m = b.prop([[s.key, sh.geo]]).children[0] as THREE.Mesh;
      const home = sh.centre.clone().applyQuaternion(this.yaw).add(this.base);
      const body = ctx.phys.debris(home, this.yaw, sh.points);
      m.visible = false;
      this.shards.push({ m, body, home, p: home.clone(), q: this.yaw.clone() });
    }
    b.entities.push(this);
  }
  private stress() {
    if (this.state !== "whole") return;
    this.state = "cracking";
    this.t = 0;
    this.ctx.sound.crack();
    this.ctx.puffs.emit({ p: this.base, n: 6, spread: 0.8, out: 0.4, up: 0.2, size: -0.03, life: 0.9, color: this.s.inner ?? [0.6, 0.5, 0.4] });
  }
  fixed(dt: number) {
    if (this.state === "whole") return;
    this.t += dt;
    const delay = this.s.delay ?? 0.62;
    if (this.state === "cracking" && this.t > delay) {
      this.state = "broken";
      this.t = 0;
      this.col.setEnabled(false);
      this.whole.visible = false;
      this.ctx.sound.crack();
      this.ctx.puffs.emit({ p: this.base, n: 12, spread: 0.9, out: 0.8, up: -0.4, size: 0.3, life: 1.1, color: this.s.inner ?? [0.6, 0.5, 0.4] });
      const r = rng(Math.floor(this.ctx.time * 60));
      for (const s of this.shards) {
        s.m.visible = true;
        s.body.setEnabled(true);
        s.body.setTranslation(s.home, true);
        s.body.setRotation(this.yaw, true);
        s.body.setLinvel({ x: (s.home.x - this.base.x) * (0.7 + r()), y: -r() * 1.5, z: (s.home.z - this.base.z) * (0.7 + r()) }, true);
        s.body.setAngvel({ x: (r() - 0.5) * 6, y: (r() - 0.5) * 3, z: (r() - 0.5) * 6 }, true);
      }
    } else if (this.state === "broken" && this.t > 3.4) {
      this.state = "mending";
      this.t = 0;
      this.ctx.sound.mend();
      for (const s of this.shards) {
        const t = s.body.translation(),
          q = s.body.rotation();
        // anything that fell out of the world flies back from just below frame
        s.p.set(t.x, Math.max(t.y, this.base.y - 7), t.z);
        s.q.set(q.x, q.y, q.z, q.w);
        s.body.setEnabled(false);
      }
    } else if (this.state === "mending" && this.t > 1.05) {
      this.state = "whole";
      this.col.setEnabled(true);
      this.whole.visible = true;
      this.whole.position.copy(this.base);
      this.shards.forEach((s) => (s.m.visible = false));
    }
  }
  frame() {
    const tw = this.ctx.clocks.twos;
    if (this.state === "cracking" && tw.fresh) {
      const n = Math.sin(tw.n * 91.7) * 0.022;
      this.whole.position.set(this.base.x + n, this.base.y - 0.03 - Math.abs(n), this.base.z - n);
    }
    if (this.state === "broken" && tw.fresh)
      for (const s of this.shards) {
        const t = s.body.translation(),
          q = s.body.rotation();
        s.m.position.set(t.x, t.y, t.z);
        s.m.quaternion.set(q.x, q.y, q.z, q.w);
      }
    if (this.state === "mending" && this.ctx.clocks.threes.fresh) {
      // the same take, printed backwards, on threes
      const k = smooth(0, 1, this.t / 1.0) ** 1.6;
      for (const s of this.shards) {
        s.m.position.lerpVectors(s.p, s.home, k);
        s.m.quaternion.slerpQuaternions(s.q, this.yaw, k);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Hung on threads: a rigid body in four rope constraints                */
/* ------------------------------------------------------------------ */

export interface HungSpec {
  at: P3;
  yaw?: number;
  parts: [MatKey, G][];
  /** half extents of the walkable top slab, whose surface is at local y = 0 */
  half: [number, number, number];
  extra?: { c: P3; h: P3 }[];
  rope: number;
  spread?: number;
  weight?: number;
}

export class Hung implements Entity {
  private c: Carrier;
  private m: THREE.Group;
  constructor(
    ctx: Ctx,
    b: Builder,
    s: HungSpec,
  ) {
    const p = v3(...s.at),
      q = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), s.yaw ?? 0),
      R = RAPIER;
    const [hx, hy, hz] = s.half;
    const shapes = [R.ColliderDesc.roundCuboid(hx - 0.03, Math.max(0.02, hy - 0.03), hz - 0.03, 0.03).setTranslation(0, -hy, 0)];
    for (const e of s.extra ?? []) shapes.push(R.ColliderDesc.cuboid(...e.h).setTranslation(...e.c));
    this.c = ctx.phys.platform("dynamic", p, q, shapes, { linDamp: 0.5, angDamp: 2.4, density: s.weight ?? 5 });
    this.m = b.prop(s.parts);
    const sp = s.spread ?? 0.82;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const la = v3(sx * hx * 0.94, 0, sz * hz * 0.94);
      const top = v3(sx * hx * sp, s.rope, sz * hz * sp).applyQuaternion(q).add(p);
      const anchor = ctx.phys.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(top.x, top.y, top.z));
      const len = top.distanceTo(la.clone().applyQuaternion(q).add(p));
      ctx.phys.world.createImpulseJoint(R.JointData.rope(len, { x: 0, y: 0, z: 0 }, la), anchor, this.c.body, true);
      const end = v3();
      b.strings.add(
        () => top,
        () => end.copy(la).applyQuaternion(this.m.quaternion).add(this.m.position),
      );
    }
    for (let i = 0; i < this.c.body.numColliders(); i++) {
      const col = this.c.body.collider(i);
      // the puppet's weight, applied where its boots are
      b.tread.set(col.handle, (pt) => this.c.body.applyImpulseAtPoint({ x: 0, y: -0.55, z: 0 }, pt, true));
    }
    b.entities.push(this);
  }
  frame() {
    this.m.position.copy(this.c.p1);
    this.m.quaternion.copy(this.c.q1);
  }
}

/** Plank bridge: rigid bodies chained by pairs of ball joints. */
export class Bridge implements Entity {
  private planks: { c: Carrier; m: THREE.Group }[] = [];
  constructor(ctx: Ctx, b: Builder, a: P3, z: P3, width = 1.5, slack = 1.035) {
    const A = v3(...a),
      B = v3(...z),
      R = RAPIER,
      W = ctx.phys.world;
    const span = A.distanceTo(B),
      n = Math.max(4, Math.round(span / 0.56)),
      L = (span * slack) / n;
    const yaw = Math.atan2(B.x - A.x, B.z - A.z),
      q = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), yaw);
    const side = v3(1, 0, 0).applyQuaternion(q);
    const ends = [A, B].map((p) => W.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(p.x, p.y, p.z).setRotation(q)));
    let prev = ends[0],
      off = 0;
    const r = rng(9),
      hw = width / 2 - 0.08;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n,
        p = A.clone().lerp(B, t);
      p.y -= Math.sin(t * Math.PI) * span * 0.09;
      const c = ctx.phys.platform("dynamic", p, q, [R.ColliderDesc.cuboid(width / 2, 0.045, L * 0.47)], { linDamp: 1.4, angDamp: 3.2, density: 9 });
      for (const s of [-hw, hw]) W.createImpulseJoint(R.JointData.spherical({ x: s, y: 0, z: off }, { x: s, y: 0, z: -L / 2 }), prev, c.body, true);
      const g = chunk(width + (r() - 0.5) * 0.16, 0.085, L * 0.9, { seed: i * 3.1, axis: 0.5, amp: 0.02, tint: [0.7 + r() * 0.4, 0.7 + r() * 0.35, 0.68 + r() * 0.3] });
      this.planks.push({ c, m: b.prop([["wood", g]]) });
      b.tread.set(c.body.collider(0).handle, (pt) => c.body.applyImpulseAtPoint({ x: 0, y: -0.36, z: 0 }, pt, true));
      prev = c.body;
      off = L / 2;
    }
    for (const s of [-hw, hw]) W.createImpulseJoint(R.JointData.spherical({ x: s, y: 0, z: off }, { x: s, y: 0, z: 0 }), prev, ends[1], true);
    // hand lines
    for (const s of [-1, 1]) {
      const post = [A, B].map((p) => p.clone().addScaledVector(side, s * (width / 2 + 0.05)).add(v3(0, 1.05, 0)));
      const pts: (() => THREE.Vector3)[] = [() => post[0]];
      const k = 5;
      for (let i = 1; i < k; i++) {
        const pl = this.planks[Math.floor((i / k) * n)],
          o = v3();
        const f = () => o.set(s * (width / 2 + 0.05), 0.82, 0).applyQuaternion(pl.m.quaternion).add(pl.m.position);
        pts.push(f);
        const u = v3();
        b.strings.add(f, () => u.set(s * width * 0.47, 0, 0).applyQuaternion(pl.m.quaternion).add(pl.m.position));
      }
      pts.push(() => post[1]);
      for (let i = 0; i < pts.length - 1; i++) b.strings.add(pts[i], pts[i + 1]);
      for (const p of post) b.put("wood", stack([[0.07, -1.15], [0.065, 0], [0.05, 0.1]], 7, { amp: 0.2, seed: p.x }), { at: p });
    }
    b.entities.push(this);
  }
  frame() {
    for (const { c, m } of this.planks) {
      m.position.copy(c.p1);
      m.quaternion.copy(c.q1);
    }
  }
}

/** Kinematic platform on an authored path. Seen from afar it is shot on twos. */
export class Mover implements Entity {
  private c: Carrier;
  private m: THREE.Group;
  private t: number;
  constructor(
    private ctx: Ctx,
    b: Builder,
    parts: [MatKey, G][],
    shapes: RAPIER.ColliderDesc[],
    private path: (t: number, p: THREE.Vector3, q: THREE.Quaternion) => void,
    phase = 0,
  ) {
    this.t = phase;
    const p = v3(),
      q = new THREE.Quaternion();
    path(phase, p, q);
    this.c = ctx.phys.platform("kinematic", p, q, shapes);
    this.m = b.prop(parts);
    b.entities.push(this);
  }
  private p = v3();
  private q = new THREE.Quaternion();
  fixed(dt: number) {
    this.t += dt;
    this.path(this.t, this.p, this.q);
    this.c.body.setNextKinematicTranslation(this.p);
    this.c.body.setNextKinematicRotation(this.q);
  }
  frame() {
    const near = this.ctx.player.pos.distanceToSquared(this.c.p1) < 9;
    if (!near && !this.ctx.clocks.twos.fresh) return;
    this.m.position.copy(this.c.p1);
    this.m.quaternion.copy(this.c.q1);
  }
}

/** Bee smoker: a tin, a bellows, and a column that lifts and calms. */
export function smoker(b: Builder, at: P3, h: number, v = 7.2, r = 1.15) {
  const [x, y, z] = at;
  b.put("iron", stack([[0.36, 0], [0.37, 0.1], [0.34, 0.14], [0.34, 0.5], [0.3, 0.6], [0.2, 0.74], [0.13, 0.8]], 16, { amp: 0.03 }), { at, solid: "hull" });
  b.put("ember", stack([[0.12, 0.79], [0.11, 0.8]], 12), { at, shadow: false });
  b.put("boot", chunk(0.26, 0.5, 0.42, { seed: 4, taper: 0.7 }), { at: [x - 0.5, y + 0.3, z], rot: [0, 0, 0.14] });
  b.put("wood", chunk(0.05, 0.62, 0.46, { seed: 5 }), { at: [x - 0.66, y + 0.32, z], rot: [0, 0, 0.2] });
  b.lamp([x, y + 0.95, z], 1700, 1.6, 4);
  b.updrafts.push({ p: v3(x, y, z), r, h, v });
  b.smoke(at, r * 1.05, h + 1.6, 0.85);
}

export const disc = (n: number, r: number) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * r, Math.sin((i / n) * TAU) * r] as [number, number]);
export { clamp };
