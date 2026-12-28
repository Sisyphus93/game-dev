// Wisp: a skinned, articulated rag doll with IK, spring-bone yarn hair, a Verlet cape and a lantern.
import * as THREE from "three";
import { clamp, lerp } from "../math";
import { tint } from "../level/geo";
import { enhance, flameGeometry, flameMaterial } from "../render/materials";
import type { TextureLib } from "../render/textures";
import { BONES, CHANNELS, CLIPS, sampleClip, type BoneName, type ClipName } from "./animation";
import { Chain, Cloth, SpringStrand, type Sphere } from "./secondary";

export interface DollState {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  vy: number;
  grounded: boolean;
  dashing: boolean;
  landTimer: number;
  dead: boolean;
  hurt: number;
  wind: THREE.Vector3;
  lookTarget: THREE.Vector3 | null;
  groundAt: (x: number, z: number, y: number) => number | null;
}

const REST: Record<BoneName, [BoneName | null, number, number, number]> = {
  hips: [null, 0, 0.42, 0],
  spine: ["hips", 0, 0.08, 0],
  chest: ["spine", 0, 0.12, 0],
  neck: ["chest", 0, 0.11, 0],
  head: ["neck", 0, 0.05, 0],
  shoulderL: ["chest", 0.12, 0.062, 0],
  elbowL: ["shoulderL", 0.045, -0.14, 0],
  handL: ["elbowL", 0.015, -0.14, 0],
  shoulderR: ["chest", -0.12, 0.062, 0],
  elbowR: ["shoulderR", -0.045, -0.14, 0],
  handR: ["elbowR", -0.015, -0.14, 0],
  thighL: ["hips", 0.072, -0.02, 0],
  kneeL: ["thighL", 0.004, -0.19, 0],
  footL: ["kneeL", 0.002, -0.185, 0],
  thighR: ["hips", -0.072, -0.02, 0],
  kneeR: ["thighR", -0.004, -0.19, 0],
  footR: ["kneeR", -0.002, -0.185, 0],
};

const BI = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

type Weight = [number, number, number, number]; // boneA, wA, boneB, wB

function skinned(positions: number[], indices: number[], weights: Weight[], uvScale = 3) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const si = new Uint16Array(weights.length * 4);
  const sw = new Float32Array(weights.length * 4);
  const uv = new Float32Array(weights.length * 2);
  weights.forEach(([a, wa, b, wb], i) => {
    si.set([a, b, 0, 0], i * 4);
    sw.set([wa, wb, 0, 0], i * 4);
    uv[i * 2] = (Math.atan2(positions[i * 3], positions[i * 3 + 2]) / Math.PI) * uvScale * 0.5;
    uv[i * 2 + 1] = positions[i * 3 + 1] * uvScale * 2;
  });
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  tint(g, 0xffffff, 0.14, 0);
  return g;
}

