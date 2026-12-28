import { Bone, BufferAttribute, BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector2, Vector3, type Material } from 'three';
import { clamp, clamp01, damp, dampAngle, lerp, makeRng, noise3, smooth, wrapAngle } from '../core/math';
import { LY, lathe, mergeGeo, rbox, toBuffer, tube, type Geo } from '../geo/kit';
import { cone, ell, smin, surfaceNets, type Sdf } from '../geo/sdf';
import { fractureShell } from '../geo/voronoi';
import { Controller, MOVE, type MoveInput } from '../physics/controller';
import { ClothSim } from '../physics/xpbd';
import { FLAME, U } from '../render/scan';
import type { Ctx, Harm, Mats, PlayerPort } from '../types';
import { ShardSet, SLIPC, CHALK } from './entities';
import { B, BONES, bodyRig, headGeo } from './figure';

type K3 = [number, number, number];
type Track = Partial<Record<string, K3[]>>;
interface Clip { n: number; loop: boolean; t: Track; y?: number[] }

/* ---------------- keyframes. Curves are smooth; the camera only ever samples them on an exposure. */
const X = (...a: number[]): K3[] => a.map((v) => [v, 0, 0]);
const Z = (z: number, ...a: number[]): K3[] => a.map((v) => [v, 0, z]);
const off = (k: K3[], n: number): K3[] => k.map((_, i) => k[(i + n) % k.length]);
const mir = (k: K3[]): K3[] => k.map(([x, y, z]) => [x, -y, -z]);
const legF = X(-0.92, -0.62, -0.12, 0.42, 0.78, 0.5, -0.3, -0.88), shinF = X(0.12, 0.5, 0.36, 0.22, 0.48, 1.35, 1.55, 0.72), footF = X(-0.28, 0.05, 0.08, 0.2, 0.55, 0.55, 0.2, -0.15);
const armF = Z(-0.42, 0.95, 0.62, 0.1, -0.5, -0.92, -0.6, 0.05, 0.62), foreF = X(-0.5, -0.62, -0.8, -1.0, -1.15, -1.0, -0.8, -0.6);
const one = (k: K3): K3[] => [k];
const CLIP: Record<string, Clip> = {
  run: { n: 8, loop: true, y: [-0.02, -0.05, -0.005, 0.03, -0.02, -0.05, -0.005, 0.03], t: { legL: legF, shinL: shinF, footL: footF, legR: off(legF, 4), shinR: off(shinF, 4), footR: off(footF, 4), armL: armF, foreL: foreF, armR: mir(off(armF, 4)), foreR: off(foreF, 4), spine: [[0.14, 0.12, 0], [0.18, 0.06, 0.03], [0.14, 0, 0], [0.12, -0.06, -0.03], [0.14, -0.12, 0], [0.18, -0.06, -0.03], [0.14, 0, 0], [0.12, 0.06, 0.03]], chest: [[0.05, -0.2, 0], [0.05, -0.1, 0], [0.05, 0, 0], [0.05, 0.1, 0], [0.05, 0.2, 0], [0.05, 0.1, 0], [0.05, 0, 0], [0.05, -0.1, 0]], head: [[-0.12, 0.1, 0.04], [-0.06, 0.05, 0.02], [-0.12, 0, 0], [-0.16, -0.05, -0.02], [-0.12, -0.1, -0.04], [-0.06, -0.05, -0.02], [-0.12, 0, 0], [-0.16, 0.05, 0.02]] } },
  idle: { n: 16, loop: true, y: [0, -0.004, -0.008, -0.01, -0.012, -0.01, -0.006, 0, 0, -0.004, -0.008, -0.01, -0.012, -0.01, -0.006, 0], t: { armL: Z(-0.5, 0.06, 0.05, 0.04, 0.03, 0.04, 0.05, 0.06, 0.06), foreL: X(-0.25, -0.27, -0.3, -0.27), armR: mir(Z(-0.5, 0.05, 0.04)), foreR: X(-0.25, -0.28), chest: X(0.0, 0.02, 0.035, 0.02), head: [[0.02, 0.0, 0.05], [0.02, 0.05, 0.05], [0.0, 0.16, 0.04], [0.0, 0.2, 0.03], [0.02, 0.18, 0.04], [0.02, 0.02, 0.05], [0.03, -0.12, 0.06], [0.02, -0.14, 0.06]], legL: X(-0.03), shinL: X(0.05), legR: X(0.02), shinR: X(0.04) } },
  jump: { n: 1, loop: false, t: { legL: one([-0.95, 0, 0.05]), shinL: one([1.35, 0, 0]), footL: one([0.4, 0, 0]), legR: one([0.28, 0, 0]), shinR: one([0.6, 0, 0]), footR: one([0.6, 0, 0]), armL: one([-1.9, 0, 0.2]), foreL: one([-0.5, 0, 0]), armR: one([-1.4, 0, -0.2]), foreR: one([-0.6, 0, 0]), spine: one([-0.08, 0, 0]), head: one([-0.22, 0, 0]) } },
  fall: { n: 4, loop: true, t: { legL: X(-0.5, -0.56, -0.5, -0.44), shinL: X(0.7, 0.62, 0.7, 0.78), legR: X(0.1, 0.18, 0.1, 0.02), shinR: X(0.55, 0.6, 0.55, 0.5), armL: [[-0.5, 0, 1.0], [-0.3, 0, 1.15], [-0.5, 0, 1.0], [-0.7, 0, 0.85]], foreL: X(-0.5, -0.4), armR: [[-0.5, 0, -1.0], [-0.7, 0, -0.85], [-0.5, 0, -1.0], [-0.3, 0, -1.15]], foreR: X(-0.5, -0.4), spine: X(0.12), head: X(0.18, 0.22) } },
  land: { n: 1, loop: false, y: [-0.17], t: { legL: one([-1.15, 0, 0.12]), shinL: one([1.85, 0, 0]), footL: one([-0.6, 0, 0]), legR: one([-1.05, 0, -0.12]), shinR: one([1.8, 0, 0]), footR: one([-0.6, 0, 0]), armL: one([0.5, 0, 0.35]), foreL: one([-0.4, 0, 0]), armR: one([0.5, 0, -0.35]), foreR: one([-0.4, 0, 0]), spine: one([0.4, 0, 0]), head: one([-0.2, 0, 0]) } },
  dash: { n: 1, loop: false, t: { hips: one([0.62, 0, 0]), legL: one([0.55, 0, 0]), shinL: one([0.35, 0, 0]), legR: one([0.85, 0, 0]), shinR: one([0.6, 0, 0]), armL: one([1.4, 0, -0.35]), foreL: one([-0.1, 0, 0]), armR: one([1.2, 0, 0.35]), foreR: one([-0.1, 0, 0]), spine: one([0.18, 0, 0]), head: one([-0.55, 0, 0]) } },
};
function key(k: K3[], n: number, ph: number, loop: boolean, o: number[]) {
  const L = k.length;
  if (L === 1) { o[0] = k[0][0]; o[1] = k[0][1]; o[2] = k[0][2]; return; }
  const t = ((Math.floor(ph * n) / n) % 1) * L, i = Math.floor(t), f = t - i, g = (j: number) => k[loop ? (j + L) % L : clamp(j, 0, L - 1)];
  const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
  for (let q = 0; q < 3; q++) o[q] = 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f);
}

