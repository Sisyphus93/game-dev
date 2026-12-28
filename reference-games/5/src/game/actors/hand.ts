import { Bone, Matrix4, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Float32BufferAttribute, Vector3, Euler, type Material } from 'three';
import { noise3 } from '../core/math';
import { LY, toBuffer, type Geo } from '../geo/kit';
import { cone, ell, sculptRig, smax, type BoneDef, type Lump } from '../geo/sdf';

/**
 * Her right hand. Modelled in centimetres, palm down, fingers along +Z, thumb on +X, wrist at the origin,
 * then scaled to dwarf the set. 17 bones, posed by joint curl.
 */
export const HAND_SCALE = 1.02;

const F: { n: string; x: number; z: number; len: [number, number, number]; r: [number, number]; splay: number }[] = [
  { n: 'i', x: 2.95, z: 9.1, len: [4.5, 2.7, 2.2], r: [0.98, 0.78], splay: 0.09 },
  { n: 'm', x: 0.95, z: 9.6, len: [5.0, 3.1, 2.4], r: [1.02, 0.8], splay: 0.02 },
  { n: 'r', x: -1.05, z: 9.2, len: [4.6, 2.9, 2.3], r: [0.95, 0.75], splay: -0.05 },
  { n: 'l', x: -2.95, z: 8.3, len: [3.6, 2.2, 2.0], r: [0.82, 0.64], splay: -0.13 },
];

const bones: BoneDef[] = [{ name: 'arm', parent: -1, x: 0, y: 0, z: -14 }, { name: 'palm', parent: 0, x: 0, y: 0, z: 0 }];
const seg: { b: number; a: [number, number, number]; e: [number, number, number]; r1: number; r2: number; tip: boolean; dir: [number, number, number] }[] = [];
for (const f of F) {
  let x = f.x, y = 0.25, z = f.z, parent = 1;
  const dx = Math.sin(f.splay), dz = Math.cos(f.splay);
  for (let k = 0; k < 3; k++) {
    bones.push({ name: f.n + k, parent, x, y, z });
    parent = bones.length - 1;
    const nx = x + dx * f.len[k], nz = z + dz * f.len[k], r = (t: number) => f.r[0] + (f.r[1] - f.r[0]) * t;
    seg.push({ b: parent, a: [x, y, z], e: [nx, y - 0.05, nz], r1: r(k / 3), r2: r((k + 1) / 3), tip: k === 2, dir: [dx, 0, dz] });
    x = nx; y -= 0.05; z = nz;
  }
}
{
  // thumb: leaves the palm sideways and forward
  const d: [number, number, number] = [0.66, -0.2, 0.72], len = [4.4, 3.5, 2.9], r = [1.42, 1.18, 1.06, 0.98];
  let x = 2.5, y = -0.35, z = 2.4, parent = 1;
  for (let k = 0; k < 3; k++) {
    bones.push({ name: 't' + k, parent, x, y, z });
    parent = bones.length - 1;
    const e: [number, number, number] = [x + d[0] * len[k], y + d[1] * len[k], z + d[2] * len[k]];
    seg.push({ b: parent, a: [x, y, z], e, r1: r[k], r2: r[k + 1], tip: k === 2, dir: d });
    [x, y, z] = e;
    d[0] = 0.5; d[2] = 0.86; d[1] = -0.1;
  }
}
export const HAND_BONES = bones;
const BI = Object.fromEntries(bones.map((b, i) => [b.name, i])) as Record<string, number>;

