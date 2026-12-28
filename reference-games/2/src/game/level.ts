import * as THREE from 'three';
import { DEG, STOP_FPS, StopCurve, clamp, kelvin, polar, radialYaw, rng, saturate, smoothstep, type StopClock } from './core';
import { BoxCollider, CylinderCollider, RibbonCollider, World, type Surface } from './colliders';
import { candleGeo, chippedBox, merge, orientSegment, rockGeo, taperedTube, worldUV } from './geo';
import { createFlameMaterial, flameGeometry, glowSprite, type Materials, type SharedUniforms } from './materials';
import { RigidBody, Verlet, prismGeometry, voronoiCells } from './physics';

export const STAGE_NAMES = ['The Tallow Graves', 'The Guttering Rooftops', "The Chandler's Spire"];

export const STORY = [
  '“She could not sleep unless every window glowed.”  — E.M.',
  '“Tonight I poured the baker. He has Wren’s smile.”',
  '“Wren says the dark has a face. I told her it has not.”',
  '“The fever. I sit beside her. The little lamps burn low.”',
  '“I cannot bring myself to light them anymore.”',
  '“Something has taken my snuffer from the bench.”',
  '“At night I hear its long legs upon the boards.”',
  '“If one wick survives, let it climb to the bell.”',
  '“Ring for morning, little one. Ring it for her.”',
];

export interface LevelEvents {
  crack: (p: THREE.Vector3) => void;
  shatter: (p: THREE.Vector3, porcelain: boolean) => void;
}

export interface LightSource {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  range: number;
  on: boolean;
  seed: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const q1 = new THREE.Quaternion();
const Y = V(0, 1, 0);

/* ----------------------------------------- Lantern ----------------------------------------- */

const igniteCurve = new StopCurve([[0, 0.15], [0.17, 2.1], [0.33, 0.9], [0.5, 1.45], [0.67, 1.1], [1, 1.2]], 1, false);

export class Lantern {
  lit = false;
  private igniteT = 0;
  readonly group = new THREE.Group();
  readonly flamePos = new THREE.Vector3();
  readonly light: LightSource;
  private flame: THREE.Mesh;
  private glow: THREE.Sprite;
  private glassMat: THREE.MeshStandardMaterial;
  readonly index: number;
  readonly stage: number;
  readonly base: THREE.Vector3;
  readonly spawn: THREE.Vector3;

  constructor(index: number, stage: number, base: THREE.Vector3, spawn: THREE.Vector3, mats: Materials, shared: SharedUniforms) {
    this.index = index;
    this.stage = stage;
    this.base = base;
    this.spawn = spawn;
    const g = this.group;
    g.position.copy(base);
    const brass: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.045, 0.065, 0.95, 8).translate(0, 0.475, 0),
      new THREE.CylinderGeometry(0.19, 0.24, 0.08, 10).translate(0, 0.04, 0),
      new THREE.TorusGeometry(0.075, 0.018, 6, 12).rotateX(Math.PI / 2).translate(0, 0.55, 0),
      new THREE.CylinderGeometry(0.2, 0.14, 0.06, 6).translate(0, 0.97, 0),
      new THREE.ConeGeometry(0.27, 0.2, 6).translate(0, 1.5, 0),
      new THREE.CylinderGeometry(0.21, 0.21, 0.04, 6).translate(0, 1.39, 0),
      new THREE.SphereGeometry(0.045, 8, 6).translate(0, 1.63, 0),
    ];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      brass.push(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 4).translate(Math.cos(a) * 0.165, 1.19, Math.sin(a) * 0.165));
    }
    const frame = new THREE.Mesh(worldUV(merge(brass), 1.5), mats.brass);
    frame.castShadow = true;
    frame.receiveShadow = true;
    g.add(frame);
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.1, 10).translate(0, 1.04, 0), mats.waxPale);
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 4).translate(0, 1.11, 0), mats.black);
    g.add(stub, wick);
    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0x8a6a40, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.16,
      emissive: kelvin(2100), emissiveIntensity: 0, depthWrite: false, side: THREE.DoubleSide,
    });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.135, 0.38, 6, 1, true).translate(0, 1.19, 0), this.glassMat);
    g.add(glass);
    this.flame = new THREE.Mesh(flameGeometry(0.85), createFlameMaterial(shared, 3 + index * 1.91, 0.31 * 0.85, 3.6));
    this.flame.position.set(0, 1.11, 0);
    this.flame.visible = false;
    g.add(this.flame);
    this.glow = glowSprite(kelvin(2100), 1.6, 0);
    this.glow.position.set(0, 1.22, 0);
    g.add(this.glow);
    this.flamePos.set(base.x, base.y + 1.22, base.z);
    this.light = { pos: this.flamePos, color: kelvin(2000), intensity: 15, range: 12, on: false, seed: index * 7.1 };
  }

  ignite() {
    this.lit = true;
    this.igniteT = 0;
    this.light.on = true;
    this.flame.visible = true;
    this.glassMat.emissiveIntensity = 0.55;
  }

  reset() {
    this.lit = false;
    this.light.on = false;
    this.flame.visible = false;
    this.glassMat.emissiveIntensity = 0;
    this.glow.material.opacity = 0;
  }

  update(dt: number, stop: StopClock) {
    if (!this.lit) return;
    this.igniteT += dt;
    this.flame.scale.setScalar(igniteCurve.at(Math.min(1, this.igniteT)));
    if (stop.stepped) this.glow.material.opacity = 0.45 + Math.random() * 0.15 + Math.max(0, 0.6 - this.igniteT) * 1.2;
  }
}

/* ----------------------------------------- Censer ------------------------------------------ */

export class Censer {
  private theta: number;
  private omega = 0;
  private readonly k: number;
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly hitPos = new THREE.Vector3();
  readonly light: LightSource;
  readonly pivot: THREE.Vector3;
  readonly length: number;
  readonly dir: THREE.Vector3;
  readonly amp: number;

  constructor(pivot: THREE.Vector3, length: number, dir: THREE.Vector3, amp: number, period: number, mats: Materials, seed: number) {
    this.pivot = pivot;
    this.length = length;
    this.dir = dir.clone().setY(0).normalize();
    this.amp = amp;
    this.k = Math.pow((2 * Math.PI) / period, 2);
    this.theta = amp * Math.cos(seed * 2.3);
    const g = this.group;
    g.position.copy(pivot);
    const links: THREE.BufferGeometry[] = [];
    const n = Math.floor((length - 0.3) / 0.13);
    for (let i = 0; i < n; i++) {
      links.push(new THREE.TorusGeometry(0.06, 0.016, 5, 10).scale(1, 1.35, 1).rotateY(i % 2 ? Math.PI / 2 : 0).translate(0, -0.08 - i * 0.13, 0));
    }
    const chain = new THREE.Mesh(worldUV(merge(links), 2), mats.iron);
    chain.castShadow = true;
    g.add(chain);
    const bowlProfile = [[0.001, -0.3], [0.2, -0.26], [0.33, -0.12], [0.35, 0.02], [0.28, 0.06]].map(([x, y]) => new THREE.Vector2(x, y));
    const lid = [[0.3, 0.1], [0.3, 0.16], [0.18, 0.3], [0.06, 0.34], [0.09, 0.4], [0.001, 0.44]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = merge([new THREE.LatheGeometry(bowlProfile, 16), new THREE.LatheGeometry(lid, 16)]);
    const bowl = new THREE.Mesh(worldUV(body, 1.4), mats.bronze);
    bowl.position.y = -length;
    bowl.castShadow = true;
    g.add(bowl);
    const coals = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.035, 6, 18).rotateX(Math.PI / 2).translate(0, -length + 0.08, 0), mats.ember);
    g.add(coals);
    const spikes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spikes.push(new THREE.ConeGeometry(0.035, 0.22, 5).rotateZ(-Math.PI / 2).rotateY(-a).translate(Math.cos(a) * 0.43, -length - 0.08, Math.sin(a) * 0.43));
    }
    g.add(new THREE.Mesh(worldUV(merge(spikes), 2), mats.iron));
    const glow = glowSprite(kelvin(1700), 1.1, 0.5);
    glow.position.y = -length + 0.08;
    g.add(glow);
    this.light = { pos: this.pos, color: kelvin(1750), intensity: 5, range: 6, on: true, seed: seed * 3 };
    this.step(0);
    this.sync(true);
  }

  step(dt: number) {
    this.omega -= this.k * Math.sin(this.theta) * dt;
    const E = 0.5 * this.omega * this.omega + this.k * (1 - Math.cos(this.theta));
    const E0 = this.k * (1 - Math.cos(this.amp));
    this.omega *= 1 + clamp((E0 - E) / E0, -1, 1) * 0.6 * dt;
    this.theta += this.omega * dt;
    const s = Math.sin(this.theta) * this.length, c = Math.cos(this.theta) * this.length;
    this.pos.set(this.pivot.x + this.dir.x * s, this.pivot.y - c, this.pivot.z + this.dir.z * s);
  }

  /** Velocity direction along the swing for knockback. */
  get swingSign() {
    return Math.sign(this.omega) || 1;
  }

  sync(stepped: boolean) {
    if (!stepped) return;
    this.hitPos.copy(this.pos);
    const d = V(0, 0, 0).subVectors(this.pos, this.pivot).normalize();
    this.group.quaternion.setFromUnitVectors(V(0, -1, 0), d);
  }
}

