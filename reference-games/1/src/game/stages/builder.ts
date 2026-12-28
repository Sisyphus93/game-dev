import {
  Bone, CatmullRomCurve3, Group, InstancedMesh, Matrix4, Mesh, Object3D, Quaternion, Skeleton, SkinnedMesh, Vector3, type BufferGeometry, type MeshStandardMaterial,
} from 'three';
import { clamp, kelvin, lerp, noise3, V, xf } from '../core/math';
import type { HerPlan } from '../actors/nineteen';
import type { Kit, Part } from '../kit';
import { fracture } from '../physics/voronoi';
import { Mover, newHit, Surf, type ColliderPart, type PhysWorld } from '../physics/world';
import { Body, type Solver } from '../physics/xpbd';
import { Rope, RopeSkin } from '../physics/verlet';
import type { MatKey, Materials, Overrides } from '../render/materials';
import { block, card, cyl, merge, placed, ring, sweep } from '../scan/props';
import { kindOf } from '../scan/teeth';

export type P3 = [number, number, number];

export interface Look {
  key: { pos: P3; target: P3; kelvin: number; lux: number; angle: number; penumbra: number };
  practicals: { pos: P3; kelvin: number; cd: number; flicker?: number }[];
  fog: { density: number; base: number; fall: number; albedo: P3; g: number; ambient: number };
  exposure: number;
  /** Grade applied to bounce light only: where the shadows get their colour. */
  shade: P3;
  /** Heading of the photographed room behind the set. */
  room: number;
  roomGain: number;
  /** Radiance of backlit film. */
  glow: P3;
  lampK?: number;
}

/** What stage scripts may ask of the running game. */
export interface World {
  readonly t: number;
  readonly pos: Vector3;
  readonly vel: Vector3;
  readonly grounded: boolean;
  hurt(from: Vector3, power?: number): void;
  die(how: 'fall' | 'crush' | 'hers'): void;
  boom(p: Vector3, power: number): void;
  noise(id: string, p?: Vector3, k?: number): void;
  hint(s: string): void;
}

export class Knob {
  u = 0;
  active = false;
  wound: Mesh;
  constructor(public pos: Vector3, public yaw: number, public exit: boolean, root: Object3D, lib: Materials) {
    this.wound = new Mesh(merge([0, 1, 2, 3].map((i) => placed(ring(0.17 + (i % 2) * 0.012, 0.024, 20, 6), xf(0, 1.5, 0.42 + i * 0.035)))), lib.get('thread', { glow: 0.12 }));
    this.wound.position.copy(pos); this.wound.rotation.y = yaw; this.wound.visible = false;
    root.add(this.wound);
  }
  get spawn() { return V(Math.sin(this.yaw) * 1.5, 0.05, Math.cos(this.yaw) * 1.5).add(this.pos); }
  get glow() { return V(Math.sin(this.yaw) * 0.75, 1.1, Math.cos(this.yaw) * 0.75).add(this.pos); }
}