export type HandPose = Partial<Record<string, [number, number, number]>>;
/** joint angles: x curls toward the palm */
export const POSES: Record<'poke' | 'thumb' | 'open' | 'reach', HandPose> = {
  poke: { i0: [0.08, 0, 0], i1: [0.1, 0, 0], i2: [0.08, 0, 0], m0: [1.25, 0, 0], m1: [1.45, 0, 0], m2: [0.9, 0, 0], r0: [1.4, 0, 0], r1: [1.5, 0, 0], r2: [0.9, 0, 0], l0: [1.45, 0, 0], l1: [1.45, 0, 0], l2: [0.8, 0, 0], t0: [0.35, -0.55, 0.3], t1: [0.2, -0.5, 0], t2: [0.1, -0.5, 0] },
  thumb: { i0: [1.35, 0, 0], i1: [1.5, 0, 0], i2: [0.9, 0, 0], m0: [1.42, 0, 0], m1: [1.52, 0, 0], m2: [0.9, 0, 0], r0: [1.45, 0, 0], r1: [1.5, 0, 0], r2: [0.9, 0, 0], l0: [1.45, 0, 0], l1: [1.45, 0, 0], l2: [0.8, 0, 0], t0: [0.0, 0.15, 0], t1: [-0.12, 0.05, 0], t2: [-0.28, 0, 0] },
  open: { palm: [-1.36, 0, 0], i0: [0.3, 0.02, 0], i1: [0.42, 0, 0], i2: [0.32, 0, 0], m0: [0.26, 0, 0], m1: [0.42, 0, 0], m2: [0.34, 0, 0], r0: [0.32, 0, 0], r1: [0.46, 0, 0], r2: [0.34, 0, 0], l0: [0.42, 0, 0], l1: [0.48, 0, 0], l2: [0.3, 0, 0], t0: [0.1, 0.2, 0.2], t1: [0.1, -0.1, 0], t2: [0.12, -0.1, 0] },
  reach: { i0: [0.35, 0.08, 0], i1: [0.6, 0, 0], i2: [0.4, 0, 0], m0: [0.3, 0, 0], m1: [0.65, 0, 0], m2: [0.45, 0, 0], r0: [0.45, 0, 0], r1: [0.7, 0, 0], r2: [0.45, 0, 0], l0: [0.6, -0.08, 0], l1: [0.75, 0, 0], l2: [0.5, 0, 0], t0: [0.25, 0.2, 0], t1: [0.15, -0.35, 0], t2: [0.2, -0.3, 0] },
};

export function buildHandGeo(cell = 0.42) {
  const L: Lump[] = [
    { b: 0, f: cone(0, 0, -30, 0, 0.1, -3, 3.7, 2.75), k: 1.6 },
    { b: 1, f: cone(0, 0.05, -2.5, 0, 0.1, 1.5, 2.7, 2.9), k: 1.6 },
    { b: 1, f: cone(2.1, 0.1, 2.6, 2.7, 0.2, 8.6, 1.75, 1.2), k: 1.3 },
    { b: 1, f: cone(0.8, 0.2, 2.2, 0.95, 0.35, 9.0, 1.8, 1.25), k: 1.3 },
    { b: 1, f: cone(-0.8, 0.15, 2.2, -1.05, 0.25, 8.6, 1.8, 1.2), k: 1.3 },
    { b: 1, f: cone(-2.2, 0, 2.4, -2.9, 0.1, 7.7, 1.75, 1.05), k: 1.3 },
    { b: 1, f: ell(-2.5, -0.7, 4, 1.4, 1.1, 2.9), k: 1.2 },
    { b: BI.t0, f: ell(3.1, -0.9, 4.0, 1.75, 1.35, 2.7), k: 1.4 },
  ];
  for (const s of seg) {
    L.push({ b: s.b, f: cone(...s.a, ...s.e, s.r1, s.r2), k: 0.55 });
    // knuckle
    L.push({ b: s.b, f: ell(s.a[0], s.a[1] + 0.16, s.a[2], s.r1 * 1.1, s.r1 * 1.02, s.r1 * 1.1), k: 0.5 });
  }
  const tips = seg.filter((s) => s.tip);
  const carve = (d: number, x: number, y: number, z: number) => {
    for (const s of tips) {
      // nail: a shallow plate cut into the back of the fingertip
      const cx = s.a[0] + s.dir[0] * 1.72, cz = s.a[2] + s.dir[2] * 1.72, cy = s.e[1] + s.r2 * 0.98;
      const u = (x - cx) * s.dir[2] - (z - cz) * s.dir[0], v = (x - cx) * s.dir[0] + (z - cz) * s.dir[2];
      const q = Math.hypot(u / (s.r2 * 0.74), v / 0.86) - 1;
      if (Math.abs(y - cy) < 0.6 && q < 0.5) d = smax(d, -Math.max(q * 0.6, Math.abs(y - cy - 0.12) - 0.2), 0.06);
    }
    // tendons and dried slip
    const t = noise3(x * 0.8, y * 0.8, z * 0.45) * 0.1 + noise3(x * 2.1, y * 2.1, z * 1.4) * 0.05;
    const crease = y < 0 && z > 1 && z < 9 ? 0.09 * Math.exp(-Math.pow((z - 6.3 - x * 0.35) / 0.22, 2)) + 0.09 * Math.exp(-Math.pow((z - 4.3 + x * 0.3) / 0.22, 2)) : 0;
    return d + t + crease;
  };
  return sculptRig(L, 0.7, [-5.6, -4.8, -26], [9.4, 4.8, 21], cell, carve, 0.45);
}

