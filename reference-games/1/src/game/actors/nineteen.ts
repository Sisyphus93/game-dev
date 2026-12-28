import { CatmullRomCurve3, Group, Mesh, Quaternion, Vector3, type Scene, type SpotLight } from 'three';
import { angDelta, clamp, damp, kelvin, lerp, noise3, V, xf } from '../core/math';
import { ExposureClock } from '../core/stopmotion';
import type { Kit } from '../kit';
import { Cloth } from '../physics/verlet';
import type { Materials } from '../render/materials';
import type { Effects } from '../render/particles';
import { mouthSlots } from '../scan/jaw';
import { block, card, cyl, merge, orb, placed, ring, rod, spline, sweep, turned } from '../scan/props';
import { LETTERS } from '../scan/teeth';
import type { P3, World } from '../stages/builder';

export type HerMode = 'over' | 'stalk' | 'climb' | 'crown';
export interface HerPlan {
  mode: HerMode;
  /** Thread position at which she wakes. */
  from: number;
  /** Stalk: where she stands as the player moves along the thread. */
  rail?: P3[];
  floor?: number;
  /** Climb: shaft radius and start height. */
  radius?: number;
  start?: number;
  speed?: number;
  home?: P3;
  /** Seconds in the beam before she strikes. */
  patience?: number;
}

export interface Prey extends World { u: number; clear(a: Vector3, b: Vector3): boolean; readonly playing: boolean }

interface Leg { hip: Vector3; ang: number; foot: Vector3; from: Vector3; to: Vector3; t: number; femur: Mesh; tibia: Mesh }

const L1 = 9.6, L2 = 11.8, S = 1.3;
const a = V(), b = V(), c = V(), d = V(), e = V(), q = new Quaternion(), q2 = new Quaternion(), Y = V(0, 1, 0), Z = V(0, 0, 1);

/**
 * Nineteen. A ball-and-socket armature wearing a child's denture, a mouth mirror
 * for an eye and bitewing radiographs for wings. She is posed on threes and never
 * interpolates: between exposures she is simply somewhere else.
 */
export class Nineteen {
  root = new Group();
  pos = V(0, 200, 0);
  yaw = 0;
  attention = 0;
  awake = false;
  plan: HerPlan | null = null;
  /** Height reached during the climb. */
  climb = -20;
  dead = false;
  private head = new Group();
  private lower = new Group();
  private eye = new Group();
  private disc: Mesh;
  private teeth = new Map<string, Mesh>();
  private legs: Leg[] = [];
  private legRoot = new Group();
  private films: { g: Group; base: number; side: number; k: number }[] = [];
  private clock = new ExposureClock(8);
  private veil = new Cloth(13, 10, 5.2, 4.4);
  private veilMesh: Mesh;
  private rail: CatmullRomCurve3 | null = null;
  private aim = V();
  private jaw = 0.12;
  private strike = -1;
  private striker = 0;
  private lock = V();
  private cool = 0;
  private recoil = 0;
  private tilt = 0;
  private lag = V();
  private last = V();
  private beamK = 0;
  private fall = 0;
  private stage = 0;