const V = new Vector3(), W = new Vector3(), P = new Vector3(), D = new Vector3(), Q = new Quaternion(), QP = new Quaternion(), DOWN = new Vector3(0, -1, 0);

/** Analytic two-bone IK. Rest pose bones carry no rotation, so child offsets double as rest directions. */
function limb(up: Bone, lo: Bone, end: Bone, target: Vector3, pole: Vector3) {
  const a = new Vector3(), par = up.parent!;
  up.getWorldPosition(a); par.getWorldQuaternion(QP);
  const sc = par.getWorldScale(new Vector3()).y, l1 = lo.position.length() * sc, l2 = end.position.length() * sc;
  const dir = new Vector3().subVectors(target, a), d = clamp(dir.length(), Math.abs(l1 - l2) + 0.004, l1 + l2 - 0.004);
  dir.normalize();
  const k = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize(), ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const el = a.clone().addScaledVector(dir, l1 * ca).addScaledVector(k, l1 * Math.sqrt(1 - ca * ca)), t = a.clone().addScaledVector(dir, d);
  up.quaternion.setFromUnitVectors(V.copy(lo.position).normalize(), W.subVectors(el, a).normalize().applyQuaternion(Q.copy(QP).invert()));
  QP.multiply(up.quaternion);
  lo.quaternion.setFromUnitVectors(V.copy(end.position).normalize(), W.subVectors(t, el).normalize().applyQuaternion(Q.copy(QP).invert()));
  up.updateMatrixWorld(true);
}

const COBALT: K3 = [0.1, 0.19, 0.62];

function lampGeo(): Geo {
  const bowl = lathe([[0, 0], [0.045, 0], [0.07, 0.014], [0.088, 0.045], [0.09, 0.062], [0.08, 0.063], [0.072, 0.046], [0.045, 0.024], [0, 0.02]], { seg: 20, amp: 0.004, freq: 14, seed: 4 });
  for (let i = 0; i < bowl.pos.length; i += 3) { const z = bowl.pos[i + 2], x = bowl.pos[i]; if (z > 0.03) { const k = smooth(0.03, 0.09, z); bowl.pos[i + 2] += k * 0.045 * (1 - Math.min(1, Math.abs(x) / 0.07)); bowl.pos[i + 1] += k * 0.008; } }
  return mergeGeo([bowl, tube([new Vector3(0, 0.03, 0.05), new Vector3(0, 0.055, 0.09), new Vector3(0, 0.085, 0.105)], 0.008, { rad: 6, amp: 0, seg: 5 })]);
}

