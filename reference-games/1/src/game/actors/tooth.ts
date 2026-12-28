import {
  Bone, BufferAttribute, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Skeleton, SkinnedMesh, Vector3,
  type MeshStandardMaterial, type Scene,
} from 'three';
import { angDelta, clamp, noise3, smooth, Spring3, V, xf } from '../core/math';
import { Clip, ExposureClock, mixPose, restPose } from '../core/stopmotion';
import type { Kit } from '../kit';
import type { Character } from '../physics/character';
import { Rope, RopeSkin } from '../physics/verlet';
import { newHit, type PhysWorld } from '../physics/world';
import { Body, type Solver } from '../physics/xpbd';
import type { Materials } from '../render/materials';
import { cyl, merge, orb, placed, spline, sweep } from '../scan/props';
import { kindOf, RIG, type ToothKind } from '../scan/teeth';

/* Dope sheets. Phases are 0..1; values are held per exposure. */
const IDLE = new Clip({
  by: [[0, 0], [0.45, -0.014], [0.6, -0.012]], sq: [[0, 1], [0.45, 0.978], [0.7, 0.99]],
  br: [[0, 0.02], [0.3, -0.03], [0.65, 0.035]], bw: [[0, 0], [0.4, 0.05], [0.75, -0.06]],
}, 30);
const RUN = new Clip({
  by: [[0, -0.045], [0.25, 0.055], [0.5, -0.045], [0.75, 0.055]],
  br: [[0, 0.13], [0.5, -0.13]], bw: [[0, 0.2], [0.5, -0.2]],
  bp: [[0, 0.27], [0.25, 0.16], [0.5, 0.27], [0.75, 0.16]], sq: [[0, 0.91], [0.25, 1.07], [0.5, 0.91], [0.75, 1.07]],
  lz: [[0, 0.31], [0.25, 0.02], [0.5, -0.33], [0.75, 0]], ly: [[0, 0.01], [0.25, 0], [0.5, 0.06], [0.75, 0.24]],
  rz: [[0, -0.33], [0.25, 0], [0.5, 0.31], [0.75, 0.02]], ry: [[0, 0.06], [0.25, 0.24], [0.5, 0.01], [0.75, 0]],
}, 8);
const RISE = new Clip({ sq: [[0, 1.17]], bp: [[0, -0.08]], lz: [[0, -0.14]], ly: [[0, 0.0]], rz: [[0, 0.1]], ry: [[0, 0.16]], by: [[0, 0.03]] }, 1);
const FALL = new Clip({
  sq: [[0, 1.02], [0.5, 0.97]], bp: [[0, 0.14]], br: [[0, 0.1], [0.5, -0.1]],
  lz: [[0, 0.2], [0.5, -0.16]], ly: [[0, 0.14], [0.5, 0.06]], rz: [[0, -0.16], [0.5, 0.2]], ry: [[0, 0.06], [0.5, 0.14]],
}, 4);
const LAND = new Clip({ sq: [[0, 0.68], [0.3, 0.84], [0.62, 1.09], [1, 1]], by: [[0, -0.13], [0.3, -0.06], [0.62, 0.03], [1, 0]] }, 5, false);
const DASH = new Clip({ sq: [[0, 0.86], [1, 0.95]], sp: [[0, 0.42], [1, 0.18]], bp: [[0, 0.62], [1, 0.4]], lz: [[0, -0.3]], ly: [[0, 0.22]], rz: [[0, -0.36]], ry: [[0, 0.28]] }, 3, false);

const hit = newHit(), down = new Vector3(0, -1, 0), a = V(), b = V(), c = V(), dir = V(), q1 = new Quaternion(), q2 = new Quaternion();

/** T. One continuous enamel skin over five bones; the legs are its roots, solved with two-bone IK. */
export class ToothT {
  group = new Group();
  yaw = 0;
  /** Stride phase, shared with the first-person bob and the footfalls. */
  stride = 0;
  onStep?: (left: boolean) => void;
  lampPos = V();
  lamp = new Group();
  neck = V();
  private skin: SkinnedMesh;
  private bones: Bone[];
  private mats: MeshStandardMaterial[];
  private clock = new ExposureClock(12);
  private p0 = restPose();
  private p1 = restPose();
  private pose = restPose();
  private landAt = -1;
  private dashAt = -1;
  private lastHalf = 0;
  private tails: { rope: Rope; skin: RopeSkin; mesh: Mesh }[] = [];
  private follow = new Group();
  private arm: { rope: Rope; skin: RopeSkin; mesh: Mesh };
  private sway = new Spring3();
  private shardMeshes: { mesh: Mesh; body: Body; seed: Vector3 }[] = [];
  private coil: Mesh;
  private stump: Mesh;
  private bulb: Mesh;
  private flash = 0;
  private restThigh: Vector3[];
  private restShin: Vector3[];
  private l1: number;
  private l2: number;