  constructor(scene: Scene, kit: Kit, lib: Materials, private beam: SpotLight, private fx: Effects) {
    const mk = (g: Parameters<typeof placed>[0], m: Parameters<Materials['get']>[0], o?: Parameters<Materials['get']>[1]) => { const k = new Mesh(g, lib.get(m, o)); k.castShadow = k.receiveShadow = true; k.frustumCulled = false; return k; };

    // armature: rods, balls, clamps
    const hips = [-0.62, 0.62, -1.57, 1.57, -2.5, 2.5];
    const spring: P3[] = Array.from({ length: 60 }, (_, i) => [Math.cos(i * 0.9) * 0.34, 0.35 + i * 0.03, Math.sin(i * 0.9) * 0.34 - 0.3 - i * 0.012]);
    this.root.add(
      mk(merge([
        orb(0.62, 20).scale(1, 0.8, 1.2), ...hips.map((h) => placed(orb(0.36, 14), xf(Math.sin(h) * 1.25, 0, Math.cos(h) * 1.25))),
        rod(V(0, 0.3, -0.3), V(0, 2.3, -1.05), 0.13), rod(V(-1.25, 2.35, -1.05), V(1.25, 2.35, -1.05), 0.09),
        rod(V(-0.3, 0, 0.9), V(-0.45, -0.35, 1.5), 0.12), rod(V(0.3, 0, 0.9), V(0.45, -0.35, 1.5), 0.12), orb(0.24, 12).translate(-0.45, -0.35, 1.5), orb(0.24, 12).translate(0.45, -0.35, 1.5),
        sweep(spline(spring), 0.05, 180, 6),
      ]), 'steel'),
      mk(merge([ring(1.25, 0.13, 40, 8).rotateX(Math.PI / 2), placed(block(0.9, 0.35, 1.3, 0.08), xf(0, 0.55, -0.2, 0, 0.3)), placed(block(0.9, 0.35, 1.3, 0.08), xf(0, -0.5, -0.1)), ...[-1, 1].map((s) => orb(0.22, 12).translate(s * 1.25, 2.35, -1.05))]), 'brass'),
    );

    // the mouth
    this.head.position.set(0, -0.35, 2.3);
    const up = new Group(); up.position.y = 0.56; up.rotation.z = Math.PI;
    up.add(mk(kit.gums, 'gum'));
    this.lower.position.set(0, -0.05, -1.75);
    const lo = new Group(); lo.position.set(0, -0.51, 1.75);
    lo.add(mk(kit.gums, 'gum')); this.lower.add(lo);
    mouthSlots().forEach((s, i) => {
      for (const upper of [true, false]) {
        const l = LETTERS[upper ? 9 - i : 19 - i];
        if (l === 'T') continue; // the gap
        const m = mk(kit.tooth[s.kind], 'tooth');
        m.position.set(s.x, 0.04 + noise3(i * 3.1, upper ? 1 : 5, 0) * 0.05, s.z);
        m.rotation.set(noise3(i, 2, 1) * 0.12, s.a + noise3(i, 4, upper ? 1 : 9) * 0.22, noise3(i, 7, 3) * 0.12); m.scale.setScalar(0.94);
        (upper ? up : lo).add(m); this.teeth.set(l, m);
      }
    });
    const cheek = (s: number) => [rod(V(s * 2.5, 0.62, -0.6), V(s * 2.2, 0, -1.75), 0.1), orb(0.26, 12).translate(s * 2.2, 0, -1.75)];
    this.head.add(up, this.lower, mk(merge([...cheek(-1), ...cheek(1), rod(V(-2.2, 0, -1.75), V(2.2, 0, -1.75), 0.09), placed(ring(1.5, 0.07, 26, 6), xf(0, 0.95, 0.1, 0, Math.PI / 2))]), 'brass'));
    this.lower.add(mk(merge([rod(V(-2.2, 0, 0), V(-2.5, -0.62, 1.2), 0.1), rod(V(2.2, 0, 0), V(2.5, -0.62, 1.2), 0.1)]), 'brass'));
    this.root.add(this.head);

    // the eye
    this.eye.position.set(0, 2.55, 1.35);
    this.disc = mk(placed(turned([[0, 0.05], [0.9, 0.04], [1.06, 0.0], [1.06, -0.05], [0, -0.05]], 40), xf(0, 0, 0, 0, Math.PI / 2)), 'mirror', { own: 'eye' });
    this.eye.add(this.disc, mk(merge([placed(turned([[1.04, -0.07], [1.16, -0.07], [1.19, 0], [1.16, 0.09], [1.04, 0.09]], 40), xf(0, 0, 0, 0, Math.PI / 2)), orb(0.2, 12).translate(0, 0, -0.2)]), 'steel'));
    this.root.add(this.eye, mk(sweep(spline([[0, 0.5, 0.2], [0.35, 1.3, 0.5], [0.1, 2.1, 0.85], [0, 2.55, 1.1]]), 0.085, 24, 8), 'steel'));

    // bitewings
    const crops: P3[] = [[0.255, 0.4, 0], [0.33, 0.41, 0], [0.41, 0.4, 0], [0.49, 0.4, 0], [0.57, 0.41, 0], [0.3, 0.38, 0]];
    for (const side of [-1, 1]) crops.forEach((cr, i) => {
      const g = new Group(), w = [2.5, 2.8, 2.7, 2.3, 1.9, 1.5][i], h = w * 0.72;
      const f = mk(card(w, h, [0, 0, 1, 1]).translate(w * 0.5 + 0.35, 0, 0), 'film', { crop: [cr[0], cr[1], 0.17, 0.26], lit: 0.05 });
      const wire = mk(sweep(spline([[0, 0, 0], [0.4, 0.1, -0.03], [w * 0.6, h * 0.1, -0.04], [w + 0.3, -h * 0.1, -0.03]]), 0.03, 16, 5), 'steel');
      g.add(f, wire);
      g.position.set(side * (0.6 + i * 0.06), 2.35 - i * 0.16, -1.1 - i * 0.07);
      this.root.add(g);
      this.films.push({ g, base: 1.0 - i * 0.44, side, k: i });
    });
    this.root.scale.setScalar(S);

    // legs: instruments, longer than they should be
    const knurl = (len: number) => { const p: [number, number][] = [[0, 0], [0.2, 0.05], [0.34, 0.3]]; for (let i = 0; i < 14; i++) { const y = 0.5 + i * 0.34; p.push([0.33, y], [0.33, y + 0.22], [0.27, y + 0.25], [0.27, y + 0.32]); } p.push([0.3, 5.5], [0.17, 6], [0.15, len - 0.5], [0.26, len - 0.2], [0.2, len]); return turned(p, 12); };
    const femur = merge([knurl(L1), orb(0.46, 16)]);
    const tips = [0, 1, 2].map((k) => merge([
      orb(0.44, 16), turned([[0.2, 0], [0.24, 0.5], [0.3, 0.9], [0.3, 3.6], [0.2, 4], [0.13, 4.5]], 12),
      sweep(spline(k === 0 ? [[0, 4.2, 0], [0, 8.2, 0], [0.5, 10, 0], [0.55, 11, 0], [0, L2, 0]] : k === 1 ? [[0, 4.2, 0], [-0.3, 7.5, 0], [0.35, 9.4, 0], [-0.1, 10.8, 0], [0, L2, 0]] : [[0, 4.2, 0], [0, 9, 0], [0.12, 10.6, 0], [0, L2, 0]]), (t) => 0.13 * (1 - t * 0.9) + 0.008, 30, 8),
    ]));
    hips.forEach((h, i) => {
      const f = mk(femur, 'steel'), t = mk(tips[i % 3], 'steel');
      this.legRoot.add(f, t);
      this.legs.push({ hip: V(Math.sin(h) * 1.25 * S, 0, Math.cos(h) * 1.25 * S), ang: h, foot: V(), from: V(), to: V(), t: -1, femur: f, tibia: t });
    });

    this.veilMesh = mk(this.veil.geometry, 'gauze');
    this.beam.color.copy(kelvin(5900));
    scene.add(this.root, this.legRoot, this.veilMesh);
    this.show(false);
    void cyl;
  }