/** Ribbon of dyed muslin: a three-wide Verlet cloth, simulated in the world, exposed in the figure's own space. */
class Ribbon {
  readonly sim: ClothSim;
  readonly mesh: Mesh;
  private readonly geo: BufferGeometry;
  private readonly nx = 3;
  constructor(mat: Material, readonly at: Vector3, len: number, seed: number) {
    const ny = 11, nx = this.nx;
    this.sim = new ClothSim(nx, ny, (u, v, o) => o.set(at.x + (u - 0.5) * 0.085, at.y - v * len, at.z), (_i, j) => j === 0, 1);
    const n = nx * ny, uv = new Float32Array(n * 2), idx: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { uv[(j * nx + i) * 2] = i * 0.05; uv[(j * nx + i) * 2 + 1] = (j / ny) * len; if (i + 1 < nx && j + 1 < ny) { const q = j * nx + i; idx.push(q, q + nx, q + 1, q + 1, q + nx, q + nx + 1); } }
    this.geo = toBuffer({ pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv, idx: Uint32Array.from(idx) }, { l: LY.CLOTH, c: COBALT, sss: 0.9, uv: 2.4 }, seed);
    (this.geo.getAttribute('position') as BufferAttribute).setUsage(DynamicDrawUsage);
    this.mesh = new Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  teleport(p: Vector3) { const x = this.sim.x; const ox = p.x - x[3], oy = p.y - x[4], oz = p.z - x[5]; for (let i = 0; i < x.length; i += 3) { x[i] += ox; x[i + 1] += oy; x[i + 2] += oz; } this.sim['px'].set(x); }
  step(dt: number, anchor: Vector3, side: Vector3, caps: { a: Vector3; b: Vector3; r: number; v: Vector3 }[], wind: Vector3) {
    const x = this.sim.x, px = this.sim['px'];
    for (let i = 0; i < this.nx; i++) for (let c = 0; c < 3; c++) { const v = anchor.getComponent(c) + side.getComponent(c) * (i - 1) * 0.043; x[i * 3 + c] = v; px[i * 3 + c] = v; }
    this.sim.step(dt, 11, wind, 0.8, caps, 5);
  }
  expose(root: Vector3) { const a = this.geo.getAttribute('position') as BufferAttribute, x = this.sim.x; for (let i = 0; i < a.count; i++) a.setXYZ(i, x[i * 3] - root.x, x[i * 3 + 1] - root.y, x[i * 3 + 2] - root.z); a.needsUpdate = true; this.geo.computeVertexNormals(); }
}

/** No. 6. */
export class Player implements PlayerPort {
  readonly body = new Controller();
  moisture = 1;
  alive = true;
  dashing = false;
  readonly chest = new Vector3();
  readonly group = new Group();
  readonly root = new Group();
  readonly mesh: SkinnedMesh;
  readonly arm: SkinnedMesh;
  readonly head: Mesh;
  readonly bones: Bone[];
  readonly lampPos = new Vector3();
  readonly shown = new Vector3();
  yaw = Math.PI;
  /** why the last figure broke */
  cause: Harm = 'dry';
  deadT = 0;
  dryT = 0;
  flatT = 9;
  invuln = 0;
  smear = 0;
  drain = 0.0032;
  melt = 0;
  onDeath: (k: Harm) => void = () => {};
  private readonly pose = new Float32Array(BONES.length * 3);
  private readonly want = new Float32Array(BONES.length * 3);
  private hip = 0;
  private phase = 0;
  private landT = 9;
  private landK = 0;
  private readonly sq = new Vector3(1, 1, 1);
  private readonly lamp: Mesh;
  private readonly flame: Mesh;
  private readonly vm = new Group();
  private readonly vmFlame: Mesh;
  private readonly vmLamp: Group;
  private readonly vmLag = new Vector2();
  private vmPull = 0;
  private readonly rib: Ribbon[];
  private readonly scarf: Mesh;
  private readonly tag: { g: Group; cur: Vector3; prev: Vector3; len: number }[] = [];
  private readonly shadowOnly = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  private fp = false;
  private hidden = false;
  private shards: ShardSet | null = null;
  private readonly lampSway = new Vector3();
  private readonly lampSwayV = new Vector3();
  private readonly lastV = new Vector3();
  private lastDry = false;

