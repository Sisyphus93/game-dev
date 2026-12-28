import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { voronoiShards, gridSeeds } from "./fracture";
import { bakeAO, colored, finalize, lathe } from "./geometry";
import { makeFlame, type PlayerProbe } from "./level";
import { LAYER_FX, glowMaterial, type Materials } from "./materials";
import { STOP_FPS, TAU, clamp, damp, noise3, quantize, smoothstep } from "./math";
import type { Bursts } from "./particles";
import type { CollisionWorld } from "./physics";
import type { RigidWorld } from "./rigid";
import { TOWER, yardHeight } from "./stages";
import { Cloth } from "./verlet";

export type Zone = "none" | "yard" | "nave" | "tower" | "summit";
export type SnufferState = "dormant" | "patrol" | "hunt" | "snuffing" | "dying" | "gone";

interface Leg {
  hip: THREE.Vector3;
  foot: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  stepping: boolean;
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  knee: THREE.Mesh;
  claw: THREE.Mesh;
}

interface Events {
  caught(): void;
  sound(name: string, k?: number): void;
  shake(a: number): void;
}

const A = 2.6;
const B = 3.1;
const PATROLS: Record<string, THREE.Vector3[]> = {
  yard: [
    new THREE.Vector3(-8.5, 0, 1.5),
    new THREE.Vector3(-2, 0, 4.8),
    new THREE.Vector3(7.5, 0, 6),
    new THREE.Vector3(8, 0, -0.5),
    new THREE.Vector3(2, 0, 9.5),
  ],
  nave: [
    new THREE.Vector3(-7.2, 0, -16),
    new THREE.Vector3(6.6, 0, -16.5),
    new THREE.Vector3(2.5, 0, -27),
    new THREE.Vector3(-7, 0, -30),
    new THREE.Vector3(6.8, 0, -40),
    new THREE.Vector3(1, 0, -38),
  ],
};

export class Snuffer {
  readonly group = new THREE.Group();
  readonly light: THREE.SpotLight;
  state: SnufferState = "dormant";
  zone: Zone = "none";
  alert = 0;
  readonly eye = new THREE.Vector3();
  readonly eyeDir = new THREE.Vector3(0, -0.3, 1);
  readonly lightColor = new THREE.Color();
  private scene: THREE.Scene;
  private events: Events;
  private rigid: RigidWorld;
  private bursts: Bursts;
  private mats: Materials;
  private head = new THREE.Group();
  private mask: THREE.Mesh;
  private legs: Leg[] = [];
  private neck: THREE.Mesh[] = [];
  private arms: { pts: THREE.Vector3[]; vel: THREE.Vector3[]; meshes: THREE.Mesh[] }[] = [];
  private robes: Cloth[] = [];
  private bells: { pivot: THREE.Group; angle: THREE.Vector2; vel: THREE.Vector2 }[] = [];
  private world: THREE.Group = new THREE.Group();
  private vel = new THREE.Vector3();
  private lastVel = new THREE.Vector3();
  private yaw = 0;
  private waypoint = 0;
  private wait = 0;
  private timer = 0;
  private look = new THREE.Vector3();
  private headPos = new THREE.Vector3();
  private headVel = new THREE.Vector3();
  private towerAngle = 0;
  private eyeGlow: THREE.ShaderMaterial;
  private stepCool = 0;