/* --------------------------------------- Breakables ----------------------------------------- */

type BreakState = 'idle' | 'cracking' | 'broken' | 'reforming';

interface Shard {
  body: RigidBody;
  home: THREE.Vector3;
  homeQ: THREE.Quaternion;
  from: THREE.Vector3;
  fromQ: THREE.Quaternion;
}

export class Breakable {
  state: BreakState = 'idle';
  private t = 0;
  readonly mesh: THREE.Mesh;
  readonly collider: BoxCollider;
  private shards: Shard[] = [];
  private cracks: THREE.LineSegments;
  private shardRoot = new THREE.Group();
  readonly kind: 'slab' | 'seal';
  readonly center: THREE.Vector3;
  private events: LevelEvents;

  constructor(
    parent: THREE.Group,
    world: World,
    events: LevelEvents,
    kind: 'slab' | 'seal',
    center: THREE.Vector3,
    w: number,
    h: number,
    d: number,
    yaw: number,
    mat: THREE.Material,
    seed: number,
  ) {
    this.kind = kind;
    this.center = center;
    this.events = events;
    const geo = chippedBox(w, h, d, seed, kind === 'seal' ? 0.02 : 0.05, 0.55);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(center);
    this.mesh.rotation.y = yaw;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.collider = world.add(new BoxCollider(center, V(w / 2, h / 2, d / 2), yaw), 'porcelain');

    const rand = rng(seed * 13 + 1);
    const cells = voronoiCells(w, kind === 'seal' ? h : d, kind === 'seal' ? 18 : 12, rand);
    const lines: number[] = [];
    const yawQ = new THREE.Quaternion().setFromAxisAngle(Y, yaw);
    for (const cell of cells) {
      const shard = prismGeometry(cell, kind === 'seal' ? d : h);
      const local = V(shard.centroid.x, 0, shard.centroid.y);
      if (kind === 'seal') {
        shard.geo.rotateX(Math.PI / 2);
        shard.contacts.forEach((c) => c.applyAxisAngle(V(1, 0, 0), Math.PI / 2));
        local.set(shard.centroid.x, -shard.centroid.y, 0);
      }
      for (let i = 0; i < cell.length; i++) {
        const a = cell[i], b = cell[(i + 1) % cell.length];
        if (kind === 'slab') lines.push(a.x, h / 2 + 0.012, a.y, b.x, h / 2 + 0.012, b.y);
        else for (const z of [d / 2 + 0.01, -d / 2 - 0.01]) lines.push(a.x, -a.y, z, b.x, -b.y, z);
      }
      const home = local.applyQuaternion(yawQ).add(center);
      const m = new THREE.Mesh(shard.geo, mat);
      m.castShadow = m.receiveShadow = true;
      m.position.copy(home);
      m.quaternion.copy(yawQ);
      this.shardRoot.add(m);
      const body = new RigidBody(m, shard.contacts, 0.5, 0.25);
      this.shards.push({ body, home, homeQ: yawQ.clone(), from: V(0, 0, 0), fromQ: new THREE.Quaternion() });
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.cracks = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1a120c, transparent: true, opacity: kind === 'seal' ? 0.6 : 0.85 }));
    this.cracks.position.copy(center);
    this.cracks.rotation.y = yaw;
    this.cracks.visible = kind === 'seal';
    this.shardRoot.visible = false;
    parent.add(this.mesh, this.cracks, this.shardRoot);
  }

  trigger() {
    if (this.state !== 'idle' || this.kind !== 'slab') return;
    this.state = 'cracking';
    this.t = 0;
    this.cracks.visible = true;
    this.events.crack(this.center);
  }

  shatter(impulse: THREE.Vector3) {
    if (this.state === 'broken' || this.state === 'reforming') return;
    this.state = 'broken';
    this.t = 0;
    this.mesh.visible = this.cracks.visible = false;
    this.collider.enabled = false;
    this.shardRoot.visible = true;
    for (const s of this.shards) {
      const m = s.body.mesh;
      m.position.copy(s.home);
      m.quaternion.copy(s.homeQ);
      const out = V(0, 0, 0).subVectors(s.home, this.center);
      s.body.velocity.copy(impulse).multiplyScalar(0.6 + Math.random() * 0.6).addScaledVector(out, 1.6);
      s.body.velocity.y += Math.random() * 1.5 - (this.kind === 'slab' ? 0.5 : -0.5);
      s.body.angular.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(9);
    }
    this.events.shatter(this.center, true);
  }

  update(dt: number, world: World) {
    if (this.state === 'cracking') {
      this.t += dt;
      const j = Math.floor(this.t * STOP_FPS);
      this.mesh.position.set(this.center.x + Math.sin(j * 9.1) * 0.02, this.center.y - this.t * 0.05, this.center.z + Math.cos(j * 7.3) * 0.02);
      if (this.t > 0.75) this.shatter(V(0, -0.5, 0));
    } else if (this.state === 'broken') {
      this.t += dt;
      const ground = (x: number, z: number, maxY: number) => world.groundAt(x, z, 0, maxY)?.y ?? -0.6;
      if (this.t < 3.5) for (const s of this.shards) s.body.step(dt, ground);
      if (this.kind === 'slab' && this.t > 3.8) {
        this.state = 'reforming';
        this.t = 0;
        for (const s of this.shards) {
          s.from.copy(s.body.mesh.position);
          s.fromQ.copy(s.body.mesh.quaternion);
        }
      }
    } else if (this.state === 'reforming') {
      this.t += dt / 1.1;
      const k = Math.floor(saturate(this.t) * 11) / 11;
      const e = k * k * (3 - 2 * k);
      for (const s of this.shards) {
        s.body.mesh.position.lerpVectors(s.from, s.home, e);
        s.body.mesh.position.y += Math.sin(e * Math.PI) * 0.6;
        s.body.mesh.quaternion.slerpQuaternions(s.fromQ, s.homeQ, e);
      }
      if (this.t >= 1) this.reset();
    }
  }

  reset() {
    this.state = 'idle';
    this.t = 0;
    this.mesh.visible = true;
    this.mesh.position.copy(this.center);
    this.cracks.visible = this.kind === 'seal';
    this.shardRoot.visible = false;
    this.collider.enabled = true;
  }
}

/* --------------------------------------- Rope bridge ---------------------------------------- */

