import { Bone, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3, type Material } from 'three';
import { TAU, clamp01, damp, kelvinWB, makeRng, noise3, smooth, type Rng } from '../core/math';
import { LY, lathe, mergeGeo, rbox, smoothNormals, toBuffer, transformGeo, tube, type Geo, type Surf } from '../geo/kit';
import { fractureBox, type Shard } from '../geo/voronoi';
import { DynCollider } from '../physics/world';
import { Body, ClothSim, type Solver } from '../physics/xpbd';
import type { Ctx, Entity, LightDef } from '../types';
import type { StageKit } from '../stages/kit';
import { headGeo, siblingGeo } from './figure';
import { HandRig, POSES } from './hand';

const V = new Vector3(), W = new Vector3(), Q = new Quaternion(), UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0);
export const CHALK: [number, number, number] = [0.78, 0.74, 0.68];
export const SLIPC: [number, number, number] = [0.27, 0.3, 0.33];

/* ------------------------------------------------------------------ shards */

/** Many rigid shards in one draw call: each shard is skinned to its own bone, each bone follows a rigid body. */
export class ShardSet {
  readonly mesh: SkinnedMesh;
  readonly bones: Bone[] = [];
  readonly bodies: Body[] = [];
  readonly home: { p: Vector3; q: Quaternion }[] = [];
  live = false;

