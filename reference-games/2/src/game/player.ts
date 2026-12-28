import * as THREE from 'three';
import { StopCurve, angleDamp, clamp, damp, fbm3, kelvin, saturate, type StopClock } from './core';
import { Collider, World } from './colliders';
import { merge, taperedTube, worldUV } from './geo';
import { createFlameMaterial, flameGeometry, glowSprite, type Materials, type SharedUniforms } from './materials';
import { Verlet } from './physics';

export const PLAYER = {
  radius: 0.28,
  height: 1.15,
  step: 0.34,
  speed: 5.1,
  hushSpeed: 2.3,
  gravity: 24,
  fallGravity: 31,
  jump: 8.75,
  dashSpeed: 14,
  dashTime: 0.17,
  coyote: 0.12,
  buffer: 0.14,
};

export interface PlayerInput {
  moveX: number;
  moveY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  hush: boolean;
}

export interface PlayerEvents {
  jump: () => void;
  land: (impact: number) => void;
  dash: (dir: THREE.Vector3) => void;
  step: () => void;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/* ----------------------------------------- Curves ------------------------------------------- */

const CYCLE = 8 / 12;
const thighRun = new StopCurve([[0, -0.85], [1 / 6, -0.15], [2 / 6, 0.75], [3 / 6, 0.05]], CYCLE);
const kneeRun = new StopCurve([[0, 0.2], [1 / 6, 0.35], [2 / 6, 0.45], [3 / 6, 1.45]], CYCLE);
const bobRun = new StopCurve([[0, -0.02], [1 / 6, 0.045], [2 / 6, -0.02], [3 / 6, 0.045]], CYCLE);
const armRun = new StopCurve([[0, 0.75], [1 / 6, 0.2], [2 / 6, -0.75], [3 / 6, -0.1]], CYCLE);
const breathe = new StopCurve([[0, 0], [0.8, 0.035], [1.6, 0.005], [2.0, -0.01]], 2.4);
const glance = new StopCurve([[0, 0], [1.6, 0], [2.1, 0.7], [3.2, 0.62], [3.8, 0.05], [5.2, -0.62], [6.3, -0.55], [6.9, 0]], 8);

/* --------------------------------------- Skin builder --------------------------------------- */

interface Joint {
  p: THREE.Vector3;
  r: number;
  bone: number;
}

/** Builds a smooth capsule chain with per-vertex skin weights that blend across joints. */
function skinChain(joints: Joint[], radial = 14) {
  const pos: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
  const rings: Array<{ c: THREE.Vector3; r: number; b0: number; b1: number; w: number; dir: THREE.Vector3 }> = [];
  for (let s = 0; s < joints.length - 1; s++) {
    const a = joints[s], b = joints[s + 1];
    const dir = V(0, 0, 0).subVectors(b.p, a.p).normalize();
    const sub = 6;
    for (let i = s === 0 ? 0 : 1; i <= sub; i++) {
      const t = i / sub;
      let b0 = a.bone, b1 = a.bone, w = 0;
      if (t < 0.3 && s > 0) { b1 = joints[s - 1].bone; w = 0.5 * (1 - t / 0.3); }
      else if (t > 0.7 && s < joints.length - 2) { b1 = b.bone; w = 0.5 * ((t - 0.7) / 0.3); }
      rings.push({ c: a.p.clone().lerp(b.p, t), r: a.r + (b.r - a.r) * t, b0, b1, w, dir });
    }
  }
  const cap = (ring: (typeof rings)[number], sign: number) => {
    const out: typeof rings = [];
    for (let i = 1; i <= 3; i++) {
      const a = (i / 3.3) * (Math.PI / 2);
      out.push({ ...ring, c: ring.c.clone().addScaledVector(ring.dir, sign * Math.sin(a) * ring.r), r: ring.r * Math.cos(a) });
    }
    return out;
  };
  const all = [...cap(rings[0], -1).reverse(), ...rings, ...cap(rings[rings.length - 1], 1)];
  let ref = V(0, 0, 1);
  all.forEach((ring, k) => {
    const d = ring.dir;
    const n1 = ref.clone().addScaledVector(d, -ref.dot(d));
    if (n1.lengthSq() < 1e-3) n1.set(1, 0, 0).addScaledVector(d, -d.x);
    n1.normalize();
    ref = n1;
    const n2 = V(0, 0, 0).crossVectors(d, n1);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const lump = 1 + (fbm3(ring.c.x * 14 + Math.cos(a) * 2, ring.c.y * 14, ring.c.z * 14 + Math.sin(a) * 2, 2) - 0.5) * 0.18;
      const p = ring.c.clone().addScaledVector(n1, Math.cos(a) * ring.r * lump).addScaledVector(n2, Math.sin(a) * ring.r * lump);
      pos.push(p.x, p.y, p.z);
      uv.push(j / radial, k * 0.06);
      si.push(ring.b0, ring.b1, 0, 0);
      sw.push(1 - ring.w, ring.w, 0, 0);
    }
  });
  const row = radial + 1;
  for (let i = 0; i < all.length - 1; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * row + j, b = a + row;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mergeSkinned(list: THREE.BufferGeometry[]) {
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'];
  const data: Record<string, number[]> = {};
  names.forEach((n) => (data[n] = []));
  const index: number[] = [];
  let base = 0;
  for (const g of list) {
    for (const n of names) data[n].push(...(g.attributes[n].array as unknown as number[]));
    index.push(...Array.from(g.index!.array, (i) => i + base));
    base += g.attributes.position.count;
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(data.skinIndex, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(data.skinWeight, 4));
  out.setIndex(index);
  return out;
}

/* -------------------------------------------- IK -------------------------------------------- */

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion();

function aimBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  qa.setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  bone.parent!.getWorldQuaternion(qp);
  bone.getWorldQuaternion(qb);
  bone.quaternion.copy(qp.invert().multiply(qa.multiply(qb)));
  bone.updateMatrixWorld(true);
}

export function solveTwoBone(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3) {
  const A = upper.getWorldPosition(V(0, 0, 0));
  const B = lower.getWorldPosition(V(0, 0, 0));
  const C = end.getWorldPosition(V(0, 0, 0));
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
  const dir = target.clone().sub(A);
  const d = clamp(dir.length(), Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
  dir.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const K = A.clone().addScaledVector(dir, a).addScaledVector(p, h);
  aimBone(upper, B.sub(A), K.clone().sub(A));
  const B2 = lower.getWorldPosition(V(0, 0, 0));
  const C2 = end.getWorldPosition(V(0, 0, 0));
  aimBone(lower, C2.sub(B2), target.clone().sub(B2));
}

/* ----------------------------------------- Player rig --------------------------------------- */

const BIND = {
  root: [0, 0, 0], hips: [0, 0.4, 0], spine: [0, 0.52, 0], chest: [0, 0.66, 0], neck: [0, 0.78, 0], head: [0, 0.85, 0],
  shR: [-0.14, 0.72, 0], elR: [-0.235, 0.575, 0], haR: [-0.27, 0.43, 0.04],
  shL: [0.14, 0.72, 0], elL: [0.235, 0.575, 0], haL: [0.27, 0.43, 0.04],
  thR: [-0.085, 0.38, 0], knR: [-0.095, 0.215, 0.012], ftR: [-0.1, 0.055, 0],
  thL: [0.085, 0.38, 0], knL: [0.095, 0.215, 0.012], ftL: [0.1, 0.055, 0],
} as const;
type BoneName = keyof typeof BIND;
const PARENT: Record<BoneName, BoneName | null> = {
  root: null, hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  shR: 'chest', elR: 'shR', haR: 'elR', shL: 'chest', elL: 'shL', haL: 'elL',
  thR: 'hips', knR: 'thR', ftR: 'knR', thL: 'hips', knL: 'thL', ftL: 'knL',
};

export class Player {
  readonly pos = V(0, 0, 16.5);
  readonly vel = V(0, 0, 0);
  readonly group = new THREE.Group();
  readonly flamePos = V(0, 1.4, 16.5);
  facing = Math.PI;
  grounded = true;
  ground: Collider | null = null;
  wax = 100;
  hushing = false;
  interactT = 2;
  private coyote = 0;
  private buffer = 0;
  private jumpCut = false;
  private dashT = 0;
  private dashCd = 0;
  airDash = 1;
  private readonly dashDir = V(0, 0, 1);
  private knockT = 0;
  private runPhase = 0;
  private squash = 0;
  private lastStepSign = 1;
  private idleT = 0;

  private bones = {} as Record<BoneName, THREE.Bone>;
  private upperParts: THREE.Object3D[] = [];
  private feet: THREE.Mesh[] = [];
  private flame: THREE.Mesh;
  private glow: THREE.Sprite;
  private taperFlame: THREE.Mesh;
  private scarf = new Verlet();
  private scarfMesh: THREE.Mesh;
  private firstPerson = false;

  constructor(mats: Materials, shared: SharedUniforms) {
    const names = Object.keys(BIND) as BoneName[];
    const bindPos = (n: BoneName) => V(BIND[n][0], BIND[n][1], BIND[n][2]);
    for (const n of names) {
      const b = new THREE.Bone();
      b.name = n;
      this.bones[n] = b;
      const parent = PARENT[n];
      if (parent) {
        b.position.subVectors(bindPos(n), bindPos(parent));
        this.bones[parent].add(b);
      }
    }
    const bi = (n: BoneName) => names.indexOf(n);
    const J = (n: BoneName, r: number, dy = 0): Joint => ({ p: bindPos(n).add(V(0, dy, 0)), r, bone: bi(n) });
    const upperGeo = mergeSkinned([
      skinChain([J('spine', 0.14, -0.03), J('chest', 0.142), J('neck', 0.082), J('neck', 0.055, 0.07)]),
      skinChain([J('shR', 0.055), J('elR', 0.045), J('haR', 0.036)], 10),
      skinChain([J('shL', 0.055), J('elL', 0.045), J('haL', 0.036)], 10),
    ]);
    const lowerGeo = mergeSkinned([
      skinChain([J('hips', 0.085, -0.05), J('hips', 0.122, 0.02), J('spine', 0.128)]),
      skinChain([J('thR', 0.07), J('knR', 0.055), J('ftR', 0.047)], 10),
      skinChain([J('thL', 0.07), J('knL', 0.055), J('ftL', 0.047)], 10),
    ]);
    const skeletonBones = names.map((n) => this.bones[n]);
    const upper = new THREE.SkinnedMesh(upperGeo, mats.hero);
    const lower = new THREE.SkinnedMesh(lowerGeo, mats.hero);
    upper.add(this.bones.root);
    this.group.add(upper, lower);
    this.group.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(skeletonBones);
    upper.bind(skeleton);
    lower.bind(skeleton, upper.matrixWorld);
    for (const m of [upper, lower]) {
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
    }
    this.upperParts.push(upper);

    const attach = (bone: BoneName, mesh: THREE.Object3D, upperBody: boolean) => {
      this.bones[bone].add(mesh);
      mesh.traverse((c) => {
        c.castShadow = !(c as THREE.Sprite).isSprite;
        c.receiveShadow = true;
      });
      if (upperBody) this.upperParts.push(mesh);
      return mesh;
    };

    for (const f of ['ftR', 'ftL'] as const) {
      const foot = new THREE.Mesh(worldUV(new THREE.SphereGeometry(0.064, 14, 10).scale(1.05, 0.72, 1.55).translate(0, -0.012, 0.035), 2), mats.hero);
      attach(f, foot, false);
      this.feet.push(foot);
    }
    for (const h of ['haR', 'haL'] as const) {
      attach(h, new THREE.Mesh(worldUV(new THREE.SphereGeometry(0.046, 12, 10).scale(1, 1.2, 0.85).translate(0, -0.02, 0.005), 2), mats.hero), true);
    }

    // Head – a lumpy hand-moulded ball of wax.
    const headGroup = new THREE.Group();
    const headGeo = new THREE.IcosahedronGeometry(0.205, 5);
    const hp = headGeo.attributes.position;
    const hv = new THREE.Vector3();
    for (let i = 0; i < hp.count; i++) {
      hv.fromBufferAttribute(hp, i);
      const n = fbm3(hv.x * 9 + 3, hv.y * 9, hv.z * 9, 3);
      hv.multiplyScalar(1 + (n - 0.5) * 0.14);
      for (const ex of [-0.072, 0.072]) {
        const d = hv.distanceTo(V(ex, 0.015, 0.19));
        if (d < 0.07) hv.z -= (0.07 - d) * 0.6;
      }
      hp.setXYZ(i, hv.x, hv.y * 1.02, hv.z * 0.96);
    }
    headGeo.computeVertexNormals();
    worldUV(headGeo, 2.2);
    headGroup.add(new THREE.Mesh(headGeo, mats.hero));
    for (const ex of [-0.072, 0.072]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.043, 16, 12).scale(0.92, 1.22, 0.55), mats.black);
      eye.position.set(ex, 0.012, 0.168);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.01, 8, 6), mats.pupil);
      pupil.position.set(ex * 0.9, 0.022, 0.196);
      headGroup.add(eye, pupil);
    }
    const mouth = new THREE.Mesh(
      merge([
        new THREE.BoxGeometry(0.06, 0.008, 0.008),
        ...[-0.02, 0, 0.02].map((x) => new THREE.BoxGeometry(0.006, 0.026, 0.008).translate(x, 0, 0)),
      ]),
      mats.black,
    );
    mouth.position.set(0, -0.072, 0.186);
    mouth.rotation.x = 0.35;
    headGroup.add(mouth);
    const drips: THREE.BufferGeometry[] = [];
    for (const [a, top, len, r] of [[0.9, 0.1, 0.13, 0.022], [2.2, 0.14, 0.2, 0.028], [3.4, 0.12, 0.11, 0.02], [4.4, 0.15, 0.22, 0.026], [5.6, 0.13, 0.09, 0.018], [1.6, 0.17, 0.1, 0.022]]) {
      const c = Math.sin(a), s = Math.cos(a);
      const R = (y: number) => Math.sqrt(Math.max(0.005, 0.2 * 0.2 - y * y)) + 0.004;
      const pts = [V(c * R(top), top, s * R(top)), V(c * R(top - len * 0.5), top - len * 0.5, s * R(top - len * 0.5)), V(c * R(top - len), top - len, s * R(top - len))];
      drips.push(taperedTube(pts, r * 0.6, r * 0.8, 6, 6), new THREE.SphereGeometry(r, 8, 6).scale(1, 1.35, 1).translate(pts[2].x, pts[2].y, pts[2].z));
    }
    drips.push(new THREE.TorusGeometry(0.075, 0.035, 8, 20).rotateX(Math.PI / 2).translate(0, 0.19, 0));
    headGroup.add(new THREE.Mesh(worldUV(merge(drips), 2), mats.hero));
    const wick = new THREE.Mesh(taperedTube([V(0, 0.19, 0), V(0.004, 0.235, 0), V(0.02, 0.265, 0.005)], 0.011, 0.008, 5, 6), mats.black);
    headGroup.add(wick);
    headGroup.position.set(0, 0.135, 0.005);
    attach('head', headGroup, true);