export class RopeBridge {
  private v = new Verlet();
  private colliders: BoxCollider[] = [];
  private planks: THREE.Mesh[] = [];
  private ropes: THREE.InstancedMesh;
  private readonly n: number;
  private accel = V(0, -7, 0);

  constructor(parent: THREE.Group, world: World, a: THREE.Vector3, b: THREE.Vector3, width: number, mats: Materials) {
    const dir = V(0, 0, 0).subVectors(b, a);
    const len = dir.length();
    this.n = Math.round(len / 0.42);
    const right = V(dir.z, 0, -dir.x).normalize().multiplyScalar(width / 2);
    for (let i = 0; i <= this.n; i++) {
      const p = a.clone().lerp(b, i / this.n);
      const pin = i === 0 || i === this.n ? 0 : 1;
      this.v.add(p.clone().add(right), pin);
      this.v.add(p.clone().sub(right), pin);
    }
    const seg = (len / this.n) * 1.012;
    for (let i = 0; i < this.n; i++) {
      this.v.link(i * 2, i * 2 + 2, 1, seg);
      this.v.link(i * 2 + 1, i * 2 + 3, 1, seg);
      this.v.link(i * 2, i * 2 + 3, 0.3);
      this.v.link(i * 2 + 1, i * 2 + 2, 0.3);
    }
    for (let i = 0; i <= this.n; i++) this.v.link(i * 2, i * 2 + 1, 1, width);

    for (let i = 0; i < this.n; i++) {
      const mesh = new THREE.Mesh(chippedBox((len / this.n) * 0.86, 0.08, width + 0.12, i, 0.02, 0.8), i % 3 ? mats.wood : mats.woodDark);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      this.planks.push(mesh);
      const c = world.add(new BoxCollider(a.clone().lerp(b, (i + 0.5) / this.n), V(len / this.n / 2 + 0.02, 0.06, width / 2), Math.atan2(-dir.z, dir.x)), 'wood');
      c.camera = false;
      this.colliders.push(c);
    }
    this.ropes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 5), mats.woodDark, this.n * 6);
    this.ropes.frustumCulled = false;
    this.ropes.castShadow = true;
    parent.add(this.ropes);
    for (const p of [a, b]) {
      for (const s of [1, -1]) {
        const post = new THREE.Mesh(taperedTube([V(0, -0.6, 0), V(0.02, 0.4, 0), V(0, 1.15, 0.02)], 0.1, 0.07, 7, 6, 0.3), mats.bark);
        post.position.copy(p).addScaledVector(right, s * 1.15);
        post.castShadow = true;
        parent.add(post);
      }
    }
    for (let i = 0; i < 120; i++) this.step(1 / 60, null);
    this.sync();
  }

  step(dt: number, load: THREE.Vector3 | null) {
    if (load) {
      for (let i = 0; i < this.v.pos.length; i++) {
        if (!this.v.inv[i]) continue;
        const p = this.v.pos[i];
        const d = Math.hypot(p.x - load.x, p.z - load.z);
        if (d < 1.1) p.y -= 26 * (1 - d / 1.1) * dt * dt;
      }
    }
    this.v.step(dt, this.accel, 0.985, 6);
    for (let i = 0; i < this.n; i++) {
      const p = this.v.pos;
      const a = p[i * 2], b = p[i * 2 + 1], c = p[i * 2 + 2], d = p[i * 2 + 3];
      const center = V((a.x + b.x + c.x + d.x) / 4, (a.y + b.y + c.y + d.y) / 4, (a.z + b.z + c.z + d.z) / 4);
      this.colliders[i].moveTo(center);
    }
  }

  sync() {
    const p = this.v.pos;
    const x = V(0, 0, 0), z = V(0, 0, 0), y = V(0, 0, 0);
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.n; i++) {
      const a = p[i * 2], b = p[i * 2 + 1], c = p[i * 2 + 2], d = p[i * 2 + 3];
      x.addVectors(c, d).sub(a).sub(b).normalize();
      z.addVectors(a, c).sub(b).sub(d).normalize();
      y.crossVectors(z, x).normalize();
      z.crossVectors(x, y);
      m.makeBasis(x, y, z);
      this.planks[i].quaternion.setFromRotationMatrix(m);
      this.planks[i].position.set((a.x + b.x + c.x + d.x) / 4, (a.y + b.y + c.y + d.y) / 4, (a.z + b.z + c.z + d.z) / 4);
    }
    const dummy = new THREE.Object3D();
    let k = 0;
    const lift = (v: THREE.Vector3, i: number) => v.clone().add(V(0, 0.92 - Math.sin((i / this.n) * Math.PI) * 0.12, 0));
    for (let i = 0; i < this.n; i++) {
      for (let s = 0; s < 2; s++) {
        const a = p[i * 2 + s], b = p[i * 2 + 2 + s];
        const ha = lift(a, i), hb = lift(b, i + 1);
        for (const [u, w] of [[ha, hb], [a, ha], [a, b]] as const) {
          orientSegment(dummy, u, w);
          dummy.updateMatrix();
          this.ropes.setMatrixAt(k++, dummy.matrix);
        }
      }
    }
    this.ropes.instanceMatrix.needsUpdate = true;
  }

  contains(c: unknown) {
    return this.colliders.includes(c as BoxCollider);
  }
}

/* ----------------------------------------- Movers ------------------------------------------- */

export class Mover {
  private t = 0;
  readonly mesh = new THREE.Group();
  readonly collider: BoxCollider | CylinderCollider;
  readonly kind: 'gear' | 'drum' | 'slider';
  private base: THREE.Vector3;
  private axis: THREE.Vector3;
  private spin = 0;

  constructor(parent: THREE.Group, world: World, mats: Materials, kind: 'gear' | 'drum' | 'slider', top: THREE.Vector3, axis = V(1, 0, 0), seed = 0) {
    this.kind = kind;
    this.axis = axis.clone().normalize();
    if (kind === 'gear') {
      this.base = top.clone().add(V(0, -0.2, 0));
      this.collider = world.add(new CylinderCollider(this.base, 1.3, 0.2), 'brass');
      const parts: THREE.BufferGeometry[] = [
        new THREE.CylinderGeometry(1.22, 1.22, 0.36, 36),
        new THREE.TorusGeometry(0.85, 0.07, 8, 36).rotateX(Math.PI / 2).translate(0, 0.2, 0),
        new THREE.CylinderGeometry(0.22, 0.22, 0.46, 14),
      ];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        parts.push(new THREE.BoxGeometry(0.2, 0.3, 0.19).rotateY(-a).translate(Math.cos(a) * 1.29, 0, Math.sin(a) * 1.29));
      }
      for (let i = 0; i < 4; i++) parts.push(new THREE.BoxGeometry(1.7, 0.07, 0.14).rotateY((i / 4) * Math.PI).translate(0, 0.2, 0));
      const gear = new THREE.Mesh(worldUV(merge(parts), 0.8), mats.brass);
      gear.castShadow = gear.receiveShadow = true;
      this.mesh.add(gear);
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3, 8).translate(0, -1.6, 0), mats.iron);
      this.mesh.add(axle);
    } else if (kind === 'drum') {
      this.base = top.clone().add(V(0, -0.45, 0));
      this.collider = world.add(new CylinderCollider(this.base, 0.75, 0.45), 'wax');
      const drum = new THREE.Mesh(candleGeo(0.74, 0.9, seed + 4, 12), mats.wax);
      drum.position.y = -0.45;
      drum.castShadow = drum.receiveShadow = true;
      this.mesh.add(drum);
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.6, 0.16, 24).translate(0, -0.52, 0), mats.brass);
      dish.castShadow = true;
      this.mesh.add(dish);
    } else {
      this.base = top.clone().add(V(0, -0.2, 0));
      this.collider = world.add(new BoxCollider(this.base, V(0.65, 0.2, 0.65), 0), 'wood');
      const block = new THREE.Mesh(chippedBox(1.3, 0.4, 1.3, seed, 0.05, 0.7), mats.wood);
      block.castShadow = block.receiveShadow = true;
      const bands = new THREE.Mesh(
        merge([new THREE.BoxGeometry(1.36, 0.08, 0.1).translate(0, 0, 0.45), new THREE.BoxGeometry(1.36, 0.08, 0.1).translate(0, 0, -0.45)]),
        mats.brass,
      );
      this.mesh.add(block, bands);
    }
    this.collider.camera = false;
    this.mesh.position.copy(this.base);
    parent.add(this.mesh);
  }

  step(dt: number) {
    this.t += dt;
    if (this.kind === 'gear') {
      const w = 0.55;
      this.spin += w * dt;
      (this.collider as CylinderCollider).moveTo(this.base, w * dt);
      this.mesh.rotation.y = this.spin;
      return;
    }
    const p = this.base.clone();
    if (this.kind === 'drum') p.y += Math.sin(this.t * 1.35) * 0.45;
    else p.addScaledVector(this.axis, Math.sin(this.t * 0.95) * 1.2);
    this.collider.moveTo(p);
    this.mesh.position.copy(p);
  }
}