  private show(on: boolean) { this.root.visible = this.legRoot.visible = this.veilMesh.visible = on; }

  /** Called when a stage is loaded and after every respawn. */
  begin(plan: HerPlan | null, freed: string[], stage: number, y0 = 0) {
    this.plan = plan; this.awake = false; this.attention = 0; this.strike = -1; this.cool = 1.5; this.recoil = 0; this.dead = false; this.fall = 0;
    this.stage = stage; this.beamK = 0; this.beam.intensity = 0;
    this.show(false);
    this.rail = plan?.rail ? new CatmullRomCurve3(plan.rail.map((p) => V(...p))) : null;
    for (const [l, m] of this.teeth) m.visible = !freed.includes(l);
    this.climb = plan?.mode === 'climb' ? Math.max(plan.start ?? -20, y0 - 17) : 0;
  }

  get count() { let n = 0; for (const m of this.teeth.values()) if (m.visible) n++; return n; }

  lose(letter: string) {
    const m = this.teeth.get(letter);
    if (m) m.visible = false;
    this.recoil = 5; this.attention = 0; this.cool = Math.max(this.cool, 2.4); this.strike = -1;
  }
  mouth(out: Vector3) { return this.head.getWorldPosition(out); }

  /** Where each leg wants to stand. */
  private anchor(i: number, out: Vector3) {
    const p = this.plan!, side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
    const n = noise3(i * 3.7, Math.round(this.pos.z * 0.12), Math.round(this.pos.x * 0.12));
    if (p.mode === 'over') return out.set(side * (13.4 + n * 0.5), 9.75, this.pos.z + [7, 0.5, -6.5][row] + n * 1.4);
    const w = this.legs[i].ang + this.yaw;
    if (p.mode === 'climb') { const r = (p.radius ?? 15) - 0.3; return out.set(Math.sin(w + n * 0.2) * r, this.pos.y + [4.6, 0.5, -3.6][row] + n * 1.6, Math.cos(w + n * 0.2) * r); }
    if (p.mode === 'crown') { const r = 12.4 + n * 1.2; return out.set(this.pos.x + Math.sin(w) * r, p.floor ?? 0, this.pos.z + Math.cos(w) * r * 1.02); }
    const r = 8.2 + n * 1.6;
    return out.set(this.pos.x + Math.sin(w) * r, p.floor ?? -4, this.pos.z + Math.cos(w) * r);
  }

