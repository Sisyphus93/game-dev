// Mother Needle: a porcelain-masked needle spider that crawls the tower. Animated entirely on twos.
import * as THREE from "three";
import { angleDiff, clamp, DEG, mulberry32 } from "../math";
import { boxUV, taperTube, tint } from "../level/geo";
import { enhance, glowMaterial, kelvinColor } from "../render/materials";
import type { TextureLib } from "../render/textures";
import type { CollisionWorld } from "../sim/collision";
import { Chain } from "../player/secondary";

export type SeamState = "dormant" | "stalk" | "hunt" | "unravel" | "gone";

export type SeamEvent =
  | { type: "alert" }
  | { type: "telegraph" }
  | { type: "strike"; pos: THREE.Vector3; hit: boolean; dir: THREE.Vector3 }
  | { type: "step"; pos: THREE.Vector3 }
  | { type: "shatter"; pos: THREE.Vector3; quat: THREE.Quaternion; limbs: THREE.Vector3[] };

export interface SeamContext {
  player: THREE.Vector3;
  playerVel: THREE.Vector3;
  stage: number;
  sheltered: boolean;
  alive: boolean;
  collision: CollisionWorld;
  adaFace: THREE.Vector3;
}

const BODY_R = 5.05;
const WALL_R = 4.12;
const UP = new THREE.Vector3(0, 1, 0);

const LEG_HOMES: [number, number][] = [
  [-1.9, 1.7],
  [-2.45, 0.1],
  [-1.8, -1.6],
  [1.9, 1.7],
  [2.45, 0.1],
  [1.8, -1.6],
];
const HIPS: [number, number, number][] = [
  [-0.32, 0.0, 0.4],
  [-0.44, 0.0, 0.02],
  [-0.34, 0.0, -0.38],
  [0.32, 0.0, 0.4],
  [0.44, 0.0, 0.02],
  [0.34, 0.0, -0.38],
];
const GROUP = [0, 1, 0, 1, 0, 1];

interface Leg {
  foot: THREE.Vector3;
  from: THREE.Vector3;
  step: number;
  femur: THREE.Mesh;
  tibia: THREE.Mesh;
  knee: THREE.Mesh;
}

interface Arm {
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  elbow: THREE.Mesh;
  hand: THREE.Mesh;
}

function segment(r0: number, r1: number, mat: THREE.Material, color: THREE.ColorRepresentation) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, 9, 4);
  g.translate(0, 0.5, 0);
  tint(g, color, 0.15, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function between(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  const len = d.length();
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, d.divideScalar(len || 1));
  m.scale.set(1, len, 1);
}