/* ------------------------------------------- Gates ------------------------------------------ */

interface GatePart {
  obj: THREE.Object3D;
  col: BoxCollider;
  home: THREE.Vector3;
  from: THREE.Vector3;
  delay: number;
}

export class Gate {
  opening = false;
  private t = 0;
  parts: GatePart[] = [];
  ribbon?: { col: RibbonCollider; mesh: THREE.Mesh; drips: THREE.InstancedMesh; segs: number };
  duration = 3.2;

  open() {
    this.opening = true;
  }

  get tip() {
    if (this.ribbon) return this.ribbon.col.samples[this.ribbon.col.active];
    return null;
  }

  update(dt: number) {
    if (this.opening) this.t = Math.min(this.duration, this.t + dt);
    const q = Math.floor(this.t * STOP_FPS) / STOP_FPS;
    if (this.ribbon) {
      const active = Math.round(saturate(q / this.duration) * this.ribbon.segs);
      this.ribbon.col.active = active;
      this.ribbon.col.enabled = active > 0;
      this.ribbon.mesh.geometry.setDrawRange(0, active * 24);
      this.ribbon.mesh.visible = active > 0;
      this.ribbon.drips.count = active;
    }
    for (const p of this.parts) {
      const k = saturate((q - p.delay) / 0.8);
      const e = 1 - Math.pow(1 - k, 3);
      p.obj.position.lerpVectors(p.from, p.home, e);
      p.obj.visible = k > 0;
      p.col.enabled = k >= 0.99;
    }
  }

  reset(open: boolean) {
    this.opening = open;
    this.t = open ? this.duration : 0;
    this.update(0);
  }
}

