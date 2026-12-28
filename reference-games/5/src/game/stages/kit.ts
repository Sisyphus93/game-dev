import { Color, Euler, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { makeRng, noise3, type Rng } from '../core/math';
import { LY, SetBuilder, lathe, mergeGeo, rbox, toBuffer, transformGeo, tube, type AddOpts, type Geo, type Surf } from '../geo/kit';
import { box, gable, smax, smin, surfaceNets, type Sdf } from '../geo/sdf';
import { PhysWorld, type DynCollider, type Updraft } from '../physics/world';
import { Solver } from '../physics/xpbd';
import type { Entity, LightDef, Mats } from '../types';

const E = new Euler(), Q = new Quaternion();
/** position + yaw/pitch/roll + uniform scale */
export const T = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s = 1) =>
  new Matrix4().compose(new Vector3(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), new Vector3(s, s, s));
export const V3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

export type PotKind = 'jar' | 'bowl' | 'bottle' | 'cup' | 'saggar' | 'jug' | 'plates' | 'crumb' | 'peg';

const PROFILE: Record<Exclude<PotKind, 'jug' | 'cup' | 'plates' | 'crumb' | 'peg'>, [number, number][]> = {
  jar: [[0, 0], [0.48, 0], [0.62, 0.06], [0.8, 0.4], [0.86, 0.8], [0.78, 1.2], [0.56, 1.45], [0.45, 1.55], [0.53, 1.7], [0.46, 1.72], [0.37, 1.56], [0.5, 1.38], [0.7, 1.1], [0.76, 0.8], [0.66, 0.4], [0.4, 0.14], [0, 0.1]],
  bowl: [[0, 0], [0.34, 0], [0.36, 0.1], [0.62, 0.24], [0.88, 0.55], [0.95, 0.8], [0.88, 0.82], [0.79, 0.56], [0.52, 0.3], [0, 0.2]],
  bottle: [[0, 0], [0.42, 0], [0.56, 0.1], [0.67, 0.5], [0.6, 0.95], [0.34, 1.32], [0.18, 1.52], [0.16, 1.9], [0.25, 2.0], [0.18, 2.03], [0.09, 1.92], [0, 1.7]],
  saggar: [[0, 0], [1, 0], [1.03, 0.07], [1, 0.9], [1.02, 1.0], [0.86, 1.0], [0.85, 0.92], [0.86, 0.18], [0, 0.15]],
};