  constructor(readonly shards: Shard[], surf: Surf, mat: Material, m: Matrix4, density = 1.6) {
    const list = shards.map((s) => s.geo), g = mergeGeo(list), n = g.pos.length / 3;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    let at = 0;
    list.forEach((s, i) => { const c = s.pos.length / 3; for (let k = 0; k < c; k++) { si[(at + k) * 4] = i; sw[(at + k) * 4] = 1; } at += c; });
    const geo = toBuffer(g, surf, 5);
    geo.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
    const q = new Quaternion().setFromRotationMatrix(m);
    for (const s of shards) {
      const b = new Bone();
      const p = s.c.clone().applyMatrix4(m);
      b.position.copy(p); b.quaternion.copy(q);
      this.bones.push(b); this.home.push({ p, q: q.clone() });
      const body = new Body(Math.max(0.05, 8 * s.half.x * s.half.y * s.half.z * density), Math.max(0.05, s.half.x), Math.max(0.05, s.half.y), Math.max(0.05, s.half.z));
      body.p.copy(p); body.q.copy(q); body.pts = s.hull.length > 8 ? s.hull.filter((_, i) => i % Math.ceil(s.hull.length / 8) === 0) : s.hull;
      this.bodies.push(body);
    }
    this.mesh = new SkinnedMesh(geo, mat);
    this.bones.forEach((b) => this.mesh.add(b));
    this.mesh.bind(new Skeleton(this.bones, this.bones.map(() => new Matrix4())), new Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  release(solver: Solver, kick: (b: Body, i: number) => void) {
    if (this.live) return;
    this.live = true;
    this.bodies.forEach((b, i) => {
      b.p.copy(this.home[i].p); b.q.copy(this.home[i].q);
      b.v.set(0, 0, 0); b.w.set(0, 0, 0); b.asleep = false; b.still = 0;
      kick(b, i);
      solver.bodies.push(b);
    });
  }
  retire(solver: Solver) {
    if (!this.live) return;
    this.live = false;
    solver.bodies = solver.bodies.filter((b) => !this.bodies.includes(b));
  }
  expose() {
    this.bodies.forEach((b, i) => { this.bones[i].position.copy(b.p); this.bones[i].quaternion.copy(b.q); });
  }
  /** play the break backwards: she puts it back between frames */
  rewind(t: number) {
    this.bodies.forEach((b, i) => {
      const k = smooth(0, 1, clamp01(t * 1.35 - (i / this.bodies.length) * 0.35));
      this.bones[i].position.lerpVectors(b.p, this.home[i].p, k);
      this.bones[i].quaternion.slerpQuaternions(b.q, this.home[i].q, k);
    });
  }
}

/* ------------------------------------------------------------------ basins and cones */

export class Basin implements Entity {
  lit = false;
  private readonly light: LightDef;
  private readonly water: Mesh;
  private chimeAt = -9;
  constructor(k: StageKit, readonly p: Vector3, readonly yaw: number) {
    k.b.add(lathe([[0, 0], [1.0, 0], [1.62, 0.03], [1.66, 0.09], [1.36, 0.25], [1.26, 0.29], [1.14, 0.25], [0.9, 0.12], [0.45, 0.07], [0, 0.06]], { seg: 36, amp: 0.012, rings: 0.004 }), new Matrix4().setPosition(p), { l: LY.GLAZE, sss: 0.5, v: 0.08 });
    const g = new BufferGeometry(), pos: number[] = [0, 0, 0], idx: number[] = [];
    for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; pos.push(Math.cos(a) * 1.17, 0, Math.sin(a) * 1.17); idx.push(0, 1 + ((i + 1) % 28), 1 + i); }
    g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    this.water = new Mesh(g, k.mats.water);
    this.water.position.copy(p).add(V.set(0, 0.215, 0));
    k.root.add(this.water);
    this.light = k.light(p.clone().add(V.set(0, 0.95, 0)), 6200, 1.5, 7, { gi: true });
  }
  frame(dt: number, _a: number, c: Ctx) {
    const b = c.player.body.pos;
    const near = c.player.alive && Math.hypot(b.x - this.p.x, b.z - this.p.z) < 1.75 && Math.abs(b.y - this.p.y) < 1.3;
    if (near) {
      if (c.player.moisture < 0.995) {
        c.player.wet(dt * 0.75);
        if (c.time - this.chimeAt > 1.4) { this.chimeAt = c.time; c.audio.play('drink', this.p, 0.7); }
      }
      if (!this.lit) { this.lit = true; c.emit({ t: 'basin', p: this.p, yaw: this.yaw, first: true }); }
      else c.emit({ t: 'basin', p: this.p, yaw: this.yaw, first: false });
    }
    this.light.k = damp(this.light.k, this.lit ? 1.5 : 0.75, 3, dt);
  }
}

/** A pyrometric witness cone. Potters stand them in the kiln to see what happened inside. Touch it and it slumps. */
export class WitnessCone implements Entity {
  got = false;
  readonly p: Vector3;
  private readonly mesh: Mesh;
  private readonly rest: Float32Array;
  private readonly mat: MeshStandardMaterial;
  private readonly light: LightDef;
  private slumpT = 0;
  /** stands on something that moves */
  follow: DynCollider | null = null;
  readonly offset = new Vector3();
  constructor(k: StageKit, readonly index: number, p: Vector3, readonly text: string, readonly lean = 0) {
    this.p = p.clone();
    if (index >= 0) k.b.add(rbox(1.1, 0.24, 0.8, { r: 0.08, seg: 0.3, amp: 0.04, dents: 4, dentR: 0.2, seed: 40 + index }), new Matrix4().makeRotationY(lean).setPosition(V.copy(p).add(W.set(0, 0.1, 0))), { l: LY.WET, c: [0.8, 0.75, 0.7] });
    const g = lathe([[0, 0], [0.27, 0], [0.25, 0.2], [0.21, 0.45], [0.17, 0.7], [0.125, 0.95], [0.075, 1.2], [0.03, 1.36], [0, 1.39]], { seg: 15, amp: 0.012, seed: index + 3 });
    // three-sided, like the real thing
    for (let i = 0; i < g.pos.length; i += 3) { const a = Math.atan2(g.pos[i + 2], g.pos[i]), s = 0.7 + 0.42 / (1 + 1.4 * Math.abs(Math.sin(a * 1.5))); g.pos[i] *= s; g.pos[i + 2] *= s; }
    smoothNormals(g);
    this.rest = g.pos.slice();
    const geo = toBuffer(g, { l: LY.DRY, c: [0.95, 0.72, 0.5], sss: 0.9, v: 0.05 });
    (geo.getAttribute('position') as BufferAttribute).setUsage(DynamicDrawUsage);
    this.mat = k.mats.lit([1, 0.42, 0.12], 0.5);
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.position.copy(p).add(V.set(0, 0.2, 0)); this.mesh.rotation.y = lean; this.mesh.castShadow = true;
    k.root.add(this.mesh);
    this.light = k.light(p.clone().add(V.set(0, 1.5, 0.2)), 2150, 5.5, 11, { gi: true, flicker: 0.05 });
    this.shape(0.13);
  }
  private shape(b: number) {
    const a = this.mesh.geometry.getAttribute('position') as BufferAttribute, r = this.rest, H = 1.39;
    for (let i = 0; i < a.count; i++) {
      const x = r[i * 3], y = r[i * 3 + 1], z = r[i * 3 + 2], t = y / H;
      const th = b * t * t * 2.2 + 0.1 * t, s = Math.sin(th), c = Math.cos(th);
      // accumulate the arc of the spine
      const q = (b * t * 2.2) / 3 * t, cx = y * Math.sin(q + 0.05), cy = y * Math.cos(q * 1.15);
      a.setXYZ(i, cx + x * c, Math.max(0.02 + x * 0.1, cy - x * s), z);
    }
    a.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
  frame(dt: number, a: number, c: Ctx) {
    if (this.follow) {
      this.follow.sample(a, V, Q);
      this.p.copy(this.offset).applyQuaternion(Q).add(V);
      this.mesh.position.copy(this.p);
      this.light.pos.copy(this.p).y += 1.3;
    }
    if (!this.got && c.player.alive && c.player.chest.distanceTo(V.copy(this.p).add(W.set(0, 0.7, 0))) < 1.45) {
      this.got = true; this.slumpT = 0;
      c.audio.play('cone' + (this.index % 3), this.p, 1);
      c.fx.ember(V.copy(this.p).add(W.set(0, 1.2, 0)), 26, 1.6);
      c.emit({ t: 'cone', index: this.index, text: this.text, at: this.p });
    }
    this.mat.emissiveIntensity = damp(this.mat.emissiveIntensity, this.got ? 0.05 : 0.5, this.got ? 0.8 : 4, dt);
    this.light.k = this.got ? damp(this.light.k, 0.12, 1.1, dt) : 1;
  }
  tick() {
    if (this.got && this.slumpT < 1) { this.slumpT = Math.min(1, this.slumpT + 1 / 14); this.shape(0.13 + 1.35 * smooth(0, 1, this.slumpT)); }
  }
}

/* ------------------------------------------------------------------ platforms */

/** Bone-dry slab. The cracks are real: it is already in pieces. */
export class Crumble implements Entity {
  private readonly set: ShardSet;
  private readonly col: DynCollider;
  private state: 'idle' | 'shake' | 'down' | 'back' = 'idle';
  private t = 0;
  private readonly rng: Rng;
  private readonly top: Vector3;
  constructor(k: StageKit, x: number, y: number, z: number, readonly w: number, readonly d: number, o: { h?: number; ry?: number; surf?: Surf; n?: number; hold?: number } = {}) {
    const h = o.h ?? 0.5;
    this.hold = o.hold ?? 0.62;
    this.rng = makeRng(Math.floor(x * 31 + z * 17 + 999));
    const m = new Matrix4().makeRotationY(o.ry ?? 0).setPosition(x, y - h / 2, z);
    this.top = new Vector3(x, y, z);
    this.set = new ShardSet(fractureBox(w, h, d, o.n ?? 15, this.rng), o.surf ?? { l: LY.DRY, sss: 0.1 }, k.mats.scan, m);
    k.root.add(this.set.mesh);
    const g = rbox(w, h, d, { r: 0.05, seg: 1.2, amp: 0 });
    this.col = new DynCollider(g.pos, g.idx, (o.surf?.l ?? LY.DRY));
    this.col.tag = 'crumble';
    this.col.place(V.setFromMatrixPosition(m), Q.setFromRotationMatrix(m), true);
    k.dyn.push(this.col);
  }
  private readonly hold: number;
  private drop(c: Ctx, power: number) {
    this.state = 'down'; this.t = 0; this.col.on = false;
    this.set.release(c.solver, (b) => { b.v.set((this.rng() - 0.5) * power, -this.rng() * power * 0.6, (this.rng() - 0.5) * power); b.w.set((this.rng() - 0.5) * 5, (this.rng() - 0.5) * 3, (this.rng() - 0.5) * 5); });
    c.audio.play('crumble', this.top, 1); c.fx.dust(this.top, 34, 2.2, CHALK); c.noise(this.top, 0.3);
  }
  press(at: Vector3, r: number, c: Ctx) { if ((this.state === 'idle' || this.state === 'shake') && at.distanceTo(this.top) < r + Math.max(this.w, this.d) * 0.5) this.drop(c, 5); }
  fixed(dt: number, c: Ctx) {
    this.t += dt;
    if (this.state === 'idle') { if (this.col.stood) { this.state = 'shake'; this.t = 0; c.audio.play('crack', this.top, 0.8); } }
    else if (this.state === 'shake') { if (this.t > this.hold) this.drop(c, 1.6); }
    else if (this.state === 'down') { if (this.t > 4.2) { this.state = 'back'; this.t = 0; this.set.retire(c.solver); c.audio.play('rewind', this.top, 0.5); } }
    else if (this.t > 0.95) { this.state = 'idle'; this.t = 0; this.col.on = true; this.set.bones.forEach((b, i) => { b.position.copy(this.set.home[i].p); b.quaternion.copy(this.set.home[i].q); }); }
    this.col.stood = false;
  }
  tick(c: Ctx) {
    if (this.state === 'shake') {
      this.set.bones.forEach((b, i) => { const h = this.set.home[i]; b.position.set(h.p.x + (this.rng() - 0.5) * 0.05, h.p.y - this.rng() * 0.05, h.p.z + (this.rng() - 0.5) * 0.05); });
      c.fx.dust(V.copy(this.top).add(W.set((this.rng() - 0.5) * this.w, -0.5, (this.rng() - 0.5) * this.d)), 3, 0.4, CHALK, -0.4);
    } else if (this.state === 'down') this.set.expose();
    else if (this.state === 'back') this.set.rewind(this.t / 0.9);
  }
}

/** A ware-board hung on four ropes: a constrained rigid body that answers to weight and landings. */
export class RopeBoard implements Entity {
  readonly body: Body;
  readonly col: DynCollider;
  private readonly mesh: Mesh;
  private readonly ropes: Mesh[] = [];
  private readonly ties: { local: Vector3; anchor: Vector3 }[] = [];
  private wasOn = false;
  constructor(k: StageKit, x: number, y: number, z: number, w: number, d: number, o: { len?: number; ry?: number; mass?: number; h?: number; surf?: Surf; stretch?: number } = {}) {
    const h = o.h ?? 0.34, len = o.len ?? 11;
    this.body = new Body(o.mass ?? 3.2, w / 2, h / 2, d / 2);
    this.body.p.set(x, y - h / 2, z); this.body.q.setFromAxisAngle(UP, o.ry ?? 0);
    this.body.drag = 0.55; this.body.spinDrag = 1.6;
    k.solver.bodies.push(this.body);
    const g = rbox(w, h, d, { r: 0.07, seg: 0.5, amp: 0.02, seed: Math.floor(x * 7 + z * 3 + 90) });
    this.col = new DynCollider(g.pos, g.idx, o.surf?.l ?? LY.WOOD);
    this.col.body = this.body; this.col.tag = 'board';
    this.col.place(this.body.p, this.body.q, true);
    k.dyn.push(this.col);
    this.mesh = new Mesh(toBuffer(g, o.surf ?? { l: LY.WOOD }, x), k.mats.scan);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    k.root.add(this.mesh);
    const rope = tube([new Vector3(0, 0, 0), new Vector3(0, -len / 2, 0), new Vector3(0, -len, 0)], 0.055, { rad: 7, strands: 3, twist: 14, amp: 0, seg: Math.ceil(len * 3) });
    const rg = toBuffer(rope, { l: LY.CLOTH, c: [0.72, 0.62, 0.5], uv: 1.6 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const local = new Vector3(sx * w * 0.44, h / 2, sz * d * 0.44);
      const at = local.clone().applyQuaternion(this.body.q).add(this.body.p);
      const anchor = at.clone().add(V.set(sx * 0.18, len, sz * 0.18));
      k.solver.ties.push({ body: this.body, local, anchor, len: anchor.distanceTo(at), compliance: o.stretch ?? 0.0035 });
      this.ties.push({ local, anchor });
      const r = new Mesh(rg, k.mats.scan); r.castShadow = true; k.root.add(r); this.ropes.push(r);
    }
  }
  press(at: Vector3, r: number, _c: Ctx) { const d = at.distanceTo(this.body.p); if (d < r + 4) this.body.impulse(V.set(0, -14 * (1 - d / (r + 4)), 0), at); }
  fixed(_dt: number, c: Ctx) {
    this.col.place(this.body.p, this.body.q);
    if (this.col.stood) {
      const p = c.player.body.pos;
      if (!this.wasOn) { this.body.impulse(V.set(c.player.body.vel.x * 0.35, -4.2, c.player.body.vel.z * 0.35), p); c.audio.play('creak', p, 0.5); }
      this.body.forceAt(V.set(0, -26, 0), p);
    }
    this.wasOn = this.col.stood; this.col.stood = false;
  }
  frame(_dt: number, a: number) {
    this.col.sample(a, this.mesh.position, this.mesh.quaternion);
    this.ropes.forEach((r, i) => {
      const t = this.ties[i];
      V.copy(t.local).applyQuaternion(this.mesh.quaternion).add(this.mesh.position).sub(t.anchor).normalize();
      r.position.copy(t.anchor); r.quaternion.setFromUnitVectors(DOWN, V);
    });
  }
}

/** Rigid platform on a scripted path. */
export class Mover implements Entity {
  readonly col: DynCollider;
  readonly mesh: Mesh;
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  t = 0;
  constructor(k: StageKit, geo: Geo, surf: Surf, private readonly path: (t: number, p: Vector3, q: Quaternion) => void) {
    this.col = new DynCollider(geo.pos, geo.idx, surf.l);
    path(0, this.p, this.q); this.col.place(this.p, this.q, true);
    k.dyn.push(this.col);
    this.mesh = new Mesh(toBuffer(geo, surf, geo.pos.length % 17), k.mats.scan);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    k.root.add(this.mesh);
  }
  fixed(dt: number) { this.t += dt; this.path(this.t, this.p, this.q); this.col.place(this.p, this.q); this.col.stood = false; }
  frame(_dt: number, a: number) { this.col.sample(a, this.mesh.position, this.mesh.quaternion); }
}

/* ------------------------------------------------------------------ cloth, lamp, exit */

export class ClothPanel implements Entity {
  private readonly sim: ClothSim;
  private readonly geo: BufferGeometry;
  private readonly near: Vector3;
  private readonly wind = new Vector3();
  constructor(k: StageKit, a: Vector3, b: Vector3, drop: number, o: { nx?: number; ny?: number; c?: [number, number, number]; wind?: number } = {}) {
    const nx = o.nx ?? 13, ny = o.ny ?? 14;
    this.windK = o.wind ?? 1;
    this.near = a.clone().add(b).multiplyScalar(0.5); this.near.y -= drop / 2;
    this.sim = new ClothSim(nx, ny, (u, v, out) => { out.lerpVectors(a, b, u); out.y -= v * drop; out.x += Math.sin(u * 19) * 0.07 * (0.3 + v); out.z += Math.cos(u * 17) * 0.07 * (0.3 + v); }, (i, j) => j === 0 && (i % 2 === 0 || i === nx - 1));
    const n = nx * ny, uv = new Float32Array(n * 2), idx: number[] = [], W0 = a.distanceTo(b);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      uv[(j * nx + i) * 2] = (i / (nx - 1)) * W0; uv[(j * nx + i) * 2 + 1] = -(j / (ny - 1)) * drop;
      if (i + 1 < nx && j + 1 < ny) { const q = j * nx + i; idx.push(q, q + nx, q + 1, q + 1, q + nx, q + nx + 1); }
    }
    this.geo = toBuffer({ pos: this.sim.x, nor: new Float32Array(n * 3), uv, idx: Uint32Array.from(idx) }, { l: LY.CLOTH, c: o.c ?? [1.15, 1.1, 1.0], sss: 1, v: 0.2 }, a.x);
    (this.geo.getAttribute('position') as BufferAttribute).setUsage(DynamicDrawUsage);
    this.geo.computeVertexNormals();
    const m = new Mesh(this.geo, k.mats.cloth);
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    k.root.add(m);
  }
  private readonly windK: number;
  private readonly cap = { a: new Vector3(), b: new Vector3(), r: 0.46, v: new Vector3() };
  private acc = 0;
  fixed(dt: number, c: Ctx) {
    this.acc += dt;
    if (this.acc < 1 / 60) return;
    this.acc = 0;
    if (this.near.distanceToSquared(c.camPos) > 1600) return;
    const p = c.player.body.pos;
    this.cap.a.set(p.x, p.y + 0.35, p.z); this.cap.b.set(p.x, p.y + 1.05, p.z); this.cap.v.copy(c.player.body.vel);
    const t = c.time;
    this.wind.set(noise3(t * 0.35, this.near.x, 0) * 7, 0, noise3(t * 0.3, 7, this.near.z) * 7).multiplyScalar(this.windK);
    this.sim.step(1 / 60, 16, this.wind, 0.5, p.distanceToSquared(this.near) < 90 ? [this.cap] : []);
  }
  tick() { this.geo.getAttribute('position').needsUpdate = true; this.geo.computeVertexNormals(); }
}

/** The arch out. Bricked up with a clay plug until all three witnesses have spoken. */
export class Exit implements Entity {
  open = false;
  private readonly set: ShardSet;
  private readonly col: DynCollider;
  private readonly light: LightDef;
  private done = false;
  private readonly n: Vector3;
  constructor(k: StageKit, readonly p: Vector3, ry: number, K: number) {
    // p is the floor centre of the doorway; the way out faces +Z rotated by ry
    const m = new Matrix4().makeRotationY(ry).setPosition(p.x, p.y + 1.65, p.z);
    this.n = new Vector3(Math.sin(ry), 0, Math.cos(ry));
    const rng = makeRng(71);
    this.set = new ShardSet(fractureBox(2.9, 3.3, 0.55, 17, rng, 0.016), { l: LY.WET, c: [1.5, 1.4, 1.25], sss: 0.2 }, k.mats.scan, m);
    k.root.add(this.set.mesh);
    const g = rbox(2.9, 3.3, 0.55, { r: 0.05, seg: 1.5, amp: 0 });
    this.col = new DynCollider(g.pos, g.idx, LY.WET);
    this.col.place(V.setFromMatrixPosition(m), Q.setFromRotationMatrix(m), true);
    k.dyn.push(this.col);
    // surround
    const M = (x: number, y: number, z: number, rz = 0) => new Matrix4().makeRotationY(ry).setPosition(p).multiply(new Matrix4().makeRotationZ(rz).setPosition(x, y, z));
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.b.add(rbox(0.72, 0.56, 1.3, { r: 0.07, seg: 0.4, amp: 0.05, seed: i * 2 + s + 9 }), M(s * 1.78, 0.29 + i * 0.57, 0), { l: LY.BRICK, c: [1.2, 1.1, 1] });
    for (let i = 0; i <= 8; i++) { const a = Math.PI * (i / 8), R = 1.8; k.b.add(rbox(0.56, 0.72, 1.3, { r: 0.07, seg: 0.4, amp: 0.05, seed: i + 31 }), M(Math.cos(a) * R, 3.42 + Math.sin(a) * R * 0.42, 0, a - Math.PI / 2), { l: LY.BRICK, c: [1.2, 1.1, 1] }); }
    this.light = k.light(p.clone().addScaledVector(this.n, -1.6).add(W.set(0, 1.7, 0)), K, 16, 13, { gi: false, flicker: 0.08 });
    this.light.k = 0;
  }
  unseal(c: Ctx) {
    if (this.open) return;
    this.open = true; this.col.on = false;
    this.set.release(c.solver, (b) => { b.v.copy(this.n).multiplyScalar(4 + Math.random() * 3).add(W.set((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2)); b.w.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9); });
    c.audio.play('unseal', this.p, 1); c.fx.dust(V.copy(this.p).add(W.set(0, 1.6, 0)), 60, 3.2, CHALK); c.shake(0.5, this.p); c.emit({ t: 'unseal' });
  }
  frame(dt: number, _a: number, c: Ctx) {
    this.light.k = damp(this.light.k, this.open ? 1 : 0, 2, dt);
    if (this.open && !this.done && c.player.alive) {
      V.subVectors(c.player.body.pos, this.p);
      if (Math.abs(V.y) < 2.4 && V.length() < 2.6 && V.dot(this.n) < 0.75) { this.done = true; c.emit({ t: 'exit' }); }
    }
  }
  tick() { if (this.open) this.set.expose(); }
}

/** Bulb on a flex: one ball joint, one body. The stage key light can hang from it. */
export class SwingLamp implements Entity {
  readonly body: Body;
  readonly dir = new Vector3(0, -1, 0);
  private readonly g = new Group();
  private readonly anchor: Vector3;
  constructor(k: StageKit, readonly at: Vector3, readonly len: number, kick: number, readonly isKey: boolean, readonly light: LightDef | null = null) {
    this.anchor = at.clone().add(V.set(0, len, 0));
    this.body = new Body(2, 0.8, 0.6, 0.8);
    this.body.p.copy(at); this.body.v.set(kick, 0, kick * 0.6); this.body.drag = 0.035; this.body.spinDrag = 0.4;
    k.solver.bodies.push(this.body);
    k.solver.ties.push({ body: this.body, local: new Vector3(0, 0.7, 0), anchor: this.anchor, len: len - 0.7, compliance: 0 });
    const shade = lathe([[0.18, 0.75], [0.3, 0.7], [0.5, 0.45], [1.25, -0.25], [1.32, -0.35], [1.24, -0.34], [0.44, 0.38], [0.16, 0.6]], { seg: 24, amp: 0.02 });
    const m = new Mesh(toBuffer(shade, { l: LY.IRON }), k.mats.scan); m.castShadow = !isKey; this.g.add(m);
    const bulb = new Mesh(toBuffer(lathe([[0, -0.34], [0.2, -0.28], [0.27, -0.06], [0.2, 0.16], [0.1, 0.36], [0, 0.4]], { seg: 14, amp: 0 }), { l: LY.DRY }), k.mats.lit(kelvinWB(2700, 3600), 14));
    this.g.add(bulb);
    const flex = new Mesh(toBuffer(tube([new Vector3(0, 0.7, 0), new Vector3(0, len / 2, 0), new Vector3(0, len, 0)], 0.05, { rad: 6, amp: 0 }), { l: LY.IRON }), k.mats.scan); this.g.add(flex);
    k.root.add(this.g);
  }
  press(at: Vector3, _r: number, _c: Ctx) { V.subVectors(this.body.p, at).setY(0).normalize(); this.body.impulse(V.multiplyScalar(1.6), this.body.p); }
  tick() {
    // a lamp in a stop-motion set is only ever *moved*, never moving: shadows step with the shutter
    V.subVectors(this.anchor, this.body.p).normalize();
    this.dir.copy(V).negate();
    this.g.position.copy(this.body.p); this.g.quaternion.setFromUnitVectors(UP, V);
    if (this.light) this.light.pos.copy(this.body.p).addScaledVector(this.dir, 0.4);
  }
}

/** Shimmering column of kiln draught. Ride it. */
export class Draught implements Entity {
  private a = 0;
  constructor(k: StageKit, readonly x: number, readonly z: number, readonly r: number, readonly y0: number, readonly y1: number, v: number) {
    k.updrafts.push({ x, z, r, y0, y1, v, on: true });
    for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; k.b.add(rbox(0.7, 0.5, 0.5, { r: 0.08, seg: 0.4, amp: 0.05, seed: i }), new Matrix4().makeRotationY(-a).setPosition(x + Math.cos(a) * r * 0.95, y0 + 0.1, z + Math.sin(a) * r * 0.95), { l: LY.BRICK }); }
  }
  tick(c: Ctx) {
    this.a += 2.4;
    if (c.camPos.distanceToSquared(V.set(this.x, (this.y0 + this.y1) / 2, this.z)) > 1600) return;
    for (let i = 0; i < 2; i++) { const a = this.a + i * 3.1, r = this.r * 0.75 * Math.sqrt(noise3(this.a, i, 2) * 0.5 + 0.5); c.fx.ember(V.set(this.x + Math.cos(a) * r, this.y0 + 0.2, this.z + Math.sin(a) * r), 2, 6.5); }
  }
}

/** The kiln is lit. Its floor of fire climbs after you. */
export class RisingFire implements Entity {
  y: number;
  private on = false;
  private readonly mesh: Mesh;
  readonly light: LightDef;
  constructor(k: StageKit, readonly floor: number, readonly trigger: number, readonly ceil: number, radius: number) {
    this.y = floor;
    const g = new BufferGeometry(), pos: number[] = [], idx: number[] = [], R = 14, S = 48;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) { const a = (j / S) * TAU, r = (i / R) * radius; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j; idx.push(a, a + 1, a + S + 1, a + 1, a + S + 2, a + S + 1); }
    g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    this.mesh = new Mesh(g, k.mats.fire); this.mesh.frustumCulled = false; k.root.add(this.mesh);
    this.light = k.light(new Vector3(0, floor + 2.5, 0), 1500, 140, 34, { gi: false, flicker: 0.16 });
  }
  get lit() { return this.on; }
  reset(c: Ctx) { this.y = Math.max(this.floor, Math.min(this.y, c.player.body.pos.y - 9)); }
  fixed(dt: number, c: Ctx) {
    const p = c.player.body.pos;
    if (!this.on) { if (p.y > this.trigger) { this.on = true; c.audio.play('ignite', p, 1); c.shake(0.7); c.emit({ t: 'hint', text: 'The kiln is lit. Climb.' }); } return; }
    if (!c.player.alive) return;
    const gap = p.y - this.y, sp = gap > 15 ? 1.6 : gap > 10 ? 0.62 : gap > 6 ? 0.36 : 0.24;
    this.y = Math.min(this.ceil, this.y + sp * dt);
    if (gap < 0.15) c.player.harm(1, 'fire', null);
    else if (gap < 7) c.player.harm(dt * 0.05 * (1 - gap / 7), 'heat', null);
  }
  frame(dt: number, _a: number, c: Ctx) { this.mesh.position.y = this.y; this.light.pos.y = this.y + 2.6; this.light.k = damp(this.light.k, this.on ? 1 : 0.3, 1.5, dt); void c; }
  tick(c: Ctx) { if (this.on) { const a = c.time * 5.3, r = 3 + (noise3(a, 0, 0) * 0.5 + 0.5) * 9; c.fx.ember(V.set(Math.cos(a) * r, this.y + 0.3, Math.sin(a) * r), 3, 4.5); } }
}