  update(dt: number, w: Prey) {
    const p = this.plan;
    if (!p) return;
    if (!this.awake) {
      if (!w.playing || w.u < p.from) return;
      this.awake = true; this.show(true);
      this.place(w, true);
      for (let i = 0; i < 6; i++) { this.anchor(i, a); this.legs[i].foot.copy(a); this.legs[i].t = -1; }
      this.aim.copy(w.pos); this.last.copy(this.pos);
      w.noise('found', this.pos);
      a.copy(this.pos);
      for (let j = 0; j < this.veil.h; j++) for (let i = 0; i < this.veil.w; i++) this.veil.set(i, j, b.set(a.x + (i / 12 - 0.5) * 4, a.y - j * 0.45, a.z - 1), false);
      this.veil.o.set(this.veil.p);
    }
    const tick = this.clock.tick(dt);
    this.cool -= dt;

    if (p.mode === 'climb' && !this.dead && w.playing) {
      const gap = w.pos.y - this.climb;
      const v = (p.speed ?? 1.15) * (gap > 17 ? 3.4 : gap > 11 ? 1.6 : gap < 5 ? 0.75 : 1) * (this.recoil > 0 ? -0.6 : 1) * (0.72 + 0.28 * this.count / 19);
      this.climb += v * dt;
      if (gap < 1.6) w.die('hers');
    }

    if (tick) { this.place(w, false); this.pose(w); }
    this.look(dt, w);
    this.cloth(dt, tick);
  }