const potCache = new Map<PotKind, { hi: Geo; lo: Geo }>();
function pot(kind: PotKind): { hi: Geo; lo: Geo } {
  const hit = potCache.get(kind);
  if (hit) return hit;
  let hi: Geo, lo: Geo;
  if (kind === 'crumb') { hi = rbox(0.3, 0.2, 0.26, { r: 0.07, seg: 0.12, amp: 0.05, freq: 5, seed: 4 }); lo = hi; }
  else if (kind === 'peg') { hi = rbox(0.24, 1.5, 0.24, { r: 0.05, seg: 0.4, amp: 0.02, seed: 8 }); lo = hi; }
  else if (kind === 'cup' || kind === 'jug') {
    const j = kind === 'jug', p: [number, number][] = j
      ? [[0, 0], [0.4, 0], [0.55, 0.1], [0.66, 0.5], [0.56, 0.95], [0.42, 1.2], [0.5, 1.5], [0.44, 1.5], [0.34, 1.2], [0.48, 0.9], [0.56, 0.5], [0, 0.16]]
      : [[0, 0], [0.24, 0], [0.26, 0.08], [0.46, 0.22], [0.55, 0.52], [0.58, 0.8], [0.53, 0.81], [0.48, 0.5], [0.36, 0.24], [0, 0.18]];
    const h = tube(j ? [V3(0.44, 1.3, 0), V3(0.85, 1.35, 0), V3(1.0, 0.9, 0), V3(0.66, 0.5, 0)] : [V3(0.54, 0.68, 0), V3(0.8, 0.7, 0), V3(0.8, 0.36, 0), V3(0.48, 0.28, 0)], j ? 0.085 : 0.05, { rad: 7, amp: 0.005, seg: 12 });
    hi = mergeGeo([lathe(p, { seg: 26, amp: 0.012, rings: 0.004 }), h]); lo = lathe(p.filter((_, i) => i % 2 === 0 || i === 1), { seg: 10, amp: 0 });
  } else if (kind === 'plates') {
    const l: Geo[] = [];
    for (let i = 0; i < 6; i++) l.push(transformGeo(lathe([[0, 0], [0.5, 0], [0.95, 0.12], [1.0, 0.17], [0.93, 0.17], [0.5, 0.06], [0, 0.05]], { seg: 24, amp: 0.012, seed: i }), T(noise3(i, 2, 0) * 0.08, i * 0.115, noise3(i, 5, 0) * 0.08)));
    hi = mergeGeo(l); lo = lathe([[0, 0], [0.5, 0], [1, 0.2], [1, 0.75], [0, 0.72]], { seg: 10, amp: 0 });
  } else {
    const p = PROFILE[kind];
    hi = lathe(p, { seg: 28, amp: 0.018, rings: 0.006, seed: kind.length });
    const cut = kind === 'saggar' ? p.length : p.findIndex((q, i) => i > 3 && q[1] < p[i - 1][1]);
    lo = lathe(kind === 'saggar' ? p : [...p.slice(0, cut).filter((_, i) => i % 2 === 0 || i < 2), [0, p[cut - 1][1]]], { seg: 10, amp: 0 });
  }
  const r = { hi, lo };
  potCache.set(kind, r);
  return r;
}

export interface SlabOpts { h?: number; ry?: number; rx?: number; rz?: number; l?: number; c?: [number, number, number]; r?: number; seed?: number; dents?: number; amp?: number; wet?: number; sss?: number; pier?: number; pierL?: number; pierC?: [number, number, number]; seg?: number }

/** Set-dressing API used by the stage files. */
export class StageKit {
  readonly b = new SetBuilder();
  readonly root = new Group();
  readonly ents: Entity[] = [];
  readonly dyn: DynCollider[] = [];
  readonly updrafts: Updraft[] = [];
  readonly solver = new Solver();
  readonly lights: LightDef[] = [];
  readonly rng: Rng;
  private readonly inst = new Map<string, { kind: PotKind; surf: Surf; m: Matrix4[]; c: Color[] }>();
  private n = 1;

  constructor(readonly mats: Mats, seed: number) { this.rng = makeRng(seed); }

  add(g: Geo, m: Matrix4 | null, s: Surf, o?: AddOpts) { return this.b.add(g, m, s, o); }
  ent<X extends Entity>(e: X): X { this.ents.push(e); return e; }
  light(pos: Vector3, K: number, I: number, range: number, o: { gi?: boolean; flicker?: number } = {}): LightDef {
    const l: LightDef = { pos, K, I, range, gi: o.gi ?? false, flicker: o.flicker ?? 0, k: 1 };
    this.lights.push(l);
    return l;
  }