  constructor(private readonly mats: Mats) {
    const R = bodyRig(), n = R.g.pos.length / 3;
    const isArm = (v: number) => { let b = 0, w = 0; for (let j = 0; j < 4; j++) if (R.sw[v * 4 + j] > w) { w = R.sw[v * 4 + j]; b = R.si[v * 4 + j]; } return b === B.armR || b === B.foreR || b === B.handR; };
    const ia: number[] = [], ib: number[] = [];
    for (let i = 0; i < R.g.idx.length; i += 3) { const t = [R.g.idx[i], R.g.idx[i + 1], R.g.idx[i + 2]]; (t.every(isArm) ? ia : ib).push(...t); }
    const geo = toBuffer(R.g, { l: LY.WET, sss: 0.5, v: 0.1, uv: 2.2 }, 6);
    geo.setAttribute('skinIndex', new Uint16BufferAttribute(R.si, 4)); geo.setAttribute('skinWeight', new Float32BufferAttribute(R.sw, 4));
    const surf = geo.getAttribute('aSurf') as BufferAttribute;
    for (let i = 0; i < n; i++) { const y = R.g.pos[i * 3 + 1], x = Math.abs(R.g.pos[i * 3]); surf.setY(i, x > 0.3 || y < 0.12 ? 0.85 : 0.45); }
    const gArm = geo.clone(); gArm.setIndex(ia); geo.setIndex(ib);
    this.bones = BONES.map((d) => { const b = new Bone(); b.name = d.name; return b; });
    BONES.forEach((d, i) => { const p = d.parent >= 0 ? BONES[d.parent] : { x: 0, y: 0, z: 0 }; this.bones[i].position.set(d.x - p.x, d.y - p.y, d.z - p.z); if (d.parent >= 0) this.bones[d.parent].add(this.bones[i]); });
    this.root.add(this.bones[0]); this.root.updateMatrixWorld(true);
    const sk = new Skeleton(this.bones);
    this.mesh = new SkinnedMesh(geo, mats.actor); this.arm = new SkinnedMesh(gArm, mats.actor);
    for (const m of [this.mesh, this.arm]) { m.bind(sk, new Matrix4()); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.root.add(m); }

    const hg = headGeo(), hb = toBuffer(hg, { l: LY.WET, sss: 0.42, v: 0.08, uv: 2.2 }, 6), tint = hb.getAttribute('aTint') as BufferAttribute;
    for (let i = 0; i < tint.count; i++) {
      const x = hg.pos[i * 3], y = hg.pos[i * 3 + 1], z = hg.pos[i * 3 + 2];
      const e = Math.min(Math.hypot(x - 0.077, y - 0.249), Math.hypot(x + 0.08, y - 0.243)), depth = 0.205 - z;
      if (z > 0.05 && e < 0.036 && depth > 0.008) { const k = 1 - 0.93 * smooth(0.036, 0.026, e) * smooth(0.0, 0.03, depth); tint.setXYZ(i, tint.getX(i) * k, tint.getY(i) * k, tint.getZ(i) * k); }
      if (z > 0.1 && Math.abs(y - 0.125) < 0.013 && Math.abs(x) < 0.04) tint.setXYZ(i, 0.25, 0.22, 0.22);
    }
    this.head = new Mesh(hb, mats.actor); this.head.castShadow = this.head.receiveShadow = true;
    this.bones[B.head].add(this.head);

    const ring = tube([[0.095, 0], [0.07, 0.075], [0, 0.1], [-0.07, 0.075], [-0.095, 0], [-0.07, -0.07], [0, -0.09], [0.07, -0.07]].map(([x, z], i) => new Vector3(x, 0.0 + Math.sin(i * 2.1) * 0.008, z)), 0.034, { closed: true, rad: 8, amp: 0.006, freq: 12, seg: 30, strands: 2, twist: 24 });
    this.scarf = new Mesh(toBuffer(ring, { l: LY.CLOTH, c: COBALT, sss: 0.4, uv: 2.4 }, 2), mats.scan); this.scarf.castShadow = true; this.scarf.position.set(0, 0.015, 0);
    this.bones[B.head].add(this.scarf);
    this.rib = [new Ribbon(mats.cloth, new Vector3(0.03, 0.85, -0.09), 0.62, 1), new Ribbon(mats.cloth, new Vector3(-0.035, 0.85, -0.085), 0.5, 2)];
    this.rib.forEach((r) => this.group.add(r.mesh));

    // string and tag through the crown loop: a three-joint spring bone
    let par: Group | Mesh = this.head;
    const paper = toBuffer(rbox(0.085, 0.12, 0.012, { r: 0.006, seg: 0.05, amp: 0.002, freq: 20 }), { l: LY.CLOTH, c: [1.8, 1.75, 1.6], uv: 3, sss: 0.7 });
    const cord = toBuffer(tube([new Vector3(0, 0, 0), new Vector3(0, -0.035, 0), new Vector3(0, -0.07, 0)], 0.0065, { rad: 5, amp: 0, seg: 4 }), { l: LY.CLOTH, c: [0.8, 0.7, 0.55] });
    for (let i = 0; i < 3; i++) {
      const g = new Group(); g.position.set(0, i ? -0.07 : 0.455, 0); par.add(g); par = g;
      const c = new Mesh(cord, mats.scan); c.castShadow = true; g.add(c);
      if (i === 2) { const t = new Mesh(paper, mats.scan); t.position.y = -0.13; t.castShadow = true; g.add(t); }
      this.tag.push({ g, cur: new Vector3(), prev: new Vector3(), len: i === 2 ? 0.17 : 0.07 });
    }

    // the lamp: a pinch pot with a wick
    const lg = toBuffer(lampGeo(), { l: LY.DRY, c: [0.8, 0.6, 0.45], sss: 0.8, uv: 2 }, 3), fg = new PlaneGeometry(0.62, 1.25, 1, 8).translate(0, 0.52, 0);
    this.lamp = new Mesh(lg, mats.scan); this.lamp.castShadow = false; this.lamp.position.set(-0.01, 0.012, 0.045);
    this.flame = new Mesh(fg, mats.flame); this.flame.scale.setScalar(0.15); this.flame.position.set(0, 0.082, 0.105); this.lamp.add(this.flame);
    this.bones[B.handR].add(this.lamp);

    // first-person viewmodel: forearm, mitten, lamp
    const fa = cone(-0.13, -0.46, -0.3, -0.012, -0.1, -0.03, 0.056, 0.043), parts: Sdf[] = [ell(0, -0.036, 0, 0.066, 0.03, 0.064), cone(-0.035, -0.04, 0.04, -0.044, 0.012, 0.092, 0.018, 0.014), cone(0, -0.04, 0.05, 0, 0.012, 0.102, 0.018, 0.014), cone(0.034, -0.04, 0.04, 0.043, 0.012, 0.088, 0.018, 0.014), cone(0.05, -0.036, -0.012, 0.096, 0.03, 0.012, 0.02, 0.015)];
    const vg = surfaceNets((x, y, z) => { const t = (y + 0.46) / 0.36; let d = fa(x, y, z) - 0.006 * Math.cos((t * 7 + Math.atan2(z, x) / 6.283) * 6.283); for (const f of parts) d = smin(d, f(x, y, z), 0.028); return d; }, [-0.24, -0.56, -0.4], [0.16, 0.07, 0.15], 0.0125);
    const va = new Mesh(toBuffer(vg, { l: LY.WET, sss: 0.75, uv: 2.4 }, 6), mats.actor);
    this.vmLamp = new Group();
    const vl = new Mesh(lg, mats.scan); vl.position.y = -0.012; this.vmLamp.add(vl);
    this.vmFlame = new Mesh(fg, mats.flame); this.vmFlame.scale.setScalar(0.155); this.vmFlame.position.set(0, 0.07, 0.105); this.vmLamp.add(this.vmFlame);
    this.vm.add(va, this.vmLamp); this.vm.traverse((o) => { o.frustumCulled = false; o.receiveShadow = true; }); this.vm.visible = false;
    this.group.add(this.root, this.vm);
  }