  constructor(scene: Scene, kit: Kit, private lib: Materials) {
    const g = kit.hero.clone(), P = g.getAttribute('position'), n = P.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i);
      const body = smooth(0.37, 0.53, y), left = smooth(0.05, -0.05, x), low = 1 - smooth(0.2, 0.35, y);
      const w = [body, (1 - body) * (1 - low) * left, (1 - body) * low * left, (1 - body) * (1 - low) * (1 - left), (1 - body) * low * (1 - left)];
      const o = [0, 1, 2, 3, 4].sort((u, v) => w[v] - w[u]).slice(0, 4);
      const t = o.reduce((s, k) => s + w[k], 0);
      o.forEach((k, j) => { si[i * 4 + j] = k; sw[i * 4 + j] = w[k] / t; });
    }
    g.setAttribute('skinIndex', new BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new BufferAttribute(sw, 4));
    // crown and roots are separate groups so the head can drop to a shadow proxy in first person
    const ix = g.index!, top: number[] = [], low: number[] = [];
    for (let i = 0; i < ix.count; i += 3) {
      const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)];
      (Math.min(...t.map((v) => P.getY(v))) > RIG.cervix + 0.02 ? top : low).push(...t);
    }
    g.setIndex([...top, ...low]);
    g.clearGroups(); g.addGroup(0, top.length, 0); g.addGroup(top.length, low.length, 1);

    const crownMat = lib.get('hero', { own: 'crown' }), rootMat = lib.get('hero', { own: 'root' });
    this.mats = [crownMat, rootMat];
    for (const m of this.mats) (lib.uniforms(m).uEye.value as Vector3).set(...RIG.eye);
    this.skin = new SkinnedMesh(g, this.mats);
    this.skin.castShadow = this.skin.receiveShadow = true; this.skin.frustumCulled = false;
    this.bones = Array.from({ length: 5 }, () => new Bone());
    const [hx, hy] = RIG.hip, [kx, ky] = RIG.knee, [tx, ty] = RIG.tip;
    this.bones[0].position.set(0, RIG.cervix, 0);
    [-1, 1].forEach((s, i) => { this.bones[1 + i * 2].position.set(s * hx, hy, 0); this.bones[2 + i * 2].position.set(s * kx, ky, 0.005); });
    this.restThigh = [-1, 1].map((s) => V(s * (kx - hx), ky - hy, 0.005).normalize());
    this.restShin = [-1, 1].map((s) => V(s * (tx - kx), ty - ky, 0.01).normalize());
    this.l1 = Math.hypot(kx - hx, ky - hy); this.l2 = Math.hypot(tx - kx, ty - ky);
    this.bones.forEach((k) => this.skin.add(k));
    this.skin.updateMatrixWorld(true);
    this.skin.bind(new Skeleton(this.bones));
    this.group.add(this.skin);

    // the extraction thread, still knotted round the neck
    const turns: [number, number, number][] = [];
    for (let i = 0; i <= 46; i++) { const t = i / 46, w = t * Math.PI * 2 * 3.1, r = 0.302 + 0.016 * Math.sin(i * 2.3); turns.push([Math.sin(w) * r * 1.06, 0.018 + (t - 0.5) * 0.1 + 0.012 * Math.sin(i * 1.7), Math.cos(w) * r * 0.9]); }
    this.coil = new Mesh(merge([sweep(spline(turns), 0.023, 150, 6), orb(0.062, 10).translate(-0.12, 0.02, -0.27), placed(orb(0.045, 8), xf(-0.05, 0.05, -0.285))]), lib.get('thread'));
    this.coil.castShadow = this.coil.receiveShadow = true;
    this.bones[0].add(this.coil);
    // seen only from inside the head: the stump you are standing on
    this.stump = new Mesh(orb(0.27, 22).scale(1, 0.42, 0.86).translate(0, -0.09, 0), rootMat); this.stump.receiveShadow = true; this.stump.visible = false;
    this.bones[0].add(this.stump);
    for (const [len, seg] of [[13, 0.095], [8, 0.085]]) {
      const skin = new RopeSkin(len, 0.02, 5), mesh = new Mesh(skin.geometry, lib.get('thread'));
      mesh.castShadow = true; mesh.frustumCulled = false;
      const rope = new Rope(len, seg); rope.gravity = -11; rope.damping = 0.93;
      this.follow.add(mesh); this.tails.push({ rope, skin, mesh });
    }
    { const skin = new RopeSkin(9, 0.018, 5), mesh = new Mesh(skin.geometry, lib.get('thread')); mesh.frustumCulled = false; mesh.castShadow = true; const rope = new Rope(9, 0.13); rope.pinned.add(8); rope.gravity = -9; this.arm = { rope, skin, mesh }; }

    // a grain-of-wheat bulb on a bent dressmaker's pin
    const pin = merge([
      sweep(spline([[0, -0.52, 0], [0, 0.02, 0], [0.02, 0.15, 0], [0.1, 0.2, 0], [0.17, 0.13, 0]]), (t) => 0.0135 * (t < 0.06 ? t / 0.06 + 0.1 : 1), 30, 7),
      placed(cyl(0.032, 0.026, 0.055, 10), xf(0.17, 0.1, 0)),
    ]);
    const wrap: [number, number, number][] = Array.from({ length: 28 }, (_, i) => [Math.sin(i * 1.3) * 0.024, -0.34 + i * 0.0075, Math.cos(i * 1.3) * 0.024]);
    const pm = new Mesh(pin, lib.get('steel')), wm = new Mesh(sweep(spline(wrap), 0.011, 90, 5), lib.get('thread'));
    this.bulb = new Mesh(orb(0.045, 14).scale(1, 1.5, 1).translate(0.17, 0.02, 0), new MeshBasicMaterial({ color: new Color(9, 4.6, 1.7) }));
    const glass = new Mesh(orb(0.062, 14).scale(1, 1.5, 1).translate(0.17, 0.02, 0), lib.get('glass'));
    pm.castShadow = true;
    this.lamp.add(pm, wm, this.bulb, glass);

    kit.shards.forEach((s) => {
      const mesh = new Mesh(s.geo.clone().translate(-s.seed.x, -s.seed.y, -s.seed.z), rootMat);
      mesh.castShadow = mesh.receiveShadow = true; mesh.visible = false; scene.add(mesh);
      const h = V(0.13, 0.13, 0.13), hull = [1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => V(x * h.x, y * h.y, z * h.z))));
      const body = new Body(0.5, h, hull); body.bounce = 0.42; body.friction = 0.45;
      this.shardMeshes.push({ mesh, body, seed: s.seed });
    });
    scene.add(this.group, this.follow, this.arm.mesh, this.lamp);
  }

  setDamage(d: number) { for (const m of this.mats) { const u = this.lib.uniforms(m); u.uDamage.value = d; } }
  land(speed: number) { if (speed > 5) this.landAt = this.clock.frame; }
  dash() { this.dashAt = this.clock.frame; }
  hurtFlash() { this.flash = 1; }

  place(p: Vector3, yaw: number) {
    this.yaw = yaw; this.group.position.copy(p); this.group.rotation.y = yaw; this.group.updateMatrixWorld(true);
    a.copy(p); a.y += 0.55;
    this.tails.forEach((t) => t.rope.reset(a)); this.arm.rope.reset(a);
    this.sway.x.copy(p).add(b.set(0.5, 1, 0)); this.sway.v.set(0, 0, 0);
  }

  visible(on: boolean) { this.group.visible = this.follow.visible = this.arm.mesh.visible = this.lamp.visible = on; }

  /** In first person the crown casts but is never drawn. */
  headProxy(on: boolean) {
    const m = this.mats[0];
    if (m.colorWrite === !on) return;
    m.colorWrite = m.depthWrite = !on;
    this.coil.visible = !on; this.stump.visible = on;
  }

  shatter(solver: Solver, v: Vector3) {
    this.group.visible = this.follow.visible = false;
    q1.setFromAxisAngle(a.set(0, 1, 0), this.yaw);
    for (const s of this.shardMeshes) {
      s.mesh.visible = true;
      s.body.q.copy(q1); s.body.p.copy(s.seed).applyQuaternion(q1).add(this.group.position);
      dir.copy(s.seed).setY(s.seed.y - 0.4).applyQuaternion(q1).multiplyScalar(5.5).add(b.set((Math.random() - 0.5) * 3, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 3)).addScaledVector(v, 0.35);
      s.body.v.copy(dir); s.body.w.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22);
      s.body.asleep = false; s.body.still = 0;
      if (!solver.bodies.includes(s.body)) solver.bodies.push(s.body);
    }
  }
  exposeShards() { for (const s of this.shardMeshes) if (s.mesh.visible) { s.mesh.position.copy(s.body.p); s.mesh.quaternion.copy(s.body.q); } }
  mend(solver: Solver) {
    solver.remove(this.shardMeshes.map((s) => s.body));
    this.shardMeshes.forEach((s) => (s.mesh.visible = false));
    this.visible(true);
  }

  update(dt: number, ch: Character, w: PhysWorld, o: { wantYaw: number | null; first: boolean; lookYaw: number; frozen: boolean }) {
    const speed = Math.hypot(ch.vel.x, ch.vel.z);
    if (o.first) this.yaw = o.lookYaw;
    else if (o.wantYaw !== null) this.yaw += angDelta(this.yaw, o.wantYaw) * (1 - Math.exp(-15 * dt));
    this.group.position.copy(ch.pos);
    this.stride += (speed * dt) / 2.25;
    this.flash = Math.max(0, this.flash - dt * 2.2);
    if (ch.grounded && speed > 1) {
      const half = Math.floor(this.stride * 2);
      if (half !== this.lastHalf) { this.lastHalf = half; this.onStep?.(half % 2 === 0); }
    }

    if (this.clock.tick(dt)) this.expose(ch, w, speed, o);
    this.ropes(dt, ch);
  }

  /** One held pose. */
  private expose(ch: Character, w: PhysWorld, speed: number, o: { lookYaw: number; frozen: boolean }) {
    const f = this.clock.frame, P = this.pose;
    const dash = f - this.dashAt;
    if (dash >= 0 && dash < 3 && this.dashAt >= 0) DASH.sample(dash / 3, P);
    else if (!ch.grounded && ch.airTime > 0.05) (ch.vel.y > 2 ? RISE : FALL).sample(f / 4, P);
    else {
      IDLE.sample(f / 30, this.p0); RUN.sample(this.stride, this.p1);
      mixPose(this.p0, this.p1, smooth(0.4, 3.6, speed), P);
      const l = f - this.landAt;
      if (this.landAt >= 0 && l < 5) { LAND.sample(l / 5, this.p1); P.sq *= this.p1.sq; P.by += this.p1.by; }
    }
    // registration error: no two exposures of a hand-posed puppet line up exactly
    const j = (k: number) => noise3(f * 1.7, k * 9.1, 3) * 0.018;
    this.group.rotation.set(0, this.yaw, 0);
    this.group.updateMatrixWorld(true);

    const ground = [0, 0], calm = ch.grounded ? 1 - smooth(2.5, 6, speed) : 0;
    const feet = [-1, 1].map((s, i) => {
      const F = V(s * RIG.tip[0], RIG.tip[1] + (i ? P.ry : P.ly), i ? P.rz : P.lz);
      if (ch.grounded) {
        a.copy(F).setY(0.45).applyMatrix4(this.group.matrixWorld);
        if (w.raycast(a, down, 0.85, hit)) ground[i] = clamp(0.45 - hit.d, -0.22, 0.24) * (0.35 + 0.65 * calm);
        F.y += ground[i];
      }
      return F;
    });
    const sink = Math.min(0, ground[0], ground[1]) * 0.8;
    const turn = calm * clamp(angDelta(this.yaw, o.lookYaw) , -0.55, 0.55) * 0.6;

    const body = this.bones[0];
    body.position.set(0, RIG.cervix + P.by + sink + (P.sq - 1) * 0.12, 0);
    body.rotation.set(P.bp + j(1), P.bw + turn + j(2), P.br + j(3));
    const thin = 1 / Math.sqrt(P.sq);
    body.scale.set(thin, P.sq, thin * (1 + P.sp));

    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const hip = a.set(s * RIG.hip[0], 0, 0).applyQuaternion(body.quaternion).add(body.position);
      const F = feet[i];
      dir.subVectors(F, hip);
      let d = dir.length();
      const reach = (this.l1 + this.l2) * 0.995;
      if (d > reach) { F.copy(hip).addScaledVector(dir, reach / d); d = reach; }
      d = Math.max(d, 0.1); dir.normalize();
      const x = clamp((this.l1 ** 2 - this.l2 ** 2 + d * d) / (2 * d), -this.l1, this.l1);
      const y = Math.sqrt(Math.max(0, this.l1 ** 2 - x * x));
      // knees splay outward and forward, bow-legged
      b.set(s * 0.85, 0.1, 0.5); b.addScaledVector(dir, -b.dot(dir)).normalize();
      const knee = c.copy(hip).addScaledVector(dir, x).addScaledVector(b, y);
      const thigh = this.bones[1 + i * 2], shin = this.bones[2 + i * 2];
      thigh.position.copy(hip); shin.position.copy(knee);
      thigh.quaternion.copy(q1.setFromUnitVectors(this.restThigh[i], b.subVectors(knee, hip).normalize()));
      shin.quaternion.copy(q2.setFromUnitVectors(this.restShin[i], b.subVectors(F, knee).normalize()));
    }
    this.skin.updateMatrixWorld(true);
    const glow = 1.5 + 0.5 * Math.sin(f * 0.9) + this.flash * 7;
    for (const m of this.mats) this.lib.uniforms(m).uGlow.value = glow;

    this.follow.position.copy(this.group.position);
    this.tails.forEach((t) => t.skin.update(t.rope.p, this.group.position, 0.35));
  }

  private ropes(dt: number, ch: Character) {
    this.neck.set(-0.12, 0.02, -0.29).applyMatrix4(this.bones[0].matrixWorld);
    // between exposures the body matrix is held, so carry the anchor with the root
    this.neck.add(a.subVectors(this.group.position, b.setFromMatrixPosition(this.skin.matrixWorld)));
    const floor = ch.grounded ? ch.pos.y + 0.03 : -1e9;
    a.copy(ch.pos).setY(ch.pos.y + 0.74);
    for (const t of this.tails) {
      t.rope.p[0].copy(this.neck); t.rope.o[0].copy(this.neck);
      if (t.rope.p[1].distanceToSquared(this.neck) > 9) t.rope.reset(this.neck);
      t.rope.step(Math.min(dt, 1 / 40), 7, (p) => {
        const dx = p.x - a.x, dy = p.y - a.y, dz = p.z - a.z, l = Math.hypot(dx, dy, dz);
        if (l < 0.41 && l > 1e-4) { const k = 0.41 / l; p.set(a.x + dx * k, a.y + dy * k, a.z + dz * k); }
        if (p.y < floor) p.y = floor;
      });
    }
  }

  /** Carried lamp: spring-held at the shoulder in third person, a swaying viewmodel in first. */
  carry(dt: number, t: number, cam: { pos: Vector3; q: Quaternion }, blend: number) {
    const s = Math.sin(this.yaw), k = Math.cos(this.yaw);
    const bob = Math.abs(Math.sin(this.stride * Math.PI * 2));
    a.set(-0.56, 0.98 + Math.sin(t * 1.7) * 0.03 + bob * 0.03, 0.3);
    const third = b.set(a.x * k + a.z * s, a.y, -a.x * s + a.z * k).add(this.group.position);
    c.set(0.36 + Math.sin(this.stride * Math.PI * 2) * 0.014, -0.19 - bob * 0.018, -0.74).applyQuaternion(cam.q).add(cam.pos);
    const e = blend * blend * (3 - 2 * blend);
    third.lerp(c, e);
    if (this.sway.x.distanceToSquared(third) > 16) this.sway.x.copy(third);
    const n = Math.max(1, Math.ceil(dt * 120));
    for (let i = 0; i < n; i++) this.sway.step(third, 13 + e * 17, 0.62 + e * 0.16, dt / n);
    this.lamp.position.copy(this.sway.x);
    a.copy(this.sway.v).multiplyScalar(-0.035);
    q1.setFromAxisAngle(c.set(0, 1, 0), this.yaw + Math.PI * 0.5);
    this.lamp.quaternion.copy(q1).slerp(cam.q, e);
    q2.set(clamp(a.z, -0.3, 0.3), 0, clamp(-a.x, -0.3, 0.3), 1).normalize();
    this.lamp.quaternion.premultiply(q2);
    this.lamp.scale.setScalar(1 - 0.32 * e);
    this.lamp.updateMatrixWorld(true);
    this.lampPos.set(0.17, 0.02, 0).applyMatrix4(this.lamp.matrixWorld);

    const R = this.arm.rope;
    R.p[0].copy(this.neck); R.p[0].y += 0.02;
    R.p[8].set(0, -0.3, 0).applyMatrix4(this.lamp.matrixWorld);
    R.o[0].copy(R.p[0]); R.o[8].copy(R.p[8]);
    if (R.p[4].distanceToSquared(R.p[0]) > 9) for (let i = 1; i < 8; i++) { R.p[i].lerpVectors(R.p[0], R.p[8], i / 8); R.o[i].copy(R.p[i]); }
    R.step(Math.min(dt, 1 / 40), 9);
    this.arm.skin.update(R.p);
  }

  flicker(on: number) { (this.bulb.material as MeshBasicMaterial).color.setRGB(9 * on, 4.6 * on, 1.7 * on); }
}