  /** A block whose walkable top sits at y. `pier` grows a leg down to that height. */
  slab(x: number, y: number, z: number, w: number, d: number, o: SlabOpts = {}) {
    const h = o.h ?? 0.7, seed = o.seed ?? this.n++;
    this.add(rbox(w, h, d, { r: o.r ?? 0.14, seg: o.seg ?? 0.4, amp: o.amp ?? 0.05, dents: o.dents ?? 5, dentR: 0.42, warp: 0.05, seed }), T(x, y - h / 2, z, o.ry ?? 0, o.rx ?? 0, o.rz ?? 0), { l: o.l ?? LY.PLASTER, c: o.c, wet: o.wet, sss: o.sss });
    if (o.pier !== undefined) {
      const H = y - h - o.pier + 0.2;
      this.add(rbox(w * 0.62, H, d * 0.62, { r: 0.16, seg: 0.7, amp: 0.08, dents: 6, dentR: 0.5, seed: seed + 50 }), T(x, o.pier + H / 2, z, (o.ry ?? 0) + 0.12), { l: o.pierL ?? o.l ?? LY.PLASTER, c: o.pierC ?? o.c, wet: o.wet });
    }
  }
  /** Turned disc: bats, wheel-heads, saggar lids. */
  bat(x: number, y: number, z: number, r: number, o: { h?: number; l?: number; c?: [number, number, number]; seg?: number; stem?: number; stemR?: number; amp?: number } = {}) {
    const h = o.h ?? 0.6, p: [number, number][] = [[0, -h], [r * 0.5, -h], [r * 0.93, -h], [r, -h * 0.72], [r, -h * 0.22], [r * 0.985, -0.05], [r * 0.95, 0]];
    const rings = Math.max(2, Math.round(r / 0.8));
    for (let i = rings - 1; i >= 0; i--) p.push([(r * 0.95 * i) / rings, 0]);
    this.add(lathe(p, { seg: o.seg ?? Math.max(22, Math.round(r * 5)), amp: o.amp ?? 0.03, seed: this.n++ }), T(x, y, z), { l: o.l ?? LY.PLASTER, c: o.c });
    if (o.stem !== undefined) {
      const R = o.stemR ?? r * 0.3;
      this.add(lathe([[R * 1.25, o.stem], [R * 1.1, (o.stem + y) / 2], [R, y - h * 1.6], [R * 1.5, y - h]], { seg: 20, amp: 0.05, seed: this.n++ }), T(x, 0, z), { l: LY.IRON });
    }
  }
  /** Board laid between two points; end heights are its walkable surface. */
  plank(a: Vector3, b: Vector3, w: number, o: { h?: number; l?: number; c?: [number, number, number] } = {}) {
    const h = o.h ?? 0.3, d = b.clone().sub(a), len = d.length(), yaw = Math.atan2(d.x, d.z), pitch = -Math.asin(d.y / len);
    const c = a.clone().add(b).multiplyScalar(0.5), up = V3(0, 1, 0).applyEuler(new Euler(pitch, yaw, 0, 'YXZ'));
    c.addScaledVector(up, -h / 2);
    this.add(transformGeo(rbox(len, h, w, { r: 0.06, seg: 0.6, amp: 0.025, seed: this.n++ }), T(0, 0, 0, Math.PI / 2)), T(c.x, c.y, c.z, yaw, pitch), { l: o.l ?? LY.WOOD, c: o.c });
  }
  /** Rolled clay coil you can run along: a curved spline collider. */
  coil(pts: Vector3[], r: number, s: Surf = { l: LY.WET }, o: { strands?: number; amp?: number; collide?: boolean; rad?: number } = {}) {
    this.add(tube(pts, r, { rad: o.rad ?? 14, strands: o.strands, twist: 4, amp: o.amp ?? 0.05, seed: this.n++ }), null, s, { collide: o.collide });
  }
  /** Sagging rope between two points; foreground dressing, not solid. */
  rope(a: Vector3, b: Vector3, sag: number, r = 0.09, s: Surf = { l: LY.CLOTH, c: [0.6, 0.5, 0.4], uv: 1.5 }) {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); }
    this.add(tube(pts, r, { rad: 7, strands: 3, twist: 2.2 / r, amp: 0, seg: Math.max(12, Math.round(a.distanceTo(b) * 3)) }), null, s, { collide: false });
  }
  pot(kind: PotKind, m: Matrix4, s: Surf, o: { collide?: boolean; tone?: number } = {}) {
    const key = `${kind}|${s.l}|${s.c?.join() ?? ''}|${s.wet ?? 0}`;
    let e = this.inst.get(key);
    if (!e) { e = { kind, surf: s, m: [], c: [] }; this.inst.set(key, e); }
    e.m.push(m);
    const t = (o.tone ?? 1) * (0.86 + this.rng() * 0.28);
    e.c.push(new Color(t * (0.97 + this.rng() * 0.06), t, t * (0.97 + this.rng() * 0.06)));
    if (o.collide !== false) this.add(pot(kind).lo, m, s, { draw: false });
  }
  /** Scatter small stuff over a disc or ring, all the way round. */
  ring(n: number, r0: number, r1: number, f: (x: number, z: number, a: number, i: number) => void, cx = 0, cz = 0) {
    for (let i = 0; i < n; i++) { const a = ((i + this.rng() * 0.8) / n) * Math.PI * 2, r = r0 + (r1 - r0) * this.rng(); f(cx + Math.cos(a) * r, cz + Math.sin(a) * r, a, i); }
  }

  finish(): { world: PhysWorld; tris: number; alb: Float32Array } {
    const set = this.b.build();
    for (const g of set.chunks) { const m = new Mesh(g, this.mats.scan); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; this.root.add(m); }
    for (const g of set.ghosts) { const m = new Mesh(g, this.mats.scan); m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; this.root.add(m); }
    let tris = set.tris;
    for (const e of this.inst.values()) {
      const hi = pot(e.kind).hi, im = new InstancedMesh(toBuffer({ ...hi, pos: hi.pos.slice(), nor: hi.nor.slice() }, e.surf, 2), this.mats.scan, e.m.length);
      e.m.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, e.c[i]); });
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
      this.root.add(im);
      tris += (hi.idx.length / 3) * e.m.length;
    }
    const c = set.collider, world = new PhysWorld(c.pos, c.idx, c.mat, c.skip);
    world.dyn = this.dyn; world.updrafts = this.updrafts;
    return { world, tris, alb: c.alb };
  }
}