/** One of the nineteen threads that hold her teeth in. */
export class Ligature {
  cut = false;
  sealed: Breakable | null = null;
  /** Set when the pin is stuck in something that moves. */
  rides: Object3D | null = null;
  private line: Mesh;
  private body: Group;
  private off = 0;
  private rope: Rope | null = null;
  private skin: RopeSkin | null = null;
  private tail: Mesh | null = null;
  private age = 0;
  readonly top: Vector3;
  constructor(public letter: string, public pos: Vector3, private root: Object3D, kit: Kit, private lib: Materials, sky: Vector3) {
    const g = new Group();
    for (const p of kit.p.needle.parts) { const m = new Mesh(p.geo, lib.get(p.mat, p.mat === 'thread' ? { glow: 0.1 } : {})); m.castShadow = true; g.add(m); }
    const tag = new Mesh(placed(card(0.62, 0.62, kit.atlas.rect['tag' + letter]), xf(0.32, 1.62, 0.06, 0.35, 0.1, -0.12)), lib.get('paper'));
    tag.castShadow = true; g.add(tag);
    g.position.copy(pos); g.rotation.y = noise3(pos.x, 0, pos.z) * 2;
    root.add(g); this.body = g;
    this.top = sky.clone();
    const a = V(0, 1.1, 0).add(pos), l = a.distanceTo(sky);
    this.line = new Mesh(cyl(0.026, 0.026, l, 5), lib.get('thread', { glow: 0.42 }));
    this.line.position.lerpVectors(a, sky, 0.5);
    this.line.quaternion.setFromUnitVectors(V(0, 1, 0), sky.clone().sub(a).normalize());
    root.add(this.line);
  }
  sever() {
    this.cut = true;
    this.line.visible = false;
    // the loose end recoils upward
    const a = V(0, 1.1, 0).add(this.pos), n = 22;
    this.rope = new Rope(n, a.distanceTo(this.top) / (n - 1) * 0.86);
    this.rope.pinned = new Set([0]); this.rope.gravity = -14; this.rope.damping = 0.985;
    for (let i = 0; i < n; i++) {
      this.rope.p[i].lerpVectors(this.top, a, i / (n - 1)); this.rope.o[i].copy(this.rope.p[i]);
      const k = (i / (n - 1)) ** 2;
      this.rope.o[i].y -= 0.34 * k; this.rope.o[i].x += (Math.random() - 0.5) * 0.12 * k; this.rope.o[i].z += (Math.random() - 0.5) * 0.12 * k;
    }
    this.skin = new RopeSkin(n, 0.026, 4);
    this.tail = new Mesh(this.skin.geometry, this.lib.get('thread', { glow: 0.42 }));
    this.tail.frustumCulled = false; this.root.add(this.tail);
    return kindOf(this.letter);
  }
  /** Quietly remove when this one was already cut on an earlier attempt. */
  spent() { this.cut = true; this.line.visible = false; }
  update(dt: number, tick: boolean) {
    if (this.rides && !this.cut) { const d = this.rides.position.y - this.off; this.off += d; for (const o of [this.body.position, this.line.position, this.pos, this.top]) o.y += d; }
    if (!this.rope || !this.tail) return;
    this.age += dt;
    this.rope.step(Math.min(dt, 1 / 40), 10);
    if (tick) this.skin!.update(this.rope.p);
    if (this.age > 2.4) this.top.y += dt * 30;
    if (this.age > 2.4) { this.rope.p[0].copy(this.top); this.rope.o[0].copy(this.top); }
    if (this.age > 4) { this.root.remove(this.tail); this.skin!.geometry.dispose(); this.rope = null; }
  }
}

/** Pre-scored plaster. Breaks into its Voronoi cells when dashed through. */
export class Breakable {
  broken = false;
  mover: Mover;
  center: Vector3;
  private bones: Bone[] = [];
  private bodies: Body[] = [];
  constructor(m: Matrix4, public half: Vector3, count: number, seed: number, root: Object3D, lib: Materials, mat: MatKey = 'plaster') {
    const { geometry, cells } = fracture(half, count, seed);
    geometry.applyMatrix4(m);
    const q = new Quaternion().setFromRotationMatrix(m);
    const mesh = new SkinnedMesh(geometry, lib.get(mat, { fresh: true }));
    this.center = V().setFromMatrixPosition(m);
    for (const c of cells) {
      const b = new Bone(); b.position.copy(c.center.applyMatrix4(m)); mesh.add(b); this.bones.push(b);
      const body = new Body(Math.max(0.15, c.half.x * c.half.y * c.half.z * 8), c.half, c.hull.map((v) => v.applyQuaternion(q)));
      body.p.copy(b.position); this.bodies.push(body);
    }
    mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(this.bones));
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    root.add(mesh);
    const o = new Object3D(); m.decompose(o.position, o.quaternion, o.scale);
    this.mover = new Mover(o, [{ geo: block(half.x * 1.92, half.y * 2, half.z * 1.92, 0.1), surf: Surf.Plaster }]);
    this.mover.fixed = true;
  }
  shatter(solver: Solver, from: Vector3, dir: Vector3) {
    if (this.broken) return;
    this.broken = true; this.mover.enabled = false;
    for (const b of this.bodies) {
      const d = b.p.clone().sub(from), l = d.length() || 1;
      b.v.copy(d).multiplyScalar(4.5 / (l * l * 0.4 + 0.6)).addScaledVector(dir, 6.5 * (0.5 + Math.random() * 0.7) / (1 + l * 0.3));
      b.v.y += 1.5 + Math.random() * 3;
      b.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      solver.bodies.push(b);
    }
  }
  expose() { if (this.broken) this.bodies.forEach((b, i) => { if (!b.asleep || b.still < 1) { this.bones[i].position.copy(b.p); this.bones[i].quaternion.copy(b.q); } }); }
}

export class Vial {
  taken = false;
  constructor(public pos: Vector3, public obj: Object3D) {}
}

/** Collects geometry, merges what is static, instances what repeats, and keeps the matching colliders. */
export class Builder {
  root = new Group();
  parts: ColliderPart[] = [];
  movers: Mover[] = [];
  flames: { p: Vector3; s: number }[] = [];
  private st = new Map<string, { mat: MeshStandardMaterial; geos: BufferGeometry[] }>();
  private inst = new Map<string, { part: Part; list: Matrix4[] }>();
  constructor(public kit: Kit, public lib: Materials) {}