  private place(w: Prey, snap: boolean) {
    const p = this.plan!, f = this.clock.frame, k = snap ? 1 : 0.3;
    const jit = (i: number, s: number) => noise3(f * 0.7, i * 4.3, 2) * s;
    if (this.dead) {
      this.fall += 1;
      this.pos.y = Math.max(this.fallTo, this.pos.y - this.fall * 0.22);
      this.tilt = lerp(this.tilt, 0.9, 0.2);
      return;
    }
    if (p.mode === 'over') { a.set(clamp(w.pos.x * 0.5, -4, 4), 13.4 + Math.sin(f * 0.21) * 0.5, w.pos.z - 8.5 - 3 * Math.sin(f * 0.07)); this.tilt = lerp(this.tilt, 0.85, k); }
    else if (p.mode === 'stalk') { this.rail!.getPointAt(clamp(w.u, 0, 1), a); a.y += Math.sin(f * 0.19) * 0.6; this.tilt = lerp(this.tilt, 0.42, k); }
    else if (p.mode === 'climb') { const h = Math.atan2(w.pos.x, w.pos.z); a.set(Math.sin(h) * 3.4, this.climb - 3.2, Math.cos(h) * 3.4); this.tilt = lerp(this.tilt, -0.95, k); }
    else { a.set(...p.home!); a.y += clamp((w.pos.y - 4) * 0.42, 0, 6) + Math.sin(f * 0.2) * 0.4; this.tilt = lerp(this.tilt, clamp(-(w.pos.y - this.pos.y) * 0.06, -0.6, 0.5), k); }
    this.pos.lerp(a, k); this.pos.x += jit(1, 0.1); this.pos.y += jit(2, 0.12);
    const want = Math.atan2(w.pos.x - this.pos.x, w.pos.z - this.pos.z);
    this.yaw += angDelta(this.yaw, want) * (snap ? 1 : p.mode === 'over' ? 0.14 : 0.3);
    if (this.recoil > 0) { this.pos.y += 0.35; this.tilt -= 0.3; }
  }