/** The teeth she has lost, strung on your thread and dragged clattering behind you. */
export class Beads {
  letters: string[] = [];
  onClack?: (p: Vector3, v: number) => void;
  private inst: Record<ToothKind, InstancedMesh>;
  private rope = new Rope(21, 0.33);
  private skin = new RopeSkin(21, 0.018, 4);
  private line: Mesh;
  private clock = new ExposureClock(24);
  private m = new Matrix4();
  private floor = new Float32Array(21).fill(-1e9);
  private turn = 0;
  private quiet = 0;
  constructor(scene: Scene, kit: Kit, lib: Materials) {
    this.inst = Object.fromEntries((Object.keys(kit.tooth) as ToothKind[]).map((k) => {
      const m = new InstancedMesh(kit.tooth[k], lib.get('tooth'), 6);
      m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
      return [k, m];
    })) as unknown as Record<ToothKind, InstancedMesh>;
    this.line = new Mesh(this.skin.geometry, lib.get('thread'));
    this.line.frustumCulled = false; this.line.visible = false;
    scene.add(this.line);
    this.rope.damping = 0.94;
  }
  set(letters: string[], at: Vector3) { this.letters = [...letters]; this.rope.reset(at); }
  add(l: string) { this.letters.push(l); const n = this.letters.length; this.rope.p[n].copy(this.rope.p[n - 1]); this.rope.o[n].copy(this.rope.p[n]); }
  update(dt: number, neck: Vector3, w: PhysWorld, show: boolean) {
    const n = this.letters.length, R = this.rope;
    this.line.visible = show && n > 0;
    for (const k in this.inst) this.inst[k as ToothKind].visible = show && n > 0;
    if (!n) return;
    if (R.p[1].distanceToSquared(neck) > 60) R.reset(neck);
    R.p[0].copy(neck); R.o[0].copy(neck);
    // refresh a few floor heights per frame rather than all of them
    for (let i = 0; i < 5; i++) {
      this.turn = (this.turn % n) + 1;
      a.copy(R.p[this.turn]); a.y += 0.45;
      this.floor[this.turn] = w.raycast(a, down, 3, hit) ? a.y - hit.d + 0.13 : -1e9;
    }
    this.quiet -= dt;
    R.step(Math.min(dt, 1 / 40), 6, (p, i) => {
      if (i > n) { p.copy(R.p[n]); return; }
      const f = this.floor[i];
      if (p.y < f) {
        const v = R.o[i].y - p.y;
        if (v > 0.07 && this.quiet <= 0) { this.quiet = 0.07; this.onClack?.(p, v); }
        p.y = f; R.o[i].x += (p.x - R.o[i].x) * 0.3; R.o[i].z += (p.z - R.o[i].z) * 0.3;
      }
    });
    if (!this.clock.tick(dt)) return;
    for (let i = n + 1; i < 21; i++) R.p[i].copy(R.p[n]);
    this.skin.update(R.p);
    const count: Record<string, number> = {};
    this.letters.forEach((l, i) => {
      const k = kindOf(l), at = R.p[i + 1];
      dir.subVectors(R.p[i], at);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      q1.setFromUnitVectors(a.set(0, 1, 0), dir.normalize());
      q2.setFromAxisAngle(a, i * 2.4 + noise3(i, this.clock.frame * 0.2, 0) * 0.5);
      this.m.compose(b.copy(at), q1.multiply(q2), c.setScalar(0.42));
      const j = count[k] ?? 0; count[k] = j + 1;
      this.inst[k].setMatrixAt(j, this.m);
    });
    for (const k in this.inst) { const m = this.inst[k as ToothKind]; m.count = count[k] ?? 0; m.instanceMatrix.needsUpdate = true; }
  }
}