/** A clay house sculpted as a solid, then hollowed so you can hide in it. Door on +Z. */
export function house(w: number, h: number, d: number, roof: number, o: { seed: number; chimney?: boolean; hollow?: boolean; lean?: number }): Geo {
  const hw = w / 2, hd = d / 2, body = box(0, h / 2 - 0.2, 0, hw, h / 2 + 0.2, hd, 0.16), rf = gable(0, h - 0.05, 0, hw + 0.42, roof, hd + 0.4);
  const inner = box(0, h / 2 - 0.02, 0, hw - 0.36, h / 2 - 0.12, hd - 0.36, 0.1), door = box(0, 0.82, hd, 0.62, 0.95, 0.7, 0.2);
  const ch = o.chimney ? box(hw * 0.45, h + roof * 0.62, -hd * 0.4, 0.36, roof * 0.62 + 0.35, 0.36, 0.08) : null;
  const wins: Sdf[] = [box(hw, h * 0.58, 0.2, 0.6, 0.42, 0.38, 0.08), box(-hw, h * 0.58, -0.25, 0.6, 0.42, 0.38, 0.08), box(0, h * 0.62, -hd, 0.42, 0.42, 0.6, 0.08)];
  if (h > 3.6) wins.push(box(0, h * 0.72, hd, 0.4, 0.42, 0.6, 0.08));
  const s = o.seed * 3.7, lean = o.lean ?? 0;
  const f: Sdf = (x0, y, z) => {
    const x = x0 - lean * y;
    let q = smin(body(x, y, z), rf(x, y, z), 0.14);
    if (ch) q = smin(q, ch(x, y, z), 0.12);
    if (o.hollow !== false) q = smax(q, -inner(x, y, z), 0.08);
    q = smax(q, -door(x, y, z), 0.08);
    for (const n of wins) q = smax(q, -n(x, y, z), 0.06);
    return q + noise3(x * 0.85 + s, y * 0.85, z * 0.85) * 0.085 + noise3(x * 2.6, y * 2.6 + s, z * 2.6) * 0.028;
  };
  return surfaceNets(f, [-hw - 0.9 - Math.abs(lean) * h, -0.5, -hd - 0.8], [hw + 0.9 + Math.abs(lean) * (h + roof), h + roof + 1.1, hd + 0.8], 0.175);
}
