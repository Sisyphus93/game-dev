import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { bakeAO, candle, colored } from "./geometry";
import { makeFlame, type FlameFX } from "./level";
import { LAYER_HEAD, waxMaterial, type FlameLink, type Materials } from "./materials";
import { STOP_FPS, clamp, damp, kelvin, noise3 } from "./math";
import type { CollisionWorld } from "./physics";
import type { Player } from "./player";
import { Cloth, type Sphere } from "./verlet";

type Pose = Record<string, number>;
type Clip = { len: number; keys: Pose[]; loop: boolean };

/** Hand-keyed clips. Channels are bone rotations (radians) plus hips height offset. */
const CLIPS: Record<string, Clip> = {
  idle: {
    len: 2.6,
    loop: true,
    keys: [
      { hipsY: 0, chestX: -0.03, headX: 0.02, headZ: 0.05, aLx: 0.08, aLz: -0.16, fLx: 0.12, aRx: 0.55, aRz: 0.18, fRx: 1.0 },
      { hipsY: -0.008, chestX: 0.02, headX: 0.06, headZ: 0.08, aLx: 0.1, aLz: -0.19, fLx: 0.16, aRx: 0.52, aRz: 0.2, fRx: 1.04 },
      { hipsY: -0.012, chestX: 0.04, headX: 0.03, headZ: -0.02, aLx: 0.07, aLz: -0.17, fLx: 0.14, aRx: 0.5, aRz: 0.18, fRx: 1.06 },
      { hipsY: -0.004, chestX: -0.01, headX: -0.02, headZ: -0.06, headY: 0.35, aLx: 0.05, aLz: -0.15, fLx: 0.1, aRx: 0.56, aRz: 0.17, fRx: 1.0 },
    ],
  },
  run: {
    len: 1,
    loop: true,
    keys: [
      { hipsY: -0.035, spineX: -0.16, chestY: 0.18, headX: 0.12, aLx: -0.55, fLx: 0.7, aRx: 0.95, fRx: 0.9, legL: 0.75, kneeL: -0.2, legR: -0.65, kneeR: -0.7 },
      { hipsY: -0.06, spineX: -0.19, chestY: 0.08, headX: 0.15, aLx: -0.25, fLx: 0.75, aRx: 0.8, fRx: 0.95, legL: 0.35, kneeL: -0.45, legR: -0.35, kneeR: -1.45 },
      { hipsY: 0.012, spineX: -0.14, chestY: -0.06, headX: 0.09, aLx: 0.2, fLx: 0.85, aRx: 0.55, fRx: 1.0, legL: -0.15, kneeL: -0.15, legR: 0.35, kneeR: -1.3 },
      { hipsY: 0.028, spineX: -0.15, chestY: -0.14, headX: 0.1, aLx: 0.6, fLx: 0.95, aRx: 0.3, fRx: 1.1, legL: -0.55, kneeL: -0.35, legR: 0.75, kneeR: -0.7 },
      { hipsY: -0.035, spineX: -0.16, chestY: -0.18, headX: 0.12, aLx: 0.85, fLx: 0.9, aRx: 0.15, fRx: 0.9, legL: -0.65, kneeL: -0.7, legR: 0.75, kneeR: -0.2 },
      { hipsY: -0.06, spineX: -0.19, chestY: -0.08, headX: 0.15, aLx: 0.6, fLx: 0.9, aRx: 0.3, fRx: 0.95, legL: -0.35, kneeL: -1.45, legR: 0.35, kneeR: -0.45 },
      { hipsY: 0.012, spineX: -0.14, chestY: 0.06, headX: 0.09, aLx: 0.2, fLx: 0.85, aRx: 0.55, fRx: 1.0, legL: 0.35, kneeL: -1.3, legR: -0.15, kneeR: -0.15 },
      { hipsY: 0.028, spineX: -0.15, chestY: 0.14, headX: 0.1, aLx: -0.25, fLx: 0.75, aRx: 0.8, fRx: 1.0, legL: 0.75, kneeL: -0.7, legR: -0.55, kneeR: -0.35 },
    ],
  },
  jump: {
    len: 0.36,
    loop: false,
    keys: [
      { hipsY: -0.09, spineX: -0.3, headX: 0.2, aLx: -0.7, aLz: -0.4, fLx: 0.3, aRx: 0.2, aRz: 0.3, fRx: 1.1, legL: 0.6, kneeL: -1.2, legR: 0.6, kneeR: -1.2 },
      { hipsY: 0.03, spineX: -0.05, headX: -0.15, aLx: 1.9, aLz: -0.55, fLx: 0.3, aRx: 1.2, aRz: 0.35, fRx: 0.8, legL: 0.15, kneeL: -0.15, legR: -0.3, kneeR: -0.3 },
      { hipsY: 0.02, spineX: -0.08, headX: -0.1, aLx: 1.6, aLz: -0.8, fLx: 0.5, aRx: 1.0, aRz: 0.45, fRx: 0.9, legL: 0.75, kneeL: -1.3, legR: -0.1, kneeR: -0.55 },
    ],
  },
  fall: {
    len: 0.7,
    loop: true,
    keys: [
      { spineX: 0.06, headX: -0.28, aLx: 0.6, aLz: -1.35, fLx: 0.35, aRx: 0.9, aRz: 0.9, fRx: 0.7, legL: 0.4, kneeL: -0.6, legR: -0.15, kneeR: -0.45 },
      { spineX: 0.1, headX: -0.3, aLx: 0.9, aLz: -1.5, fLx: 0.5, aRx: 1.0, aRz: 1.0, fRx: 0.75, legL: 0.3, kneeL: -0.45, legR: 0.05, kneeR: -0.7 },
    ],
  },
  land: {
    len: 0.22,
    loop: false,
    keys: [
      { hipsY: -0.16, spineX: -0.45, headX: 0.3, aLx: 0.6, aLz: -0.7, fLx: 0.4, aRx: 0.8, aRz: 0.5, fRx: 0.9, legL: 0.9, kneeL: -1.6, legR: 0.7, kneeR: -1.5 },
      { hipsY: -0.02, spineX: -0.08, headX: 0.05, aLx: 0.1, aLz: -0.2, fLx: 0.2, aRx: 0.55, aRz: 0.2, fRx: 1.0, legL: 0.1, kneeL: -0.2, legR: 0.05, kneeR: -0.1 },
    ],
  },
  dash: {
    len: 0.2,
    loop: false,
    keys: [
      { spineX: -0.75, chestY: 0.2, headX: 0.55, aLx: -1.4, aLz: -0.5, fLx: 0.1, aRx: -0.6, aRz: 0.5, fRx: 0.5, legL: -0.4, kneeL: -0.8, legR: -0.9, kneeR: -0.5 },
      { spineX: -0.6, chestY: -0.1, headX: 0.45, aLx: -1.7, aLz: -0.35, fLx: 0.05, aRx: -0.9, aRz: 0.4, fRx: 0.4, legL: -0.7, kneeL: -0.4, legR: -0.6, kneeR: -1.1 },
    ],
  },
  cup: {
    len: 2,
    loop: true,
    keys: [
      { hipsY: -0.1, spineX: -0.34, headX: 0.22, aLx: 2.45, aLz: 0.42, fLx: 1.25, aRx: 0.3, aRz: 0.3, fRx: 1.5, legL: 0.55, kneeL: -1.0, legR: 0.25, kneeR: -0.75 },
      { hipsY: -0.11, spineX: -0.36, headX: 0.25, headY: 0.2, aLx: 2.4, aLz: 0.45, fLx: 1.3, aRx: 0.3, aRz: 0.3, fRx: 1.5, legL: 0.55, kneeL: -1.0, legR: 0.25, kneeR: -0.75 },
    ],
  },
  sneak: {
    len: 1,
    loop: true,
    keys: [
      { hipsY: -0.11, spineX: -0.4, headX: 0.25, aLx: 2.45, aLz: 0.42, fLx: 1.25, aRx: 0.3, aRz: 0.3, fRx: 1.5, legL: 0.8, kneeL: -0.7, legR: -0.1, kneeR: -0.9 },
      { hipsY: -0.08, spineX: -0.38, headX: 0.22, aLx: 2.45, aLz: 0.42, fLx: 1.25, aRx: 0.3, aRz: 0.3, fRx: 1.5, legL: 0.35, kneeL: -0.8, legR: 0.45, kneeR: -1.35 },
      { hipsY: -0.11, spineX: -0.4, headX: 0.25, aLx: 2.45, aLz: 0.42, fLx: 1.25, aRx: 0.3, aRz: 0.3, fRx: 1.5, legL: -0.1, kneeL: -0.9, legR: 0.8, kneeR: -0.7 },
      { hipsY: -0.08, spineX: -0.38, headX: 0.22, aLx: 2.45, aLz: 0.42, fLx: 1.25, aRx: 0.3, aRz: 0.3, fRx: 1.5, legL: 0.45, kneeL: -1.35, legR: 0.35, kneeR: -0.8 },
    ],
  },
  snuffed: {
    len: 1.2,
    loop: false,
    keys: [
      { hipsY: 0, spineX: 0, headX: 0, aRx: 0.5, fRx: 1.0 },
      { hipsY: -0.14, spineX: -0.5, headX: -0.2, aLx: 0.3, aRx: 0.3, fRx: 0.4, legL: 0.9, kneeL: -1.6, legR: 0.6, kneeR: -1.5 },
      { hipsY: -0.3, spineX: -0.9, headX: -0.5, headZ: 0.4, aLx: 0.2, aLz: -0.5, aRx: 0.1, aRz: 0.5, fRx: 0.2, legL: 1.5, kneeL: -2.3, legR: 1.2, kneeR: -2.2 },
    ],
  },
};