/** Flat walkable strip geometry along spline samples; 24 vertices per segment. */
function ribbonGeometry(samples: THREE.Vector3[], width: number, thick: number) {
  const pos: number[] = [], uv: number[] = [];
  const hw = width / 2;
  const right = (i: number) => {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    return V(b.z - a.z, 0, a.x - b.x).normalize();
  };
  let along = 0;
  const quad = (p: THREE.Vector3[], u: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(p[i].x, p[i].y, p[i].z);
      uv.push(u[i][0], u[i][1]);
    }
  };
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    const ra = right(i), rb = right(i + 1);
    const wob = (k: number) => 1 + Math.sin(k * 2.7) * 0.07;
    const al = a.clone().addScaledVector(ra, -hw * wob(i)), ar = a.clone().addScaledVector(ra, hw * wob(i));
    const bl = b.clone().addScaledVector(rb, -hw * wob(i + 1)), br = b.clone().addScaledVector(rb, hw * wob(i + 1));
    const down = V(0, -thick, 0);
    const al2 = al.clone().add(down).addScaledVector(ra, 0.1), ar2 = ar.clone().add(down).addScaledVector(ra, -0.1);
    const bl2 = bl.clone().add(down).addScaledVector(rb, 0.1), br2 = br.clone().add(down).addScaledVector(rb, -0.1);
    const l0 = along * 0.55, l1 = (along += a.distanceTo(b)) * 0.55;
    const W = width * 0.55;
    quad([al, ar, br, bl], [[0, l0], [W, l0], [W, l1], [0, l1]]);
    quad([ar2, al2, bl2, br2], [[0, l0], [W, l0], [W, l1], [0, l1]]);
    quad([al2, al, bl, bl2], [[0, l0], [0.3, l0], [0.3, l1], [0, l1]]);
    quad([ar, ar2, br2, br], [[0, l0], [0.3, l0], [0.3, l1], [0, l1]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export const sampleSpline = (pts: THREE.Vector3[], spacing = 0.45) => {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  return c.getSpacedPoints(Math.max(4, Math.round(c.getLength() / spacing)));
};

/* ------------------------------------------ Extras ------------------------------------------ */

export interface WaxDrop {
  pos: THREE.Vector3;
  group: THREE.Group;
  taken: boolean;
  phase: number;
}

const bob = new StopCurve([[0, 0], [0.4, 0.07], [0.8, 0.12], [1.2, 0.07], [1.6, 0]], 2, true);

export class Bell {
  readonly group = new THREE.Group();
  private swing = new THREE.Group();
  private t = -1;
  readonly pos: THREE.Vector3;

  constructor(parent: THREE.Group, pivot: THREE.Vector3, mats: Materials) {
    this.pos = pivot.clone().add(V(0, -1.25, 0));
    this.swing.position.copy(pivot);
    const prof = [[0.95, -1.75], [0.9, -1.62], [0.72, -1.45], [0.6, -1.0], [0.52, -0.55], [0.42, -0.3], [0.2, -0.16], [0.001, -0.14]].map(
      ([x, y]) => new THREE.Vector2(x, y),
    );
    const shell = new THREE.Mesh(worldUV(new THREE.LatheGeometry(prof, 40), 0.7), mats.bronze);
    (shell.material as THREE.Material).side = THREE.DoubleSide;
    shell.castShadow = shell.receiveShadow = true;
    const rings = new THREE.Mesh(
      merge([
        new THREE.TorusGeometry(0.9, 0.045, 8, 40).rotateX(Math.PI / 2).translate(0, -1.66, 0),
        new THREE.TorusGeometry(0.58, 0.028, 8, 40).rotateX(Math.PI / 2).translate(0, -0.9, 0),
        new THREE.TorusGeometry(0.16, 0.05, 8, 20).translate(0, -0.03, 0),
      ]),
      mats.brass,
    );
    const clapper = new THREE.Mesh(merge([new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6).translate(0, -0.95, 0), new THREE.SphereGeometry(0.14, 12, 10).translate(0, -1.66, 0)]), mats.iron);
    this.swing.add(shell, rings, clapper);
    this.group.add(this.swing);
    const frame = merge([
      chippedBox(0.34, 3.6, 0.34, 3, 0.05).translate(-1.55, -1.5, 0),
      chippedBox(0.34, 3.6, 0.34, 7, 0.05).translate(1.55, -1.5, 0),
      chippedBox(3.8, 0.34, 0.4, 9, 0.05).translate(0, 0.2, 0),
    ]);
    const f = new THREE.Mesh(frame, mats.woodDark);
    f.position.copy(pivot);
    f.castShadow = f.receiveShadow = true;
    this.group.add(f);
    parent.add(this.group);
  }

  ring() {
    this.t = 0;
  }

  update(dt: number) {
    if (this.t < 0) return;
    this.t += dt;
    const q = Math.floor(this.t * STOP_FPS) / STOP_FPS;
    this.swing.rotation.x = Math.sin(q * 3.6) * 0.5 * Math.exp(-q * 0.18);
  }

  reset() {
    this.t = -1;
    this.swing.rotation.x = 0;
  }
}

/* ------------------------------------------ Level ------------------------------------------- */

export class Level {
  readonly group = new THREE.Group();
  readonly world = new World();
  lanterns: Lantern[] = [];
  censers: Censer[] = [];
  breakables: Breakable[] = [];
  movers: Mover[] = [];
  gates: Gate[] = [];
  drops: WaxDrop[] = [];
  lights: LightSource[] = [];
  props: Array<{ body: RigidBody; home: THREE.Vector3; mesh: THREE.Object3D }> = [];
  bridge!: RopeBridge;
  bell!: Bell;
  readonly ponds = [{ x: 13.63, z: 4.96, r: 4.4 }];
  readonly spawn = V(0, 0, 16.5);
  private mats: Materials;
  private shared: SharedUniforms;
  private events: LevelEvents;
  private decorFlames: THREE.Sprite[] = [];

  constructor(mats: Materials, shared: SharedUniforms, events: LevelEvents) {
    this.mats = mats;
    this.shared = shared;
    this.events = events;
    const w = this.world;
    w.add(new CylinderCollider(V(0, -1, 0), 21, 1), 'mud');
    w.add(new CylinderCollider(V(0, 5.5, 0), 2.85, 6.5), 'stone');
    w.add(new CylinderCollider(V(0, 18.2, 0), 2.55, 6.2), 'stone');
    this.buildGraves();
    this.buildRooftops();
    this.buildSpire();
    this.buildBelfry();
  }

  /* ---------------------------------- construction helpers ---------------------------------- */

  private block(center: THREE.Vector3, w: number, h: number, d: number, yaw: number, mat: THREE.Material, surface: Surface = 'stone', seed = 1) {
    const geo = chippedBox(w, h, d, seed, Math.min(0.09, Math.min(w, h, d) * 0.18));
    if ((mat as THREE.MeshStandardMaterial).vertexColors) {
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const k = 0.5 + 0.5 * smoothstep(-h / 2, Math.min(h / 2, -h / 2 + 1.2), geo.attributes.position.getY(i));
        col.fill(k, i * 3, i * 3 + 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(center);
    mesh.rotation.y = yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    const col = this.world.add(new BoxCollider(center, V(w / 2, h / 2, d / 2), yaw), surface);
    return { mesh, col };
  }

  private ledge(deg: number, r: number, top: number, w: number, d: number, thick: number, mat: THREE.Material, surface: Surface = 'stone') {
    return this.block(polar(deg, r, top - thick / 2), w, thick, d, radialYaw(deg), mat, surface, Math.round(deg + r * 7));
  }

  private bracket(deg: number, r: number, top: number) {
    const from = polar(deg, 2.6, top - 1.6);
    const mid = polar(deg, (2.6 + r) / 2, top - 0.95);
    const to = polar(deg, r, top - 0.3);
    const m = new THREE.Mesh(taperedTube([from, mid, to], 0.14, 0.09, 7, 10, 0.2), this.mats.iron);
    const m2 = new THREE.Mesh(taperedTube([polar(deg, 2.55, top - 0.35), polar(deg, r + 0.1, top - 0.35)], 0.07, 0.07, 6, 2), this.mats.iron);
    m.castShadow = m2.castShadow = true;
    this.group.add(m, m2);
  }

  private ribbon(pts: THREE.Vector3[], width: number, mat: THREE.Material, surface: Surface, thick = 0.28) {
    const samples = sampleSpline(pts);
    const mesh = new THREE.Mesh(ribbonGeometry(samples, width, thick), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    const col = this.world.add(new RibbonCollider(samples, width), surface);
    return { samples, mesh, col };
  }

  private house(deg: number, r: number, top: number, w: number, d: number, seed: number) {
    const yaw = radialYaw(deg);
    const rand = rng(seed);
    const body = polar(deg, r, 0);
    const wallTop = top - 0.75;
    this.block(V(body.x, wallTop / 2, body.z), w * 0.82, wallTop, d * 0.82, yaw, this.mats.brick, 'stone', seed);
    const roof = new THREE.BoxGeometry(w + 0.55, 0.78, d + 0.55, 6, 3, 6);
    const p = roof.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = saturate((y + 0.39) / 0.78);
      p.setX(i, p.getX(i) * (1 - k * (0.55 / (w + 0.55))));
      p.setZ(i, p.getZ(i) * (1 - k * (0.55 / (d + 0.55))));
    }
    roof.computeVertexNormals();
    const roofMesh = new THREE.Mesh(worldUV(roof, 0.55), this.mats.slate);
    roofMesh.position.set(body.x, top - 0.45, body.z);
    roofMesh.rotation.y = yaw;
    roofMesh.castShadow = roofMesh.receiveShadow = true;
    this.group.add(roofMesh);
    this.block(V(body.x, top - 0.09, body.z), w, 0.18, d, yaw, this.mats.wood, 'wood', seed + 1);
    this.world.add(new BoxCollider(V(body.x, top - 0.45, body.z), V(w / 2, 0.3, d / 2), yaw), 'wood').camera = false;

    const trims: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) trims.push(new THREE.BoxGeometry(0.14, wallTop, 0.14).translate(sx * w * 0.415, wallTop / 2, sz * d * 0.415));
    for (let y = 1.7; y < wallTop - 0.3; y += 1.9) trims.push(new THREE.BoxGeometry(w * 0.86, 0.12, d * 0.86).translate(0, y, 0));
    const lit: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [];
    const arch = new THREE.Shape();
    arch.moveTo(-0.14, -0.19);
    arch.lineTo(0.14, -0.19);
    arch.lineTo(0.14, 0.07);
    arch.absarc(0, 0.07, 0.14, 0, Math.PI, false);
    arch.closePath();
    for (let y = 0.9; y < wallTop - 0.5; y += 1.9) {
      for (let face = 0; face < 4; face++) {
        const ww = face % 2 ? d : w;
        const dd = (face % 2 ? w : d) * 0.41 + 0.025;
        const glow = rand() > 0.82 ? (rand() > 0.5 ? 1 : -1) : 0;
        for (const sx of [-0.2, 0.2]) {
          const quad = new THREE.ShapeGeometry(arch, 8).translate(sx * ww, y, dd).rotateY((face * Math.PI) / 2);
          (Math.sign(sx) === glow ? lit : dark).push(quad);
          trims.push(new THREE.BoxGeometry(0.36, 0.06, 0.08).translate(sx * ww, y - 0.22, dd).rotateY((face * Math.PI) / 2));
          trims.push(new THREE.TorusGeometry(0.15, 0.025, 5, 12, Math.PI).translate(sx * ww, y + 0.07, dd).rotateY((face * Math.PI) / 2));
          trims.push(new THREE.BoxGeometry(0.035, 0.38, 0.03).translate(sx * ww, y, dd + 0.008).rotateY((face * Math.PI) / 2));
          trims.push(new THREE.BoxGeometry(0.3, 0.045, 0.03).translate(sx * ww, y - 0.02, dd + 0.008).rotateY((face * Math.PI) / 2));
        }
      }
    }
    const add = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
      if (!list.length) return;
      const m = new THREE.Mesh(worldUV(merge(list), 1), mat);
      m.position.set(body.x, 0, body.z);
      m.rotation.y = yaw;
      m.castShadow = mat === this.mats.woodDark;
      this.group.add(m);
    };
    add(trims, this.mats.woodDark);
    add(lit, this.mats.windowGlow);
    add(dark, this.mats.windowDark);
  }

  private lantern(stage: number, base: THREE.Vector3, spawn: THREE.Vector3) {
    const l = new Lantern(this.lanterns.length, stage, base, spawn, this.mats, this.shared);
    this.lanterns.push(l);
    this.lights.push(l.light);
    this.group.add(l.group);
    const c = this.world.add(new CylinderCollider(base.clone().add(V(0, 0.75, 0)), 0.09, 0.75), 'brass');
    c.camera = false;
  }

  private censer(pivot: THREE.Vector3, len: number, dir: THREE.Vector3, amp: number, period: number) {
    const c = new Censer(pivot, len, dir, amp, period, this.mats, this.censers.length + 1);
    this.censers.push(c);
    this.lights.push(c.light);
    this.group.add(c.group);
  }

  private slab(center: THREE.Vector3, w: number, d: number, yaw: number, seed: number, mat: THREE.Material = this.mats.porcelain) {
    this.breakables.push(new Breakable(this.group, this.world, this.events, 'slab', center, w, 0.18, d, yaw, mat, seed));
  }

  private drop(p: THREE.Vector3) {
    const group = new THREE.Group();
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 14, 12).scale(1, 1.25, 1),
      new THREE.MeshStandardMaterial({ color: 0x8a4a10, emissive: kelvin(1900), emissiveIntensity: 1.6, roughness: 0.3 }),
    );
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.13, 10).translate(0, 0.17, 0), m.material);
    group.add(m, tip, glowSprite(kelvin(2200), 0.9, 0.35));
    group.position.copy(p);
    this.group.add(group);
    this.drops.push({ pos: p, group, taken: false, phase: this.drops.length * 0.37 });
  }

  private candle(p: THREE.Vector3, r: number, h: number, lit: boolean, seed: number) {
    const m = new THREE.Mesh(candleGeo(r, h, seed, 7), this.mats.waxPale);
    m.position.copy(p);
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    this.world.add(new CylinderCollider(p.clone().add(V(0, h / 2, 0)), r, h / 2), 'wax').camera = false;
    if (!lit) return;
    const flame = new THREE.Mesh(flameGeometry(0.75), createFlameMaterial(this.shared, seed * 0.77, 0.31 * 0.75, 3));
    flame.position.set(p.x, p.y + h - 0.02, p.z);
    this.group.add(flame);
    const glow = glowSprite(kelvin(1900), 0.9, 0.35);
    glow.position.set(p.x, p.y + h + 0.1, p.z);
    this.group.add(glow);
    this.decorFlames.push(glow);
    this.lights.push({ pos: glow.position, color: kelvin(1850), intensity: 4, range: 7, on: true, seed });
  }

  /* ------------------------------------ Stage I: graves ------------------------------------- */

  private buildGraves() {
    const m = this.mats;
    this.candle(V(-2.4, 0, 15.2), 0.2, 0.55, true, 3);
    this.candle(V(-2.0, 0, 14.7), 0.13, 0.3, false, 4);
    this.candle(V(2.6, 0, 13.6), 0.16, 0.7, true, 9);

    // Low broken wall – first jump lesson.
    this.block(V(-1.4, 0.42, 10.2), 2.8, 0.84, 0.5, 0.06, m.brick, 'stone', 5);
    this.block(V(1.9, 0.36, 10.3), 2.6, 0.72, 0.5, -0.05, m.brick, 'stone', 6);
    this.drop(V(0.4, 1.5, 10.25));

    // Chapel ruin + root bridge spline (lantern I).
    const chapel = polar(163, 13, 1.4);
    this.block(chapel, 2.8, 2.8, 2.8, radialYaw(163), m.brick, 'stone', 11);
    for (const [deg, r, h, w] of [[156, 11.2, 4.4, 0.8], [170.5, 11.1, 3.5, 0.9], [163, 10.9, 1.3, 1.6]] as const) {
      this.block(polar(deg, r, h / 2), w, h, 0.45, radialYaw(deg), m.brick, 'stone', deg);
    }
    this.block(polar(159.5, 11.2, 4.35), 1.7, 0.4, 0.55, radialYaw(159.5), m.stoneDark, 'stone', 4);
    const root = [polar(128, 17.8, -0.05), polar(135, 17.4, 0.55), polar(143, 16.6, 1.25), polar(150.5, 15.8, 1.95), polar(156.5, 14.8, 2.55), polar(161, 13.8, 2.8)];
    this.ribbon(root, 1.05, m.bark, 'wood', 0.3);
    this.group.add(
      new THREE.Mesh(taperedTube(root.map((p) => p.clone().add(V(0, -0.45, 0))), 0.42, 0.22, 9, 30, 0.5, 2), m.bark),
      new THREE.Mesh(taperedTube([polar(135, 17.4, 0.2), polar(138, 18.4, 0.3), polar(141, 19.5, -0.2)], 0.22, 0.05, 7, 10, 0.6, 3), m.bark),
    );
    this.lantern(0, polar(164.5, 12.8, 2.8), polar(160, 13.9, 2.8));
    this.drop(polar(150.5, 15.8, 2.7));

    // Crypt with porcelain seal (lantern II).
    this.block(V(0, 1.2, -13), 4, 2.4, 3, 0, m.brick, 'stone', 21);
    this.block(V(0, 2.3, -13), 4.3, 0.2, 3.3, 0, m.stoneDark, 'stone', 22);
    this.block(V(-4.35, 0.4, -13.1), 1.2, 0.8, 1.2, 0.2, m.stone, 'stone', 23);
    this.block(V(-2.8, 0.8, -11.35), 1.2, 1.6, 1.2, -0.15, m.stone, 'stone', 24);
    const seal = new Breakable(this.group, this.world, this.events, 'seal', V(0.1, 3.5, -13), 3.3, 2.2, 0.14, Math.PI / 2, m.porcelain, 25);
    this.breakables.push(seal);
    for (const z of [-14.8, -11.2]) this.block(V(0.1, 3.6, z), 0.36, 2.4, 0.36, 0, m.stoneDark, 'stone', 26);
    this.block(V(0.1, 4.9, -13), 0.4, 0.3, 4, 0, m.stoneDark, 'stone', 27).col.enabled = false;
    this.lantern(0, V(1.35, 2.4, -13), V(1.2, 2.4, -12.2));
    this.block(V(3.9, 1.2, -13), 1, 2.4, 1, 0.1, m.stone, 'stone', 28);
    this.block(V(7.1, 1, -11.4), 1, 2, 1, -0.2, m.stone, 'stone', 29);
    this.slab(V(5.5, 2.1, -12.2), 2.4, 0.95, Math.atan2(-1.6, 3.2), 31);
    this.drop(V(7.1, 2.55, -11.4));

    // Drowned pond, stepping stones, hanging tree (lantern III).
    const C = V(13.63, 0, 4.96);
    const u = V(-0.777, 0, 0.63), v = V(-0.63, 0, -0.777);
    const stone = (p: THREE.Vector3, r: number, top: number, seed: number) => {
      const rock = new THREE.Mesh(rockGeo(r * 1.1, seed, 3, 0.55, 0.25), m.stone);
      rock.position.set(p.x, top - r * 0.45, p.z);
      const cap = new THREE.Mesh(worldUV(new THREE.CylinderGeometry(r, r * 1.08, 0.2, 14), 0.8), m.stone);
      cap.position.set(p.x, top - 0.1, p.z);
      rock.castShadow = rock.receiveShadow = cap.castShadow = cap.receiveShadow = true;
      this.group.add(rock, cap);
      this.world.add(new CylinderCollider(V(p.x, top - 0.45, p.z), r, 0.45), 'stone').camera = false;
    };
    stone(C.clone().addScaledVector(u, 3.55).addScaledVector(v, -0.4), 0.52, 0.35, 41);
    const lily = C.clone().addScaledVector(u, 2.35).addScaledVector(v, 1.05);
    this.slab(V(lily.x, 0.5, lily.z), 1.05, 1.05, 0.4, 43);
    stone(C, 1.18, 0.85, 45);
    this.lantern(0, C.clone().addScaledVector(v, -0.35).setY(0.85), C.clone().addScaledVector(u, 0.6).setY(0.85));
    const trunk = C.clone().addScaledVector(u, -0.75).addScaledVector(v, 0.45).setY(0.8);
    const gapMid = C.clone().addScaledVector(u, 1.3).addScaledVector(v, 0.55).setY(4.45);
    const branch = [trunk, trunk.clone().add(V(0.05, 1.8, -0.05)), trunk.clone().add(V(-0.1, 3.6, 0.15)), gapMid.clone().lerp(trunk, 0.45).setY(4.9), gapMid];
    const tree = new THREE.Mesh(taperedTube(branch, 0.3, 0.07, 9, 40, 0.5, 8), m.bark);
    tree.castShadow = true;
    this.group.add(tree);
    for (const [a, b] of [[1, 0.7], [2, -0.9], [3, 0.4]] as const) {
      const s = branch[a];
      const t = new THREE.Mesh(taperedTube([s, s.clone().add(V(b, 0.6, b * 0.5)), s.clone().add(V(b * 1.7, 0.9, -b * 0.3))], 0.09, 0.015, 6, 8, 0.5), m.bark);
      t.castShadow = true;
      this.group.add(t);
    }
    this.world.add(new CylinderCollider(trunk.clone().add(V(0, 1.5, 0)), 0.22, 1.6), 'wood').camera = false;
    this.censer(gapMid.clone().add(V(0, -0.05, 0)), 3.05, v, 0.82, 2.7);
    this.drop(C.clone().addScaledVector(u, 3.55).addScaledVector(v, -0.4).setY(1.35));

    this.drop(V(-9, 0.6, -7));
    this.drop(V(10, 0.6, -10));

    // Kickable relics (rigid bodies).
    const rand = rng(77);
    const skull = merge([
      new THREE.SphereGeometry(0.17, 14, 12).scale(1, 0.95, 1.08),
      new THREE.BoxGeometry(0.17, 0.09, 0.14).translate(0, -0.14, 0.07),
    ]);
    worldUV(skull, 2);
    const eyes = merge([new THREE.SphereGeometry(0.045, 8, 6).translate(-0.065, -0.01, 0.155), new THREE.SphereGeometry(0.045, 8, 6).translate(0.065, -0.01, 0.155)]);
    for (const p of [V(3.6, 0.3, 11.6), V(-5.5, 0.3, 12.4), V(-8, 0.3, 4.5), V(5.5, 0.3, -9.5), V(9.5, 0.3, 11), polar(215, 12, 0.3)]) {
      const g = new THREE.Group();
      const s = new THREE.Mesh(skull, m.porcelain);
      s.castShadow = true;
      g.add(s, new THREE.Mesh(eyes, m.black));
      g.position.copy(p);
      g.rotation.y = rand() * 6;
      this.group.add(g);
      const pts = [V(0.14, -0.17, 0.1), V(-0.14, -0.17, 0.1), V(0.14, -0.15, -0.1), V(-0.14, -0.15, -0.1), V(0, 0.17, 0), V(0, 0, 0.18), V(0, 0, -0.18), V(0.17, 0, 0), V(-0.17, 0, 0)];
      this.props.push({ body: new RigidBody(g, pts, 0.8, 0.18), home: p.clone(), mesh: g });
    }

    // Gate I: the wax stair.
    const gate = new Gate();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 13; i++) pts.push(polar(70 + i * 10, 7.8 - (i / 13) * 1.6, (i / 13) * 5));
    const stair = this.ribbon(pts, 1.55, m.waxStair, 'wax', 0.34);
    const dripGeo = merge([new THREE.ConeGeometry(0.13, 0.7, 7).rotateX(Math.PI).translate(0, -0.65, 0), new THREE.SphereGeometry(0.09, 8, 6).translate(0, -1.0, 0)]);
    const drips = new THREE.InstancedMesh(dripGeo, m.waxStair, stair.samples.length - 1);
    const mx = new THREE.Matrix4();
    for (let i = 0; i < stair.samples.length - 1; i++) {
      const p = stair.samples[i];
      const out = V(p.x, 0, p.z).normalize().multiplyScalar((rand() - 0.5) * 1.2);
      const s = 0.5 + rand() * 0.9;
      mx.compose(p.clone().add(out).add(V(0, 0.05, 0)), q1.identity(), V(s, s * (0.6 + rand()), s));
      drips.setMatrixAt(i, mx);
    }
    drips.computeBoundingSphere();
    this.group.add(drips);
    gate.ribbon = { col: stair.col, mesh: stair.mesh, drips, segs: stair.samples.length - 1 };
    gate.duration = 3.6;
    this.gates.push(gate);
  }

  /* ---------------------------------- Stage II: rooftops ------------------------------------ */

  private buildRooftops() {
    const m = this.mats;
    this.house(215, 9.5, 5.4, 2.6, 2.6, 101);
    this.house(238, 11, 6.2, 2.0, 2.0, 102);
    this.house(262, 10, 6.9, 2.8, 2.8, 103);
    this.lantern(1, polar(264, 10.7, 6.9), polar(260, 9.6, 6.9));
    this.drop(polar(238, 11, 7.2));

    // Chimney stack between rooftops.
    this.house(279, 6.9, 5.8, 1.6, 1.6, 104);
    const ch = polar(278, 8.45, 0);
    this.block(V(ch.x, 5.9, ch.z), 1.15, 3.2, 1.15, radialYaw(278), m.brick, 'stone', 105);
    this.block(V(ch.x, 7.42, ch.z), 1.3, 0.16, 1.3, radialYaw(278), m.stoneDark, 'stone', 106);
    this.drop(polar(278, 8.45, 8.35));

    const a = polar(287.5, 9.15, 7.5), b = polar(318, 10.6, 7.95);
    this.bridge = new RopeBridge(this.group, this.world, a, b, 1.15, m);
    this.drop(a.clone().lerp(b, 0.5).add(V(0, 0.7, 0)));

    this.house(326, 10.9, 8.0, 3, 3, 107);
    this.lantern(1, polar(327, 11.6, 8.0), polar(324.5, 10.4, 8.0));

    this.slab(polar(348, 9.8, 8.51), 1.55, 1.55, radialYaw(348), 108, m.slate);
    this.slab(polar(8, 9.0, 9.21), 1.55, 1.55, radialYaw(8), 109, m.slate);
    this.drop(polar(8, 9.0, 10.3));
    for (const [deg, r, top] of [[348, 9.8, 8.3], [8, 9.0, 9.0]] as const) {
      const c = polar(deg, r, 0);
      const post = new THREE.Mesh(taperedTube([V(c.x, 0, c.z), V(c.x * 1.01, top * 0.5, c.z * 1.01), V(c.x, top - 0.05, c.z)], 0.22, 0.09, 8, 16, 0.6, deg), m.bark);
      post.castShadow = true;
      this.group.add(post);
    }

    this.house(27, 10.8, 9.8, 1.8, 1.8, 110);
    this.censer(polar(249.5, 10.35, 10.0), 3.05, polar(249.5, 1), 0.8, 2.6);
    const post = polar(249.5, 17.6, 0);
    const beam = new THREE.Mesh(taperedTube([V(post.x, -0.2, post.z), polar(249.5, 17.2, 5), polar(249.5, 16, 9.4), polar(249.5, 13.2, 10.7), polar(249.5, 10.35, 10.05)], 0.3, 0.09, 9, 40, 0.45, 12), m.bark);
    beam.castShadow = true;
    this.group.add(beam);

    const beamPts = [polar(31.5, 10.95, 9.8), polar(41, 11.2, 10.15), polar(51, 10.4, 10.55), polar(57, 9.4, 10.95), polar(60, 8.6, 11.17)];
    this.ribbon(beamPts, 0.72, m.wood, 'wood', 0.22);
    this.drop(polar(46, 10.9, 11.0));
    this.house(60, 8, 11.2, 3, 3, 111);
    this.lantern(1, polar(66, 8.3, 11.2), polar(57, 8.2, 11.2));
    this.candle(polar(52, 7.4, 11.2), 0.13, 0.45, true, 17);
    this.candle(polar(210, 10.1, 5.4), 0.14, 0.4, true, 19);
  }

  /* ------------------------------------ Stage III: spire ------------------------------------ */

  private buildSpire() {
    const m = this.mats;
    // Gate II: ledges that slide out of the tower.
    const gate2 = new Gate();
    gate2.duration = 2.4;
    [[85, 5.2, 12.2, 1.45], [118, 5.0, 13.3, 1.25]].forEach(([deg, r, top, s], i) => {
      const { mesh, col } = this.ledge(deg, r, top, s, s, 0.34, m.stone);
      const from = polar(deg, 1.6, top - 0.17);
      gate2.parts.push({ obj: mesh, col, home: mesh.position.clone(), from, delay: i * 0.6 });
    });
    this.gates.push(gate2);

    this.movers.push(new Mover(this.group, this.world, m, 'gear', polar(150, 7.0, 14.2)));
    this.bracket(150, 5.4, 12.9);
    this.ledge(182, 7.2, 15.2, 2.6, 2.6, 0.45, m.stone);
    this.bracket(182, 6.6, 14.9);
    this.lantern(2, polar(186, 7.9, 15.2), polar(178, 6.6, 15.2));
    this.drop(polar(166, 7.0, 16.0));

    this.movers.push(new Mover(this.group, this.world, m, 'drum', polar(214, 7.5, 15.8), V(1, 0, 0), 2));
    this.slab(polar(248, 7.0, 16.71), 1.5, 1.5, radialYaw(248), 201);
    this.drop(polar(248, 7.0, 17.7));
    this.ledge(280, 5.3, 17.8, 1.25, 1.25, 0.3, m.stone);
    this.bracket(280, 5.0, 17.6);
    this.ledge(318, 6.6, 18.8, 2.4, 2.4, 0.45, m.stone);
    this.bracket(318, 6.0, 18.5);
    this.lantern(2, polar(322, 7.2, 18.8), polar(314, 6.2, 18.8));

    const walk = [polar(326, 6.55, 18.82), polar(340, 6.6, 19.25), polar(356, 6.3, 19.65), polar(13, 5.65, 20.1), polar(27, 5.1, 20.4)];
    this.ribbon(walk, 0.82, m.waxStair, 'wax', 0.24);
    this.censer(polar(356, 6.3, 23.0), 2.75, polar(356, 1), 0.72, 2.4);
    const beam = new THREE.Mesh(taperedTube([polar(356, 2.5, 22.2), polar(356, 4.4, 23.6), polar(356, 6.3, 23.05)], 0.16, 0.07, 7, 14, 0.3), m.iron);
    this.group.add(beam);
    this.drop(polar(13, 5.65, 21.0));

    const slideTop = polar(44, 6.2, 20.9);
    this.movers.push(new Mover(this.group, this.world, m, 'slider', slideTop, polar(44, 1), 3));
    this.ledge(73, 6.8, 21.7, 1.15, 1.15, 0.3, m.stone);
    this.bracket(73, 6.5, 21.5);
    this.ledge(106, 6.0, 22.4, 2.4, 2.4, 0.45, m.stone);
    this.bracket(106, 5.5, 22.1);
    this.lantern(2, polar(100, 6.7, 22.4), polar(110, 5.6, 22.4));
    this.candle(polar(186, 6.3, 15.2), 0.14, 0.5, true, 31);
  }

  private buildBelfry() {
    const m = this.mats;
    const gate3 = new Gate();
    gate3.duration = 2.4;
    [[140, 4.5, 23.35], [178, 4.7, 24.2]].forEach(([deg, r, top], i) => {
      const { mesh, col } = this.ledge(deg, r, top, 1.25, 1.25, 0.32, m.wood, 'wood');
      gate3.parts.push({ obj: mesh, col, home: mesh.position.clone(), from: polar(deg, 1.2, top - 0.16), delay: i * 0.6 });
    });
    this.gates.push(gate3);

    const floor = new THREE.Mesh(worldUV(new THREE.CylinderGeometry(3.9, 3.5, 0.6, 40, 1), 0.45), m.wood);
    floor.position.set(0, 24.7, 0);
    floor.castShadow = floor.receiveShadow = true;
    this.group.add(floor);
    this.world.add(new CylinderCollider(V(0, 24.7, 0), 3.9, 0.3), 'wood');
    const rim = new THREE.Mesh(worldUV(new THREE.TorusGeometry(3.86, 0.14, 8, 60).rotateX(Math.PI / 2), 1), m.bronze);
    rim.position.y = 25.0;
    this.group.add(rim);
    this.bell = new Bell(this.group, V(0, 28.25, 0), m);
    for (const s of [-1.55, 1.55]) this.world.add(new BoxCollider(V(s, 26.7, 0), V(0.18, 1.8, 0.18)), 'wood').camera = false;
    const spire = new THREE.Mesh(worldUV(new THREE.ConeGeometry(2.9, 3.2, 8, 3, true), 0.5), m.slate);
    spire.position.y = 30.4;
    spire.castShadow = true;
    (m.slate as THREE.Material).side = THREE.DoubleSide;
    this.group.add(spire);
    for (let i = 0; i < 4; i++) {
      const a = 45 + i * 90;
      const col = new THREE.Mesh(taperedTube([polar(a, 2.6, 25), polar(a, 2.55, 27), polar(a, 2.4, 29)], 0.17, 0.13, 8, 8, 0.2), m.woodDark);
      col.castShadow = true;
      this.group.add(col);
      this.world.add(new CylinderCollider(polar(a, 2.6, 27), 0.18, 2), 'wood').camera = false;
      this.candle(polar(a + 25, 3.4, 25), 0.15, 0.55, true, 50 + i);
    }
  }

  /* ------------------------------------------ update ---------------------------------------- */

  stageComplete(stage: number) {
    return this.lanterns.filter((l) => l.stage === stage).every((l) => l.lit);
  }

  physicsStep(dt: number, playerFeet: THREE.Vector3, onCollider: unknown) {
    for (const c of this.censers) c.step(dt);
    for (const mv of this.movers) mv.step(dt);
    this.bridge.step(dt, this.bridge.contains(onCollider) ? playerFeet : null);
  }

  update(dt: number, stop: StopClock) {
    for (const l of this.lanterns) l.update(dt, stop);
    for (const c of this.censers) c.sync(stop.stepped);
    if (stop.stepped) this.bridge.sync();
    for (const b of this.breakables) b.update(dt, this.world);
    for (const g of this.gates) g.update(dt);
    this.bell.update(dt);
    const ground = (x: number, z: number, maxY: number) => this.world.groundAt(x, z, 0, maxY)?.y ?? -1.2;
    for (const p of this.props) {
      if (p.body.velocity.lengthSq() > 0.01 || p.body.angular.lengthSq() > 0.05) {
        p.body.step(Math.min(dt, 1 / 60), ground);
        p.body.velocity.x *= 1 - 0.9 * dt;
        p.body.velocity.z *= 1 - 0.9 * dt;
        p.body.angular.multiplyScalar(1 - 1.2 * dt);
        if (p.mesh.position.y < -3) p.mesh.position.copy(p.home);
      }
    }
    if (stop.stepped) {
      for (const d of this.drops) {
        if (d.taken) continue;
        d.group.position.y = d.pos.y + bob.at(stop.tq + d.phase);
        d.group.rotation.y = stop.tq * 1.6 + d.phase * DEG * 90;
      }
      this.decorFlames.forEach((f, i) => (f.material.opacity = 0.28 + 0.14 * Math.abs(Math.sin(stop.frame * 1.7 + i))));
    }
  }

  takeDrop(d: WaxDrop) {
    d.taken = true;
    d.group.visible = false;
  }

  reset() {
    this.lanterns.forEach((l) => l.reset());
    this.breakables.forEach((b) => b.reset());
    this.gates.forEach((g) => g.reset(false));
    this.bell.reset();
    for (const d of this.drops) {
      d.taken = false;
      d.group.visible = true;
    }
    for (const p of this.props) {
      p.mesh.position.copy(p.home);
      p.body.velocity.set(0, 0, 0);
      p.body.angular.set(0, 0, 0);
    }
  }
}