  spawn(p: Vector3, yaw: number, c: Ctx | null) {
    this.body.teleport(p.x, p.y + 0.05, p.z); this.yaw = yaw; this.alive = true; this.moisture = Math.max(this.moisture, 0.85);
    this.dryT = 0; this.flatT = 9; this.invuln = 1.2; this.deadT = 0; this.melt = 0; this.smear = 0; this.landT = 9; this.cause = 'dry';
    U.uMelt.value.set(0, 0, 0, 0);
    if (this.shards && c) { this.shards.retire(c.solver); this.shards.mesh.removeFromParent(); this.shards.mesh.geometry.dispose(); }
    this.shards = null; this.root.visible = true; this.hidden = false; this.pose.fill(0);
    this.rib.forEach((r) => { r.mesh.visible = true; r.teleport(V.copy(p).add(W.set(0, 0.86, 0))); });
    this.tag.forEach((t) => { t.cur.copy(p); t.cur.y += 1.2; t.prev.copy(t.cur); });
    this.shown.copy(this.body.pos);
    this.setFp(this.fp, true);
  }

  wet(d: number) { this.moisture = Math.min(1, this.moisture + d); }
  harm(amount: number, kind: Harm, from: Vector3 | null) {
    if (!this.alive) return;
    if (kind === 'fire' || kind === 'slip' || kind === 'fall') { this.die(kind); return; }
    if (kind === 'press') {
      if (this.invuln > 0) return;
      this.invuln = 1.5; this.flatT = 0; this.body.vel.set(0, 0, 0); this.body.dashT = 0;
      if (from) { V.subVectors(this.body.pos, from).setY(0); if (V.lengthSq() < 0.01) V.set(1, 0, 0); this.body.vel.copy(V.normalize().multiplyScalar(2.4)); }
      if (this.moisture < 0.04) { this.die('press'); return; }
    }
    this.moisture = Math.max(0, this.moisture - amount);
  }

  private die(kind: Harm) { this.alive = false; this.cause = kind; this.deadT = 0; this.onDeath(kind); }

  /** break the posed figure into curved shell shards */
  shatter(c: Ctx, power: number) {
    this.root.updateMatrixWorld(true);
    const parts: Geo[] = [];
    const sk = this.mesh.geometry, sp = sk.getAttribute('position'), sn = sk.getAttribute('normal'), pos = new Float32Array(sp.count * 3), nor = new Float32Array(sp.count * 3);
    this.mesh.skeleton.update();
    for (let i = 0; i < sp.count; i++) { V.fromBufferAttribute(sp, i); this.mesh.applyBoneTransform(i, V); V.applyMatrix4(this.mesh.matrixWorld).toArray(pos, i * 3); nor[i * 3] = sn.getX(i); nor[i * 3 + 1] = sn.getY(i); nor[i * 3 + 2] = sn.getZ(i); }
    const ix = [...(sk.index!.array as Uint32Array), ...(this.arm.geometry.index!.array as Uint32Array)];
    parts.push({ pos, nor, uv: new Float32Array(sp.count * 2), idx: Uint32Array.from(ix) });
    const hp = this.head.geometry.getAttribute('position'), hn = this.head.geometry.getAttribute('normal'), p2 = new Float32Array(hp.count * 3), n2 = new Float32Array(hp.count * 3);
    for (let i = 0; i < hp.count; i++) { V.fromBufferAttribute(hp, i).applyMatrix4(this.head.matrixWorld).toArray(p2, i * 3); V.fromBufferAttribute(hn, i).transformDirection(this.head.matrixWorld).toArray(n2, i * 3); }
    parts.push({ pos: p2, nor: n2, uv: new Float32Array(hp.count * 2), idx: this.head.geometry.index!.array as Uint32Array });
    const g = mergeGeo(parts), sh = fractureShell(g.pos, g.nor, g.idx, 42, 0.024, makeRng(Math.floor(c.time * 100) + 1));
    this.shards = new ShardSet(sh, { l: this.moisture > 0.4 ? LY.WET : LY.DRY, sss: 0.5, uv: 2 }, c.mats.scan, new Matrix4(), 5);
    c.root.add(this.shards.mesh);
    const o = this.chest, v = this.body.vel;
    this.shards.release(c.solver, (b) => { V.subVectors(b.p, o).normalize().multiplyScalar(power * (0.5 + Math.random())); b.v.copy(V).addScaledVector(v, 0.25); b.v.y += power * 0.5 * Math.random(); b.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12); });
    this.vanish();
    c.fx.dust(o, 40, 2.6, this.moisture > 0.4 ? SLIPC : CHALK); c.audio.play('shatter', o, 1); c.shake(0.35, o);
  }
  vanish() { this.root.visible = false; this.rib.forEach((r) => { r.mesh.visible = false; }); this.vm.visible = false; this.hidden = true; }