const CHANNELS = ["hipsY", "spineX", "chestX", "chestY", "headX", "headY", "headZ", "aLx", "aLz", "fLx", "aRx", "aRz", "fRx", "legL", "kneeL", "legR", "kneeR"];

function sampleClip(clip: Clip, t: number, out: Pose) {
  const n = clip.keys.length;
  let u = t / clip.len;
  u = clip.loop ? u - Math.floor(u) : clamp(u);
  const f = clip.loop ? u * n : u * (n - 1);
  const i = Math.floor(f);
  const k = f - i;
  const idx = (j: number) => (clip.loop ? ((j % n) + n) % n : clamp(j, 0, n - 1));
  const p0 = clip.keys[idx(i - 1)];
  const p1 = clip.keys[idx(i)];
  const p2 = clip.keys[idx(i + 1)];
  const p3 = clip.keys[idx(i + 2)];
  const k2 = k * k;
  const k3 = k2 * k;
  for (const c of CHANNELS) {
    const a = p0[c] ?? 0;
    const b = p1[c] ?? 0;
    const d = p2[c] ?? 0;
    const e = p3[c] ?? 0;
    // Catmull-Rom through the authored keys
    out[c] = 0.5 * (2 * b + (-a + d) * k + (2 * a - 5 * b + 4 * d - e) * k2 + (-a + 3 * b - 3 * d + e) * k3);
  }
  return out;
}