  constructor(scene: THREE.Scene, mats: Materials, rigid: RigidWorld, bursts: Bursts, events: Events) {
    this.scene = scene;
    this.mats = mats;
    this.rigid = rigid;
    this.bursts = bursts;
    this.events = events;
    scene.add(this.world);
    this.world.add(this.group);

    // hunched iron-ribbed torso wrapped in rotten cloth
    const torso = new THREE.Mesh(
      lathe(
        [
          [0.001, -1.0],
          [0.34, -0.8],
          [0.5, -0.2],
          [0.62, 0.35],
          [0.5, 0.8],
          [0.2, 1.0],
          [0.001, 1.05],
        ],
        26,
        9,
        0.12,
      ),
      mats.robe,
    );
    torso.castShadow = true;
    torso.rotation.x = 0.35;
    this.group.add(torso);
    const ribMat = mats.iron;
    for (let i = 0; i < 5; i++) {
      const rib = new THREE.Mesh(colored(new THREE.TorusGeometry(0.62 - Math.abs(i - 2.4) * 0.07, 0.035, 6, 36, Math.PI * 1.4), 1), ribMat);
      rib.position.set(0, -0.45 + i * 0.26, 0.05 + i * 0.05);
      rib.rotation.set(Math.PI / 2 + 0.3, 0, -Math.PI * 0.2);
      rib.castShadow = true;
      this.group.add(rib);
    }

    // the snuffer: a tall brass cone, hollow, with something lit inside
    const cone = new THREE.Mesh(
      lathe(
        [
          [0.78, -0.62],
          [0.72, -0.56],
          [0.56, -0.1],
          [0.3, 0.45],
          [0.08, 0.82],
          [0.11, 0.9],
          [0.001, 1.0],
        ],
        40,
        4,
        0.02,
      ),
      mats.brassDyn,
    );
    cone.castShadow = true;
    this.head.add(cone);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.1, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x010101, side: THREE.BackSide }));
    inner.position.y = -0.04;
    this.head.add(inner);
    const lip = new THREE.Mesh(colored(new THREE.TorusGeometry(0.77, 0.045, 8, 48), 1), mats.iron);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = -0.61;
    this.head.add(lip);
    const hook = new THREE.Mesh(colored(new THREE.TorusGeometry(0.16, 0.03, 6, 20), 1), mats.iron);
    hook.position.y = 1.12;
    this.head.add(hook);

    // porcelain face peering out from under the lip
    const maskGeo = new THREE.SphereGeometry(0.46, 36, 28, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.14, Math.PI * 0.72);
    maskGeo.scale(0.92, 1.12, 0.62);
    const mp = maskGeo.getAttribute("position");
    const uv = maskGeo.getAttribute("uv");
    for (let i = 0; i < mp.count; i++) uv.setXY(i, mp.getX(i) / 0.82 + 0.5, mp.getY(i) / 1.02 + 0.5);
    maskGeo.computeVertexNormals();
    this.mask = new THREE.Mesh(maskGeo, mats.porcelain);
    this.mask.position.set(0, -0.78, 0.14);
    this.mask.castShadow = true;
    this.head.add(this.mask);

    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 8, 7) });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), eyeMat);
    eyeL.position.set(0.1, -0.69, 0.43);
    this.head.add(eyeL);
    this.eyeGlow = glowMaterial(new THREE.Color(0.55, 1, 0.82), 0.8, 1.5);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.eyeGlow);
    glow.position.set(0.1, -0.69, 0.5);
    glow.layers.set(LAYER_FX);
    glow.frustumCulled = false;
    this.head.add(glow);
    const wickFlame = makeFlame(0.12, 0.3, 2.6, null);
    (wickFlame.flame.material as THREE.ShaderMaterial).uniforms.uIntensity.value = 1.4;
    wickFlame.group.position.set(-0.09, -0.74, 0.42);
    wickFlame.group.visible = false;
    this.head.add(wickFlame.group);
    this.world.add(this.head);

    // neck vertebrae
    const vert = mergeGeometries([
      finalize(new THREE.TorusGeometry(0.13, 0.05, 8, 18).rotateX(Math.PI / 2), {}),
      finalize(new THREE.ConeGeometry(0.06, 0.26, 6).translate(0, 0.1, 0), {}),
    ])!;
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(vert, mats.iron);
      m.castShadow = true;
      this.world.add(m);
      this.neck.push(m);
    }

    // four stilt legs
    const upperGeo = bakeAO(new THREE.CylinderGeometry(0.055, 0.09, 1, 8, 1), { ao: 0 });
    const lowerGeo = bakeAO(new THREE.CylinderGeometry(0.028, 0.065, 1, 8, 1), { ao: 0 });
    const kneeGeo = bakeAO(new THREE.SphereGeometry(0.115, 12, 10), { ao: 0 });
    const clawGeo = bakeAO(new THREE.ConeGeometry(0.085, 0.42, 7).rotateX(Math.PI), { ao: 0 });
    const hips = [
      [-0.45, -0.1, 0.35],
      [0.45, -0.1, 0.35],
      [0.45, -0.25, -0.35],
      [-0.45, -0.25, -0.35],
    ];
    for (const h of hips) {
      const mk = (g: THREE.BufferGeometry, m: THREE.Material) => {
        const o = new THREE.Mesh(g, m);
        o.castShadow = true;
        o.frustumCulled = false;
        this.world.add(o);
        return o;
      };
      this.legs.push({
        hip: new THREE.Vector3(...(h as [number, number, number])),
        foot: new THREE.Vector3(),
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        t: 0,
        stepping: false,
        upper: mk(upperGeo, mats.iron),
        lower: mk(lowerGeo, mats.iron),
        knee: mk(kneeGeo, mats.brassDyn),
        claw: mk(clawGeo, mats.iron),
      });
    }

    // two long, boneless arms (spring-bone secondary motion)
    for (let a = 0; a < 2; a++) {
      const pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      const vel = pts.map(() => new THREE.Vector3());
      const meshes: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(upperGeo, mats.iron);
        m.castShadow = true;
        m.frustumCulled = false;
        this.world.add(m);
        meshes.push(m);
      }
      const fingers: THREE.BufferGeometry[] = [];
      for (let f = 0; f < 4; f++) {
        const fg = new THREE.ConeGeometry(0.028, 0.5, 5).rotateX(Math.PI).translate(0, -0.25, 0);
        fg.rotateZ((f - 1.5) * 0.24);
        fingers.push(finalize(fg, {}));
      }
      const hand = new THREE.Mesh(mergeGeometries(fingers)!, mats.iron);
      hand.frustumCulled = false;
      this.world.add(hand);
      meshes.push(hand);
      this.arms.push({ pts, vel, meshes });
    }

    // hanging bells
    const bellGeo = lathe(
      [
        [0.001, 0.14],
        [0.07, 0.12],
        [0.09, 0],
        [0.14, -0.1],
        [0.11, -0.09],
      ],
      18,
      2,
    );
    for (const [x, z] of [
      [-0.5, 0.25],
      [0.52, 0.1],
      [0.05, -0.5],
    ]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.3, z);
      const cord = new THREE.Mesh(colored(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 4), 1), mats.iron);
      cord.position.y = -0.3;
      const bell = new THREE.Mesh(bellGeo, mats.brassDyn);
      bell.position.y = -0.72;
      bell.castShadow = true;
      pivot.add(cord, bell);
      this.group.add(pivot);
      this.bells.push({ pivot, angle: new THREE.Vector2(), vel: new THREE.Vector2() });
    }

    // tattered robe strips
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU + 0.3;
      const cloth = new Cloth(
        5,
        11,
        0.6,
        1.9 + (i % 3) * 0.45,
        mats.robe,
        (c, out) => {
          const a = ang + (c / 4 - 0.5) * 0.85;
          out.set(Math.cos(a) * 0.55, 0.1, Math.sin(a) * 0.5).applyQuaternion(this.group.quaternion).add(this.group.position);
        },
        -0.2,
        0.45,
      );
      cloth.gravity = -5;
      this.world.add(cloth.mesh);
      this.robes.push(cloth);
    }

    this.light = new THREE.SpotLight(0xffffff, 0, 22, 0.42, 0.55, 1.3);
    this.light.castShadow = false;
    scene.add(this.light, this.light.target);
    this.world.visible = false;
  }

  get position() {
    return this.group.position;
  }

  private floorAt(x: number, z: number) {
    if (this.zone === "yard") return z > -6 ? yardHeight(x, z) : 1.6;
    if (this.zone === "summit") return 30;
    return -2.3;
  }

  private bodyHeight() {
    return this.zone === "yard" ? 3.7 : this.zone === "summit" ? 3.4 : 4.9;
  }

  setZone(zone: Zone, player: THREE.Vector3, force = false) {
    if (zone === this.zone && !force) return;
    if (this.state === "dying" || this.state === "gone") return;
    this.zone = zone;
    this.alert = 0;
    if (zone === "none") {
      this.state = "dormant";
      this.world.visible = false;
      this.light.intensity = 0;
      return;
    }
    this.state = "patrol";
    this.world.visible = true;
    const p = this.group.position;
    if (zone === "yard") {
      this.waypoint = 0;
      p.set(-9, 0, -2);
    } else if (zone === "nave") {
      // rise from the flood at the far end from the player
      this.waypoint = player.z > -26 ? 4 : 0;
      p.copy(PATROLS.nave[this.waypoint]);
    } else if (zone === "tower") {
      this.towerAngle = Math.atan2(player.x - TOWER.x, player.z - TOWER.z) - 1.5;
      p.set(TOWER.x + Math.sin(this.towerAngle) * 8.4, player.y - 3, TOWER.z + Math.cos(this.towerAngle) * 8.4);
    } else {
      p.set(TOWER.x, 33, TOWER.z - 9.5);
    }
    if (zone === "yard" || zone === "nave") p.y = this.floorAt(p.x, p.z) + this.bodyHeight();
    this.group.rotation.set(0, 0, 0);
    this.group.updateMatrixWorld(true);
    for (let i = 0; i < 4; i++) {
      this.desiredFoot(i, this.legs[i].foot);
      this.legs[i].stepping = false;
    }
    this.headPos.copy(p).add(new THREE.Vector3(0, 1.8, 1));
    this.headVel.set(0, 0, 0);
    this.look.copy(player);
    this.robes.forEach((r) => r.reset());
    this.arms.forEach((a) => a.pts.forEach((v) => v.copy(p)));
  }

  private desiredFoot(i: number, out: THREE.Vector3) {
    const p = this.group.position;
    const h = this.legs[i].hip;
    const sx = Math.sign(h.x);
    const sz = Math.sign(h.z);
    if (this.zone === "tower") {
      const a = Math.atan2(p.x - TOWER.x, p.z - TOWER.z) + sx * 0.5;
      const y = p.y + (sz > 0 ? 1.7 : -2.3) + sx * sz * 0.25;
      const r = y > 29.6 ? 4.6 : 4.15;
      return out.set(TOWER.x + Math.sin(a) * r, Math.min(y, 30), TOWER.z + Math.cos(a) * r);
    }
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const lx = sx * 1.75;
    const lz = sz * 1.55;
    const x = p.x + lx * c + lz * s;
    const z = p.z - lx * s + lz * c;
    if (this.zone === "summit") {
      const d = Math.hypot(x - TOWER.x, z - TOWER.z);
      if (d > 4.5) {
        const k = 4.4 / d;
        return out.set(TOWER.x + (x - TOWER.x) * k, 30, TOWER.z + (z - TOWER.z) * k);
      }
      return out.set(x, 30, z);
    }
    return out.set(x, this.floorAt(x, z), z);
  }

  update(dt: number, time: number, player: PlayerProbe, world: CollisionWorld, playing: boolean) {
    if (this.state === "dormant" || this.state === "gone") return;
    const p = this.group.position;
    const toPlayer = player.center.clone().sub(this.eye);
    const dist = toPlayer.length();
    this.timer -= dt;
    this.stepCool -= dt;

    // ---------------- senses ----------------
    let visible = false;
    if (playing && (this.state === "patrol" || this.state === "hunt")) {
      const range = player.cupped ? 2.4 : this.zone === "tower" ? 13 : 14;
      if (dist < range) {
        const dir = toPlayer.clone().divideScalar(dist);
        const inCone = dir.dot(this.eyeDir) > Math.cos(0.5) || (dist < 5 && !player.cupped) || player.cupped;
        if (inCone) {
          const hit = world.raycast(this.eye, dir, dist);
          visible = !hit || hit.distance > dist - 0.6;
        }
      }
      const rate = this.zone === "tower" ? 0.5 : 0.75;
      this.alert = clamp(this.alert + dt * (visible ? rate * (1.5 - dist / 16) : -0.3));
      if (player.dashing && dist < 9 && !player.cupped) this.alert = clamp(this.alert + dt * 0.5);
      if (this.state === "patrol" && this.alert >= 1) {
        this.state = "hunt";
        this.events.sound("alert");
        this.events.shake(0.25);
      } else if (this.state === "hunt" && this.alert < 0.22) this.state = "patrol";
    } else if (!playing) this.alert = damp(this.alert, 0, 2, dt);

    // ---------------- locomotion ----------------
    const hunting = this.state === "hunt";
    const want = new THREE.Vector3();
    if (this.state === "patrol" || hunting) {
      if (this.zone === "yard" || this.zone === "nave") {
        const route = PATROLS[this.zone];
        let target: THREE.Vector3;
        if (hunting) target = player.pos.clone();
        else {
          target = route[this.waypoint % route.length];
          if (Math.hypot(target.x - p.x, target.z - p.z) < 0.6) {
            this.wait = 2.2;
            this.waypoint = (this.waypoint + 1) % route.length;
            target = route[this.waypoint];
          }
        }
        this.wait -= dt;
        if (this.zone === "yard") target.z = clamp(target.z, -4.5, 11);
        else target.x = clamp(target.x, -8, 8);
        if (this.zone === "nave") target.z = clamp(target.z, -43, -10);
        want.set(target.x - p.x, 0, target.z - p.z);
        const d = want.length();
        const speed = hunting ? (this.zone === "yard" ? 2.9 : 2.7) : this.wait > 0 ? 0 : 1.35;
        if (d > 0.3) want.multiplyScalar(speed / d);
        else want.set(0, 0, 0);
        want.y = (this.floorAt(p.x, p.z) + this.bodyHeight() + Math.sin(time * 1.3) * 0.18 - p.y) * 2;
      } else if (this.zone === "tower") {
        const pa = Math.atan2(player.pos.x - TOWER.x, player.pos.z - TOWER.z);
        const goalA = hunting ? pa : pa - 1.15 + Math.sin(time * 0.23) * 0.5;
        const da = Math.atan2(Math.sin(goalA - this.towerAngle), Math.cos(goalA - this.towerAngle));
        this.towerAngle += clamp(da, -1, 1) * dt * (hunting ? 0.55 : 0.4);
        const radius = hunting ? 7.2 : 8.4;
        const goalY = player.pos.y + (hunting ? 0.2 : -2.4);
        want.set(TOWER.x + Math.sin(this.towerAngle) * radius - p.x, goalY - p.y, TOWER.z + Math.cos(this.towerAngle) * radius - p.z);
        want.multiplyScalar(1.6);
        want.clampLength(0, hunting ? 2.6 : 2.0);
      } else {
        const goal = hunting ? player.pos : new THREE.Vector3(TOWER.x + Math.sin(time * 0.2) * 3, 30, TOWER.z - 5);
        want.set(goal.x - p.x, 30 + this.bodyHeight() - p.y, goal.z - p.z);
        want.clampLength(0, hunting ? 1.5 : 0.8);
      }
    }
    this.vel.lerp(want, 1 - Math.exp(-3 * dt));
    if (this.state !== "dying") p.addScaledVector(this.vel, dt);

    // facing: toward travel, or toward prey
    let faceX = this.vel.x;
    let faceZ = this.vel.z;
    if (hunting || this.zone === "tower" || this.zone === "summit") {
      faceX = player.pos.x - p.x;
      faceZ = player.pos.z - p.z;
    }
    if (Math.hypot(faceX, faceZ) > 0.2) {
      const goal = Math.atan2(faceX, faceZ);
      this.yaw += Math.atan2(Math.sin(goal - this.yaw), Math.cos(goal - this.yaw)) * (1 - Math.exp(-2.5 * dt));
    }
    const st = quantize(time, STOP_FPS);
    this.group.rotation.set(noise3(st * 0.9, 3, 0) * 0.08, this.yaw, noise3(0, st * 0.7, 9) * 0.08);
    this.group.updateMatrixWorld(true);

    // catch
    if (playing && hunting) {
      const dh = Math.hypot(player.pos.x - p.x, player.pos.z - p.z);
      const dy = player.pos.y - p.y;
      const reach = this.zone === "tower" ? this.eye.distanceTo(player.center) < 2.3 : dh < 1.45 && dy < 2 && dy > -5;
      if (reach) {
        this.state = "snuffing";
        this.timer = 1.4;
        this.events.caught();
      }
    }

    // ---------------- head ----------------
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const headGoal = p.clone().addScaledVector(forward, 1.35).add(new THREE.Vector3(0, 1.75 + noise3(st * 0.6, 1, 2) * 0.35, 0));
    if (hunting) headGoal.lerp(player.center.clone().add(new THREE.Vector3(0, 1.6, 0)), 0.35);
    if (this.state === "snuffing") headGoal.copy(player.center).add(new THREE.Vector3(0, this.timer > 0.7 ? 1.9 : 0.35, 0));
    this.headVel.addScaledVector(headGoal.sub(this.headPos), 34 * dt);
    this.headVel.multiplyScalar(Math.exp(-6.5 * dt));
    this.headPos.addScaledVector(this.headVel, dt);

    const lookGoal =
      hunting || this.alert > 0.3 || this.zone === "tower" || this.zone === "summit"
        ? player.center.clone().add(new THREE.Vector3(noise3(st * 0.8, 0, 4) * (hunting ? 0.3 : 2.4), noise3(0, st, 2) * 0.8, noise3(2, 0, st * 0.8) * (hunting ? 0.3 : 2.4)))
        : p
            .clone()
            .addScaledVector(forward, 6)
            .add(new THREE.Vector3(Math.cos(this.yaw) * Math.sin(time * 0.8) * 4.5, -this.bodyHeight() + 0.6, -Math.sin(this.yaw) * Math.sin(time * 0.8) * 4.5));
    this.look.lerp(lookGoal, 1 - Math.exp(-(hunting ? 4 : 1.6) * dt));
    this.head.position.copy(this.headPos);
    const faceDir = this.look.clone().sub(this.headPos).normalize();
    this.head.rotation.set(clamp(Math.asin(-faceDir.y), -0.3, 0.65), Math.atan2(faceDir.x, faceDir.z), noise3(st, 4, 4) * 0.14 + (hunting ? Math.sin(st * 23) * 0.04 : 0), "YXZ");
    if (this.state === "snuffing" && this.timer < 0.7) this.head.rotation.x *= 0.15;
    this.head.updateMatrixWorld(true);
    this.eye.set(0.1, -0.69, 0.55).applyMatrix4(this.head.matrixWorld);
    this.eyeDir.copy(this.look).sub(this.eye).normalize();

    // neck curve
    const nStart = new THREE.Vector3(0, 0.75, 0.25).applyMatrix4(this.group.matrixWorld);
    const nEnd = new THREE.Vector3(0, 0.55, -0.35).applyMatrix4(this.head.matrixWorld);
    const curve = new THREE.QuadraticBezierCurve3(nStart, nStart.clone().add(new THREE.Vector3(0, 1.5, 0)).addScaledVector(forward, -0.5), nEnd);
    this.neck.forEach((m, i) => {
      const t = i / (this.neck.length - 1);
      curve.getPoint(t, m.position);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(t));
    });

    // ---------------- legs ----------------
    const tmp = new THREE.Vector3();
    const groupA = this.legs[0].stepping || this.legs[2].stepping;
    const groupB = this.legs[1].stepping || this.legs[3].stepping;
    this.legs.forEach((leg, i) => {
      this.desiredFoot(i, tmp);
      if (!leg.stepping) {
        const err = leg.foot.distanceTo(tmp);
        const blocked = i % 2 === 0 ? groupB : groupA;
        if (err > 3 || (err > 0.95 && !blocked)) {
          leg.stepping = true;
          leg.t = 0;
          leg.from.copy(leg.foot);
          leg.to.copy(tmp).addScaledVector(this.vel, 0.28);
          if (this.zone !== "tower") leg.to.y = this.floorAt(leg.to.x, leg.to.z);
        }
      }
      if (leg.stepping) {
        leg.t += dt / (hunting ? 0.24 : 0.36);
        const k = clamp(leg.t);
        leg.foot.lerpVectors(leg.from, leg.to, k * k * (3 - 2 * k));
        const lift = Math.sin(k * Math.PI) * 0.95;
        if (this.zone === "tower") {
          const out = leg.foot.clone().sub(TOWER).setY(0).normalize();
          leg.foot.addScaledVector(out, lift);
        } else leg.foot.y += lift;
        if (leg.t >= 1) {
          leg.stepping = false;
          leg.foot.copy(leg.to);
          const d = leg.foot.distanceTo(player.pos);
          if (d < 15 && this.stepCool <= 0) {
            this.stepCool = 0.12;
            const k2 = 1 - d / 15;
            this.events.sound("snufferStep", k2);
            if (d < 7) this.events.shake(k2 * 0.22);
          }
        }
      }
      // two-bone IK, knees splayed high like a harvestman
      const H = leg.hip.clone().applyMatrix4(this.group.matrixWorld);
      const F = leg.foot.clone();
      const to = F.clone().sub(H);
      const d = clamp(to.length(), Math.abs(A - B) + 0.05, A + B - 0.02);
      const dir = to.normalize();
      const cosA = clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1);
      const sinA = Math.sqrt(1 - cosA * cosA);
      const outward = H.clone().sub(p).setY(0).normalize();
      const pole = this.zone === "tower" ? H.clone().sub(TOWER).setY(0).normalize().add(outward.multiplyScalar(0.8)) : outward.multiplyScalar(1.1).add(new THREE.Vector3(0, 1.3, 0));
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const K = H.clone().addScaledVector(dir, A * cosA).addScaledVector(pole, A * sinA);
      const end = H.clone().addScaledVector(dir, d);
      bone(leg.upper, H, K);
      bone(leg.lower, K, end);
      leg.knee.position.copy(K);
      leg.claw.position.copy(end);
      leg.claw.position.y += 0.18;
    });

    // ---------------- arms: spring chains ----------------
    this.arms.forEach((arm, a) => {
      const s = a === 0 ? -1 : 1;
      const root = new THREE.Vector3(s * 0.55, 0.45, 0.2).applyMatrix4(this.group.matrixWorld);
      arm.pts[0].copy(root);
      const reach = hunting || this.state === "snuffing";
      for (let i = 1; i < 4; i++) {
        const rest = root
          .clone()
          .addScaledVector(forward, 0.28 * i + (reach ? i * 0.45 : 0))
          .add(new THREE.Vector3(Math.cos(this.yaw) * s * 0.35, -0.85 * i + (reach ? i * 0.35 : 0) + noise3(st * 0.7 + a * 5, i, 0) * 0.3, -Math.sin(this.yaw) * s * 0.35));
        if (reach) rest.lerp(player.center, i * 0.12);
        arm.vel[i].addScaledVector(rest.sub(arm.pts[i]), (26 - i * 5) * dt);
        arm.vel[i].multiplyScalar(Math.exp(-4.2 * dt));
        arm.pts[i].addScaledVector(arm.vel[i], dt);
        const link = arm.pts[i].clone().sub(arm.pts[i - 1]);
        if (link.length() > 1.05) arm.pts[i].copy(arm.pts[i - 1]).addScaledVector(link.normalize(), 1.05);
        bone(arm.meshes[i - 1], arm.pts[i - 1], arm.pts[i], 0.6);
      }
      arm.meshes[3].position.copy(arm.pts[3]);
      arm.meshes[3].quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), arm.pts[3].clone().sub(arm.pts[2]).normalize());
    });

    // bells: damped pendulums driven by body acceleration
    const acc = this.vel.clone().sub(this.lastVel).divideScalar(Math.max(dt, 1e-3));
    this.lastVel.copy(this.vel);
    this.bells.forEach((b, i) => {
      const jolt = noise3(st * 3, i, 1) * (this.vel.length() > 0.4 ? 5 : 1);
      b.vel.x += (-b.angle.x * 18 - clamp(acc.z, -6, 6) * 0.6 + jolt) * dt;
      b.vel.y += (-b.angle.y * 18 + clamp(acc.x, -6, 6) * 0.6 - jolt * 0.6) * dt;
      b.vel.multiplyScalar(Math.exp(-1.4 * dt));
      b.angle.addScaledVector(b.vel, dt);
      b.pivot.rotation.set(clamp(b.angle.x, -0.8, 0.8), 0, clamp(b.angle.y, -0.8, 0.8));
    });

    const wind = new THREE.Vector3(-this.vel.x * 2 + 0.8, 0, -this.vel.z * 2 + 0.3);
    for (const r of this.robes) r.update(dt, wind, time, [{ c: p.clone(), r: 0.55 }]);

    // ---------------- eye light ----------------
    const hot = smoothstep(0.35, 1, this.alert);
    this.lightColor.setRGB(0.55 + 0.45 * hot, 1.0 - 0.82 * hot, 0.84 - 0.74 * hot);
    this.light.color.copy(this.lightColor);
    this.light.intensity = (hunting ? 75 : 55) * (1 + noise3(st * 6, 0, 0) * 0.18);
    this.light.position.copy(this.eye);
    this.light.target.position.copy(this.eye).addScaledVector(this.eyeDir, 4);
    this.eyeGlow.uniforms.uColor.value.copy(this.lightColor);

    // dying: sag and come apart
    if (this.state === "dying") {
      p.y -= dt * (3.2 - this.timer);
      this.headVel.y -= 6 * dt;
      this.light.intensity *= Math.max(0, this.timer / 2.4);
      if (Math.random() < 0.5) this.bursts.emit(p, { count: 14, color: new THREE.Color(1.8, 0.9, 0.3), speed: 3, life: 1.6, size: 0.06, gravity: 1, spread: 1.6 });
      if (this.timer <= 0) {
        this.state = "gone";
        this.world.visible = false;
        this.light.intensity = 0;
      }
    }
    if (this.state === "snuffing" && this.timer <= 0) {
      this.state = "patrol";
      this.alert = 0;
    }
  }

  /** The morning bell cracks the porcelain and brings the whole thing down. */
  destroy() {
    if (this.state === "gone" || this.state === "dying") return;
    if (this.state === "dormant") {
      this.state = "gone";
      return;
    }
    this.state = "dying";
    this.timer = 2.4;
    this.mask.visible = false;
    const origin = this.mask.getWorldPosition(new THREE.Vector3());
    const size = new THREE.Vector3(0.8, 1.0, 0.1);
    for (const s of voronoiShards(size, gridSeeds(size, 4, 5, 1, 66), true)) {
      const m = new THREE.Mesh(s.geometry, this.mats.porcelain);
      m.position.copy(s.center).applyQuaternion(this.head.quaternion).add(origin);
      m.quaternion.copy(this.head.quaternion);
      this.rigid.spawnDebris(
        m,
        this.scene,
        s.half,
        new THREE.Vector3(s.center.x * 6, s.center.y * 4 + 2, 1 + Math.random() * 3),
        new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12),
        4,
      );
    }
    this.bursts.emit(origin, { count: 220, color: new THREE.Color(2.4, 2.2, 1.8), speed: 5, life: 2, size: 0.05, gravity: 4 });
    this.events.sound("shatter");
  }

  reset() {
    this.mask.visible = true;
    this.state = "dormant";
    this.zone = "none";
    this.alert = 0;
    this.world.visible = false;
    this.light.intensity = 0;
  }
}

function bone(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, thickness = 1) {
  const d = b.clone().sub(a);
  const len = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(len || 1));
  mesh.scale.set(thickness, len, thickness);
}