    this.flame = new THREE.Mesh(flameGeometry(0.88), createFlameMaterial(shared, 1.3, 0.31 * 0.88, 3.4));
    this.flame.position.set(0.012, 0.25, 0);
    headGroup.add(this.flame);
    this.glow = glowSprite(kelvin(1900), 1.0, 0.4);
    this.glow.position.set(0, 0.36, 0);
    headGroup.add(this.glow);
    this.flame.castShadow = false;

    // Scarf knot and the held taper.
    const knot = new THREE.Mesh(
      merge([
        new THREE.TorusGeometry(0.092, 0.035, 10, 24).rotateX(Math.PI / 2),
        new THREE.SphereGeometry(0.038, 10, 8).translate(0.05, -0.01, 0.09),
        taperedTube([V(0.05, -0.02, 0.095), V(0.07, -0.09, 0.14), V(0.06, -0.17, 0.15)], 0.022, 0.008, 6, 6),
      ]),
      mats.scarf,
    );
    knot.position.set(0, 0.005, 0);
    attach('neck', knot, true);

    const taper = new THREE.Group();
    taper.add(
      new THREE.Mesh(worldUV(new THREE.CylinderGeometry(0.013, 0.018, 0.36, 8).translate(0, 0.12, 0), 3), mats.waxPale),
      new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.035, 4).translate(0, 0.316, 0), mats.black),
      new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 12).rotateX(Math.PI / 2).translate(0, -0.03, 0), mats.brass),
    );
    this.taperFlame = new THREE.Mesh(flameGeometry(0.34), createFlameMaterial(shared, 8.7, 0.31 * 0.34, 3));
    this.taperFlame.position.set(0, 0.325, 0);
    taper.add(this.taperFlame);
    taper.rotation.x = 0.55;
    taper.position.set(0, -0.03, 0.03);
    attach('haR', taper, true);
    this.taperFlame.castShadow = false;

    // Verlet scarf tail.
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < 2; i++) this.scarf.add(V((i - 0.5) * 0.09, 0.8 - j * 0.07, 16.4 - j * 0.02), j === 0 ? 0 : 1);
    }
    for (let j = 0; j < 8; j++) {
      this.scarf.link(j * 2, j * 2 + 1, 1, 0.085 - j * 0.004);
      if (j < 7) {
        this.scarf.link(j * 2, j * 2 + 2, 1, 0.072);
        this.scarf.link(j * 2 + 1, j * 2 + 3, 1, 0.072);
        this.scarf.link(j * 2, j * 2 + 3, 0.4);
        this.scarf.link(j * 2 + 1, j * 2 + 2, 0.4);
        if (j < 6) this.scarf.link(j * 2, j * 2 + 4, 0.15, 0.144);
      }
    }
    this.scarfMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 7), mats.scarf);
    this.scarfMesh.frustumCulled = false;
    this.scarfMesh.castShadow = this.scarfMesh.receiveShadow = true;
  }

  /** The scarf lives in world space, so it is attached to the scene separately. */
  get worldExtras() {
    return this.scarfMesh;
  }

  get dashing() {
    return this.dashT > 0;
  }

  get horizontalSpeed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /** Head-height point used for camera targets and line-of-sight. */
  head(target = V(0, 0, 0)) {
    return target.set(this.pos.x, this.pos.y + 0.98, this.pos.z);
  }

  setFirstPerson(on: boolean) {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    const layer = on ? 1 : 0;
    // The bones live under the upper mesh, so only that mesh itself is swapped (not its subtree).
    for (const o of this.upperParts) {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.layers.set(layer);
      else o.traverse((c) => c.layers.set(layer));
    }
    this.scarfMesh.layers.set(layer);
    // Nudge the feet forward so they peek past the belly when you look down.
    for (const f of this.feet) {
      f.position.z = on ? 0.17 : 0;
      f.scale.setScalar(on ? 1.15 : 1);
    }
  }

  knockback(v: THREE.Vector3) {
    this.vel.copy(v);
    this.grounded = false;
    this.ground = null;
    this.knockT = 0.4;
    this.dashT = 0;
    this.jumpCut = true;
  }

  respawn(p: THREE.Vector3, facing: number) {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.facing = facing;
    this.grounded = true;
    this.ground = null;
    this.dashT = this.dashCd = this.knockT = this.buffer = this.coyote = 0;
    this.airDash = 1;
    this.interactT = 2;
    const n = this.scarf.pos.length;
    for (let i = 0; i < n; i++) {
      const j = Math.floor(i / 2);
      this.scarf.pos[i].set(p.x + ((i % 2) - 0.5) * 0.08, p.y + 0.8 - j * 0.07, p.z - Math.cos(facing) * 0.12);
      this.scarf.prev[i].copy(this.scarf.pos[i]);
    }
  }

  step(dt: number, input: PlayerInput, camYaw: number, world: World, events: PlayerEvents) {
    this.coyote = this.grounded ? PLAYER.coyote : this.coyote - dt;
    this.buffer = input.jumpPressed ? PLAYER.buffer : this.buffer - dt;
    this.dashCd -= dt;
    this.knockT -= dt;
    this.hushing = input.hush && this.grounded && this.dashT <= 0;
    if (this.grounded) this.airDash = 1;

    if (this.grounded && this.ground) {
      this.pos.add(this.ground.delta);
      if (this.ground.deltaYaw) {
        const c = this.ground.center, dx = this.pos.x - c.x, dz = this.pos.z - c.z;
        const cos = Math.cos(this.ground.deltaYaw), sin = Math.sin(this.ground.deltaYaw);
        this.pos.x = c.x + dx * cos + dz * sin;
        this.pos.z = c.z - dx * sin + dz * cos;
        this.facing += this.ground.deltaYaw;
      }
    }

    const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    const wish = V(cy * input.moveX - sy * input.moveY, 0, -sy * input.moveX - cy * input.moveY);
    if (wish.lengthSq() > 1) wish.normalize();
    const speed = this.hushing ? PLAYER.hushSpeed : PLAYER.speed;

    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vel.set(this.dashDir.x * PLAYER.dashSpeed, 0, this.dashDir.z * PLAYER.dashSpeed);
      if (this.dashT <= 0) this.vel.multiplyScalar(PLAYER.speed / PLAYER.dashSpeed);
    } else {
      let accel = this.grounded ? 48 : 22;
      const has = wish.lengthSq() > 0.01;
      if (!has && !this.grounded) accel = 6;
      if (this.knockT > 0) accel = 5;
      const tx = wish.x * speed, tz = wish.z * speed;
      const dx = tx - this.vel.x, dz = tz - this.vel.z;
      const d = Math.hypot(dx, dz);
      const k = d > 0 ? Math.min(1, (accel * dt) / d) : 0;
      this.vel.x += dx * k;
      this.vel.z += dz * k;
      const g = this.vel.y > 0 && input.jumpHeld && !this.jumpCut ? PLAYER.gravity : PLAYER.fallGravity;
      this.vel.y = Math.max(this.vel.y - g * dt, -19);
    }

    if (this.buffer > 0 && this.coyote > 0 && this.dashT <= 0) {
      this.vel.y = PLAYER.jump;
      this.buffer = 0;
      this.coyote = 0;
      this.grounded = false;
      this.ground = null;
      this.jumpCut = false;
      this.squash = -0.6;
      events.jump();
    }
    if (!input.jumpHeld && this.vel.y > 0 && !this.jumpCut && this.knockT <= 0) {
      this.vel.y *= 0.5;
      this.jumpCut = true;
    }

    if (input.dashPressed && this.dashCd <= 0 && (this.grounded || this.airDash > 0)) {
      if (wish.lengthSq() > 0.04) this.dashDir.copy(wish).normalize();
      else this.dashDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
      if (!this.grounded) this.airDash--;
      this.dashT = PLAYER.dashTime;
      this.dashCd = 0.45;
      this.jumpCut = true;
      this.vel.y = 0;
      this.facing = Math.atan2(this.dashDir.x, this.dashDir.z);
      events.dash(this.dashDir);
    }

    if (wish.lengthSq() > 0.02 && this.dashT <= 0) this.facing = angleDamp(this.facing, Math.atan2(wish.x, wish.z), 16, dt);

    // Horizontal motion & walls.
    const sub = this.dashT > 0 ? 3 : 1;
    for (let i = 0; i < sub; i++) {
      this.pos.x += (this.vel.x * dt) / sub;
      this.pos.z += (this.vel.z * dt) / sub;
      const bx = this.pos.x, bz = this.pos.z;
      if (world.pushOut(this.pos, PLAYER.radius, this.pos.y + PLAYER.step, this.pos.y + PLAYER.height)) {
        const nx = this.pos.x - bx, nz = this.pos.z - bz;
        const l = Math.hypot(nx, nz);
        if (l > 1e-6) {
          const vn = (this.vel.x * nx + this.vel.z * nz) / l;
          if (vn < 0) {
            this.vel.x -= (nx / l) * vn;
            this.vel.z -= (nz / l) * vn;
          }
        }
      }
    }

    // Vertical motion, ground & ceilings.
    const prevY = this.pos.y;
    const wasGrounded = this.grounded;
    this.pos.y += this.vel.y * dt;
    if (this.vel.y <= 0) {
      const hit = world.groundAt(this.pos.x, this.pos.z, PLAYER.radius, prevY + PLAYER.step);
      const snapDown = wasGrounded && hit && this.pos.y - hit.y < 0.3 && this.dashT <= 0;
      if (hit && (this.pos.y <= hit.y + 1e-3 || snapDown)) {
        const impact = -this.vel.y;
        this.pos.y = hit.y;
        this.vel.y = 0;
        this.grounded = true;
        this.ground = hit.collider;
        if (!wasGrounded && impact > 3) {
          this.squash = Math.min(1, impact / 14);
          events.land(impact);
        }
      } else {
        this.grounded = false;
        this.ground = null;
      }
    } else {
      this.grounded = false;
      this.ground = null;
      const ceil = world.ceilingAt(this.pos.x, this.pos.z, PLAYER.radius, prevY + PLAYER.height, this.pos.y + PLAYER.height);
      if (ceil < Infinity) {
        this.pos.y = Math.max(prevY, ceil - PLAYER.height);
        this.vel.y = 0;
      }
    }

    if (this.grounded && this.horizontalSpeed > 1) {
      this.runPhase += dt * (this.horizontalSpeed / PLAYER.speed) * 1.3;
      const sign = Math.sign(Math.sin((this.runPhase / CYCLE) * Math.PI * 2 + 0.01));
      if (sign !== this.lastStepSign) {
        this.lastStepSign = sign;
        events.step();
      }
    }
  }

  /** Visual update: pose on stop-motion frames, then IK, secondary motion and flame. */
  animate(dt: number, stop: StopClock, world: World, moving: boolean) {
    this.interactT += dt;
    this.group.position.copy(this.pos);
    this.squash = damp(this.squash, 0, 9, dt);
    this.idleT = moving ? 0 : this.idleT + dt;
    const melt = 0.84 + 0.16 * saturate(this.wax / 100);
    if (stop.stepped) {
      this.group.rotation.y = this.facing;
      const s = Math.floor(this.squash * 6) / 6;
      this.group.scale.set(1 + s * 0.14, melt * (1 - s * 0.2), 1 + s * 0.14);
      this.pose(stop, world);
    }
    this.group.updateMatrixWorld(true);

    const fp = this.flame.getWorldPosition(V(0, 0, 0));
    this.flamePos.set(fp.x, fp.y + 0.16, fp.z);
    const sway = (this.flame.material as THREE.ShaderMaterial).uniforms.uSway.value as THREE.Vector3;
    const local = V(-this.vel.x, -this.vel.y * 0.3, -this.vel.z).multiplyScalar(0.09).applyAxisAngle(V(0, 1, 0), -this.group.rotation.y);
    sway.x = damp(sway.x, clamp(local.x, -0.9, 0.9), 8, dt);
    sway.z = damp(sway.z, clamp(local.z, -0.9, 0.9), 8, dt);
    sway.y = damp(sway.y, clamp(local.y, -0.4, 0.6), 8, dt);
    const flameScale = (this.hushing ? 0.45 : 1) * (0.55 + 0.45 * saturate(this.wax / 70));
    this.flame.scale.setScalar(damp(this.flame.scale.x, flameScale, 10, dt));
    if (stop.stepped) this.glow.material.opacity = 0.34 * flameScale + Math.random() * 0.08;

    this.stepScarf(dt, stop);
  }

  private pose(stop: StopClock, world: World) {
    const b = this.bones;
    for (const bone of Object.values(b)) bone.rotation.set(0, 0, 0);
    b.hips.position.y = 0.4;
    const t = stop.tq;
    const speed = saturate(this.horizontalSpeed / PLAYER.speed);
    const ph = this.runPhase;

    // Rest: arms slightly bent, taper held forward.
    b.shR.rotation.set(-0.35, 0, -0.08);
    b.elR.rotation.set(-0.85, 0, 0.05);
    b.shL.rotation.set(0.05, 0, 0.08);
    b.elL.rotation.set(-0.25, 0, 0);

    if (this.dashT > 0) {
      b.hips.rotation.x = 0.55;
      b.spine.rotation.x = 0.4;
      b.head.rotation.x = -0.6;
      b.thR.rotation.x = 0.7;
      b.thL.rotation.x = 0.35;
      b.knR.rotation.x = 0.5;
      b.knL.rotation.x = 1.1;
      b.shR.rotation.set(1.0, 0, -0.5);
      b.shL.rotation.set(1.3, 0, 0.5);
    } else if (!this.grounded) {
      const up = saturate((this.vel.y + 2) / 8);
      b.thL.rotation.x = -1.05 * up - 0.25;
      b.knL.rotation.x = 1.5 * up + 0.4;
      b.thR.rotation.x = -0.35 * up + 0.05;
      b.knR.rotation.x = 0.8;
      b.spine.rotation.x = 0.12 + 0.1 * up;
      b.head.rotation.x = 0.25 * (1 - up) - 0.15 * up;
      const flail = Math.sin(t * 22) * 0.18 * (1 - up);
      b.shL.rotation.set(-0.4 * up, 0, 1.0 + up * 0.9 + flail);
      b.shR.rotation.set(-0.8, 0, -0.9 - up * 0.6 + flail);
      b.elL.rotation.x = -0.5;
    } else if (speed > 0.12) {
      const w = Math.min(1, speed * 1.2);
      b.thR.rotation.x = thighRun.at(ph) * w;
      b.knR.rotation.x = kneeRun.at(ph) * w;
      b.thL.rotation.x = thighRun.at(ph + CYCLE / 2) * w;
      b.knL.rotation.x = kneeRun.at(ph + CYCLE / 2) * w;
      b.hips.position.y = 0.4 + bobRun.at(ph) * w;
      b.hips.rotation.y = armRun.at(ph) * 0.14 * w;
      b.chest.rotation.y = -armRun.at(ph) * 0.2 * w;
      b.spine.rotation.x = 0.2 * w;
      b.head.rotation.x = -0.1 * w;
      b.shL.rotation.x = armRun.at(ph) * 0.95 * w;
      b.elL.rotation.x = -0.6 * w;
      b.shR.rotation.x = -0.45 - armRun.at(ph) * 0.3 * w;
    } else {
      const br = breathe.at(t);
      b.chest.rotation.x = br;
      b.hips.position.y = 0.4 - br * 0.12;
      b.shL.rotation.z = 0.08 + br * 1.2;
      if (this.idleT > 1) {
        const g = glance.at(t);
        b.head.rotation.y = g;
        b.neck.rotation.y = g * 0.25;
        b.head.rotation.x = Math.abs(g) * -0.12;
      }
    }

    if (this.hushing) {
      b.hips.position.y = 0.3;
      b.thR.rotation.x = b.thL.rotation.x = -0.9 + (speed > 0.1 ? thighRun.at(ph) * 0.35 : 0);
      b.knR.rotation.x = b.knL.rotation.x = 1.55;
      b.spine.rotation.x = 0.28;
      b.head.rotation.x = 0.2;
      b.shR.rotation.set(-2.5, 0, 0.25);
      b.elR.rotation.set(-0.9, 0, 0.5);
      b.shL.rotation.set(-2.6, 0, -0.25);
      b.elL.rotation.set(-0.9, 0, -0.5);
    }

    if (this.interactT < 0.7) {
      b.shR.rotation.set(-1.55, 0.1, 0);
      b.elR.rotation.set(-0.1, 0, 0);
      b.spine.rotation.x += 0.2;
    }

    // Foot placement IK on uneven ground.
    if (this.grounded && !this.hushing) {
      this.group.updateMatrixWorld(true);
      const fwd = V(Math.sin(this.facing), 0, Math.cos(this.facing));
      for (const [th, kn, ft] of [[b.thR, b.knR, b.ftR], [b.thL, b.knL, b.ftL]]) {
        const w = ft.getWorldPosition(V(0, 0, 0));
        const hit = world.groundAt(w.x, w.z, 0.01, this.pos.y + 0.3);
        if (!hit) continue;
        const rest = hit.y + 0.055;
        const planted = speed < 0.12;
        if ((planted && Math.abs(w.y - rest) > 0.012 && rest > this.pos.y - 0.2) || w.y < rest) {
          w.y = rest;
          solveTwoBone(th, kn, ft, w, fwd);
        }
      }
    }
  }

  private scarfAcc = 0;
  private stepScarf(dt: number, stop: StopClock) {
    const neck = this.bones.neck.getWorldPosition(V(0, 0, 0));
    const back = V(-Math.sin(this.group.rotation.y), 0, -Math.cos(this.group.rotation.y));
    const side = V(back.z, 0, -back.x);
    for (let i = 0; i < 2; i++) {
      const a = neck.clone().addScaledVector(back, 0.1).addScaledVector(side, (i - 0.5) * 0.08);
      a.y += 0.02;
      this.scarf.pos[i].copy(a);
      this.scarf.prev[i].copy(a);
    }
    this.scarfAcc += Math.min(dt, 0.05);
    const chest = V(this.pos.x, this.pos.y + 0.62, this.pos.z);
    const wind = V(Math.sin(stop.time * 1.3) * 1.6 + back.x * 2 - this.vel.x * 0.9, -6.5, Math.cos(stop.time * 1.9) * 1.6 + back.z * 2 - this.vel.z * 0.9);
    while (this.scarfAcc > 1 / 90) {
      this.scarfAcc -= 1 / 90;
      this.scarf.step(1 / 90, wind, 0.95, 5, (p) => {
        const dx = p.x - chest.x, dy = p.y - chest.y, dz = p.z - chest.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 0.19 && d > 1e-4) p.set(chest.x + (dx / d) * 0.19, chest.y + (dy / d) * 0.19, chest.z + (dz / d) * 0.19);
        if (p.y < this.pos.y + 0.03) p.y = this.pos.y + 0.03;
      });
    }
    if (!stop.stepped) return;
    const attr = this.scarfMesh.geometry.attributes.position;
    for (let i = 0; i < attr.count; i++) {
      const p = this.scarf.pos[i];
      attr.setXYZ(i, p.x, p.y, p.z);
    }
    attr.needsUpdate = true;
    this.scarfMesh.geometry.computeVertexNormals();
  }
}