  /** 1/120 s */
  fixed(dt: number, inp: MoveInput, c: Ctx) {
    const b = this.body;
    this.invuln = Math.max(0, this.invuln - dt); this.flatT += dt; this.landT += dt;
    if (!this.alive) { this.deadT += dt; b.prev.copy(b.pos); return; }
    if (this.flatT < 0.55) { inp.x *= 0.0; inp.z *= 0.0; inp.jump = inp.dash = false; }
    b.canDash = this.moisture > 0.015;
    b.step(dt, inp, c.world);
    this.dashing = b.dashT > 0;
    this.chest.set(b.pos.x, b.pos.y + 0.72, b.pos.z);
    this.moisture = Math.max(0, this.moisture - this.drain * dt);
    if (this.moisture <= 0) { this.dryT += dt; if (this.dryT > 6) { this.die('dry'); return; } } else this.dryT = Math.max(0, this.dryT - dt * 4);
    if ((this.moisture <= 0) !== this.lastDry) { this.lastDry = this.moisture <= 0; if (this.lastDry) c.audio.play('bonedry', this.chest, 0.9); }
    this.yaw += b.carryYaw;
    for (const e of b.events) {
      if (e.t === 'dash') { this.moisture = Math.max(0, this.moisture - 0.07); this.smear = 1; c.audio.play('dash', b.pos, 0.8); c.fx.splash(this.chest, 12, 2.4, this.moisture > 0.35 ? SLIPC : CHALK); c.noise(b.pos, 0.13); this.yaw = Math.hypot(e.dir.x, e.dir.z) > 0.2 ? Math.atan2(e.dir.x, e.dir.z) : this.yaw; }
      else if (e.t === 'jump') { c.audio.play('jump', b.pos, 0.55); c.noise(b.pos, 0.022); }
      else if (e.t === 'land') {
        this.landT = 0; this.landK = clamp01((e.impact - 4) / 14);
        c.audio.play('land', b.pos, 0.3 + this.landK * 0.8, 1 - this.landK * 0.3); c.fx.dust(b.pos, 4 + Math.round(this.landK * 14), 0.9 + this.landK, b.groundMat === LY.WET ? SLIPC : CHALK, 0.25);
        c.noise(b.pos, 0.035 + this.landK * 0.13);
        if (e.drop > 12.5) { this.die('fall'); return; }
        if (e.drop > 7.5) { this.moisture = Math.max(0, this.moisture - (e.drop - 7) * 0.07); this.flatT = 0.22; c.shake(0.4, b.pos); }
      } else if (e.t === 'step') { c.audio.play('step', b.pos, e.tip ? 0.1 : 0.34, 0.92 + Math.random() * 0.16); if (!e.tip) c.noise(b.pos, 0.0095); }
      else if (e.t === 'updraft') c.audio.play('updraft', b.pos, 0.7);
    }
    b.events.length = 0;
  }

  setFp(on: boolean, force = false) {
    if (on === this.fp && !force) return;
    this.fp = on;
    // the figure still throws its whole shadow; only what would sit inside the lens stops drawing
    this.head.material = on ? this.shadowOnly : this.mats.actor; this.arm.material = on ? this.shadowOnly : this.mats.actor;
    this.scarf.material = on ? this.shadowOnly : this.mats.scan; this.lamp.material = on ? this.shadowOnly : this.mats.scan; this.flame.visible = !on;
    this.tag.forEach((t) => t.g.traverse((o) => { if (o instanceof Mesh) o.material = on ? this.shadowOnly : this.mats.scan; }));
    this.vm.visible = on && !this.hidden;
  }