/** A tube along joint positions with smooth two-bone skin weights. */
function limb(path: THREE.Vector3[], bones: number[], radii: number[], parent: number) {
  const radial = 10;
  const per = 7;
  const pos: number[] = [];
  const idx: number[] = [];
  const weights: Weight[] = [];
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  let rings = 0;
  for (let k = 0; k < path.length - 1; k++) {
    dir.subVectors(path[k + 1], path[k]).normalize();
    side.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
    up.crossVectors(dir, side);
    for (let s = k === 0 ? -1 : 0; s <= (k === path.length - 2 ? per + 1 : per - 1); s++) {
      const u = clamp(s / per, 0, 1);
      let r = lerp(radii[k], radii[k + 1], u) * (1 + 0.12 * Math.sin(u * Math.PI));
      const c = path[k].clone().lerp(path[k + 1], u);
      if (s < 0 || s > per) {
        r *= 0.45;
        c.addScaledVector(dir, s < 0 ? -radii[k] * 0.7 : radii[k + 1] * 0.7);
      }
      if (u > 0.93 && s < per && k < path.length - 2) r *= 0.93; // stitched pinch at the joint
      let w: Weight = [bones[k], 1, bones[k], 0];
      if (u < 0.3) {
        const t = ((0.3 - u) / 0.3) * 0.5;
        w = [bones[k], 1 - t, k === 0 ? parent : bones[k - 1], t];
      } else if (u > 0.7 && k < path.length - 2) {
        const t = ((u - 0.7) / 0.3) * 0.5;
        w = [bones[k], 1 - t, bones[k + 1], t];
      }
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        pos.push(c.x + (side.x * Math.cos(a) + up.x * Math.sin(a)) * r, c.y + (side.y * Math.cos(a) + up.y * Math.sin(a)) * r, c.z + (side.z * Math.cos(a) + up.z * Math.sin(a)) * r);
        weights.push(w);
      }
      rings++;
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      idx.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  return skinned(pos, idx, weights);
}

/** Lathe rings around the spine with height-based skin weights. */
function body(profile: [number, number][], weightAt: (y: number, x: number) => Weight, sx = 1.1, sz = 0.84, radial = 22) {
  const pos: number[] = [];
  const idx: number[] = [];
  const weights: Weight[] = [];
  for (const [y, r] of profile) {
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const x = Math.cos(a) * r * sx;
      const z = Math.sin(a) * r * sz;
      pos.push(x, y, z);
      weights.push(weightAt(y, x));
    }
  }
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      idx.push(a, a + radial, b, b, a + radial, b + radial);
    }
  }
  return skinned(pos, idx, weights);
}

const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _e = new THREE.Vector3();

function rotateWorld(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_pq);
  _q.multiply(_pq);
  bone.parent!.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(_q));
  bone.updateWorldMatrix(false, true);
}

/** Analytic two-bone IK with a pole target. */
export function solveIK(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) {
  upper.updateWorldMatrix(true, true);
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  const a = _a.distanceTo(_b);
  const b = _b.distanceTo(_c);
  _u.subVectors(target, _a);
  const d = clamp(_u.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  _u.normalize();
  _v.subVectors(pole, _a);
  _v.addScaledVector(_u, -_v.dot(_u)).normalize();
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _e.copy(_a).addScaledVector(_u, a * cosA).addScaledVector(_v, a * sinA);
  rotateWorld(upper, _b.sub(_a), _e.clone().sub(_a));
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  rotateWorld(lower, _c.sub(_b), target.clone().sub(_b));
}

const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });

export class Doll {
  readonly root = new THREE.Group();
  readonly world = new THREE.Group();
  readonly lanternPos = new THREE.Vector3();
  readonly headPos = new THREE.Vector3();
  private bones: THREE.Bone[] = [];
  private bone = {} as Record<BoneName, THREE.Bone>;
  private hideInFP: THREE.Mesh[] = [];
  private originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private fp = false;
  private cape: Cloth;
  private capeMesh: THREE.Mesh;
  private capePins: THREE.Vector3[] = [];
  private capeLocal: THREE.Vector3[] = [];
  private hair: SpringStrand[] = [];
  private hairMesh: THREE.InstancedMesh;
  private hoodTip: SpringStrand;
  private hoodSegs: THREE.Mesh[] = [];
  private chain = new Chain(4, 0.042);
  private lantern = new THREE.Group();
  private pose = new Float32Array(CHANNELS);
  private from = new Float32Array(CHANNELS);
  private shown = new Float32Array(CHANNELS);
  private clip: ClipName = "idle";
  private clipTime = 0;
  private runPhase = 0;
  private blend = 1;
  private heading = Math.PI;
  private look = 0;
  private boil = 0;
  private spheres: Sphere[] = [
    { c: new THREE.Vector3(), r: 0.155 },
    { c: new THREE.Vector3(), r: 0.15 },
    { c: new THREE.Vector3(), r: 0.215 },
    { c: new THREE.Vector3(), r: 0.11 },
    { c: new THREE.Vector3(), r: 0.11 },
  ];
  private headCollider: Sphere[] = [{ c: new THREE.Vector3(), r: 0.2 }];
  private initialized = false;
  readonly boilUniform = { value: 0 };