/* ------------------------------------------------------------------ the five before */

/** Dried siblings. They are thirsty, and they only move in the frames you don't see. Clay shatters clay: dash through them. */
export class Siblings implements Entity {
  readonly n: number;
  private readonly body: InstancedMesh[];
  private readonly head: InstancedMesh;
  private readonly st: { p: Vector3; yaw: number; hy: number; pose: number; alive: boolean; awake: boolean; home: Vector3; seen: boolean; shards: ShardSet | null; t: number }[] = [];
  private readonly m = new Matrix4();
  private readonly m2 = new Matrix4();
  awake = false;
  private readonly slots: number[] = [];
  private sip = 0;
  static cache: { b: Geo[]; h: Geo } | null = null;

  constructor(k: StageKit, spots: { p: [number, number, number]; yaw: number; pose?: 0 | 1 | 2 }[], readonly creep: boolean) {
    const G = (Siblings.cache ??= { b: [siblingGeo(0), siblingGeo(1), siblingGeo(2)], h: headGeo(0.026, true) });
    this.n = spots.length;
    const surf: Surf = { l: LY.DRY, c: [0.95, 0.92, 0.86], sss: 0.45, v: 0.16 };
    const count = [0, 0, 0];
    for (const s of spots) {
      const pose = s.pose ?? 0;
      this.slots.push(count[pose]++);
      this.st.push({ p: new Vector3(...s.p), home: new Vector3(...s.p), yaw: s.yaw, hy: 0, pose, alive: true, awake: false, seen: true, shards: null, t: 0 });
    }
    this.body = G.b.map((g, i) => { const im = new InstancedMesh(toBuffer({ ...g, pos: g.pos.slice() }, surf, i), k.mats.scan, Math.max(1, count[i])); im.count = count[i]; return im; });
    this.head = new InstancedMesh(toBuffer({ ...G.h, pos: G.h.pos.slice() }, surf, 9), k.mats.scan, Math.max(1, this.n));
    for (const im of [...this.body, this.head]) { im.castShadow = im.receiveShadow = true; im.frustumCulled = false; k.root.add(im); }
    this.st.forEach((_, i) => this.write(i));
  }
  private write(i: number) {
    const s = this.st[i], k = s.alive ? 1 : 0.0001, drop = s.pose === 2 ? 0.17 : 0;
    this.m.makeRotationY(s.yaw).scale(V.setScalar(k)).setPosition(s.p);
    this.body[s.pose].setMatrixAt(this.slots[i], this.m); this.body[s.pose].instanceMatrix.needsUpdate = true;
    this.m2.makeRotationY(s.yaw + s.hy).scale(V.setScalar(k)).setPosition(W.set(s.p.x, s.p.y + (0.84 - drop) * k, s.p.z));
    this.head.setMatrixAt(i, this.m2); this.head.instanceMatrix.needsUpdate = true;
  }
  private smash(i: number, c: Ctx) {
    const s = this.st[i];
    s.alive = false; s.t = 0;
    const m = new Matrix4().makeRotationY(s.yaw).setPosition(W.copy(s.p).add(V.set(0, 0.62, 0)));
    s.shards = new ShardSet(fractureBox(0.5, 1.15, 0.42, 14, makeRng(i + 5)), { l: LY.DRY, c: [0.95, 0.92, 0.86] }, c.mats.scan, m);
    c.root.add(s.shards.mesh);
    const v = c.player.body.vel;
    s.shards.release(c.solver, (b) => b.v.set(v.x * 0.45 + (Math.random() - 0.5) * 5, 1 + Math.random() * 4, v.z * 0.45 + (Math.random() - 0.5) * 5));
    c.audio.play('shatter', s.p, 0.9); c.fx.dust(W, 40, 3, CHALK); c.noise(s.p, 0.55); c.shake(0.25, s.p);
    this.write(i);
  }
  press(at: Vector3, r: number, c: Ctx) { this.st.forEach((s, i) => { if (s.alive && s.p.distanceTo(at) < r * 0.9) this.smash(i, c); }); }
  reset() { this.st.forEach((s, i) => { if (s.alive) { s.p.copy(s.home); this.write(i); } }); }
  fixed(dt: number, c: Ctx) {
    const P = c.player.body.pos;
    this.sip = Math.max(0, this.sip - dt);
    this.st.forEach((s, i) => {
      s.t += dt;
      if (!s.alive) return;
      const d = Math.hypot(P.x - s.p.x, P.z - s.p.z), dy = Math.abs(P.y - s.p.y);
      if (d < 0.75 && dy < 1.2) {
        if (c.player.dashing) this.smash(i, c);
        else if (this.creep && this.awake && c.player.alive) {
          c.player.harm(dt * 0.2, 'drink', s.p);
          if (this.sip <= 0) { this.sip = 0.7; c.audio.play('sip', s.p, 0.7); }
        }
        // solid: shoulder them aside
        if (d > 1e-3 && d < 0.55 && !c.player.dashing) { P.x += ((P.x - s.p.x) / d) * (0.55 - d); P.z += ((P.z - s.p.z) / d) * (0.55 - d); }
      }
    });
  }
  tick(c: Ctx) {
    const P = c.player.body.pos;
    this.st.forEach((s, i) => {
      if (s.shards) { s.shards.expose(); if (s.t > 7 && s.shards.live) s.shards.retire(c.solver); }
      if (!s.alive) return;
      V.set(s.p.x - c.camPos.x, s.p.y + 0.7 - c.camPos.y, s.p.z - c.camPos.z);
      const dist = V.length();
      const seen = V.dot(c.camDir) / dist > 0.52 && dist < 60;
      s.seen = seen;
      if (seen) return;
      const dx = P.x - s.p.x, dz = P.z - s.p.z, d = Math.hypot(dx, dz), want = Math.atan2(dx, dz);
      if (d > 34) return;
      let dh = ((want - s.yaw + Math.PI * 3) % TAU) - Math.PI;
      if (!(this.creep && this.awake)) { dh = Math.max(-1.25, Math.min(1.25, dh)); if (Math.abs(dh - s.hy) > 0.15) { s.hy = dh; this.write(i); if (dist < 9 && Math.random() < 0.3) c.audio.play('grit', s.p, 0.35); } return; }
      s.yaw = want; s.hy = 0;
      if (d > 0.62 && d < 22 && Math.abs(P.y - s.p.y) < 2.6) {
        const st = Math.min(0.24, d - 0.6), nx = s.p.x + (dx / d) * st, nz = s.p.z + (dz / d) * st;
        W.set(nx, s.p.y + 0.9, nz);
        const h = c.world.ray(W, DOWN, 1.7);
        const blocked = c.world.ray(V.set(s.p.x, s.p.y + 0.6, s.p.z), W.set(dx / d, 0, dz / d), 0.45, false);
        let crowd = false;
        for (const o of this.st) if (o !== s && o.alive && Math.hypot(o.p.x - nx, o.p.z - nz) < 0.62) crowd = true;
        if (h && h.normal.y > 0.7 && !blocked && !crowd) { s.p.set(nx, h.point.y, nz); if (Math.random() < 0.35) c.audio.play('grit', s.p, 0.5); }
      }
      this.write(i);
    });
  }
}