  /** Static geometry, merged per material and region. */
  add(geo: BufferGeometry, mat: MatKey, m = xf(), surf: Surf | null = null, o: { col?: BufferGeometry; over?: Overrides } = {}) {
    const e = m.elements, key = `${mat}${JSON.stringify(o.over ?? {})}|${Math.floor(e[12] / 34)}|${Math.floor(e[13] / 30)}|${Math.floor(e[14] / 34)}`;
    let s = this.st.get(key);
    if (!s) this.st.set(key, (s = { mat: this.lib.get(mat, o.over), geos: [] }));
    s.geos.push(placed(geo, m));
    if (surf !== null) this.parts.push({ geo: o.col ?? geo, m, surf });
    return this;
  }
  box(w: number, h: number, d: number, m: Matrix4, mat: MatKey, surf: Surf | null, o: { r?: number; wob?: number } = {}) {
    return this.add(block(w, h, d, o.r ?? 0.12, o.wob ?? 0.03), mat, m, surf, { col: block(w, h, d, Math.min(0.1, o.r ?? 0.1)) });
  }
  /** Curved rail or hose with a matching spline collider. */
  rail(curve: CatmullRomCurve3, r: number | ((t: number) => number), mat: MatKey, surf: Surf, seg = 60, radial = 12) {
    return this.add(sweep(curve, r, seg, radial), mat, xf(), surf, { col: sweep(curve, r, Math.round(seg * 0.8), 8) });
  }
  /** Kit piece, instanced. */
  use(id: string, m: Matrix4, solid = true) {
    const p = this.kit.p[id], e = m.elements;
    if (!p) throw new Error('no prefab ' + id);
    p.parts.forEach((part, i) => {
      const key = `${id}.${i}|${Math.floor(e[12] / 48)}|${Math.floor(e[13] / 40)}|${Math.floor(e[14] / 40)}`;
      let s = this.inst.get(key);
      if (!s) this.inst.set(key, (s = { part, list: [] }));
      s.list.push(m);
    });
    if (solid && p.col) this.parts.push({ geo: p.col, m, surf: p.surf });
    return this;
  }
  /** Kit piece as loose meshes, for anything that moves. */
  loose(id: string, m?: Matrix4) {
    const g = new Group();
    for (const part of this.kit.p[id].parts) { const k = new Mesh(m ? placed(part.geo, m) : part.geo, this.lib.get(part.mat, part.o)); k.castShadow = part.mat !== 'glass'; k.receiveShadow = true; g.add(k); }
    return g;
  }
  mesh(geo: BufferGeometry, mat: MatKey, over?: Overrides) { const m = new Mesh(geo, this.lib.get(mat, over)); m.castShadow = m.receiveShadow = true; return m; }
  mover(obj: Object3D, parts: ColliderPart[], update?: (m: Mover, t: number, dt: number) => void) {
    if (!obj.parent) this.root.add(obj);
    const m = new Mover(obj, parts, update);
    this.movers.push(m);
    return m;
  }
  finish() {
    for (const { mat, geos } of this.st.values()) {
      const m = new Mesh(merge(geos), mat);
      m.castShadow = !mat.transparent; m.receiveShadow = true;
      this.root.add(m);
    }
    for (const { part, list } of this.inst.values()) {
      const mat = this.lib.get(part.mat, part.o), m = new InstancedMesh(part.geo, mat, list.length);
      list.forEach((x, i) => m.setMatrixAt(i, x));
      m.castShadow = !mat.transparent && part.mat !== 'xray'; m.receiveShadow = true;
      m.computeBoundingSphere();
      this.root.add(m);
    }
    this.root.updateMatrixWorld(true);
  }
}

export interface StageDef {
  id: number;
  roman: string;
  name: string;
  line: string;
  look: Look;
  gi: { min: P3; max: P3; cell: number };
  her?: HerPlan;
  /** [thread position, keyboard wording, touch wording] */
  hints?: [number, string, string][];
  build(b: Builder, s: Stage): void;
}

const hit = newHit(), dn = V(0, -1, 0);

/** A built stage: set, triggers, and the thread that runs through it. */
export class Stage {
  knobs: Knob[] = [];
  ligs: Ligature[] = [];
  breaks: Breakable[] = [];
  vials: Vial[] = [];
  ticks: ((w: World, dt: number) => void)[] = [];
  killY = -30;
  /** Surface of whatever fills the bottom of the set. */
  goo: { y: number; mesh: Mesh; kind: 'goo' | 'melt' | 'spit' } | null = null;
  curve!: CatmullRomCurve3;
  length = 0;
  private samples: Vector3[] = [];
  private at = 0;
  solver!: Solver;

  constructor(public def: StageDef, public b: Builder) {}