  constructor(tex: TextureLib) {
    const std = (params: THREE.MeshStandardMaterialParameters, opts: Parameters<typeof enhance>[1] = {}) =>
      enhance(new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, ...params }), { rim: 0.32, ...opts });
    const skin = std({ map: tex.burlap.map, normalMap: tex.burlap.normalMap, roughnessMap: tex.burlap.roughnessMap, color: 0xf0ddc6 }, { boil: 0.0032, sss: 0.3, sssColor: 0xff9a70 });
    const patch = std({ map: tex.burlap.map, normalMap: tex.burlap.normalMap, color: 0xb9846a }, { boil: 0.0032 });
    const tunic = std({ map: tex.felt.map, normalMap: tex.felt.normalMap, color: 0xeae0cc, side: THREE.DoubleSide }, { boil: 0.003, sss: 0.35 });
    const teal = std({ map: tex.felt.map, normalMap: tex.felt.normalMap, color: 0x1d5864, side: THREE.DoubleSide }, { boil: 0.003, lining: 0x8a1628, rim: 0.5 });
    const yarn = std({ map: tex.thread.map, normalMap: tex.thread.normalMap, color: 0x8c2430, vertexColors: false }, { sss: 0.4 });
    const eye = std({ color: 0x14101a, roughness: 0.22, metalness: 0.3 });
    const stitch = std({ color: 0x2b1418, roughness: 0.8 });
    const boot = std({ map: tex.felt.map, normalMap: tex.felt.normalMap, color: 0x5a3224 }, { boil: 0.002 });
    const brass = std({ map: tex.metal.map, roughnessMap: tex.metal.roughnessMap, color: 0xd8b070, metalness: 0.85 });

    // skeleton
    for (const name of BONES) {
      const [parent, x, y, z] = REST[name];
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      this.bone[name] = b;
      this.bones.push(b);
      if (parent) this.bone[parent].add(b);
    }
    this.root.add(this.bone.hips);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);
    const bind = (geo: THREE.BufferGeometry, mat: THREE.Material, hide = false) => {
      const m = new THREE.SkinnedMesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.root.add(m);
      m.updateMatrixWorld(true);
      m.bind(skeleton, m.matrixWorld);
      if (hide) this.hideInFP.push(m);
      return m;
    };
    const wp = (n: BoneName) => this.bone[n].getWorldPosition(new THREE.Vector3());

    const torsoW = (y: number): Weight => {
      if (y <= 0.46) return [BI.hips, 1, BI.spine, 0];
      if (y <= 0.55) {
        const t = (y - 0.46) / 0.09;
        return [BI.hips, 1 - t, BI.spine, t];
      }
      if (y <= 0.6) return [BI.spine, 1, BI.chest, 0];
      if (y <= 0.67) {
        const t = (y - 0.6) / 0.07;
        return [BI.spine, 1 - t, BI.chest, t];
      }
      return [BI.chest, 1, BI.neck, 0];
    };
    bind(body([[0.37, 0.02], [0.385, 0.085], [0.43, 0.115], [0.49, 0.105], [0.55, 0.108], [0.585, 0.114]], torsoW), skin);
    bind(body([[0.575, 0.112], [0.64, 0.122], [0.69, 0.112], [0.725, 0.08], [0.75, 0.04], [0.785, 0.034]], torsoW), skin, true);
    // nightgown-hem tunic
    const tunicW = (y: number, x: number): Weight => {
      const t = clamp((0.47 - y) / 0.2, 0, 1) * 0.5 * clamp(Math.abs(x) / 0.1, 0, 1);
      return [BI.hips, 1 - t, x > 0 ? BI.thighL : BI.thighR, t];
    };
    bind(body([[0.53, 0.118], [0.46, 0.13], [0.38, 0.152], [0.31, 0.172], [0.275, 0.183]], tunicW, 1.12, 0.9, 26), tunic);
    const bodiceW = (y: number): Weight => torsoW(y);
    bind(body([[0.53, 0.119], [0.6, 0.126], [0.65, 0.13], [0.69, 0.118]], bodiceW, 1.11, 0.86), tunic, true);
    bind(body([[0.51, 0.124], [0.53, 0.128], [0.548, 0.122]], torsoW, 1.12, 0.9), patch);

    for (const s of ["L", "R"] as const) {
      const sh = `shoulder${s}` as BoneName;
      const el = `elbow${s}` as BoneName;
      const ha = `hand${s}` as BoneName;
      const th = `thigh${s}` as BoneName;
      const kn = `knee${s}` as BoneName;
      const fo = `foot${s}` as BoneName;
      bind(limb([wp(sh), wp(el), wp(ha)], [BI[sh], BI[el], BI[ha]], [0.047, 0.038, 0.033], BI.chest), skin, s === "R");
      bind(limb([wp(th), wp(kn), wp(fo)], [BI[th], BI[kn], BI[fo]], [0.064, 0.05, 0.043], BI.hips), skin);
      // mitten hand
      const hand = new THREE.Mesh(tint(new THREE.SphereGeometry(0.047, 14, 10), 0xffffff, 0, 0), skin);
      hand.position.set(0, -0.022, 0);
      hand.scale.set(0.9, 1.15, 0.85);
      const thumb = new THREE.Mesh(tint(new THREE.SphereGeometry(0.02, 8, 6), 0xffffff, 0, 0), skin);
      thumb.position.set(s === "L" ? -0.028 : 0.028, -0.005, 0.028);
      hand.add(thumb);
      hand.castShadow = thumb.castShadow = true;
      this.bone[ha].add(hand);
      if (s === "R") this.hideInFP.push(hand, thumb);
      // felt boot
      const bootMesh = new THREE.Mesh(tint(new THREE.SphereGeometry(0.058, 16, 10), 0xffffff, 0, 0), boot);
      bootMesh.scale.set(0.95, 0.72, 1.35);
      bootMesh.position.set(0, 0.005, 0.028);
      bootMesh.castShadow = bootMesh.receiveShadow = true;
      this.bone[fo].add(bootMesh);
      const cuff = new THREE.Mesh(tint(new THREE.TorusGeometry(0.043, 0.014, 6, 16), 0xffffff, 0, 0), boot);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = 0.038;
      bootMesh.parent!.add(cuff);
      // joint stitches
      const st = new THREE.Mesh(tint(new THREE.TorusGeometry(0.047, 0.005, 4, 18), 0xffffff, 0, 0), stitch);
      st.rotation.x = Math.PI / 2;
      st.position.y = -0.005;
      this.bone[kn].add(st);
    }

    // head
    const head = new THREE.Group();
    head.position.set(0, 0.128, 0.004);
    this.bone.head.add(head);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = head) => {
      if (!geo.attributes.color) tint(geo, 0xffffff, 0, 0);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      this.hideInFP.push(m);
      return m;
    };
    const skull = new THREE.SphereGeometry(0.182, 36, 28);
    const sp = skull.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const v = _a.fromBufferAttribute(sp, i);
      const k = 1 + Math.sin(v.x * 31 + v.y * 17) * 0.012 + Math.sin(v.z * 23 - v.y * 29) * 0.01;
      const cheek = v.y < 0 ? 1 + (-v.y / 0.182) * 0.05 : 1;
      sp.setXYZ(i, v.x * k * cheek, v.y * k * 0.96, v.z * k);
    }
    skull.computeVertexNormals();
    add(skull, skin);
    // a mismatched patch on one cheek
    const patchGeo = new THREE.SphereGeometry(0.1845, 10, 8, Math.PI * 0.2, Math.PI * 0.13, Math.PI * 0.55, Math.PI * 0.14);
    add(patchGeo, patch);
    // button eyes: one bigger than the other
    for (const [x, r] of [
      [0.066, 0.044],
      [-0.068, 0.036],
    ]) {
      const eg = new THREE.Group();
      eg.position.set(x, 0.008, 0.167);
      eg.rotation.y = x * 2.2;
      head.add(eg);
      const disc = add(new THREE.CylinderGeometry(r, r, 0.022, 24), eye, 0, 0, 0, eg);
      disc.rotation.x = Math.PI / 2;
      const rim = add(new THREE.TorusGeometry(r * 0.84, r * 0.13, 6, 24), eye, 0, 0, 0.011, eg);
      rim.castShadow = false;
      for (const [hx, hy] of [
        [-0.3, 0.3],
        [0.3, -0.3],
      ]) add(new THREE.SphereGeometry(r * 0.14, 8, 6), stitch, hx * r, hy * r, 0.012, eg);
      for (const a of [Math.PI / 4, -Math.PI / 4]) {
        const th = add(new THREE.BoxGeometry(r * 1.05, 0.006, 0.004), stitch, 0, 0, 0.016, eg);
        th.rotation.z = a;
      }
      const glint = add(new THREE.SphereGeometry(r * 0.13, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.8) }), r * 0.35, r * 0.4, 0.015, eg);
      glint.castShadow = false;
    }
    // stitched mouth
    for (let i = 0; i < 5; i++) {
      const u = (i - 2) / 2;
      const m = add(new THREE.BoxGeometry(0.006, 0.026, 0.006), stitch, u * 0.045, -0.067 + u * u * 0.014, 0.17 - u * u * 0.012);
      m.rotation.z = u * -0.4 + (i % 2 ? 0.25 : -0.25);
    }
    const seam = add(new THREE.TorusGeometry(0.181, 0.0045, 4, 40, Math.PI * 0.62), stitch, 0, 0, 0);
    seam.rotation.set(0, Math.PI / 2, Math.PI * 0.18);
    // hood
    const hood = new THREE.SphereGeometry(0.212, 32, 18, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.68);
    add(hood, teal, 0, 0.012, -0.016);

    // yarn hair rooted around the forehead
    const roots: [number, number, number, number, number, number][] = [];
    for (let i = 0; i < 9; i++) {
      const u = (i - 4) / 4;
      const a = u * 1.15;
      const x = Math.sin(a) * 0.17;
      const y = 0.118 - Math.abs(u) * 0.045;
      const z = Math.cos(a) * 0.125;
      roots.push([x, y, z, u * 0.7 + (i % 2 ? 0.15 : -0.1), -0.7, 0.55 - Math.abs(u) * 0.4]);
    }
    for (const [x, y, z, dx, dy, dz] of roots) {
      const d = new THREE.Vector3(dx, dy, dz);
      this.hair.push(new SpringStrand(new THREE.Vector3(x, y, z), [d.clone(), d.clone().add(new THREE.Vector3(0, -0.8, 0)), new THREE.Vector3(dx * 0.3, -1, dz * 0.2)], 0.036));
    }
    const strand = new THREE.CylinderGeometry(0.011, 0.015, 1, 6);
    this.hairMesh = new THREE.InstancedMesh(strand, yarn, this.hair.length * 3);
    this.hairMesh.frustumCulled = false;
    this.hairMesh.castShadow = true;
    this.world.add(this.hairMesh);
    this.hideInFP.push(this.hairMesh);
    // hood tip on a spring bone
    this.hoodTip = new SpringStrand(new THREE.Vector3(0, 0.16, -0.14), [new THREE.Vector3(0, 0.5, -1), new THREE.Vector3(0, -0.15, -1), new THREE.Vector3(0, -0.8, -0.7)], 0.07);
    for (let i = 0; i < 3; i++) {
      const g = tint(new THREE.CylinderGeometry(0.064 - (i + 1) * 0.019, 0.064 - i * 0.019, 1, 10), 0xffffff, 0, 0);
      const m = new THREE.Mesh(g, teal);
      m.castShadow = true;
      this.world.add(m);
      this.hoodSegs.push(m);
      this.hideInFP.push(m);
    }

    // cape
    const chest = wp("chest");
    const restCape = (u: number, v: number) => {
      const a = lerp(-1.75, 1.75, u);
      const flare = 1 + v * 0.75;
      return new THREE.Vector3(Math.sin(a) * 0.152 * flare, 0.082 - v * 0.47, -Math.cos(a) * 0.115 * flare - v * 0.1).add(chest);
    };
    this.cape = new Cloth(11, 11, restCape, 3);
    for (let i = 0; i < 11; i++) {
      const p = restCape(i / 10, 0);
      this.capeLocal.push(this.bone.chest.worldToLocal(p.clone()));
      this.capePins.push(p.clone());
    }
    this.capeMesh = new THREE.Mesh(this.cape.geometry, teal);
    this.capeMesh.castShadow = true;
    this.capeMesh.receiveShadow = true;
    this.capeMesh.frustumCulled = false;
    this.world.add(this.capeMesh);
    this.hideInFP.push(this.capeMesh);
    const clasp = add(new THREE.SphereGeometry(0.022, 10, 8), brass, 0, 0.05, 0.112, this.bone.chest);
    clasp.castShadow = false;

    // lantern
    const part = (g: THREE.BufferGeometry, mat: THREE.Material, y: number, x = 0, z = 0) => {
      if (!g.attributes.color) tint(g, 0xffffff, 0, 0);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.castShadow = false;
      this.lantern.add(m);
      this.hideInFP.push(m);
      return m;
    };
    part(new THREE.TorusGeometry(0.022, 0.005, 6, 14), brass, 0);
    part(new THREE.ConeGeometry(0.062, 0.045, 8), brass, -0.038);
    part(new THREE.CylinderGeometry(0.058, 0.064, 0.018, 8), brass, -0.168);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.78;
      part(new THREE.CylinderGeometry(0.0055, 0.0055, 0.11, 5), brass, -0.112, Math.cos(a) * 0.05, Math.sin(a) * 0.05);
    }
    part(new THREE.CylinderGeometry(0.047, 0.047, 0.108, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xffb45a, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false, emissive: 0xff8a20, emissiveIntensity: 0.6 }), -0.112);
    part(new THREE.CylinderGeometry(0.016, 0.018, 0.04, 8), skin, -0.14);
    const flame = new THREE.Mesh(flameGeometry(), this.flameMat);
    flame.position.y = -0.116;
    flame.scale.setScalar(0.052);
    this.lantern.add(flame);
    this.hideInFP.push(flame);
    this.flame = flame;
    this.world.add(this.lantern);
    const links = tint(new THREE.TorusGeometry(0.016, 0.004, 4, 8), 0xffffff, 0, 0);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(links, brass);
      this.world.add(m);
      this.chainLinks.push(m);
      this.hideInFP.push(m);
    }
    // personal boil seed for the puppet materials
    for (const mat of [skin, patch, tunic, teal, boot]) {
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (shader, r) => {
        prev.call(mat, shader, r);
        shader.uniforms.uBoil = this.boilUniform;
      };
      mat.customProgramCacheKey = () => "doll" + (mat === teal ? "-lining" : "");
    }
  }

  private flame: THREE.Mesh;
  private flameMat = flameMaterial();
  private chainLinks: THREE.Mesh[] = [];

  setFlame(power: number) {
    this.flame.scale.setScalar(0.022 + 0.032 * power);
    this.flameMat.uniforms.uPower.value = 0.35 + 0.65 * power;
  }

  setFirstPerson(on: boolean) {
    if (on === this.fp) return;
    this.fp = on;
    for (const m of this.hideInFP) {
      if (on) {
        this.originals.set(m, m.material);
        m.material = SHADOW_ONLY;
      } else {
        const o = this.originals.get(m);
        if (o) m.material = o;
      }
    }
  }

  update(dt: number, s: DollState, stepped: boolean) {
    this.root.position.set(s.x, s.y, s.z);
    if (stepped || !this.initialized) this.heading = s.heading;
    this.root.rotation.y = this.heading;

    const next: ClipName = s.dead ? "dead" : s.hurt > 0 ? "hurt" : s.dashing ? "dash" : !s.grounded ? (s.vy > 2.6 ? "jump" : s.vy > -2.5 ? "apex" : "fall") : s.landTimer > 0 ? "land" : s.speed > 0.7 ? "run" : "idle";
    if (next !== this.clip) {
      this.from.set(this.shown);
      this.blend = 0;
      this.clip = next;
      this.clipTime = 0;
    }
    this.clipTime += dt;
    this.runPhase += (dt * Math.min(1.3, s.speed / 4.3)) / CLIPS.run.duration;

    if (stepped || !this.initialized) {
      const q = (t: number) => Math.floor(t * 12 + 1e-4) / 12;
      const t = next === "run" ? q(this.runPhase * CLIPS.run.duration) : q(this.clipTime);
      sampleClip(CLIPS[next], t, this.pose);
      this.blend = Math.min(1, this.blend + 0.55);
      for (let i = 0; i < CHANNELS; i++) this.shown[i] = lerp(this.from[i], this.pose[i], this.blend);
      BONES.forEach((name, i) => this.bone[name].rotation.set(this.shown[i * 3], this.shown[i * 3 + 1], this.shown[i * 3 + 2]));
      this.bone.hips.position.y = REST.hips[2] + this.shown[CHANNELS - 1];
      this.root.updateMatrixWorld(true);
      this.postIK(s);
      this.boil = (this.boil + 1) % 97;
      this.boilUniform.value = this.boil;
    }
    this.root.updateMatrixWorld(true);
    this.secondary(dt, s, stepped);
    this.initialized = true;
  }

  private postIK(s: DollState) {
    const fwd = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    // plant feet on uneven ground
    if (s.grounded && (this.clip === "idle" || this.clip === "land") && !s.dead) {
      const offs: number[] = [];
      const feet = (["L", "R"] as const).map((side) => {
        const f = this.bone[`foot${side}` as BoneName].getWorldPosition(new THREE.Vector3());
        const g = s.groundAt(f.x, f.z, s.y);
        const off = g === null ? 0 : clamp(g - s.y, -0.16, 0.2);
        offs.push(off);
        return { side, f, off };
      });
      const drop = Math.min(0, ...offs);
      if (drop < -0.005) {
        this.bone.hips.position.y += drop;
        this.root.updateMatrixWorld(true);
      }
      for (const { side, f, off } of feet) {
        if (Math.abs(off) < 0.008 && drop > -0.005) continue;
        const knee = this.bone[`knee${side}` as BoneName].getWorldPosition(new THREE.Vector3());
        solveIK(this.bone[`thigh${side}` as BoneName], this.bone[`knee${side}` as BoneName], this.bone[`foot${side}` as BoneName], f.setY(f.y + off), knee.addScaledVector(fwd, 0.6));
      }
    }
    // hold the lantern out, forward and to the side
    if (this.clip !== "dead" && this.clip !== "hurt") {
      const dash = this.clip === "dash" ? 0.5 : 0;
      const sway = this.clip === "run" ? Math.sin(this.runPhase * Math.PI * 4) * 0.02 : 0;
      const target = this.bone.chest.localToWorld(new THREE.Vector3(-0.19 - dash * 0.06, -0.02 + sway, 0.2 - dash * 0.25));
      const pole = this.bone.chest.localToWorld(new THREE.Vector3(-0.55, -0.35, -0.2));
      solveIK(this.bone.shoulderR, this.bone.elbowR, this.bone.handR, target, pole);
    }
    // glance toward threats and lamps
    let want = 0;
    if (s.lookTarget && !s.dead) {
      this.bone.head.getWorldPosition(_a);
      _b.subVectors(s.lookTarget, _a);
      const d = _b.length();
      if (d < 22) {
        this.bone.neck.getWorldQuaternion(_pq);
        _b.applyQuaternion(_pq.invert()).normalize();
        const yaw = Math.atan2(_b.x, _b.z);
        if (Math.abs(yaw) < 2.1) {
          const pitch = -Math.asin(clamp(_b.y, -1, 1));
          want = 1;
          this.bone.head.rotation.y = lerp(this.bone.head.rotation.y, clamp(yaw, -1.0, 1.0), this.look);
          this.bone.head.rotation.x = lerp(this.bone.head.rotation.x, clamp(pitch, -0.65, 0.5), this.look);
        }
      }
    }
    this.look = clamp(this.look + (want ? 0.2 : -0.2), 0, 0.85);
    this.root.updateMatrixWorld(true);
  }

  private secondary(dt: number, s: DollState, stepped: boolean) {
    const B = this.bone;
    B.hips.getWorldPosition(this.spheres[0].c);
    B.chest.getWorldPosition(this.spheres[1].c);
    B.head.localToWorld(this.spheres[2].c.set(0, 0.128, 0));
    B.kneeL.getWorldPosition(this.spheres[3].c);
    B.kneeR.getWorldPosition(this.spheres[4].c);
    this.headPos.copy(this.spheres[2].c);
    this.headCollider[0].c.copy(this.spheres[2].c);
    const headMatrix = new THREE.Matrix4().copy(B.head.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(0, 0.128, 0.004));
    const headQ = B.head.getWorldQuaternion(new THREE.Quaternion());
    for (let i = 0; i < this.capePins.length; i++) B.chest.localToWorld(this.capePins[i].copy(this.capeLocal[i]));
    const handPos = B.handR.localToWorld(new THREE.Vector3(0, -0.04, 0.012));
    if (!this.initialized) {
      const offset = this.capePins[5].clone().sub(this.cape.points[5]);
      this.cape.reset(offset);
      for (const h of this.hair) h.reset(headMatrix);
      this.hoodTip.reset(headMatrix);
      this.chain.reset(handPos);
    } else if (this.cape.points[5].distanceTo(this.capePins[5]) > 1.5) {
      this.cape.reset(this.capePins[5].clone().sub(this.cape.points[5]));
      this.chain.reset(handPos);
      for (const h of this.hair) h.reset(headMatrix);
      this.hoodTip.reset(headMatrix);
    }
    const h = Math.min(dt, 1 / 60);
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let k = 0; k < Math.min(3, steps); k++) {
      this.cape.step(h, this.capePins, this.spheres, s.grounded ? s.y + 0.015 : -100, s.wind);
      this.chain.step(h, handPos, [this.spheres[0], this.spheres[1]]);
      for (const strand of this.hair) strand.step(h, headMatrix, headQ, this.headCollider);
      this.hoodTip.step(h, headMatrix, headQ, this.spheres);
    }
    // lantern follows the chain end
    const end = this.chain.points[3];
    const above = this.chain.points[2];
    _a.subVectors(end, above).normalize();
    _q.setFromUnitVectors(_b.set(0, -1, 0), _a);
    this.lantern.quaternion.slerp(_q, 0.35);
    this.lantern.position.copy(end);
    this.lanternPos.set(0, -0.11, 0).applyQuaternion(this.lantern.quaternion).add(end);
    for (let i = 0; i < 3; i++) {
      const a = this.chain.points[i];
      const b = this.chain.points[i + 1];
      const link = this.chainLinks[i];
      link.position.copy(a).lerp(b, 0.5);
      link.quaternion.setFromUnitVectors(_b.set(0, 1, 0), _a.subVectors(b, a).normalize());
      if (i % 2) link.rotateY(Math.PI / 2);
    }
    const origin = this.root.position;
    if (stepped || !this.initialized) {
      this.cape.writeGeometry(origin);
      const m = new THREE.Matrix4();
      const scale = new THREE.Vector3();
      const mid = new THREE.Vector3();
      let n = 0;
      for (const strand of this.hair) {
        for (let i = 0; i < 3; i++) {
          const a = strand.joints[i];
          const b = strand.joints[i + 1];
          mid.copy(a).lerp(b, 0.5).sub(origin);
          _a.subVectors(b, a);
          const len = _a.length();
          _q.setFromUnitVectors(_b.set(0, 1, 0), _a.normalize());
          m.compose(mid, _q, scale.set(1, len * 1.25, 1));
          this.hairMesh.setMatrixAt(n++, m);
        }
      }
      this.hairMesh.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < 3; i++) {
        const a = this.hoodTip.joints[i];
        const b = this.hoodTip.joints[i + 1];
        const seg = this.hoodSegs[i];
        _a.subVectors(b, a);
        const len = _a.length();
        seg.userData.offset = a.clone().lerp(b, 0.5).sub(origin);
        seg.quaternion.setFromUnitVectors(_b.set(0, 1, 0), _a.normalize());
        seg.scale.set(1, len * 1.15, 1);
      }
    }
    this.capeMesh.position.copy(origin);
    this.hairMesh.position.copy(origin);
    for (const seg of this.hoodSegs) if (seg.userData.offset) seg.position.copy(seg.userData.offset).add(origin);
  }
}