  /** every drawn frame: the root glides so control stays crisp, the pose holds */
  frame(dt: number, alpha: number, c: Ctx, cam: { yaw: number; pitch: number; blend: number; fwd: Vector3; right: Vector3; pos: Vector3; dist: number }, lookX: number, lookY: number) {
    const b = this.body;
    this.shown.lerpVectors(b.prev, b.pos, alpha);
    this.group.position.copy(this.shown);
    const fp = cam.blend > 0.82 || (cam.blend < 0.5 && cam.dist < 0.72);
    this.setFp(fp && this.alive);
    if (fp && this.alive) { this.yaw = cam.yaw; this.root.rotation.y = this.yaw; }
    U.uDry.value = damp(U.uDry.value, 1 - this.moisture, 5, dt);
    this.smear = this.dashing ? 1 : damp(this.smear, 0, 11, dt);
    U.uSmear.value.set(b.dashVec.x, b.dashVec.y, b.dashVec.z, this.smear > 0.02 ? this.smear * 1.15 : 0);
    if (this.melt > 0) U.uMelt.value.set(this.shown.x, this.shown.y, this.shown.z, this.melt);

    if (this.vm.visible) {
      this.vmLag.x = clamp(damp(this.vmLag.x + lookX * 0.55, 0, 9, dt), -0.16, 0.16); this.vmLag.y = clamp(damp(this.vmLag.y + lookY * 0.55, 0, 9, dt), -0.13, 0.13);
      const h = c.world.ray(P.copy(cam.pos), cam.fwd, 0.95); this.vmPull = damp(this.vmPull, h ? clamp01((0.95 - h.t) / 0.6) : 0, 12, dt);
      const up = D.crossVectors(cam.right, cam.fwd), k = this.dashing ? 0.12 : 0;
      const sp = Math.min(1, Math.hypot(b.vel.x, b.vel.z) / 6), q = Math.floor(b.stride * 6) / 6 * Math.PI * 2;
      this.vm.position.copy(cam.pos).addScaledVector(cam.fwd, 0.44 - this.vmPull * 0.17 - k).addScaledVector(cam.right, 0.215 - this.vmLag.x * 0.5 + Math.sin(q) * 0.008 * sp).addScaledVector(up, -0.205 + this.vmLag.y * 0.4 - this.vmPull * 0.05 + Math.abs(Math.cos(q)) * 0.01 * sp - clamp(b.vel.y * 0.0035, -0.05, 0.04)).sub(this.group.position);
      this.vm.rotation.set(0, 0, 0); this.vm.rotateY(cam.yaw - this.vmLag.x * 1.1); this.vm.rotateX(-cam.pitch * 0.82 + this.vmLag.y * 0.8);
      this.vmLamp.rotation.x = cam.pitch * 0.55 - this.vmLag.y; this.vmLamp.rotation.z = this.vmLag.x * 1.4;
      this.group.updateMatrixWorld(true); this.vmFlame.getWorldPosition(this.lampPos); this.lampPos.y += 0.05;
    } else { this.group.updateMatrixWorld(true); this.flame.getWorldPosition(this.lampPos); this.lampPos.y += 0.06; }

    // cloth runs at rate, is photographed on ticks
    if (!this.hidden) {
      const nk = this.bones[B.head]; nk.getWorldPosition(P); const s = Math.sin(this.yaw), co = Math.cos(this.yaw); D.set(co, 0, -s);
      const caps = [{ a: V.set(this.shown.x, this.shown.y + 0.42, this.shown.z).clone(), b: W.set(this.shown.x, this.shown.y + 0.74, this.shown.z).clone(), r: 0.175, v: b.vel }];
      const wind = new Vector3(-b.vel.x * 1.5 + noise3(c.time * 0.8, 0, 1) * 5, 1.2 * Math.abs(noise3(c.time * 1.4, 4, 1)), -b.vel.z * 1.5 + noise3(c.time * 0.7, 9, 1) * 5);
      this.rib.forEach((r, i) => { const a = new Vector3(P.x - s * 0.1 + co * (i ? -0.035 : 0.035), P.y - 0.0, P.z - co * 0.1 - s * (i ? -0.035 : 0.035)); if (Math.hypot(r.sim.x[3] - a.x, r.sim.x[4] - a.y, r.sim.x[5] - a.z) > 1.5) r.teleport(a); r.step(Math.min(dt, 0.033), a, D, caps, wind); });
    }
  }

