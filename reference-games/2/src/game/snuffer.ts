import * as THREE from 'three';
import { clamp, damp, kelvin, saturate, type StopClock } from './core';
import { World } from './colliders';
import { jitter, merge, orientSegment, taperedTube, worldUV } from './geo';
import type { Materials } from './materials';
import { glowSprite } from './materials';
import { Verlet } from './physics';
import { towerRadius } from './environment';

export type SnufferState = 'dormant' | 'patrol' | 'alert' | 'hunt' | 'windup' | 'slam' | 'recover' | 'dissolve';

export interface SnufferEvents {
  awaken: () => void;
  alert: () => void;
  hunt: () => void;
  footfall: (p: THREE.Vector3) => void;
  strike: (p: THREE.Vector3) => void;
  caught: () => void;
}

export interface SnufferTarget {
  pos: THREE.Vector3;
  head: THREE.Vector3;
  hushing: boolean;
  safe: boolean;
  alive: boolean;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const STAGE = [
  { r: 11.5, y: 4.6, speed: 2.5, range: 15 },
  { r: 13.0, y: 10.5, speed: 3.0, range: 16 },
  { r: 10.5, y: 19.8, speed: 3.3, range: 16 },
];

interface Leg {
  offset: THREE.Vector3;
  foot: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  knee: THREE.Mesh;
  claw: THREE.Mesh;
}

interface Arm {
  side: number;
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  elbow: THREE.Mesh;
  hand: THREE.Group;
  target: THREE.Vector3;
}

function ikJoint(a: THREE.Vector3, t: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
  const dir = t.clone().sub(a);
  const d = clamp(dir.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  dir.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const joint = a.clone().addScaledVector(dir, x).addScaledVector(p, h);
  const end = a.clone().addScaledVector(dir, d);
  return { joint, end };
}

export class Snuffer {
  readonly group = new THREE.Group();
  readonly pos = V(-6, 30, -26);
  private visPos = V(-6, 30, -26);
  private vel = V(0, 0, 0);
  state: SnufferState = 'dormant';
  private stateT = 0;
  suspicion = 0;
  private stage = 0;
  private yaw = 0;
  private orbit = -1.8;
  private grace = 4;
  private lostT = 0;
  readonly gaze = V(0, -0.4, 1).normalize();
  readonly eyePos = V(0, 33, -26);
  readonly strikePos = V(0, 0, 0);
  readonly eye: THREE.SpotLight;
  private aura = new THREE.PointLight(kelvin(12500), 7, 7, 1.4);
  private body = new THREE.Group();
  private head = new THREE.Group();
  private staff = new THREE.Group();
  private legs: Leg[] = [];
  private arms: Arm[] = [];
  private shroud = new Verlet();
  private shroudMesh: THREE.Mesh;
  private acc = 0;
  private ring: THREE.Mesh;
  private dissolveT = 0;
  private events: SnufferEvents;

  constructor(mats: Materials, events: SnufferEvents) {
    this.events = events;
    const seg = (r0: number, r1: number) => {
      const g = new THREE.CylinderGeometry(r1, r0, 1, 9, 6);
      jitter(g, 0.03, 9, r0 * 100);
      worldUV(g, 1.2);
      const m = new THREE.Mesh(g, mats.tar);
      m.castShadow = true;
      this.group.add(m);
      return m;
    };
    const knob = (r: number) => {
      const m = new THREE.Mesh(worldUV(new THREE.IcosahedronGeometry(r, 2), 1.5), mats.tar);
      m.castShadow = true;
      this.group.add(m);
      return m;
    };

    const torso = new THREE.CapsuleGeometry(0.42, 1.15, 8, 20).scale(1, 1, 0.72).translate(0, 0.95, 0);
    jitter(torso, 0.09, 4.5, 2);
    worldUV(torso, 1.1);
    const ribs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      ribs.push(new THREE.TorusGeometry(0.4 - i * 0.018, 0.035, 6, 28, Math.PI * 1.25).rotateZ(-Math.PI * 0.125).rotateX(Math.PI / 2).scale(1, 1, 0.78).translate(0, 1.52 - i * 0.17, 0.02));
    }
    const spine = taperedTube([V(0, -0.1, -0.2), V(0, 0.6, -0.36), V(0, 1.4, -0.36), V(0, 2.05, -0.1)], 0.07, 0.06, 7, 16, 1.2, 4);
    const pelvis = new THREE.IcosahedronGeometry(0.34, 2).scale(1.2, 0.7, 0.85);
    const bodyMesh = new THREE.Mesh(merge([torso, spine, pelvis]), mats.tar);
    const ribMesh = new THREE.Mesh(merge(ribs), mats.mask);
    const shoulders = new THREE.Mesh(merge([new THREE.IcosahedronGeometry(0.2, 2).translate(-0.5, 1.66, 0), new THREE.IcosahedronGeometry(0.2, 2).translate(0.5, 1.66, 0), taperedTube([V(-0.55, 1.66, 0), V(0, 1.78, -0.05), V(0.55, 1.66, 0)], 0.09, 0.09, 8, 10)]), mats.tar);
    const neck = new THREE.Mesh(taperedTube([V(0, 1.7, 0), V(0, 2.02, 0.09), V(0, 2.28, 0.08)], 0.12, 0.09, 9, 10, 0.5), mats.tar);
    this.body.add(bodyMesh, ribMesh, shoulders, neck);

    // Head: cracked porcelain mask under a brass candle-snuffer bell.
    const skull = new THREE.Mesh(worldUV(new THREE.SphereGeometry(0.34, 24, 18), 1.2), mats.tar);
    skull.position.z = -0.04;
    const maskGeo = new THREE.SphereGeometry(0.36, 40, 32, 0, Math.PI, 0, Math.PI);
    const mp = maskGeo.attributes.position;
    const mv = new THREE.Vector3();
    for (let i = 0; i < mp.count; i++) {
      mv.fromBufferAttribute(mp, i);
      for (const ex of [-0.13, 0.13]) {
        const d = Math.hypot(mv.x - ex, (mv.y - 0.03) * 0.75);
        if (d < 0.1 && mv.z > 0) mv.z -= (0.1 - d) * 1.3;
      }
      if (mv.y < -0.12) mv.x *= 1 + (mv.y + 0.12) * 1.2;
      mp.setXYZ(i, mv.x * 0.9, mv.y * 1.16, mv.z * 0.68);
    }
    maskGeo.computeVertexNormals();
    worldUV(maskGeo, 1.3);
    const mask = new THREE.Mesh(maskGeo, mats.mask);
    mask.position.set(0, 0, 0.12);
    this.head.add(skull, mask);
    for (const x of [-0.118, 0.118]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 10).scale(1, 1.3, 0.4), mats.black);
      socket.position.set(x, 0.03, 0.3);
      const glowEye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), mats.coldGlow);
      glowEye.position.set(x, 0.035, 0.335);
      const halo = glowSprite(kelvin(14000), 0.42, 0.55);
      halo.position.set(x, 0.035, 0.37);
      this.head.add(socket, glowEye, halo);
    }
    const stitches = merge([
      new THREE.BoxGeometry(0.22, 0.012, 0.01),
      ...[-0.09, -0.045, 0, 0.045, 0.09].map((x) => new THREE.BoxGeometry(0.01, 0.055, 0.01).translate(x, 0, 0)),
    ]);
    const mouth = new THREE.Mesh(stitches, mats.black);
    mouth.position.set(0, -0.22, 0.34);
    mouth.rotation.x = 0.4;
    const crack = new THREE.Mesh(taperedTube([V(0.08, 0.4, 0.2), V(0.14, 0.26, 0.32), V(0.11, 0.13, 0.365), V(0.16, 0.05, 0.37)], 0.008, 0.004, 5, 14, 1.6), mats.black);
    this.head.add(mouth, crack);
    const prof = [[0.001, 0.92], [0.09, 0.9], [0.19, 0.75], [0.33, 0.45], [0.46, 0.18], [0.6, 0.04], [0.63, 0]].map(([x, y]) => new THREE.Vector2(x, y));
    const bellHat = new THREE.Mesh(worldUV(new THREE.LatheGeometry(prof, 28), 1.1), mats.bronze);
    (mats.bronze as THREE.Material).side = THREE.DoubleSide;
    const rim = new THREE.Mesh(merge([
      new THREE.TorusGeometry(0.62, 0.03, 8, 40).rotateX(Math.PI / 2),
      new THREE.TorusGeometry(0.1, 0.025, 8, 16).translate(0, 1.0, 0),
    ]), mats.brass);
    const hat = new THREE.Group();
    hat.add(bellHat, rim);
    hat.position.set(0, 0.24, -0.02);
    hat.rotation.set(-0.2, 0, 0.12);
    this.head.add(hat);
    this.head.position.set(0, 2.45, 0.1);
    this.body.add(this.head);
    this.body.traverse((c) => (c.castShadow = !(c as THREE.Sprite).isSprite));
    this.group.add(this.body);

    for (let i = 0; i < 4; i++) {
      const a = [0.75, -0.75, 2.4, -2.4][i];
      const offset = V(Math.sin(a) * 2.5, 0, Math.cos(a) * 2.5);
      const claw = new THREE.Mesh(merge([
        new THREE.ConeGeometry(0.06, 0.45, 6).rotateX(Math.PI / 2).translate(0, 0.03, 0.18),
        new THREE.ConeGeometry(0.05, 0.36, 6).rotateX(Math.PI / 2).rotateY(0.8).translate(0.12, 0.03, 0.08),
        new THREE.ConeGeometry(0.05, 0.36, 6).rotateX(Math.PI / 2).rotateY(-0.8).translate(-0.12, 0.03, 0.08),
      ]), mats.tar);
      claw.castShadow = true;
      this.group.add(claw);
      const foot = V(0, 0, 0);
      this.legs.push({ offset, foot, from: foot.clone(), to: foot.clone(), t: 1, upper: seg(0.13, 0.08), lower: seg(0.085, 0.028), knee: knob(0.12), claw });
    }

    for (const side of [-1, 1]) {
      const hand = new THREE.Group();
      hand.add(new THREE.Mesh(worldUV(new THREE.IcosahedronGeometry(0.1, 2), 2), mats.tar));
      for (let f = 0; f < 4; f++) {
        const x = (f - 1.5) * 0.05;
        hand.add(new THREE.Mesh(taperedTube([V(x, 0, 0), V(x * 1.8, -0.22, 0.08), V(x * 2.2, -0.48, 0.02)], 0.025, 0.004, 5, 8), mats.tar));
      }
      this.group.add(hand);
      this.arms.push({ side, upper: seg(0.11, 0.075), lower: seg(0.08, 0.045), elbow: knob(0.1), hand, target: V(0, 0, 0) });
    }

    // The snuffing staff.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.6, 8).translate(0, 0.5, 0), mats.iron);
    const snufferProf = [[0.001, 0.62], [0.08, 0.58], [0.2, 0.42], [0.36, 0.18], [0.5, 0]].map(([x, y]) => new THREE.Vector2(x, y));
    // Apex joins the pole; the wide mouth faces the direction of the strike.
    const cone = new THREE.Mesh(worldUV(new THREE.LatheGeometry(snufferProf, 24), 1.3), mats.bronze);
    cone.rotation.x = Math.PI;
    cone.position.y = 2.92;
    const coneRim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.035, 8, 32).rotateX(Math.PI / 2), mats.brass);
    coneRim.position.y = 2.92;
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 16, Math.PI * 1.3), mats.iron);
    hook.position.y = -1.45;
    this.staff.add(pole, cone, coneRim, hook);
    this.staff.traverse((c) => (c.castShadow = true));
    this.group.add(this.staff);

    this.eye = new THREE.SpotLight(kelvin(11500), 0, 28, 0.38, 0.55, 1.2);
    this.group.add(this.eye, this.eye.target, this.aura);

    this.ring = new THREE.Mesh(
      merge([new THREE.RingGeometry(0.92, 1.02, 40), new THREE.RingGeometry(0.45, 0.5, 40)]).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: kelvin(16000).multiplyScalar(1.3), transparent: true, opacity: 0.7, depthWrite: false }),
    );
    this.ring.visible = false;
    this.group.add(this.ring);

    const cols = 18, rows = 8;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = (i / cols) * Math.PI * 2;
        this.shroud.add(V(this.pos.x + Math.cos(a) * 0.55, this.pos.y + 1.65 - j * 0.34, this.pos.z + Math.sin(a) * 0.42), j === 0 ? 0 : 1);
      }
    const id = (i: number, j: number) => j * cols + ((i + cols) % cols);
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i < cols; i++) {
        this.shroud.link(id(i, j), id(i + 1, j), 0.35, 0.19 + j * 0.018);
        if (j < rows) {
          this.shroud.link(id(i, j), id(i, j + 1), 1, 0.34);
          this.shroud.link(id(i, j), id(i + 1, j + 1), 0.12);
        }
        if (j < rows - 1) this.shroud.link(id(i, j), id(i, j + 2), 0.08, 0.66);
      }
    this.shroudMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, cols, rows, true), mats.shroud);
    this.shroudMesh.frustumCulled = false;
    this.shroudMesh.castShadow = this.shroudMesh.receiveShadow = true;
    this.group.add(this.shroudMesh);

    for (const l of this.legs) l.foot.copy(this.pos).add(l.offset).y -= 4.5;
    this.pose(true, null, 0);
  }

  /** Begin the patrol orbit at a given angle. */
  patrolFrom(angle: number) {
    const s = STAGE[this.stage];
    this.orbit = angle;
    this.pos.set(Math.cos(angle) * s.r, s.y, Math.sin(angle) * s.r);
    this.visPos.copy(this.pos);
    this.shroud.teleport(V(this.pos.x - this.shroud.pos[0].x + 0.55, this.pos.y + 1.65 - this.shroud.pos[0].y, this.pos.z - this.shroud.pos[0].z));
    for (const l of this.legs) {
      l.foot.copy(this.pos).add(l.offset).y -= 4.5;
      l.t = 1;
    }
    this.pose(true, null, 0);
  }

  /** Withdraw into the rafters (used when the title patrol hands over to play). */
  retreat() {
    this.state = 'dormant';
    this.stateT = 0;
    this.suspicion = 0;
    this.ring.visible = false;
  }

  awaken() {
    if (this.state !== 'dormant') return;
    this.state = 'patrol';
    this.stateT = 0;
    this.grace = 5;
    this.events.awaken();
  }

  setStage(stage: number) {
    this.stage = clamp(stage, 0, 2);
    this.grace = Math.max(this.grace, 3.5);
    this.suspicion = 0;
    if (this.state !== 'dormant' && this.state !== 'dissolve') this.setState('patrol');
  }

  reset(stage: number, dormant: boolean) {
    this.aura.intensity = 7;
    this.stage = stage;
    this.suspicion = 0;
    this.grace = 4;
    this.dissolveT = 0;
    this.group.visible = true;
    this.group.scale.setScalar(1);
    this.ring.visible = false;
    this.state = dormant ? 'dormant' : 'patrol';
    this.stateT = 0;
    this.orbit = -1.8;
    const s = STAGE[stage];
    if (dormant) this.pos.set(-6, 30, -26);
    else this.pos.set(Math.cos(this.orbit) * (s.r + 6), s.y + 6, Math.sin(this.orbit) * (s.r + 6));
    this.visPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.shroud.teleport(V(this.pos.x - this.shroud.pos[0].x + 0.55, this.pos.y + 1.65 - this.shroud.pos[0].y, this.pos.z - this.shroud.pos[0].z));
    for (const l of this.legs) {
      l.foot.copy(this.pos).add(l.offset).y -= 4.5;
      l.t = 1;
    }
    this.pose(true, null, 0);
  }

  dissolve() {
    this.state = 'dissolve';
    this.dissolveT = 0;
    this.ring.visible = false;
  }

  private setState(s: SnufferState) {
    this.state = s;
    this.stateT = 0;
  }

  update(dt: number, stop: StopClock, target: SnufferTarget, world: World) {
    this.stateT += dt;
    this.grace -= dt;
    const S = STAGE[this.stage];
    if (this.state === 'dissolve') {
      this.dissolveT += dt;
      const k = saturate(this.dissolveT / 3.5);
      this.group.scale.setScalar(1);
      this.pos.y += dt * 1.2;
      this.eye.intensity = 45 * (1 - k);
      this.aura.intensity = 7 * (1 - k);
      if (k >= 1) this.group.visible = false;
      this.visual(dt, stop, world);
      return;
    }

    const head = this.eyePos;
    const desired = V(0, 0, 0);
    let speed = S.speed * 0.65;
    const toPlayer = target.head.clone().sub(head);
    const dist = toPlayer.length();

    // Senses.
    if (this.state !== 'dormant') {
      let visible = false;
      if (target.alive && dist < S.range) {
        const dir = toPlayer.clone().divideScalar(dist);
        if (dir.dot(this.gaze) > 0.9 || (dist < 4 && dir.dot(this.gaze) > 0.55)) visible = world.raycast(head, dir, dist) >= dist - 0.35;
      }
      let rise = visible ? (1.35 - dist / S.range) * 0.85 : dist < 4.5 && !target.hushing ? 0.22 : -0.22;
      if (target.hushing) rise = visible ? rise * 0.18 : -0.55;
      if (target.safe) rise = -0.7;
      if (this.grace > 0 || !target.alive) rise = Math.min(rise, -0.3);
      this.suspicion = clamp(this.suspicion + rise * dt, 0, 1.2);
    }

    let gazeTarget: THREE.Vector3;
    const sweep = Math.sin(stop.time * 0.55) * 1.1 + Math.sin(stop.time * 1.7) * 0.2;
    const inward = Math.atan2(-this.pos.x, -this.pos.z);
    gazeTarget = V(head.x + Math.sin(inward + sweep) * 7, head.y - 4.2, head.z + Math.cos(inward + sweep) * 7);

    switch (this.state) {
      case 'dormant':
        desired.set(-6 + Math.sin(stop.time * 0.2) * 2, 27, -26);
        gazeTarget.set(0, 4, 8);
        break;
      case 'patrol':
        this.orbit += dt * 0.13;
        desired.set(Math.cos(this.orbit) * S.r, S.y + Math.sin(stop.time * 0.5) * 0.5, Math.sin(this.orbit) * S.r);
        if (this.suspicion > 0.35) {
          this.setState('alert');
          this.events.alert();
        }
        break;
      case 'alert':
        desired.copy(this.pos).lerp(V(target.pos.x, target.pos.y + 3, target.pos.z), 0.15);
        gazeTarget.copy(target.head);
        speed = S.speed * 0.4;
        if (this.suspicion >= 1) {
          this.setState('hunt');
          this.events.hunt();
        } else if (this.suspicion < 0.12) this.setState('patrol');
        break;
      case 'hunt': {
        gazeTarget.copy(target.head);
        const out = V(target.pos.x, 0, target.pos.z).normalize();
        desired.set(target.pos.x + out.x * 2.6, target.pos.y + 2.9, target.pos.z + out.z * 2.6);
        speed = S.speed * 1.12;
        this.lostT = target.safe || this.suspicion < 0.25 ? this.lostT + dt : 0;
        const hd = Math.hypot(target.pos.x - this.pos.x, target.pos.z - this.pos.z);
        if (hd < 4.2 && Math.abs(this.pos.y - (target.pos.y + 2.9)) < 2.6 && this.stateT > 0.5 && !target.safe && target.alive) {
          this.strikePos.copy(target.pos);
          this.setState('windup');
          this.ring.visible = true;
        } else if (this.lostT > 1.4) {
          this.lostT = 0;
          this.suspicion = 0.3;
          this.setState('patrol');
        }
        break;
      }
      case 'windup':
        gazeTarget.copy(this.strikePos);
        desired.copy(this.pos);
        desired.y = Math.max(desired.y, this.strikePos.y + 3.2);
        speed = 1;
        if (this.stateT < 0.55) {
          this.strikePos.x = damp(this.strikePos.x, target.pos.x, 5, dt);
          this.strikePos.z = damp(this.strikePos.z, target.pos.z, 5, dt);
          this.strikePos.y = target.pos.y;
        }
        if (this.stateT > 0.95) this.setState('slam');
        break;
      case 'slam':
        gazeTarget.copy(this.strikePos);
        desired.copy(this.strikePos).add(V(0, 2.8, 0)).lerp(this.pos, 0.6);
        speed = 6;
        if (this.stateT > 0.16) {
          this.events.strike(this.strikePos);
          const hd = Math.hypot(target.pos.x - this.strikePos.x, target.pos.z - this.strikePos.z);
          if (target.alive && !target.safe && hd < 0.95 && Math.abs(target.pos.y - this.strikePos.y) < 1.4) this.events.caught();
          this.setState('recover');
          this.ring.visible = false;
        }
        break;
      case 'recover':
        gazeTarget.copy(this.strikePos);
        desired.copy(this.pos).add(V(this.pos.x * 0.08, 0.5, this.pos.z * 0.08));
        speed = 1.5;
        if (this.stateT > 1.6) {
          this.suspicion = 0.55;
          this.setState('alert');
        }
        break;
    }

    // Stay outside the tower and above the floor.
    const rr = Math.hypot(desired.x, desired.z);
    const minR = desired.y < 24 ? 4.6 : 0;
    if (rr < minR && rr > 0.01) {
      desired.x *= minR / rr;
      desired.z *= minR / rr;
    }
    desired.y = clamp(desired.y, 3.4, 32);

    // Travel around the tower rather than through it.
    const cur = Math.atan2(this.pos.z, this.pos.x), want = Math.atan2(desired.z, desired.x);
    let dA = want - cur;
    dA = Math.atan2(Math.sin(dA), Math.cos(dA));
    if (Math.abs(dA) > 0.9 && this.state !== 'dormant') {
      const r = Math.max(6.5, Math.hypot(this.pos.x, this.pos.z));
      const a = cur + Math.sign(dA) * 0.6;
      desired.set(Math.cos(a) * r, desired.y, Math.sin(a) * r);
    }

    const move = desired.sub(this.pos);
    const len = move.length();
    const v = len > 0.01 ? move.multiplyScalar(Math.min(speed * (this.state === 'dormant' ? 2 : 1), len * 2) / len) : move.set(0, 0, 0);
    this.vel.lerp(v, 1 - Math.exp(-3 * dt));
    this.pos.addScaledVector(this.vel, dt);
    const pr = Math.hypot(this.pos.x, this.pos.z);
    if (pr < 4.2 && this.pos.y < 24) {
      this.pos.x *= 4.2 / pr;
      this.pos.z *= 4.2 / pr;
    }

    const gd = gazeTarget.sub(head).normalize();
    const k = this.state === 'patrol' || this.state === 'dormant' ? 2 : 5;
    this.gaze.lerp(gd, 1 - Math.exp(-k * dt)).normalize();
    this.yaw = Math.atan2(this.gaze.x, this.gaze.z);
    this.eye.intensity = this.state === 'hunt' || this.state === 'windup' ? 75 : this.state === 'dormant' ? 14 : 48;
    this.visual(dt, stop, world);
  }

  private visual(dt: number, stop: StopClock, world: World) {
    this.acc += Math.min(dt, 0.05);
    const wind = V(Math.sin(stop.time * 1.1) * 2.2 - this.vel.x * 0.8, -13, Math.cos(stop.time * 1.4) * 2.2 - this.vel.z * 0.8);
    let n = 0;
    while (this.acc > 1 / 60 && n++ < 3) {
      this.acc -= 1 / 60;
      this.shroud.step(1 / 60, wind, 0.965, 4, (p) => {
        const dy = p.y - this.visPos.y;
        if (dy < -0.5 || dy > 1.7) return;
        const dx = p.x - this.visPos.x, dz = p.z - this.visPos.z;
        const d = Math.hypot(dx, dz);
        const min = 0.46;
        if (d < min && d > 1e-4) {
          p.x = this.visPos.x + (dx / d) * min;
          p.z = this.visPos.z + (dz / d) * min;
        }
      });
    }
    if (stop.stepped) {
      this.pose(false, world, stop.tq);
      const attr = this.shroudMesh.geometry.attributes.position;
      const cols = 18;
      for (let j = 0; j <= 8; j++)
        for (let i = 0; i <= cols; i++) {
          const p = this.shroud.pos[j * cols + (i % cols)];
          attr.setXYZ(j * (cols + 1) + i, p.x, p.y, p.z);
        }
      attr.needsUpdate = true;
      this.shroudMesh.geometry.computeVertexNormals();
    }
  }

  private pose(immediate: boolean, world: World | null, t: number) {
    const carry = V(0, 0, 0).subVectors(this.pos, this.visPos);
    if (carry.lengthSq() < 25) this.shroud.teleport(carry.multiplyScalar(0.86));
    this.visPos.copy(this.pos);
    const P = this.visPos;
    const fwd = V(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = V(fwd.z, 0, -fwd.x);
    const lean = this.state === 'windup' ? -0.18 : this.state === 'slam' || this.state === 'recover' ? 0.42 : this.state === 'hunt' ? 0.25 : 0.08;
    const breathe = Math.sin(t * 1.9) * 0.05;
    this.body.position.set(P.x, P.y + breathe, P.z);
    this.body.rotation.set(lean, this.yaw, Math.sin(t * 0.8) * 0.05, 'YXZ');
    this.body.updateMatrixWorld(true);
    this.head.lookAt(this.head.getWorldPosition(V(0, 0, 0)).add(this.gaze));
    this.head.rotateZ(Math.sin(t * 2.3) * 0.08 + (this.state === 'alert' ? 0.35 : 0));
    this.head.updateMatrixWorld(true);
    this.head.localToWorld(this.eyePos.set(0, 0.05, 0.45));
    this.eye.position.copy(this.eyePos);
    this.aura.position.copy(this.eyePos).addScaledVector(this.gaze, 0.9).y += 0.3;
    this.eye.target.position.copy(this.eyePos).addScaledVector(this.gaze, 5);
    this.eye.target.updateMatrixWorld(true);

    // Dissolve: limbs shrink to ash.
    const fade = this.state === 'dissolve' ? 1 - saturate(this.dissolveT / 3.5) : 1;
    this.body.scale.setScalar(Math.max(0.01, fade));

    const anyStepping = (a: number, b: number) => this.legs[a].t < 1 || this.legs[b].t < 1;
    this.legs.forEach((leg, i) => {
      const hip = V(i % 2 ? -0.3 : 0.3, 0.05, i < 2 ? 0.1 : -0.15).applyMatrix4(this.body.matrixWorld);
      const home = leg.offset.clone().applyAxisAngle(V(0, 1, 0), this.yaw).add(P).addScaledVector(this.vel, 0.35);
      const desired = home.clone();
      const hit = world?.groundAt(home.x, home.z, 0.15, P.y - 0.5);
      if (hit && P.y - hit.y < 6.2) desired.y = hit.y;
      else {
        const hr = Math.hypot(home.x, home.z);
        const bodyR = Math.hypot(P.x, P.z);
        if (bodyR < 8.5 && P.y < 24 && P.y > 5) {
          const tr = towerRadius(P.y - 2) + 0.1;
          const a = Math.atan2(P.z, P.x) + [-0.55, 0.55, -1.0, 1.0][i];
          desired.set(Math.cos(a) * tr, P.y + (i < 2 ? -1.2 : -3.6), Math.sin(a) * tr);
        } else desired.set(home.x - (home.x / Math.max(hr, 1)) * 0.5, P.y - 4.6, home.z - (home.z / Math.max(hr, 1)) * 0.5);
      }
      if (immediate) {
        leg.foot.copy(desired);
        leg.t = 1;
      } else if (leg.t < 1) {
        leg.t = Math.min(1, leg.t + 0.26);
        leg.foot.lerpVectors(leg.from, leg.to, leg.t);
        leg.foot.y += Math.sin(leg.t * Math.PI) * 1.1;
        if (leg.t >= 1 && hit) this.events.footfall(leg.foot);
      } else if (leg.foot.distanceTo(desired) > 1.5 && !anyStepping((i + 1) % 4, (i + 2) % 4)) {
        leg.from.copy(leg.foot);
        leg.to.copy(desired);
        leg.t = 0;
      } else if (leg.foot.distanceTo(hip) > 5.9) {
        leg.foot.lerp(desired, 0.6);
      }
      const out = hip.clone().sub(P).setY(0).normalize().add(V(home.x - P.x, 0, home.z - P.z).normalize()).normalize();
      const { joint, end } = ikJoint(hip, leg.foot, 2.7, 3.2, out.multiplyScalar(1.2).add(V(0, 1, 0)));
      orientSegment(leg.upper, hip, joint);
      orientSegment(leg.lower, joint, end);
      leg.knee.position.copy(joint);
      leg.claw.position.copy(end);
      leg.claw.rotation.y = Math.atan2(out.x, out.z);
      for (const m of [leg.upper, leg.lower, leg.knee, leg.claw]) {
        m.scale.x = m.scale.z = fade;
      }
    });

    // Arms & staff.
    const local = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(this.body.matrixWorld);
    let staffBase: THREE.Vector3, staffDir: THREE.Vector3, rightHand: THREE.Vector3;
    if (this.state === 'windup') {
      const k = saturate(this.stateT / 0.6);
      rightHand = local(-0.9, 2.2 + k * 0.8, 0.3 - k * 0.3);
      staffDir = V(this.strikePos.x - rightHand.x, 0, this.strikePos.z - rightHand.z).normalize().multiplyScalar(0.6).add(V(0, 1 - k * 0.4, 0)).normalize();
      staffBase = rightHand.clone();
    } else if (this.state === 'slam' || this.state === 'recover') {
      const tip = this.strikePos.clone().add(V(0, 0.55, 0));
      const from = local(-0.6, 1.4, 0.9);
      staffDir = tip.clone().sub(from).normalize();
      rightHand = tip.clone().addScaledVector(staffDir, -2.6);
      staffBase = rightHand.clone();
    } else {
      rightHand = local(-0.95, 0.75 + Math.sin(t * 1.3) * 0.1, 0.55);
      staffDir = V(0, 1, 0).addScaledVector(right, -0.12).addScaledVector(fwd, 0.22).normalize();
      staffBase = rightHand.clone();
    }
    this.staff.position.copy(staffBase);
    this.staff.quaternion.setFromUnitVectors(V(0, 1, 0), staffDir);
    this.staff.scale.setScalar(Math.max(0.01, fade));

    const sway = Math.sin(t * 1.5) * 0.25;
    const reach = this.state === 'hunt' || this.state === 'alert';
    const leftHand = reach ? local(0.7, 1.0 + sway * 0.4, 1.7) : local(1.05, 0.1 + sway * 0.3, 0.55 + sway);
    this.arms.forEach((arm) => {
      const shoulder = local(arm.side * 0.55, 1.66, 0);
      const goal = arm.side < 0 ? rightHand : leftHand;
      const pole = right.clone().multiplyScalar(arm.side).add(V(0, -0.4, 0)).addScaledVector(fwd, -0.5);
      const { joint, end } = ikJoint(shoulder, goal, 1.45, 1.6, pole);
      orientSegment(arm.upper, shoulder, joint);
      orientSegment(arm.lower, joint, end);
      arm.elbow.position.copy(joint);
      arm.hand.position.copy(end);
      arm.hand.rotation.set(0, this.yaw, 0);
      for (const m of [arm.upper, arm.lower, arm.elbow]) m.scale.x = m.scale.z = fade;
      arm.hand.scale.setScalar(Math.max(0.01, fade));
    });

    const cols = 18;
    for (let i = 0; i < cols; i++) {
      const a = (i / cols) * Math.PI * 2;
      const p = V(Math.cos(a) * 0.56, 1.68 + Math.abs(Math.cos(a)) * 0.04, Math.sin(a) * 0.4 - 0.04).applyMatrix4(this.body.matrixWorld);
      this.shroud.pos[i].copy(p);
      this.shroud.prev[i].copy(p);
    }

    if (this.ring.visible) {
      this.ring.position.copy(this.strikePos).y += 0.04;
      const k = 1 - saturate(this.stateT / 0.95);
      this.ring.scale.setScalar(0.95 + k * 0.9);
      this.ring.rotation.y = t * 3;
    }
  }
}