interface Seg {
  a: THREE.Vector3;
  b: THREE.Vector3;
  r0: number;
  r1: number;
  bone: number;
  parent: number;
}

/** Capsule segment with smooth weights toward the parent joint. */
function limb(s: Seg) {
  const dir = s.b.clone().sub(s.a);
  const len = dir.length();
  const g = new THREE.CapsuleGeometry(1, len, 5, 14, 7);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const mid = s.a.clone().add(s.b).multiplyScalar(0.5);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const t = clamp(v.y / len + 0.5);
    const r = s.r0 + (s.r1 - s.r0) * t;
    // caps are unit hemispheres: scale them by the local radius
    const capY = v.y > len / 2 ? len / 2 + (v.y - len / 2) * r : v.y < -len / 2 ? -len / 2 + (v.y + len / 2) * r : v.y;
    const bumps = 1 + noise3(v.x * 3 + s.bone, capY * 22, v.z * 3) * 0.08;
    v.set(v.x * r * bumps, capY, v.z * r * bumps).applyQuaternion(q).add(mid);
    pos.setXYZ(i, v.x, v.y, v.z);
    const wp = t < 0.28 ? 0.5 * (1 - t / 0.28) : 0;
    skinIndex.push(s.bone, s.parent, 0, 0);
    skinWeight.push(1 - wp, wp, 0, 0);
  }
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  g.computeVertexNormals();
  return bakeAO(g, { ao: 0, tint: 0.12, seed: s.bone });
}

function rigid(g: THREE.BufferGeometry, bone: number) {
  const n = g.getAttribute("position").count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    si[i * 4] = bone;
    sw[i * 4] = 1;
  }
  g.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
  return bakeAO(g, { ao: 0, tint: 0.12 });
}

function headGeometry() {
  const g = new THREE.SphereGeometry(0.2, 40, 30);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = Math.atan2(v.z, v.x);
    v.y *= 0.96;
    v.x *= 1.04;
    // melted crater around the wick
    if (v.y > 0.13) {
      const d = Math.hypot(v.x, v.z);
      v.y -= Math.max(0, 0.085 - d) * 0.55;
      if (d > 0.07 && d < 0.14) v.y += Math.max(0, noise3(a * 3.1, 1, 0)) * 0.026;
    }
    // drips running down the sides and back
    const front = v.z < -0.1 ? 0 : 1;
    const drip = Math.max(0, noise3(Math.cos(a) * 3.4, Math.sin(a) * 3.4, 2.2) - 0.08) * front;
    const band = Math.exp(-((v.y - 0.04 + drip * 0.12) ** 2) * 160);
    const s = 1 + drip * band * 0.22 + noise3(v.x * 13, v.y * 13, v.z * 13) * 0.025;
    v.x *= s;
    v.z *= s;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return bakeAO(g, { ao: 0.12, aoHeight: 0.2, tint: 0.08 });
}

export class PlayerRig {
  readonly root = new THREE.Group();
  readonly viewmodel = new THREE.Group();
  readonly flame: FlameLink = {
    pos: { value: new THREE.Vector3() },
    color: { value: kelvin(1900) },
    power: { value: 1.6 },
  };
  readonly flameWorld = new THREE.Vector3();
  private bones: Record<string, THREE.Bone> = {};
  private headFlame: FlameFX;
  private taperFlame: FlameFX;
  private vmFlame: FlameFX;
  private vmHand = new THREE.Group();
  private vmShield = new THREE.Group();
  private taper = new THREE.Group();
  private key = new THREE.Group();
  private scarf: Cloth;
  private fpMeshes: THREE.Object3D[] = [];
  private fpSkirt!: THREE.Mesh;
  private pose: Pose = {};
  private blendPose: Pose = {};
  private clip = "idle";
  private clipTime = 0;
  private stepFrame = -1;
  private gait = 0;
  private landTimer = 0;
  private bend = new THREE.Vector3();
  private bendVel = new THREE.Vector3();
  private lastVel = new THREE.Vector3();
  private flameScale = 1;
  private sway = new THREE.Vector2();
  private vmBob = 0;
  onStep: () => void = () => {};