const V = new Vector3(), Q = new Quaternion(), E = new Euler(), ONE = new Vector3(1, 1, 1);

export class HandRig {
  readonly mesh: SkinnedMesh;
  readonly bones: Bone[];
  readonly raw: ReturnType<typeof buildHandGeo>;

  constructor(mat: Material, cell = 0.42) {
    this.raw = buildHandGeo(cell);
    const geo = toBuffer(this.raw.g, { l: LY.SKIN, sss: 0.55, v: 0.18, c: [0.9, 0.86, 0.84] }, 3);
    geo.setAttribute('skinIndex', new Uint16BufferAttribute(this.raw.si, 4));
    geo.setAttribute('skinWeight', new Float32BufferAttribute(this.raw.sw, 4));
    this.bones = HAND_BONES.map((d) => { const b = new Bone(); b.name = d.name; return b; });
    HAND_BONES.forEach((d, i) => {
      const p = d.parent >= 0 ? HAND_BONES[d.parent] : { x: 0, y: 0, z: 0 };
      this.bones[i].position.set(d.x - p.x, d.y - p.y, d.z - p.z);
      if (d.parent >= 0) this.bones[d.parent].add(this.bones[i]);
    });
    this.mesh = new SkinnedMesh(geo, mat);
    this.mesh.add(this.bones[0]);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new Skeleton(this.bones));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.scale.setScalar(HAND_SCALE);
  }

  pose(p: HandPose, jitter = 0) {
    HAND_BONES.forEach((d, i) => {
      const a = p[d.name];
      const j = jitter ? (noise3(i * 3.1, jitter * 7.7, 0) * 0.06) : 0;
      if (a) this.bones[i].quaternion.setFromEuler(E.set(a[0] + j, a[1] + j * 0.5, a[2]));
      else this.bones[i].quaternion.identity();
    });
  }

  /** put a fingertip (index or thumb pad) exactly on a target: rotate the whole hand, then slide it so the tip lands. */
  reach(tip: 'i2' | 't2', target: Vector3, down: Vector3, yaw: number, lift = 0) {
    const m = this.mesh, s = seg[seg.findIndex((q) => q.b === BI[tip])];
    m.position.set(0, 0, 0); m.quaternion.identity();
    m.updateMatrixWorld(true);
    const len = tip === 'i2' ? 2.2 : 2.9;
    V.set(s.dir[0], s.dir[1], s.dir[2]).normalize().transformDirection(this.bones[BI[tip]].matrixWorld);
    Q.setFromUnitVectors(V, down);
    m.quaternion.setFromAxisAngle(down, yaw).multiply(Q);
    m.updateMatrixWorld(true);
    V.set(s.dir[0] * len, s.dir[1] * len, s.dir[2] * len).applyMatrix4(this.bones[BI[tip]].matrixWorld);
    m.position.copy(target).sub(V).addScaledVector(down, -(0.35 + lift));
    m.updateMatrixWorld(true);
  }

  /** skinned copy of the mesh in a pose, for use as solid ground */
  baked(p: HandPose, m: Matrix4): Geo {
    this.pose(p);
    const keep = this.mesh.matrix.clone();
    this.mesh.position.set(0, 0, 0); this.mesh.quaternion.identity(); this.mesh.scale.copy(ONE);
    this.mesh.updateMatrixWorld(true);
    this.mesh.skeleton.update();
    const n = this.raw.g.pos.length / 3, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      V.fromArray(this.raw.g.pos, i * 3);
      this.mesh.applyBoneTransform(i, V);
      V.applyMatrix4(m).toArray(pos, i * 3);
    }
    keep.decompose(this.mesh.position, this.mesh.quaternion, this.mesh.scale);
    return { pos, nor: this.raw.g.nor.slice(), uv: this.raw.g.uv, idx: this.raw.g.idx };
  }
}