  /** One exposure: body, jaw, wings, six legs. */
  private pose(w: Prey) {
    const f = this.clock.frame, n = (i: number) => noise3(f * 0.8, i * 7.7, 5);
    this.root.position.copy(this.pos);
    this.root.rotation.set(n(1) * 0.05, this.yaw + n(2) * 0.05, n(3) * 0.06);
    this.recoil = Math.max(0, this.recoil - 1);
    const open = this.dead ? 0.9 : this.recoil > 0 ? 0.85 : this.strike >= 0 ? 0.7 : 0.1 + this.attention * 0.42 + Math.max(0, n(4)) * 0.16;
    this.jaw = lerp(this.jaw, open, 0.6);
    this.head.rotation.set(this.tilt + n(5) * 0.07, n(6) * 0.12, n(7) * 0.1);
    this.lower.rotation.x = this.jaw;
    if (f % 23 === 0 && !this.dead && this.strike < 0) w.noise('chatter', this.pos, 0.6);

    this.lag.lerp(a.subVectors(this.pos, this.last), 0.45); this.last.copy(this.pos);
    for (const x of this.films) {
      const flap = Math.sin(f * 1.7 + x.k * 0.9 + x.side) * (0.07 + this.lag.length() * 0.09) - this.lag.y * 0.16 + (this.recoil > 0 ? 0.5 : 0) - (this.dead ? 0.8 : 0);
      x.g.rotation.set(0.12 * x.k * 0.4 + n(x.k + 9) * 0.05, x.side > 0 ? 0.42 + x.k * 0.05 : Math.PI - 0.42 - x.k * 0.05, (x.base + flap) * 1, 'YXZ');
    }
    this.root.updateMatrixWorld(true);

    // strike with whichever leg is nearest
    if (this.strike >= 0) {
      const s = this.strike++, L = this.legs[this.striker];
      if (s < 4) this.lock.copy(w.pos).addScaledVector(w.vel, 0.12);
      if (s < 5) L.foot.lerp(a.copy(this.lock).setY(this.lock.y + 5.4 + (s === 4 ? 0.7 : 0)), 0.6);
      else if (s === 5) {
        L.foot.copy(this.lock);
        w.noise('stab', this.lock); w.boom(this.lock, 0.7);
        this.fx.bursts.emit('spark', this.lock, 14, { size: 0.035, speed: 5, up: 2, life: 0.45 });
        this.fx.bursts.emit('dust', this.lock, 14, { size: 0.32, speed: 3, life: 0.9 });
        if (Math.hypot(w.pos.x - this.lock.x, w.pos.z - this.lock.z) < 1.05 && Math.abs(w.pos.y - this.lock.y) < 1.7) w.hurt(this.lock);
      } else if (s > 8) { this.strike = -1; this.cool = 2.4; L.from.copy(L.foot); this.anchor(this.striker, L.to); L.t = 0; }
    }

    let moving = this.legs.filter((l) => l.t >= 0).length;
    this.legs.forEach((L, i) => {
      if (this.strike >= 0 && i === this.striker) { this.bend(L); return; }
      if (this.dead) { L.foot.lerp(a.set(this.pos.x + Math.sin(L.ang + this.yaw) * 15, this.fallTo - 1, this.pos.z + Math.cos(L.ang + this.yaw) * 15), 0.16); this.bend(L); return; }
      this.anchor(i, a);
      if (L.t < 0 && moving < 3 && L.foot.distanceTo(a) > 3.1 && !(this.legs[(i + 2) % 6].t >= 0)) { L.t = 0; L.from.copy(L.foot); L.to.copy(a).addScaledVector(this.lag, 1.6); moving++; }
      if (L.t >= 0) {
        L.t = Math.min(1, L.t + 0.34);
        L.foot.lerpVectors(L.from, L.to, L.t);
        const up = this.plan!.mode === 'climb' ? b.set(-Math.sin(L.ang + this.yaw), 0.5, -Math.cos(L.ang + this.yaw)) : b.set(0, 1, 0);
        L.foot.addScaledVector(up, Math.sin(L.t * Math.PI) * 3);
        if (L.t >= 1) {
          L.t = -1; L.foot.copy(L.to);
          const near = clamp(1.3 - L.foot.distanceTo(w.pos) / 30, 0.15, 1);
          w.noise('leg', L.foot, near); w.boom(L.foot, 0.42 * near);
          this.fx.bursts.emit('dust', L.foot, 7, { size: 0.4, speed: 2.2, life: 1.1, alpha: 0.7 });
        }
      }
      this.bend(L);
    });
  }

  /** Two-bone IK, knee thrown up and out. */
  private bend(L: Leg) {
    const hip = a.copy(L.hip).applyAxisAngle(Y, this.yaw).add(this.pos);
    d.subVectors(L.foot, hip);
    let l = d.length();
    const max = (L1 + L2) * 0.997;
    if (l > max) l = max;
    l = Math.max(l, L2 - L1 + 0.3);
    d.normalize();
    const x = (L1 * L1 - L2 * L2 + l * l) / (2 * l), y = Math.sqrt(Math.max(0, L1 * L1 - x * x));
    b.set(Math.sin(L.ang + this.yaw) * 0.45, 1, Math.cos(L.ang + this.yaw) * 0.45); b.addScaledVector(d, -b.dot(d)).normalize();
    const knee = c.copy(hip).addScaledVector(d, x).addScaledVector(b, y);
    L.femur.position.copy(hip); L.femur.quaternion.setFromUnitVectors(Y, e.subVectors(knee, hip).normalize());
    L.tibia.position.copy(knee); L.tibia.quaternion.setFromUnitVectors(Y, e.copy(hip).addScaledVector(d, l).sub(knee).normalize());
  }