  constructor(mats: Materials, camera: THREE.Camera) {
    const wax = waxMaterial(0xe9dcc0, this.flame, 1);
    const waxDark = waxMaterial(0xcdb894, this.flame, 0.6);
    const B = (name: string, x: number, y: number, z: number, parent: THREE.Object3D) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      parent.add(b);
      this.bones[name] = b;
      return b;
    };
    const hips = B("hips", 0, 0.44, 0, this.root);
    const spine = B("spine", 0, 0.07, 0, hips);
    const chest = B("chest", 0, 0.11, 0, spine);
    const neck = B("neck", 0, 0.12, 0, chest);
    const head = B("head", 0, 0.05, 0, neck);
    for (const [s, x] of [
      ["L", -1],
      ["R", 1],
    ] as const) {
      const ua = B("arm" + s, 0.135 * x, 0.075, 0, chest);
      const fa = B("fore" + s, 0, -0.16, 0, ua);
      B("hand" + s, 0, -0.14, 0, fa);
      const th = B("thigh" + s, 0.072 * x, -0.02, 0, hips);
      const sh = B("shin" + s, 0, -0.2, 0, th);
      B("foot" + s, 0, -0.19, 0, sh);
    }
    this.root.updateMatrixWorld(true);
    const list = Object.values(this.bones);
    const index = (n: string) => list.indexOf(this.bones[n]);
    const at = (n: string) => this.bones[n].getWorldPosition(new THREE.Vector3());

    const lowerParts: THREE.BufferGeometry[] = [];
    const upperParts: THREE.BufferGeometry[] = [];
    lowerParts.push(rigid(new THREE.SphereGeometry(0.092, 18, 14).scale(1.1, 0.85, 0.95).translate(0, 0.45, 0), index("hips")));
    for (const s of ["L", "R"]) {
      lowerParts.push(limb({ a: at("thigh" + s), b: at("shin" + s), r0: 0.063, r1: 0.047, bone: index("thigh" + s), parent: index("hips") }));
      lowerParts.push(limb({ a: at("shin" + s), b: at("foot" + s), r0: 0.047, r1: 0.04, bone: index("shin" + s), parent: index("thigh" + s) }));
      const f = at("foot" + s);
      lowerParts.push(rigid(new THREE.SphereGeometry(0.05, 14, 10).scale(1.0, 0.62, 1.55).translate(f.x, f.y + 0.004, f.z - 0.026), index("foot" + s)));
      upperParts.push(limb({ a: at("arm" + s), b: at("fore" + s), r0: 0.043, r1: 0.033, bone: index("arm" + s), parent: index("chest") }));
      upperParts.push(limb({ a: at("fore" + s), b: at("hand" + s), r0: 0.034, r1: 0.027, bone: index("fore" + s), parent: index("arm" + s) }));
      const h = at("hand" + s);
      upperParts.push(rigid(new THREE.SphereGeometry(0.042, 14, 10).scale(0.85, 1.05, 0.95).translate(h.x, h.y - 0.025, h.z), index("hand" + s)));
      upperParts.push(rigid(new THREE.SphereGeometry(0.018, 8, 6).translate(h.x - (s === "R" ? 0.03 : -0.03), h.y - 0.012, h.z - 0.02), index("hand" + s)));
    }
    upperParts.push(limb({ a: at("spine").add(new THREE.Vector3(0, -0.02, 0)), b: at("chest").add(new THREE.Vector3(0, -0.01, 0)), r0: 0.092, r1: 0.105, bone: index("spine"), parent: index("hips") }));
    upperParts.push(limb({ a: at("chest"), b: at("neck").add(new THREE.Vector3(0, -0.04, 0)), r0: 0.108, r1: 0.082, bone: index("chest"), parent: index("spine") }));
    upperParts.push(limb({ a: at("neck").add(new THREE.Vector3(0, -0.03, 0)), b: at("head").add(new THREE.Vector3(0, 0.03, 0)), r0: 0.048, r1: 0.05, bone: index("neck"), parent: index("chest") }));