function ik(a: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number) {
  const u = target.clone().sub(a);
  const d = clamp(u.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  u.normalize();
  const v = pole.clone().sub(a);
  v.addScaledVector(u, -v.dot(u)).normalize();
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const knee = a.clone().addScaledVector(u, l1 * c).addScaledVector(v, l1 * Math.sqrt(1 - c * c));
  const end = a.clone().addScaledVector(u, d);
  return { knee, end };
}

export class Seamstress {
  readonly group = new THREE.Group();
  state: SeamState = "dormant";
  suspicion = 0;
  readonly eyePos = new THREE.Vector3();
  readonly gazeDir = new THREE.Vector3(0, -1, 0);
  readonly gazeColor = new THREE.Color();
  readonly bodyPos = new THREE.Vector3();
  readonly spot: THREE.SpotLight;
  private theta = 200 * DEG;
  private y = 23;
  private body = new THREE.Group();
  private head = new THREE.Group();
  private eye: THREE.Mesh;
  private eyeHalo: THREE.Mesh;
  private legs: Leg[] = [];
  private arms: Arm[] = [];
  private needle: THREE.Mesh;
  private needleTip = new THREE.Vector3();
  private telegraphLine: THREE.Mesh;
  private ring: THREE.Mesh;
  private strikeNeedle: THREE.Group;
  private thread: THREE.Mesh;
  private threadTimer = 0;
  private tatters: { chain: Chain; local: THREE.Vector3 }[] = [];
  private tatterMesh: THREE.InstancedMesh;
  private strikeT = -1;
  private cooldown = 2.2;
  private readonly target = new THREE.Vector3();
  private gazeTarget = new THREE.Vector3();
  private time = 0;
  private stateTime = 0;
  private alertCooldown = 0;
  private rnd = mulberry32(666);
  visibleEye = false;

  constructor(tex: TextureLib) {
    const std = (p: THREE.MeshStandardMaterialParameters, o: Parameters<typeof enhance>[1] = {}) =>
      enhance(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, ...p }), { rim: 0.45, ...o });
    const porcelain = std({ map: tex.porcelain.map, normalMap: tex.porcelain.normalMap, roughnessMap: tex.porcelain.roughnessMap, roughness: 1 }, { sss: 0.5, sssColor: 0xffb0a0, boil: 0.004 });
    const cloth = std({ map: tex.felt.map, normalMap: tex.felt.normalMap, color: 0x2a1a2a }, { boil: 0.006 });
    const cushion = std({ map: tex.felt.map, normalMap: tex.felt.normalMap, color: 0x5e1420 }, { sss: 0.3, boil: 0.006 });
    const threadM = std({ map: tex.thread.map, normalMap: tex.thread.normalMap, color: 0x2c1c30 }, { boil: 0.004 });
    const needleM = std({ map: tex.metal.map, roughness: 0.25, metalness: 0.95, color: 0xc8ccd8 });
    const black = std({ color: 0x040306, roughness: 0.2 });
    const red = glowMaterial(0xd8101e, 2.0);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = this.body) => {
      if (!g.attributes.color) tint(g, 0xffffff, 0.08, 0);
      const me = new THREE.Mesh(g, m);
      me.position.set(x, y, z);
      me.castShadow = true;
      me.receiveShadow = true;
      parent.add(me);
      return me;
    };

    // thorax: a wound ball of black thread
    mesh(new THREE.SphereGeometry(0.52, 28, 20), threadM, 0, 0.05, 0.05);
    for (let i = 0; i < 7; i++) {
      const t = mesh(new THREE.TorusGeometry(0.52, 0.028, 6, 36), threadM, 0, 0.05, 0.05);
      t.rotation.set(this.rnd() * 3, this.rnd() * 3, this.rnd() * 3);
    }
    // abdomen: an overstuffed pincushion
    const ab = new THREE.SphereGeometry(0.82, 36, 26);
    const ap = ab.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < ap.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(ap, i);
      const a = Math.atan2(v.x, v.y);
      const k = 1 - Math.pow(Math.abs(Math.sin(a * 3)), 8) * 0.0 - Math.pow(Math.abs(Math.cos(a * 4)), 24) * 0.09;
      ap.setXYZ(i, v.x * k, v.y * 0.8 * k, v.z * 1.12);
    }
    ab.computeVertexNormals();
    mesh(boxUV(ab, 1.2), cushion, 0, 0.12, -1.1);
    for (let i = 0; i < 8; i++) {
      const seam = mesh(new THREE.TorusGeometry(0.76, 0.018, 5, 48), threadM, 0, 0.12, -1.1);
      seam.rotation.set(0, 0, (i / 8) * Math.PI);
      seam.rotation.y = Math.PI / 2;
      seam.rotation.order = "ZYX";
      seam.scale.set(1.14, 0.86, 1);
    }
    // pins stuck in the cushion
    for (let i = 0; i < 46; i++) {
      const u = this.rnd();
      const v = this.rnd() * 0.75 + 0.02;
      const a = u * Math.PI * 2;
      const e = v * Math.PI * 0.7;
      const n = new THREE.Vector3(Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)).normalize();
      const at = new THREE.Vector3(n.x * 0.8, n.y * 0.66 + 0.12, n.z * 0.9 - 1.1);
      const len = 0.22 + this.rnd() * 0.3;
      const pin = mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 4), needleM, at.x + n.x * len * 0.45, at.y + n.y * len * 0.45, at.z + n.z * len * 0.45);
      pin.quaternion.setFromUnitVectors(UP, n);
      const col = [0xe8e0d0, 0xc01828, 0x2050a0, 0xd8a030][i % 4];
      const headBall = new THREE.SphereGeometry(0.034, 8, 6);
      tint(headBall, col, 0, 0);
      mesh(headBall, porcelain, at.x + n.x * len, at.y + n.y * len, at.z + n.z * len);
    }
    // neck of little spools
    for (let i = 0; i < 4; i++) {
      const s = mesh(new THREE.CylinderGeometry(0.16 - i * 0.012, 0.16 - i * 0.012, 0.12, 14), threadM, 0, 0.1 + i * 0.03, 0.55 + i * 0.13);
      s.rotation.x = Math.PI / 2;
      const f = mesh(new THREE.TorusGeometry(0.15 - i * 0.012, 0.028, 6, 18), porcelain, 0, 0.1 + i * 0.03, 0.615 + i * 0.13);
      f.rotation.z = i;
    }

    // the porcelain mask
    this.head.position.set(0, 0.48, 1.2);
    this.head.scale.setScalar(1.18);
    this.body.add(this.head);
    const mask = new THREE.SphereGeometry(0.5, 40, 30);
    const mp = mask.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(mp, i);
      const chin = v.y < 0 ? 1 - Math.pow(-v.y / 0.5, 2) * 0.32 : 1;
      let z = v.z > 0 ? v.z * 0.72 : v.z * 0.6;
      // eye sockets
      for (const sx of [-0.19, 0.19]) {
        const d = Math.hypot(v.x - sx, v.y - 0.07);
        if (d < 0.15 && v.z > 0) z -= (1 - d / 0.15) * 0.1;
      }
      mp.setXYZ(i, v.x * 0.86 * chin, v.y * 1.14, z);
    }
    mask.computeVertexNormals();
    mesh(boxUV(mask, 1.1), porcelain, 0, 0, 0, this.head);
    mesh(new THREE.SphereGeometry(0.1, 20, 16), black, -0.165, 0.075, 0.255, this.head).scale.set(1, 1.15, 0.6);
    mesh(new THREE.SphereGeometry(0.11, 20, 16), black, 0.165, 0.075, 0.25, this.head).scale.set(1, 1.1, 0.55);
    this.eye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), glowMaterial(0xffffff, 6));
    this.eye.position.set(0.165, 0.075, 0.315);
    this.head.add(this.eye);
    this.eyeHalo = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.085, 24), glowMaterial(0xffffff, 1.2, { transparent: true, opacity: 0.6, depthWrite: false }));
    this.eyeHalo.position.set(0.165, 0.075, 0.33);
    this.head.add(this.eyeHalo);
    // stitched mouth
    for (let i = 0; i < 9; i++) {
      const u = (i - 4) / 4;
      for (const r of [0.6, -0.6]) {
        const s = mesh(new THREE.BoxGeometry(0.012, 0.085, 0.012), red, u * 0.19, -0.22 + u * u * 0.075, 0.35 - u * u * 0.09, this.head);
        s.rotation.z = r;
      }
    }
    for (const [x, y, z, rz, l] of [
      [-0.05, 0.33, 0.29, 0.5, 0.2],
      [-0.11, 0.22, 0.32, -0.4, 0.13],
      [-0.165, -0.08, 0.31, 0.1, 0.14],
    ]) {
      mesh(new THREE.BoxGeometry(0.007, l, 0.007), black, x, y, z, this.head).rotation.z = rz;
    }
    // long black hair threads
    for (let i = 0; i < 40; i++) {
      const a = Math.PI * 0.1 + this.rnd() * Math.PI * 1.8 + Math.PI / 2;
      const start = new THREE.Vector3(Math.sin(a) * 0.36, 0.36 + this.rnd() * 0.18, Math.cos(a) * 0.22 - 0.05);
      const mid = start.clone().multiply(new THREE.Vector3(1.45, 0.8, 1.2)).add(new THREE.Vector3(0, -0.1, -0.15));
      const end = mid.clone().add(new THREE.Vector3((this.rnd() - 0.5) * 0.3, -0.55 - this.rnd() * 0.8, -0.2));
      mesh(taperTube([start, mid, end], 0.012, 0.003, 4, 10), black, 0, 0, 0, this.head);
    }

    // legs
    for (let i = 0; i < 6; i++) {
      const femur = segment(0.14, 0.085, threadM, 0xffffff);
      const tibia = segment(0.1, 0.006, needleM, 0xffffff);
      const knee = new THREE.Mesh(tint(new THREE.SphereGeometry(0.1, 16, 12), 0x8a7f86, 0.2, 0), porcelain);
      knee.castShadow = true;
      this.group.add(femur, tibia, knee);
      this.legs.push({ foot: new THREE.Vector3(), from: new THREE.Vector3(), step: -1, femur, tibia, knee });
    }
    // two spindly arms holding a great needle
    for (let i = 0; i < 2; i++) {
      const upper = segment(0.07, 0.045, threadM, 0xffffff);
      const lower = segment(0.045, 0.03, porcelain, 0xffffff);
      const elbow = new THREE.Mesh(tint(new THREE.SphereGeometry(0.065, 12, 8), 0x8a7f86, 0, 0), porcelain);
      const hand = new THREE.Mesh(tint(new THREE.SphereGeometry(0.07, 12, 8), 0xffffff, 0, 0), porcelain);
      this.group.add(upper, lower, elbow, hand);
      this.arms.push({ upper, lower, elbow, hand });
    }
    this.needle = segment(0.04, 0.002, needleM, 0xffffff);
    this.group.add(this.needle);
    const eyeHole = new THREE.Mesh(tint(new THREE.TorusGeometry(0.075, 0.022, 8, 20), 0xffffff, 0, 0), needleM);
    eyeHole.position.set(0, 0, 0);
    this.needle.add(eyeHole);

    // hanging tatters
    for (const [x, y, z] of [
      [-0.55, -0.1, -0.9],
      [0.55, -0.1, -0.9],
      [0, -0.2, -1.7],
      [-0.35, -0.2, -0.3],
      [0.35, -0.2, -0.3],
      [-0.3, 0.1, -1.95],
      [0.3, 0.1, -1.95],
    ]) {
      this.tatters.push({ chain: new Chain(7, 0.2, false), local: new THREE.Vector3(x, y, z) });
    }
    const strip = tint(new THREE.BoxGeometry(0.14, 1, 0.012), 0xffffff, 0, 0);
    this.tatterMesh = new THREE.InstancedMesh(strip, cloth, this.tatters.length * 6);
    this.tatterMesh.frustumCulled = false;
    this.tatterMesh.castShadow = true;
    this.group.add(this.tatterMesh);
    this.group.add(this.body);

    this.spot = new THREE.SpotLight(0xbfd0ff, 0, 28, 0.3, 0.55, 1.35);
    this.group.add(this.spot, this.spot.target);

    this.telegraphLine = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5).translate(0, 0.5, 0), red);
    this.telegraphLine.visible = false;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.022, 6, 48), red);
    this.ring.visible = false;
    this.strikeNeedle = new THREE.Group();
    const sn = segment(0.06, 0.002, needleM, 0xffffff);
    sn.scale.set(1, 2.4, 1);
    sn.position.y = -2.4;
    this.strikeNeedle.add(sn);
    this.strikeNeedle.visible = false;
    this.group.add(this.telegraphLine, this.ring, this.strikeNeedle);

    this.thread = new THREE.Mesh(new THREE.BufferGeometry(), glowMaterial(0x9a0a18, 1.5));
    this.thread.frustumCulled = false;
    this.group.add(this.thread);
    this.reset();
  }

  private surface(theta: number, y: number, r = WALL_R) {
    return new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r);
  }

  reset() {
    this.state = "dormant";
    this.theta = 188 * DEG;
    this.y = 22.5;
    this.suspicion = 0;
    this.strikeT = -1;
    this.cooldown = 2.4;
    this.group.visible = true;
    this.body.visible = true;
    this.telegraphLine.visible = this.ring.visible = this.strikeNeedle.visible = false;
    this.thread.visible = true;
    for (const [i, l] of this.legs.entries()) {
      l.foot.copy(this.surface(this.theta + LEG_HOMES[i][0] / WALL_R, this.y - LEG_HOMES[i][1]));
      l.step = -1;
    }
    this.pose(0);
    for (const t of this.tatters) t.chain.reset(this.body.localToWorld(t.local.clone()));
  }

  /** Called on checkpoint respawn: back off and calm down. */
  calm(playerTheta: number, playerY: number) {
    if (this.state === "dormant" || this.state === "gone") return;
    this.state = "stalk";
    this.suspicion = 0;
    this.strikeT = -1;
    this.cooldown = 3;
    this.theta = playerTheta + Math.PI * 0.75;
    this.y = clamp(playerY + 6, 4, 26);
    this.telegraphLine.visible = this.ring.visible = this.strikeNeedle.visible = false;
    for (const [i, l] of this.legs.entries()) l.foot.copy(this.surface(this.theta + LEG_HOMES[i][0] / WALL_R, this.y - LEG_HOMES[i][1]));
  }

  wake() {
    if (this.state !== "dormant") return;
    this.state = "stalk";
    this.stateTime = 0;
  }

  unravel() {
    if (this.state === "gone" || this.state === "unravel") return;
    this.state = "unravel";
    this.stateTime = 0;
    this.strikeT = -1;
    this.telegraphLine.visible = this.ring.visible = this.strikeNeedle.visible = false;
  }

  /** Stop-motion update; dt is the stop-motion step. */
  step(dt: number, ctx: SeamContext, events: SeamEvent[]) {
    this.time += dt;
    this.stateTime += dt;
    this.alertCooldown -= dt;
    if (this.state === "gone") return;
    const playerTheta = Math.atan2(ctx.player.x, ctx.player.z);
    let targetTheta = this.theta;
    let targetY = this.y;
    let speedT = 0;
    let speedY = 0;
    if (this.state === "stalk") {
      targetTheta = playerTheta + 0.62 + Math.sin(this.time * 0.23) * 0.35;
      targetY = clamp(ctx.player.y + 3.7 + Math.sin(this.time * 0.41) * 0.6, 3.6, 26.4);
      speedT = 0.55 + ctx.stage * 0.05;
      speedY = 2.0;
    } else if (this.state === "hunt") {
      targetTheta = playerTheta + 0.2;
      targetY = clamp(ctx.player.y + 2.6, 3.0, 26.4);
      speedT = 0.85 + ctx.stage * 0.08;
      speedY = 2.8;
    } else if (this.state === "unravel") {
      targetY = this.y + dt * 0.6;
      speedY = 1;
    }
    const dth = angleDiff(this.theta, targetTheta);
    this.theta += clamp(dth, -speedT * dt, speedT * dt);
    this.y += clamp(targetY - this.y, -speedY * dt, speedY * dt);

    // eye position & gaze
    this.pose(dt, events);
    this.eye.getWorldPosition(this.eyePos);
    const toPlayer = ctx.player.clone().sub(this.eyePos);
    const dist = toPlayer.length();
    if (this.state === "stalk") {
      const sweep = Math.sin(this.time * 0.85) * 0.5;
      const dir = toPlayer.clone().applyAxisAngle(UP, sweep);
      dir.y += Math.sin(this.time * 0.53) * 1.2;
      this.gazeTarget.copy(this.eyePos).add(dir);
    } else if (this.state === "hunt") {
      this.gazeTarget.lerp(ctx.player, 0.55);
    } else if (this.state === "dormant") {
      this.gazeTarget.set(this.eyePos.x, this.eyePos.y - 10, this.eyePos.z + 2);
    } else {
      this.gazeTarget.set(this.eyePos.x + Math.sin(this.time * 9) * 6, this.eyePos.y + 6, this.eyePos.z + Math.cos(this.time * 7) * 6);
    }
    this.gazeDir.subVectors(this.gazeTarget, this.eyePos).normalize();

    // perception
    const facing = this.gazeDir.angleTo(toPlayer.clone().normalize());
    let los = false;
    if (dist < 19 && ctx.alive) {
      const n = toPlayer.clone().normalize();
      los = ctx.collision.raycast(this.eyePos.x, this.eyePos.y, this.eyePos.z, n.x, n.y, n.z, dist - 0.55) === Infinity;
    }
    const sees = los && facing < (this.state === "hunt" ? 0.75 : 0.31) && ctx.alive;
    this.visibleEye = sees;
    if (this.state === "stalk") {
      if (sees && !ctx.sheltered && this.stateTime > 3) this.suspicion += dt * (0.42 + ctx.stage * 0.1 + Math.min(1, ctx.playerVel.length() / 5) * 0.3);
      else this.suspicion -= dt * (ctx.sheltered ? 1 : 0.22);
      this.suspicion = clamp(this.suspicion, 0, 1);
      if (this.suspicion >= 1) {
        this.state = "hunt";
        this.cooldown = 1.0;
        if (this.alertCooldown <= 0) {
          events.push({ type: "alert" });
          this.alertCooldown = 6;
        }
      }
    } else if (this.state === "hunt") {
      if (ctx.sheltered || !ctx.alive) this.suspicion -= dt * 0.9;
      else if (!los || dist > 17) this.suspicion -= dt * 0.24;
      else this.suspicion = 1;
      if (this.suspicion < 0.3 && this.strikeT < 0) {
        this.state = "stalk";
        this.stateTime = 1;
      }
    } else this.suspicion = 0;

    // needle strikes
    if (this.state === "hunt") {
      if (this.strikeT < 0) {
        this.cooldown -= dt;
        if (this.cooldown <= 0 && los && !ctx.sheltered) {
          this.strikeT = 0;
          events.push({ type: "telegraph" });
        }
      }
    }
    if (this.strikeT >= 0) {
      this.strikeT += dt;
      const TELE = 1.08;
      if (this.strikeT < 0.7) this.target.copy(ctx.player).addScaledVector(ctx.playerVel, 0.22);
      this.telegraphLine.visible = this.strikeT < TELE;
      this.ring.visible = true;
      this.ring.position.copy(this.target);
      this.ring.rotation.set(Math.PI / 2 + Math.sin(this.time * 3) * 0.2, 0, this.time * 4);
      this.ring.scale.setScalar(this.strikeT < TELE ? 1.5 - this.strikeT * 0.55 : 0.9);
      between(this.telegraphLine, this.needleTip, this.target);
      this.telegraphLine.scale.x = this.telegraphLine.scale.z = this.strikeT > 0.75 ? 2.2 : 1;
      if (this.strikeT >= TELE) {
        const dir = this.target.clone().sub(this.needleTip).normalize();
        this.strikeNeedle.visible = true;
        const u = clamp((this.strikeT - TELE) / 0.17, 0, 1);
        this.strikeNeedle.position.lerpVectors(this.needleTip, this.target, u).addScaledVector(dir, u * 0.5);
        this.strikeNeedle.quaternion.setFromUnitVectors(UP, dir);
        if (u >= 1 && this.ring.visible) {
          const hit = ctx.player.distanceTo(this.target) < 0.72 && !ctx.sheltered && ctx.alive;
          events.push({ type: "strike", pos: this.target.clone(), hit, dir });
          this.strikeT = 2;
        }
      }
      if (this.strikeT >= 2) {
        this.ring.visible = false;
        if (this.strikeT > 2.4) {
          this.strikeT = -1;
          this.strikeNeedle.visible = false;
          this.cooldown = Math.max(0.9, 2.3 - ctx.stage * 0.25);
        }
      }
    }

    if (this.state === "unravel" && this.stateTime > 3.2) {
      const q = this.head.getWorldQuaternion(new THREE.Quaternion());
      events.push({ type: "shatter", pos: this.head.getWorldPosition(new THREE.Vector3()), quat: q, limbs: this.legs.map((l) => l.knee.position.clone()) });
      this.state = "gone";
      this.group.visible = false;
    }

    // eye colour & spotlight
    const hunting = this.state === "hunt";
    this.gazeColor.copy(kelvinColor(hunting ? 1100 : 11000));
    if (hunting) this.gazeColor.multiply(new THREE.Color(1, 0.35, 0.4));
    const eyeOn = this.state === "dormant" ? 0.04 : this.state === "unravel" ? Math.abs(Math.sin(this.time * 17)) : 1;
    (this.eye.material as THREE.MeshBasicMaterial).color.copy(this.gazeColor).multiplyScalar(7 * eyeOn + 0.05);
    (this.eyeHalo.material as THREE.MeshBasicMaterial).color.copy(this.gazeColor).multiplyScalar(1.6 * eyeOn);
    this.spot.color.copy(this.gazeColor);
    this.spot.intensity = this.state === "dormant" ? 0 : hunting ? 120 : 70 * eyeOn;
    this.spot.position.copy(this.eyePos).addScaledVector(this.gazeDir, 0.1);
    this.spot.target.position.copy(this.gazeTarget);

    // the red thread that sews Ada's dreams shut
    this.threadTimer -= dt;
    if (this.threadTimer <= 0) {
      this.threadTimer = 0.33;
      const a = this.body.localToWorld(new THREE.Vector3(0, 0.3, -1.9));
      const mid = a.clone().lerp(ctx.adaFace, 0.42);
      mid.y = Math.max(a.y, ctx.adaFace.y) + 5 + Math.sin(this.time * 0.9) * 0.4;
      const out = a.clone().setY(a.y + 2).multiply(new THREE.Vector3(1.5, 1, 1.5));
      const curve = new THREE.CatmullRomCurve3([a, out, mid, ctx.adaFace]);
      this.thread.geometry.dispose();
      this.thread.geometry = new THREE.TubeGeometry(curve, 80, 0.022, 4, false);
    }
    this.thread.visible = this.state !== "unravel";
  }

  private pose(dt: number, events?: SeamEvent[]) {
    const O = new THREE.Vector3(Math.sin(this.theta), 0, Math.cos(this.theta));
    const T = new THREE.Vector3(Math.cos(this.theta), 0, -Math.sin(this.theta));
    const hunting = this.state === "hunt";
    const lean = hunting ? 0.25 : Math.sin(this.time * 0.6) * 0.12;
    const F = new THREE.Vector3(0, -1, 0).multiplyScalar(Math.cos(lean)).addScaledVector(T, -Math.sin(lean));
    const X = new THREE.Vector3().crossVectors(O, F).normalize();
    const breathe = Math.sin(this.time * 2.2) * 0.06;
    let r = BODY_R + breathe;
    const jitter = this.state === "unravel" ? 0.22 : hunting && this.strikeT > 0.6 && this.strikeT < 1.1 ? 0.06 : 0;
    if (this.state === "dormant") r = BODY_R - 0.25;
    this.bodyPos.set(O.x * r, this.y, O.z * r);
    if (jitter) this.bodyPos.add(new THREE.Vector3(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).multiplyScalar(jitter));
    this.body.position.copy(this.bodyPos);
    this.body.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, O, F));
    this.body.updateMatrixWorld(true);

    // head tracks the gaze, tilting like a curious doll
    if (this.gazeTarget.lengthSq() > 0 && this.state !== "dormant") {
      this.head.lookAt(this.gazeTarget);
      this.head.rotateZ(Math.sin(this.time * 1.3) * 0.35);
    } else {
      // asleep: the mask lolls outward, toward whoever is watching
      const out = this.head.getWorldPosition(new THREE.Vector3()).addScaledVector(O, 5);
      out.y -= 2;
      this.head.lookAt(out);
      this.head.rotateZ(0.45);
    }
    this.head.updateMatrixWorld(true);

    // legs: tripod gait on the tower surface
    const anyStepping = [false, false];
    for (const [i, l] of this.legs.entries()) if (l.step >= 0) anyStepping[GROUP[i]] = true;
    for (const [i, l] of this.legs.entries()) {
      const [a, b] = LEG_HOMES[i];
      const tuck = this.state === "dormant" ? 0.55 : this.state === "unravel" ? clamp(1 - this.stateTime / 3, 0.2, 1) : 1;
      const home = this.surface(this.theta + (a * tuck) / WALL_R, this.y - b * tuck);
      if (l.step < 0 && l.foot.distanceTo(home) > 0.85 && !anyStepping[1 - GROUP[i]]) {
        l.step = 0;
        l.from.copy(l.foot);
        anyStepping[GROUP[i]] = true;
      }
      let lift = 0;
      if (l.step >= 0) {
        l.step += dt * 3.6;
        const u = Math.min(1, l.step);
        l.foot.lerpVectors(l.from, home, u);
        lift = Math.sin(u * Math.PI) * 0.7;
        if (u >= 1) {
          l.step = -1;
          events?.push({ type: "step", pos: l.foot.clone() });
        }
      }
      const foot = l.foot.clone();
      const fo = new THREE.Vector3(foot.x, 0, foot.z).normalize();
      foot.addScaledVector(fo, lift);
      if (this.state === "unravel") foot.add(new THREE.Vector3(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).multiplyScalar(0.6));
      const [hx, hy, hz] = HIPS[i];
      const hip = this.body.localToWorld(new THREE.Vector3(hx, hy, hz));
      const pole = hip.clone().lerp(foot, 0.5).addScaledVector(O, 3).add(new THREE.Vector3(0, 0.8, 0));
      const { knee, end } = ik(hip, foot, pole, 1.55, 1.85);
      between(l.femur, hip, knee);
      between(l.tibia, knee, end);
      l.knee.position.copy(knee);
    }

    // arms cradle the needle; drawn back during a strike wind-up
    const windup = this.strikeT >= 0 && this.strikeT < 1.08 ? clamp(this.strikeT / 0.9, 0, 1) : 0;
    const gaze = this.gazeDir.clone();
    const aimF = F.clone().lerp(gaze, hunting ? 0.8 : 0.25).normalize();
    const hands: THREE.Vector3[] = [];
    for (const [i, arm] of this.arms.entries()) {
      const s = i === 0 ? -1 : 1;
      const sh = this.body.localToWorld(new THREE.Vector3(s * 0.4, 0.2, 0.35));
      const handT = this.body.localToWorld(new THREE.Vector3(s * (0.22 - windup * 0.05), 0.55 + windup * 0.3, 1.25 - windup * 0.9 + (i ? 0.45 : -0.1)));
      const pole = sh.clone().addScaledVector(X, s * 2).addScaledVector(O, 1);
      const { knee, end } = ik(sh, handT, pole, 0.75, 0.8);
      between(arm.upper, sh, knee);
      between(arm.lower, knee, end);
      arm.elbow.position.copy(knee);
      arm.hand.position.copy(end);
      hands.push(end);
    }
    const nd = aimF;
    const back = hands[0].clone().lerp(hands[1], 0.5).addScaledVector(nd, -0.55);
    this.needleTip.copy(back).addScaledVector(nd, 2.3);
    between(this.needle, back, this.needleTip);
    const eyeRing = this.needle.children[0];
    eyeRing.scale.set(1, 1 / 2.3, 1);
    eyeRing.position.set(0, 0.03, 0);

    // tatters
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    let n = 0;
    for (const t of this.tatters) {
      const anchor = this.body.localToWorld(t.local.clone());
      if (dt > 0) for (let k = 0; k < 2; k++) t.chain.step(dt / 2, anchor);
      for (let j = 0; j < 6; j++) {
        const a = t.chain.points[j];
        const b = t.chain.points[j + 1];
        const d = b.clone().sub(a);
        const len = d.length();
        q.setFromUnitVectors(UP, d.divideScalar(len || 1));
        m.compose(a.clone().lerp(b, 0.5), q, scale.set(1 - j * 0.13, len * 1.1, 1));
        this.tatterMesh.setMatrixAt(n++, m);
      }
    }
    this.tatterMesh.instanceMatrix.needsUpdate = true;
  }
}