  /** Thread points, from the first knob to the last. */
  thread(pts: P3[]) { this.curve = new CatmullRomCurve3(pts.map((p) => V(...p)), false, 'catmullrom', 0.35); }

  knob(x: number, y: number, z: number, yaw: number, exit = false) {
    const k = new Knob(V(x, y, z), yaw, exit, this.b.root, this.b.lib);
    this.b.use('knob', xf(x, y, z, yaw));
    this.knobs.push(k);
    return k;
  }
  lig(letter: string, x: number, y: number, z: number, sky?: P3, sealed?: Breakable) {
    const l = new Ligature(letter, V(x, y, z), this.b.root, this.b.kit, this.b.lib, sky ? V(...sky) : V(x + noise3(x, 1, z) * 5, y + 34, z + noise3(z, 2, x) * 5));
    l.sealed = sealed ?? null;
    this.ligs.push(l);
    return l;
  }
  plaster(x: number, y: number, z: number, half: P3, yaw = 0, count = 15, mat: MatKey = 'plaster') {
    const k = new Breakable(xf(x, y + half[1], z, yaw), V(...half), count, Math.round(Math.abs(x * 13 + z * 7)) + 3, this.b.root, this.b.lib, mat);
    this.breaks.push(k); this.b.movers.push(k.mover);
    return k;
  }
  vial(x: number, y: number, z: number) {
    const o = this.b.loose('vial'); o.position.set(x, y, z); o.rotation.set(0, x, 0.0); this.b.root.add(o);
    this.vials.push(new Vial(V(x, y, z), o));
  }

  /** Lay the guide thread over whatever the set turned out to be, and tie the knobs onto it. */
  settle(w: PhysWorld) {
    const n = Math.round(this.curve.getLength() / 0.42);
    const raw = this.curve.getSpacedPoints(n), o = V();
    this.samples = raw.map((p) => p.clone());
    const laid = raw.map((p, i) => {
      o.copy(p); o.y += 1.1;
      const ok = w.raycast(o, dn, 2.6, hit, false);
      const q = p.clone();
      q.x += noise3(i * 0.21, 0, 7) * 0.28; q.z += noise3(i * 0.21, 5, 1) * 0.28;
      if (ok) q.y = hit.p.y + 0.075;
      return { q, ok };
    });
    // unsupported runs hang in a shallow catenary between their ends
    for (let i = 0; i < laid.length;) {
      if (laid[i].ok) { i++; continue; }
      let j = i;
      while (j < laid.length && !laid[j].ok) j++;
      const a = laid[Math.max(0, i - 1)].q, b = laid[Math.min(laid.length - 1, j)].q, L = j - i + 1;
      for (let k = i; k < j; k++) { const t = (k - i + 1) / L; laid[k].q.y = lerp(a.y, b.y, t) - Math.min(1.1, L * 0.055) * 4 * t * (1 - t); }
      i = j;
    }
    const pts = laid.map((l, i) => (i && i < laid.length - 1 ? l.q.clone().multiplyScalar(2).add(laid[i - 1].q).add(laid[i + 1].q).multiplyScalar(0.25) : l.q));
    const step = 160;
    for (let i = 0; i < pts.length - 1; i += step) {
      const seg = pts.slice(i, i + step + 1);
      if (seg.length < 2) break;
      const m = this.b.mesh(sweep(new CatmullRomCurve3(seg), 0.034, seg.length * 2, 6), 'thread', { glow: 0.1 });
      this.b.root.add(m);
    }
    this.length = this.curve.getLength();
    for (const k of this.knobs) k.u = this.nearest(k.pos, true);
    this.at = 0;
  }

  /** Arc position of a point on the thread, 0..1. Tracks locally so crossings do not jump. */
  nearest(p: Vector3, global = false): number {
    const S = this.samples;
    let best = this.at, d = 1e9;
    const lo = global ? 0 : Math.max(0, this.at - 26), hi = global ? S.length - 1 : Math.min(S.length - 1, this.at + 26);
    for (let i = lo; i <= hi; i++) { const q = S[i].distanceToSquared(p); if (q < d) { d = q; best = i; } }
    if (!global && d > 300) return this.nearest(p, true);
    this.at = best;
    return best / (S.length - 1);
  }
  /** Thread position at a given height, for stages that only go up. */
  atHeight(y: number) { let i = 0; while (i < this.samples.length - 1 && this.samples[i].y < y) i++; return i / (this.samples.length - 1); }
  point(u: number, out: Vector3) { return out.copy(this.samples[clamp(Math.round(u * (this.samples.length - 1)), 0, this.samples.length - 1)]); }

  practicals() { return this.def.look.practicals.map((q) => ({ pos: V(...q.pos), col: kelvin(q.kelvin), cd: q.cd, flicker: q.flicker ?? 0 })); }
}