/* ------------------------------------------------------------------ her hand, open */

/** The last platform. She has stopped pressing. */
export class HandLift implements Entity {
  readonly col: DynCollider;
  private readonly rig: HandRig;
  private readonly p: Vector3;
  private readonly q = new Quaternion();
  private state: 'hide' | 'rise' | 'wait' | 'lift' | 'top' = 'hide';
  private t = 0;
  private y: number;
  ready = false;
  constructor(k: StageKit, readonly at: Vector3, readonly from: number, readonly to: number, readonly summonY: number) {
    this.rig = new HandRig(k.mats.scan, 0.5);
    // forearm straight up out of the fire, wrist bent back, palm to the sky. Middle of the palm at the local origin.
    this.rig.pose(POSES.open);
    this.rig.mesh.scale.setScalar(1); this.rig.mesh.updateMatrixWorld(true);
    const c0 = new Vector3(0.3, -1.6, 5.4).applyMatrix4(this.rig.bones[1].matrixWorld).negate();
    const M = new Matrix4().makeRotationY(0.5).multiply(new Matrix4().makeRotationX(-Math.PI / 2 - 0.16)).multiply(new Matrix4().makeScale(0.76, 0.76, 0.76)).multiply(new Matrix4().makeTranslation(c0.x, c0.y, c0.z));
    const g = this.rig.baked(POSES.open, M);
    this.col = new DynCollider(g.pos, g.idx, LY.SKIN);
    this.col.tag = 'hand'; this.col.on = false;
    this.y = from; this.p = new Vector3(at.x, from, at.z);
    this.col.place(this.p, this.q, true);
    k.dyn.push(this.col);
    this.pose = M;
    this.rig.pose(POSES.open);
    k.root.add(this.rig.mesh);
    this.rig.mesh.visible = false;
  }
  private readonly pose: Matrix4;
  get rising() { return this.state === 'lift' || this.state === 'top'; }
  fixed(dt: number, c: Ctx) {
    const P = c.player.body.pos;
    this.t += dt;
    if (this.state === 'hide') { if (P.y > this.summonY && c.player.alive) { this.state = 'rise'; this.t = 0; this.rig.mesh.visible = true; this.col.on = true; c.audio.play('handrise', this.at, 1); c.shake(0.6); } }
    else if (this.state === 'rise') { const k = smooth(0, 1, this.t / 3.4); this.y = this.from + (this.at.y - this.from) * k; if (this.t > 3.4) { this.state = 'wait'; this.t = 0; } }
    else if (this.state === 'wait') { if (this.col.stood && this.ready && this.t > 0.6) { this.state = 'lift'; this.t = 0; c.audio.play('lift', this.at, 1); } }
    else if (this.state === 'lift') { const T = 9.5, k = this.t / T; this.y = this.at.y + (this.to - this.at.y) * smooth(0, 1, k); if (k >= 1) this.state = 'top'; }
    this.p.y = this.y + Math.sin(c.time * 0.9) * 0.06;
    this.col.place(this.p, this.q);
    this.col.stood = false;
  }
  reset() { if (this.state !== 'hide') { this.state = 'wait'; this.y = this.at.y; this.t = 0; } }
  frame(_dt: number, a: number) {
    this.col.sample(a, V, Q);
    const m = this.rig.mesh;
    this.tmp.compose(V, Q, W.set(1, 1, 1)).multiply(this.pose).decompose(m.position, m.quaternion, m.scale);
  }
  private readonly tmp = new Matrix4();
}

/** One-shot line of help when you first reach a place. */
export class Hint implements Entity {
  private done = false;
  constructor(readonly p: Vector3, readonly r: number, readonly text: string) {}
  frame(_d: number, _a: number, c: Ctx) { if (!this.done && c.player.body.pos.distanceTo(this.p) < this.r) { this.done = true; c.emit({ t: 'hint', text: this.text }); } }
}

/** Slow drip from a pipe into the slip. */
export class Drip implements Entity {
  private t: number;
  constructor(readonly p: Vector3, readonly to: number, readonly every: number) { this.t = every * Math.random(); }
  tick(c: Ctx) {
    this.t -= c.clock.step;
    if (this.t < 0) { this.t = this.every * (0.7 + Math.random() * 0.6); if (c.camPos.distanceToSquared(this.p) < 900) { c.fx.splash(this.p, 1, 0, SLIPC); c.audio.play('drip', V.set(this.p.x, this.to, this.p.z), 0.35, 0.8 + Math.random() * 0.5); } }
  }
}

export const tintColor = (c: [number, number, number]) => new Color(c[0], c[1], c[2]);
export { transformGeo };