  /** The mirror: a moving pool of light, and whether you are in it. */
  private look(dt: number, w: Prey) {
    const p = this.plan!, f = this.clock.frame / 8, m = this.eye.getWorldPosition(a);
    const wide = (1 - this.attention) * (p.mode === 'climb' ? 3.5 : 6.5);
    b.copy(w.pos).setY(w.pos.y + 0.5);
    b.x += Math.sin(f * 0.83) * wide; b.z += Math.sin(f * 0.61 + 1) * wide * 0.8;
    this.aim.x = damp(this.aim.x, b.x, 2.4, dt); this.aim.y = damp(this.aim.y, b.y, 4, dt); this.aim.z = damp(this.aim.z, b.z, 2.4, dt);
    d.subVectors(this.aim, m).normalize();
    q.setFromUnitVectors(Z, d); this.root.getWorldQuaternion(q2); this.eye.quaternion.copy(q2.invert().multiply(q));

    const on = !this.dead && w.playing && this.recoil <= 0 ? 1 : 0;
    this.beamK = damp(this.beamK, on, on ? 1.6 : 9, dt);
    const dist = m.distanceTo(w.pos);
    this.beam.position.copy(m).addScaledVector(d, 0.75); this.beam.target.position.copy(this.aim); this.beam.target.updateMatrixWorld();
    this.beam.angle = lerp(0.2, 0.135, this.attention);
    this.beam.intensity = this.beamK * (7 + 9 * this.attention) * clamp(dist * dist, 60, 900) * (1 + noise3(this.clock.frame, 3, 3) * 0.14);
    (this.disc.material as unknown as { userData: { u: { uLit: { value: number } } } }).userData.u.uLit.value = this.beamK * (3 + 9 * this.attention);

    let seen = false;
    if (on && this.beamK > 0.5 && this.cool < 1) {
      c.copy(w.pos).setY(w.pos.y + 0.6);
      e.subVectors(c, this.beam.position).normalize();
      if (e.dot(d) > Math.cos(this.beam.angle * 0.86)) seen = w.clear(this.beam.position, c);
    }
    const was = this.attention;
    if (this.strike < 0) this.attention = clamp(this.attention + (seen ? dt / (p.patience ?? 1.35) : -dt * 0.5), 0, 1);
    if (was < 0.55 && this.attention >= 0.55 && seen) w.noise('creak', m, 1);
    if (this.attention >= 1 && this.strike < 0 && this.cool <= 0) {
      this.strike = 0; this.attention = 0.35; w.noise('raise', this.pos); w.noise('found', m);
      let best = 1e9;
      this.legs.forEach((L, i) => { const k = L.foot.distanceTo(w.pos); if (k < best) { best = k; this.striker = i; } });
    }
  }

  private cloth(dt: number, tick: boolean) {
    if (!this.root.visible) return;
    const C = this.veil;
    for (let i = 0; i < C.w; i++) {
      const w = (i / (C.w - 1) - 0.5) * 3.6;
      C.set(i, 0, a.set(Math.sin(w + Math.PI) * 1.2, -0.35, Math.cos(w + Math.PI) * 1.2).applyMatrix4(this.root.matrixWorld));
    }
    const t = this.clock.time;
    C.step(Math.min(dt, 1 / 40), (x, y, z, o) => o.set(noise3(x * 0.4, y * 0.4, t * 0.6) * 7, noise3(z * 0.5, t, 3) * 2, noise3(z * 0.4, y * 0.4, t * 0.6 + 9) * 7), 4);
    if (tick) C.expose();
  }

  /* ---- the end of her */
  private fallTo = -8;
  collapse(to: number) { this.dead = true; this.fall = 0; this.fallTo = to; this.attention = 0; this.strike = -1; }
  /** Pull every remaining tooth; returns where each one was. */
  yank(): { letter: string; at: Vector3 }[] {
    const out: { letter: string; at: Vector3 }[] = [];
    for (const [l, m] of this.teeth) if (m.visible) { out.push({ letter: l, at: m.getWorldPosition(V()) }); m.visible = false; }
    return out;
  }
  get stageId() { return this.stage; }
}