/* ----------------------------------------- Viewmodel ---------------------------------------- */

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.02, 10);
  private rig = new THREE.Group();
  private right = new THREE.Group();
  private left = new THREE.Group();
  private sway = new THREE.Vector2();
  private dip = 0;
  private phase = 0;
  private flame: THREE.Mesh;
  private point: THREE.PointLight;
  private moon: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;

  constructor(mats: Materials, shared: SharedUniforms) {
    const arm = (side: number) => {
      const g = new THREE.Group();
      const sleeve = new THREE.Mesh(taperedTube([V(side * 0.14, -0.2, 0.22), V(side * 0.05, -0.06, 0.08), V(0, 0, 0)], 0.052, 0.033, 12, 14), mats.hero);
      const palm = new THREE.Mesh(worldUV(new THREE.SphereGeometry(0.04, 16, 12).scale(0.95, 1.1, 0.85), 3), mats.hero);
      g.add(sleeve, palm);
      for (let i = 0; i < 3; i++) {
        const f = new THREE.Mesh(
          taperedTube([V(side * 0.02 * (i - 1), 0.012 - i * 0.024, -0.02), V(-side * 0.01, 0.014 - i * 0.024, -0.052), V(-side * 0.038, 0.008 - i * 0.022, -0.038)], 0.013, 0.01, 7, 8),
          mats.hero,
        );
        g.add(f);
      }
      const thumb = new THREE.Mesh(taperedTube([V(-side * 0.02, 0.028, 0), V(-side * 0.04, 0.042, -0.025), V(-side * 0.038, 0.02, -0.046)], 0.015, 0.011, 7, 8), mats.hero);
      g.add(thumb);
      return g;
    };
    this.right = arm(1);
    this.left = arm(-1);
    const taper = new THREE.Group();
    taper.add(
      new THREE.Mesh(worldUV(new THREE.CylinderGeometry(0.011, 0.016, 0.24, 10).translate(0, 0.05, 0), 4), mats.waxPale),
      new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.025, 4).translate(0, 0.182, 0), mats.black),
      new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.005, 6, 14).rotateX(Math.PI / 2).translate(0, 0.045, 0), mats.brass),
    );
    this.flame = new THREE.Mesh(flameGeometry(0.22), createFlameMaterial(shared, 12.2, 0.31 * 0.22, 2.8));
    this.flame.position.set(0, 0.188, 0);
    taper.add(this.flame);
    const glow = glowSprite(kelvin(1900), 0.16, 0.45);
    glow.position.set(0, 0.215, 0);
    taper.add(glow);
    taper.position.set(-0.012, 0, -0.03);
    taper.rotation.set(-0.25, 0, 0.12);
    this.right.add(taper);
    this.rig.add(this.right, this.left);
    this.scene.add(this.camera);
    this.camera.add(this.rig);
    this.point = new THREE.PointLight(kelvin(1850), 0.25, 3, 2);
    this.point.position.set(0.12, -0.02, -0.5);
    this.camera.add(this.point);
    this.moon = new THREE.DirectionalLight(kelvin(7500), 0.5);
    this.scene.add(this.moon, this.moon.target);
    this.hemi = new THREE.HemisphereLight(kelvin(9000), kelvin(2500), 0.35);
    this.scene.add(this.hemi);
  }

  syncLights(main: THREE.Camera, moonDir: THREE.Vector3, env: THREE.Texture | null, moonColor: THREE.Color, flameIntensity: number) {
    this.camera.position.copy(main.position);
    this.camera.quaternion.copy(main.quaternion);
    this.moon.position.copy(main.position).add(moonDir);
    this.moon.target.position.copy(main.position);
    this.moon.color.copy(moonColor);
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.45;
    this.point.intensity = 0.28 * flameIntensity;
  }

  resize(aspect: number, fov: number) {
    this.camera.aspect = aspect;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, stop: StopClock, player: Player, lookX: number, lookY: number) {
    this.sway.x = damp(this.sway.x, clamp(-lookX * 0.0009, -0.06, 0.06), 9, dt);
    this.sway.y = damp(this.sway.y, clamp(lookY * 0.0009, -0.05, 0.05), 9, dt);
    const speed = player.grounded ? saturate(player.horizontalSpeed / PLAYER.speed) : 0;
    this.phase += dt * speed * 1.3;
    this.dip = damp(this.dip, player.dashing ? 0.07 : player.grounded ? 0 : clamp(-player.vel.y * 0.006, -0.05, 0.06), 10, dt);
    if (!stop.stepped) return;
    const bob = bobRun.at(this.phase) * speed * 0.45;
    const swing = armRun.at(this.phase) * speed * 0.012;
    const br = breathe.at(stop.tq) * 0.12;
    const reach = player.interactT < 0.7 ? Math.sin(saturate(player.interactT / 0.7) * Math.PI) : 0;
    const hush = player.hushing ? 1 : 0;
    const wide = Math.min(1, this.camera.aspect / 1.5);
    this.right.position.set(
      (0.2 - reach * 0.14 - hush * 0.15) * wide + this.sway.x + swing,
      -0.17 + bob + br - this.dip + this.sway.y + reach * 0.08 + hush * 0.03,
      -0.42 - reach * 0.22 + (player.dashing ? 0.06 : 0),
    );
    this.right.rotation.set(reach * -0.5, this.sway.x * 1.5, this.sway.x * 1.2);
    this.left.position.set(
      (-0.25 + hush * 0.2) * wide + this.sway.x - swing,
      -0.23 + bob * 0.8 + br - this.dip + this.sway.y + hush * 0.14,
      -0.44 - hush * 0.03,
    );
    this.left.rotation.set(hush * 0.3, -hush * 0.9, -this.sway.x);
    this.flame.scale.setScalar(hush ? 0.55 : 1);
  }
}