  /** one exposure */
  tick(c: Ctx) {
    if (this.shards) { this.shards.expose(); }
    if (this.hidden) return;
    const b = this.body, st = c.clock.step, vx = b.vel.x - (b.grounded ? 0 : 0), vz = b.vel.z, sp = Math.hypot(vx, vz);
    if (!this.fp) { if (sp > 0.5 && !this.dashing && this.flatT > 0.5) this.yaw = dampAngle(this.yaw, Math.atan2(vx, vz), 15, st); this.root.rotation.y = this.yaw; }
    let clip = CLIP.idle, amp = 1, rate = 0.42;
    if (this.dashing || this.smear > 0.5) clip = CLIP.dash;
    else if (!b.grounded && b.airTime > 0.06) clip = b.vel.y > 0.5 ? CLIP.jump : CLIP.fall;
    else if (this.landT < 0.09 + this.landK * 0.14) { clip = CLIP.land; amp = 0.45 + this.landK * 0.6; }
    else if (sp > 0.4) { clip = CLIP.run; amp = lerp(0.42, 1, smooth(1, 5.6, sp)); rate = 0.62 + sp * 0.155; }
    this.phase = (this.phase + (clip === CLIP.fall ? 2.4 : rate) * st) % 1;
    const o = [0, 0, 0];
    this.want.fill(0);
    for (const nme in clip.t) { key(clip.t[nme]!, clip.n, this.phase, clip.loop, o); const i = B[nme] * 3; this.want[i] = o[0] * amp; this.want[i + 1] = o[1] * amp; this.want[i + 2] = o[2] * (clip === CLIP.run ? 1 : amp); }
    const mix = clip === CLIP.run || clip === CLIP.dash || clip === CLIP.land ? 0.9 : 0.62;
    for (let i = 0; i < this.pose.length; i++) this.pose[i] += (this.want[i] - this.pose[i]) * mix;
    // look where the camera looks
    const hy = clamp(wrapAngle(Math.atan2(c.camDir.x, c.camDir.z) - this.yaw), -0.9, 0.9) * (this.fp ? 0 : 0.4);
    this.bones.forEach((q, i) => q.rotation.set(this.pose[i * 3], this.pose[i * 3 + 1] + (i === B.head ? hy : 0), this.pose[i * 3 + 2]));
    this.hip += ((clip.y ? clip.y[Math.floor(this.phase * clip.y.length) % clip.y.length] : 0) * amp - this.hip) * 0.8;

    // squash, stretch, and what a thumb does
    const F = [0.1, 0.1, 0.13, 0.13, 0.2, 0.62, 1.16, 0.93, 1.03], fi = Math.floor(this.flatT * 12);
    if (this.flatT < F.length / 12) { const y = F[fi]; this.sq.set(1 / Math.sqrt(Math.max(0.3, y)), y, 1 / Math.sqrt(Math.max(0.3, y))); }
    else { const y = !b.grounded ? 1 + clamp(Math.abs(b.vel.y) * 0.011, 0, 0.17) : clip === CLIP.land ? 1 - 0.2 * this.landK : 1; this.sq.lerp(V.set(1 / Math.sqrt(y), y, 1 / Math.sqrt(y)), 0.7); }
    this.root.scale.copy(this.sq);
    this.bones[0].position.y = BONES[0].y + this.hip;
    this.root.updateMatrixWorld(true);

    // plant the feet: rays down from each ankle, pelvis follows the lower one, knees solve
    if (b.grounded && this.flatT > 0.7 && clip !== CLIP.dash) {
      let drop = 0;
      const y0 = this.group.position.y, feet = (['L', 'R'] as const).map((s) => { const f = this.bones[B['foot' + s]]; const p = f.getWorldPosition(new Vector3()); const h = c.world.ray(V.set(p.x, y0 + 0.45, p.z), DOWN, 0.95); const g = h ? h.point.y - y0 : 0; if (h && g < 0) drop = Math.min(drop, g); return { s, p, g: h ? clamp(g, -0.3, 0.36) : 0 }; });
      if (drop < -0.004) { this.bones[0].position.y += Math.max(-0.16, drop) * (sp > 1 ? 0.4 : 1); this.root.updateMatrixWorld(true); }
      const pole = new Vector3(Math.sin(this.yaw), 0.1, Math.cos(this.yaw));
      for (const f of feet) { const lift = f.p.y - y0 - 0.05, tgt = Math.max(f.g + 0.055, sp > 1 ? f.g + 0.05 + Math.max(0, lift) * 0.9 : f.g + 0.055); if (Math.abs(tgt + y0 - f.p.y) > 0.006) { f.p.y = y0 + tgt; limb(this.bones[B['leg' + f.s]], this.bones[B['shin' + f.s]], this.bones[B['foot' + f.s]], f.p, pole); } }
    }
    // carry the lamp: hand target on a spring, arm solved to it
    this.lampSwayV.addScaledVector(V.subVectors(b.vel, this.lastV), -0.011).addScaledVector(this.lampSway, -34 * st).multiplyScalar(Math.exp(-6 * st)); this.lampSway.addScaledVector(this.lampSwayV, st * 5).clampLength(0, 0.12); this.lastV.copy(b.vel);
    if (clip !== CLIP.dash) {
      const s = Math.sin(this.yaw), co = Math.cos(this.yaw), rx = -0.215, rz = 0.235, ry = clip === CLIP.jump ? 0.92 : clip === CLIP.fall ? 0.96 : 0.8;
      P.set(this.group.position.x + co * rx + s * rz, this.group.position.y + ry * this.sq.y + this.hip, this.group.position.z - s * rx + co * rz).add(this.lampSway);
      limb(this.bones[B.armR], this.bones[B.foreR], this.bones[B.handR], P, V.set(-co * 0.7 - s * 0.3, -0.8, s * 0.7 - co * 0.3).clone());
    }
    this.bones[B.handR].getWorldQuaternion(Q).invert(); this.bones[B.handR].quaternion.premultiply(Q).multiply(new Quaternion()); this.bones[B.handR].quaternion.multiply(QP.setFromAxisAngle(V.set(0, 1, 0), this.yaw));
    this.bones[B.handR].updateMatrixWorld(true);

    // spring bones: string and tag
    for (const t of this.tag) {
      const par = t.g.parent!; t.g.getWorldPosition(P); par.getWorldQuaternion(QP);
      const nx = V.copy(t.cur).addScaledVector(W.subVectors(t.cur, t.prev), 0.72); nx.y -= 0.05; nx.addScaledVector(W.set(0, -1, 0).applyQuaternion(QP), 0.012);
      nx.sub(P).normalize().multiplyScalar(t.len).add(P);
      // keep it off the skull
      this.head.getWorldPosition(D); D.y += 0.235; W.subVectors(nx, D); if (W.length() < 0.23) nx.copy(D).addScaledVector(W.normalize(), 0.23);
      t.prev.copy(t.cur); t.cur.copy(nx);
      t.g.quaternion.setFromUnitVectors(DOWN, W.subVectors(nx, P).normalize().applyQuaternion(Q.copy(QP).invert())); t.g.updateMatrixWorld(true);
    }
    this.rib.forEach((r) => r.expose(this.group.position));
  }

  /** bend the flame toward (or away from) a presence */
  lean(x: number, z: number, gut: number, dt: number) { const l = FLAME.uLean.value; l.x = damp(l.x, x - this.body.vel.x * 0.05, 7, dt); l.y = damp(l.y, z - this.body.vel.z * 0.05, 7, dt); FLAME.uGut.value = damp(FLAME.uGut.value, gut, 6, dt); }
}

export { MOVE };