    const skeleton = new THREE.Skeleton(list);
    const skinned = (parts: THREE.BufferGeometry[], mat: THREE.Material) => {
      const m = new THREE.SkinnedMesh(mergeGeometries(parts)!, mat);
      this.root.add(m);
      m.updateMatrixWorld(true);
      m.bind(skeleton);
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    skinned(lowerParts, waxDark);
    const upper = skinned(upperParts, wax);

    // ragged linen smock, skinned between hips and chest
    const smockGeo = new THREE.CylinderGeometry(0.098, 0.168, 0.27, 28, 6, true);
    const sp = smockGeo.getAttribute("position") as THREE.BufferAttribute;
    const si: number[] = [];
    const sw: number[] = [];
    for (let i = 0; i < sp.count; i++) {
      const y = sp.getY(i);
      const a = Math.atan2(sp.getZ(i), sp.getX(i));
      if (y < -0.13) sp.setY(i, y - Math.abs(noise3(a * 5, 0, 3)) * 0.085);
      const t = clamp(y / 0.27 + 0.5);
      si.push(index("hips"), index("spine"), 0, 0);
      sw.push(1 - t, t, 0, 0);
    }
    smockGeo.translate(0, 0.52, 0);
    smockGeo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
    smockGeo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
    smockGeo.computeVertexNormals();
    const smock = new THREE.SkinnedMesh(smockGeo, mats.cloth);
    this.root.add(smock);
    smock.updateMatrixWorld(true);
    smock.bind(skeleton);
    smock.frustumCulled = false;
    smock.castShadow = smock.receiveShadow = true;

    // head with button eyes and a stitched mouth
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.155, 0);
    head.add(headGroup);
    const skull = new THREE.Mesh(headGeometry(), wax);
    skull.castShadow = true;
    skull.receiveShadow = true;
    headGroup.add(skull);
    const black = new THREE.MeshStandardMaterial({ color: 0x050303, roughness: 0.06, metalness: 0.2 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x8c6a32, roughness: 0.34, metalness: 0.9 });
    const thread = new THREE.MeshStandardMaterial({ color: 0x1a0c08, roughness: 0.9 });
    for (const x of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(x < 0 ? 0.042 : 0.033, 18, 14), black);
      eye.scale.z = 0.55;
      eye.position.set(0.072 * x, 0.004, -0.186);
      headGroup.add(eye);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(x < 0 ? 0.044 : 0.035, 0.006, 6, 24), brass);
      rim.position.set(0.072 * x, 0.004, -0.19);
      headGroup.add(rim);
      for (const r of [0.6, -0.6]) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(x < 0 ? 0.045 : 0.034, 0.005, 0.004), thread);
        st.position.set(0.072 * x, 0.004, -0.209 + (x < 0 ? -0.003 : 0.002));
        st.rotation.z = r;
        headGroup.add(st);
      }
    }
    for (let i = -3; i <= 3; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.032, 0.006), thread);
      tick.position.set(i * 0.019, -0.079 - (i * i) * 0.0012, -0.184 + (i * i) * 0.0022);
      tick.rotation.z = Math.sin(i * 7) * 0.25;
      headGroup.add(tick);
    }
    const wick = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.14, 0), new THREE.Vector3(-0.008, 0.21, 0), new THREE.Vector3(0.016, 0.25, -0.006)), 10, 0.009, 6),
      thread,
    );
    headGroup.add(wick);
    this.headFlame = makeFlame(0.17, 0.33, 5.2, new THREE.Color(1.0, 0.48, 0.14), 0.3, 1.05, 2.2);
    this.headFlame.group.position.set(0.012, 0.245, -0.004);
    headGroup.add(this.headFlame.group);

    // wind-up key in the back
    const keyShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.09, 8).rotateX(Math.PI / 2), brass);
    keyShaft.position.z = 0.04;
    this.key.add(keyShaft);
    for (const x of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.011, 8, 18), brass);
      loop.position.set(x * 0.037, 0, 0.092);
      this.key.add(loop);
    }
    this.key.position.set(0, 0.02, 0.095);
    chest.add(this.key);

    // the lighting taper in the right hand
    const buildTaper = (scale: number) => {
      const g = new THREE.Group();
      const rod = new THREE.Mesh(colored(new THREE.CylinderGeometry(0.011, 0.014, 0.24, 8), 1), brass);
      rod.position.y = 0.04;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.018, 0.026, 14, 1, true), brass);
      cup.position.y = 0.16;
      const wax2 = new THREE.Mesh(candle(0.017, 0.11, 5), mats.tallow);
      wax2.position.y = 0.16;
      g.add(rod, cup, wax2);
      const f = makeFlame(0.055, 0.11, 4.2, new THREE.Color(1.0, 0.55, 0.2), 0.22, 0.42, 7.7);
      f.group.position.y = 0.272;
      g.add(f.group);
      g.scale.setScalar(scale);
      return { g, f };
    };
    const t1 = buildTaper(1);
    this.taper = t1.g;
    this.taperFlame = t1.f;
    this.taper.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) o.castShadow = true;
    });
    this.root.add(this.taper);

    // shroud scarf (Verlet cloth)
    const neckPos = new THREE.Vector3();
    const side = new THREE.Vector3();
    this.scarf = new Cloth(
      7,
      13,
      0.24,
      0.66,
      mats.cloth,
      (c, out) => {
        this.bones.chest.getWorldPosition(neckPos);
        const yaw = this.root.rotation.y;
        side.set(Math.cos(yaw), 0, -Math.sin(yaw));
        const u = c / 6 - 0.5;
        out.copy(neckPos).addScaledVector(side, u * 0.19);
        out.x += Math.sin(yaw) * (0.092 - u * u * 0.12);
        out.z += Math.cos(yaw) * (0.092 - u * u * 0.12);
        out.y += 0.1;
      },
      -0.25,
      0.32,
    );
    this.scarf.gravity = -7;

    // seen only in first person: a short waist hem, so looking down shows legs and feet
    this.fpSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.104, 0.06, 28, 1, true), mats.cloth);
    this.fpSkirt.position.set(0, 0.012, 0.028);
    this.fpSkirt.visible = false;
    this.fpSkirt.receiveShadow = true;
    hips.add(this.fpSkirt);

    // meshes that become shadow-only proxies in first person
    this.fpMeshes = [upper, smock, headGroup, this.key, this.scarf.mesh, this.taper];
    for (const m of this.fpMeshes) m.traverse((o) => o.layers.set(o.layers.isEnabled(4) ? 4 : LAYER_HEAD));
    this.headFlame.group.children.forEach((c, i) => {
      if (i === 1) c.layers.set(LAYER_HEAD);
    });

    // first-person viewmodel: hand, sleeve and taper; a second hand to cup the flame
    const sleeveMat = mats.cloth;
    const hand = (mirror: number) => {
      const g = new THREE.Group();
      const palm = new THREE.Mesh(bakeAO(new THREE.SphereGeometry(0.034, 20, 14).scale(0.9, 1.15, 1) as THREE.BufferGeometry, { ao: 0 }), wax);
      g.add(palm);
      for (let i = 0; i < 3; i++) {
        const finger = new THREE.Mesh(bakeAO(new THREE.CapsuleGeometry(0.0105, 0.026, 4, 8), { ao: 0 }), wax);
        finger.position.set(-0.024 * mirror, 0.022 - i * 0.022, -0.014);
        finger.rotation.set(0.2, 0, Math.PI / 2);
        g.add(finger);
      }
      const armDir = new THREE.Vector3(0.45 * mirror, -0.55, 0.7).normalize();
      const fore = new THREE.Mesh(bakeAO(new THREE.CapsuleGeometry(0.027, 0.2, 5, 12), { ao: 0 }), wax);
      fore.position.copy(armDir).multiplyScalar(0.13);
      fore.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir);
      g.add(fore);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.062, 0.15, 16, 1, true), sleeveMat);
      sleeve.position.copy(armDir).multiplyScalar(0.25);
      sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), armDir);
      g.add(sleeve);
      return g;
    };
    this.vmHand = hand(1);
    const t2 = buildTaper(0.8);
    t2.g.position.set(-0.012, 0.02, -0.02);
    t2.g.rotation.set(-0.12, 0, 0.06);
    this.vmHand.add(t2.g);
    this.vmFlame = t2.f;
    this.vmShield = hand(-1);
    this.viewmodel.add(this.vmHand, this.vmShield);
    this.viewmodel.visible = false;
    camera.add(this.viewmodel);
  }

  reset() {
    this.scarf.reset();
    this.clip = "idle";
    this.flameScale = 1;
    this.bend.set(0, 0, 0);
    this.bendVel.set(0, 0, 0);
  }

  get scarfMesh() {
    return this.scarf.mesh;
  }

  setFirstPerson(fp: boolean) {
    this.viewmodel.visible = fp;
    this.fpSkirt.visible = fp;
    for (const f of [this.headFlame, this.taperFlame]) {
      f.flame.visible = !fp;
      f.group.children[2].visible = !fp;
    }
  }

  /** Flame position in view space for the wax subsurface term. */
  updateView(camera: THREE.Camera) {
    this.flame.pos.value.copy(this.flameWorld).applyMatrix4(camera.matrixWorldInverse);
  }

  update(dt: number, time: number, player: Player, world: CollisionWorld, look: THREE.Vector2, firstPerson: boolean, dead: boolean) {
    const v = player.velocity;
    const hs = Math.hypot(v.x, v.z);
    this.root.position.copy(player.position);
    this.root.rotation.y = player.facing;

    // choose clip
    for (const e of player.events) if (e.type === "land") this.landTimer = e.impact > 6 ? 0.22 : 0.14;
    this.landTimer -= dt;
    let next: string;
    if (dead) next = "snuffed";
    else if (player.dashTime > 0) next = "dash";
    else if (!player.onGround) next = v.y > 1.2 ? "jump" : "fall";
    else if (player.cupped) next = hs > 0.4 ? "sneak" : "cup";
    else if (hs > 0.6) next = "run";
    else if (this.landTimer > 0) next = "land";
    else next = "idle";
    if (next !== this.clip) {
      this.clip = next;
      this.clipTime = 0;
      this.stepFrame = -1;
    }
    this.clipTime += dt;
    if (next === "run" || next === "sneak") {
      const before = this.gait;
      this.gait += (dt * hs) / (next === "run" ? 1.45 : 1.0);
      if (Math.floor(this.gait * 2) !== Math.floor(before * 2)) this.onStep();
    }

    // stop-motion: only re-pose on 12fps boundaries
    const frame = Math.floor(time * STOP_FPS);
    const newFrame = frame !== this.stepFrame;
    if (newFrame) {
      this.stepFrame = frame;
      const clip = CLIPS[this.clip];
      const t = this.clip === "run" || this.clip === "sneak" ? this.gait * clip.len : this.clipTime;
      sampleClip(clip, t, this.pose);
      for (const c of CHANNELS) {
        const prev = this.blendPose[c] ?? this.pose[c];
        this.blendPose[c] = prev + (this.pose[c] - prev) * 0.72;
      }
      this.applyPose(this.blendPose, frame);
      this.root.updateMatrixWorld(true);
      if (player.onGround && !dead && this.clip !== "dash") this.plantFeet(player, world);
      this.root.updateMatrixWorld(true);
    }

    // keep the taper upright in the right hand
    this.root.updateMatrixWorld(true);
    const hand = this.bones.handR.getWorldPosition(new THREE.Vector3());
    this.root.worldToLocal(hand);
    this.taper.position.set(hand.x, hand.y - 0.03, hand.z - 0.028);
    this.taper.rotation.set(player.dashTime > 0 ? 0.9 : -0.08, 0, -0.08);
    this.key.rotation.z = player.dashTime > 0 ? this.key.rotation.z + dt * 30 : Math.floor(time * 2) * 0.5;

    // wick flame: a damped spring pulled against acceleration
    const accel = v.clone().sub(this.lastVel);
    this.lastVel.copy(v);
    this.bendVel.addScaledVector(accel, -0.035);
    const targetBend = v.clone().multiplyScalar(-0.022);
    targetBend.y = Math.max(-0.05, targetBend.y * 0.4);
    this.bendVel.addScaledVector(targetBend.sub(this.bend), 90 * dt);
    this.bendVel.multiplyScalar(Math.exp(-9 * dt));
    this.bend.addScaledVector(this.bendVel, dt);
    this.bend.clampLength(0, 0.24);

    const vigor = dead ? 0 : (0.45 + 0.55 * (player.flame / 100)) * (player.cupped ? 0.5 : 1);
    this.flameScale = damp(this.flameScale, vigor, dead ? 9 : 6, dt);
    const flicker = 1 + noise3(Math.floor(time * STOP_FPS) * 0.83, 2.7, 0) * 0.14;
    this.headFlame.group.scale.setScalar(Math.max(0.001, this.flameScale * flicker));
    this.taperFlame.group.scale.setScalar(dead ? 0.001 : flicker);
    this.vmFlame.group.scale.setScalar(dead ? 0.001 : flicker);
    for (const f of [this.headFlame, this.taperFlame]) (f.flame.material as THREE.ShaderMaterial).uniforms.uBend.value.copy(this.bend);
    this.flame.power.value = 1.7 * this.flameScale * flicker;
    this.headFlame.group.getWorldPosition(this.flameWorld);
    this.flameWorld.y += 0.09;

    // scarf
    const spheres: Sphere[] = [
      { c: this.bones.chest.getWorldPosition(new THREE.Vector3()), r: 0.125 },
      { c: this.bones.hips.getWorldPosition(new THREE.Vector3()), r: 0.15 },
      { c: this.bones.head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.15, 0)), r: 0.21 },
    ];
    const wind = new THREE.Vector3(-v.x * 2.2 + 0.6, player.dashTime > 0 ? 4 : 0, -v.z * 2.2 + 0.4);
    this.scarf.update(dt, wind, time, spheres, player.onGround ? player.position.y : -1e9);

    // first-person viewmodel with inertial sway and quantised bob
    if (firstPerson) {
      this.sway.x = damp(this.sway.x, clamp(-look.x * 0.0009, -0.05, 0.05), 8, dt);
      this.sway.y = damp(this.sway.y, clamp(look.y * 0.0009, -0.05, 0.05), 8, dt);
      if (player.onGround && hs > 0.5) this.vmBob += dt * hs * 0.72;
      const q = Math.floor(this.vmBob * STOP_FPS) / STOP_FPS;
      const bx = Math.sin(q * Math.PI) * 0.01;
      const by = Math.abs(Math.cos(q * Math.PI)) * 0.012 + Math.sin(Math.floor(time * STOP_FPS) / STOP_FPS * 1.7) * 0.002;
      const dash = player.dashTime > 0 ? 1 : 0;
      this.vmHand.position.set(
        0.135 + this.sway.x + bx,
        -0.135 + this.sway.y + by - clamp(v.y * 0.004, -0.03, 0.03) - (player.cupped ? 0.03 : 0),
        -0.33 + dash * 0.05,
      );
      this.vmHand.rotation.set(this.sway.y * 1.5 - dash * 0.5, this.sway.x * 2, -this.sway.x * 1.5);
      const up = player.cupped ? 1 : 0;
      this.vmShield.position.x = damp(this.vmShield.position.x, up ? 0.055 : -0.34, 10, dt);
      this.vmShield.position.y = damp(this.vmShield.position.y, up ? -0.035 : -0.3, 10, dt);
      this.vmShield.position.z = -0.29;
      this.vmShield.rotation.set(0.2, -0.6, -0.5 * up);
    }
  }

  private applyPose(p: Pose, frame: number) {
    const b = this.bones;
    // "boil": the tiny imprecision of a puppeteer re-posing between frames
    const j = (k: number) => noise3(frame * 0.91, k * 7.3, 0.5) * 0.028;
    b.hips.position.y = 0.44 + (p.hipsY ?? 0);
    b.hips.rotation.set(0, 0, j(1) * 0.6);
    b.spine.rotation.set(p.spineX, p.chestY * 0.4, j(2));
    b.chest.rotation.set(p.chestX, p.chestY * 0.6, 0);
    b.neck.rotation.set(p.headX * 0.4, 0, j(3));
    b.head.rotation.set(p.headX * 0.6 + j(4), p.headY + j(5), p.headZ + j(6));
    b.armL.rotation.set(p.aLx + j(7), 0, p.aLz || -0.14);
    b.foreL.rotation.set(p.fLx + j(8), 0, 0);
    b.armR.rotation.set(p.aRx + j(9), 0, p.aRz || 0.16);
    b.foreR.rotation.set(p.fRx + j(10), 0, 0);
    b.thighL.rotation.set(p.legL, 0, -0.02);
    b.shinL.rotation.set(p.kneeL, 0, 0);
    b.footL.rotation.set(-(p.legL + p.kneeL) * 0.5, 0, 0);
    b.thighR.rotation.set(p.legR, 0, 0.02);
    b.shinR.rotation.set(p.kneeR, 0, 0);
    b.footR.rotation.set(-(p.legR + p.kneeR) * 0.5, 0, 0);
  }

  /** Raycast under each foot and solve a two-bone chain so soles meet uneven ground. */
  private plantFeet(player: Player, world: CollisionWorld) {
    const base = player.position.y;
    const down = new THREE.Vector3(0, -1, 0);
    const targets: { s: string; target: THREE.Vector3; normal: THREE.Vector3; drop: number }[] = [];
    for (const s of ["L", "R"]) {
      const foot = this.bones["foot" + s].getWorldPosition(new THREE.Vector3());
      const lift = Math.max(0.03, foot.y - base);
      const hit = world.raycast(new THREE.Vector3(foot.x, base + 0.4, foot.z), down, 0.75);
      if (!hit || hit.normal.y < 0.5) continue;
      const offset = clamp(hit.point.y - base, -0.18, 0.2);
      targets.push({ s, target: new THREE.Vector3(foot.x, base + offset + lift, foot.z), normal: hit.normal, drop: offset });
    }
    if (!targets.length) return;
    const pelvis = Math.min(0, ...targets.map((t) => t.drop));
    this.bones.hips.position.y += pelvis;
    this.root.updateMatrixWorld(true);
    const pole = new THREE.Vector3(-Math.sin(player.facing), 0, -Math.cos(player.facing));
    for (const t of targets) this.solveLeg(t.s, t.target, pole);
  }

  private solveLeg(s: string, target: THREE.Vector3, pole: THREE.Vector3) {
    const thigh = this.bones["thigh" + s];
    const shin = this.bones["shin" + s];
    const H = thigh.getWorldPosition(new THREE.Vector3());
    const a = 0.2;
    const b = 0.19;
    const to = target.clone().sub(H);
    const d = clamp(to.length(), Math.abs(a - b) + 0.01, a + b - 0.002);
    const dir = to.normalize();
    const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    const perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const knee = H.clone().addScaledVector(dir, a * cosA).addScaledVector(perp, a * sinA);
    const end = H.clone().addScaledVector(dir, d);
    const orient = (bone: THREE.Bone, from: THREE.Vector3, toPt: THREE.Vector3) => {
      const y = from.clone().sub(toPt).normalize();
      const z = pole.clone().negate();
      z.addScaledVector(y, -z.dot(y)).normalize();
      const x = new THREE.Vector3().crossVectors(y, z);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(parent.invert().multiply(q));
      bone.updateMatrixWorld(true);
    };
    orient(thigh, H, knee);
    orient(shin, knee, end);
    const foot = this.bones["foot" + s];
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.root.rotation.y);
    const parent = shin.getWorldQuaternion(new THREE.Quaternion());
    foot.quaternion.copy(parent.invert().multiply(flat));
  }

  dispose() {
    this.viewmodel.removeFromParent();
  }
}
