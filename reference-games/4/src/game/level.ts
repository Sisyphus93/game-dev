import * as CANNON from "cannon-es";
import * as THREE from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { gridSeeds, radialSeeds, voronoiShards, type Shard } from "./fracture";
import { candle, colored, finalize, lathe, sculptBox } from "./geometry";
import { LAYER_FX, LAYER_STATIC, flameDepthMaterial, flameMaterial, glowMaterial, type Materials } from "./materials";
import { Rng, TAU, kelvin, noise3, quantize } from "./math";
import type { Bursts } from "./particles";
import type { Collider, CollisionWorld, Surface } from "./physics";
import type { RigidWorld } from "./rigid";
import type { TextureLib } from "./textures";
import { Chain, Cloth, chainLinkGeometry, type Sphere } from "./verlet";

export interface LightSource {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  radius: number;
  flicker: number;
  on: boolean;
  seed: number;
}

export interface PlayerProbe {
  pos: THREE.Vector3;
  center: THREE.Vector3;
  vel: THREE.Vector3;
  cupped: boolean;
  dashing: boolean;
}

export interface LevelEvents {
  damage(amount: number, knock: THREE.Vector3 | null, source: string): void;
  sound(name: string, k?: number): void;
  shake(amount: number): void;
  whisper(text: string, duration?: number): void;
  ember(): void;
  lantern(l: Lantern): void;
}

export interface FlameFX {
  group: THREE.Group;
  flame: THREE.Mesh;
}

const flamePlane = new THREE.PlaneGeometry(1, 1, 1, 8);

export function makeFlame(width: number, height: number, intensity: number, glow: THREE.Color | null, glowI = 0.35, glowSize = 1.2, phase = Math.random() * 10): FlameFX {
  const group = new THREE.Group();
  const flame = new THREE.Mesh(flamePlane, flameMaterial(width, height, intensity, phase));
  flame.layers.set(LAYER_FX);
  flame.frustumCulled = false;
  flame.renderOrder = 2;
  const proxy = new THREE.Mesh(flamePlane, flameDepthMaterial(width, height));
  proxy.renderOrder = 100;
  proxy.frustumCulled = false;
  group.add(flame, proxy);
  if (glow) {
    const g = new THREE.Mesh(flamePlane, glowMaterial(glow, glowI, glowSize));
    g.position.y = height * 0.35;
    g.layers.set(LAYER_FX);
    g.frustumCulled = false;
    group.add(g);
  }
  return { group, flame };
}

interface SolidOpts {
  ry?: number;
  rx?: number;
  rz?: number;
  collide?: boolean | THREE.BufferGeometry;
  surface?: Surface;
  cast?: boolean;
  receive?: boolean;
}

export class Lantern {
  lit = false;
  readonly light: LightSource;
  readonly flamePos: THREE.Vector3;
  private fx: FlameFX;
  private glass: THREE.MeshStandardMaterial;
  readonly base: THREE.Vector3;
  readonly spawn: THREE.Vector3;
  readonly spawnYaw: number;
  readonly name: string;

  constructor(level: Level, base: THREE.Vector3, spawn: THREE.Vector3, spawnYaw: number, name: string) {
    this.base = base;
    this.spawn = spawn;
    this.spawnYaw = spawnYaw;
    this.name = name;
    const { mats } = level;
    const g = new THREE.Group();
    g.position.copy(base);
    const cyl = (r: number, h: number, y: number, x = 0, z = 0) => {
      const m = new THREE.Mesh(colored(new THREE.CylinderGeometry(r, r, h, 8), 1), mats.iron);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    cyl(0.05, 1.35, 0.67);
    cyl(0.16, 0.08, 0.04);
    cyl(0.22, 0.04, 1.36);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      cyl(0.014, 0.42, 1.58, Math.cos(a) * 0.17, Math.sin(a) * 0.17);
    }
    const roof = new THREE.Mesh(colored(new THREE.ConeGeometry(0.27, 0.22, 4), 1), mats.iron);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.9;
    roof.castShadow = true;
    g.add(roof);
    const finial = new THREE.Mesh(colored(new THREE.TorusGeometry(0.06, 0.014, 6, 16), 1), mats.iron);
    finial.position.y = 2.06;
    g.add(finial);
    this.glass = new THREE.MeshStandardMaterial({ color: 0x1b140c, roughness: 0.1, transparent: true, opacity: 0.35, emissive: 0xff9a40, emissiveIntensity: 0 });
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.36, 0.23), this.glass);
    pane.position.y = 1.58;
    g.add(pane);
    const wax = new THREE.Mesh(candle(0.05, 0.14, 3), mats.tallow);
    wax.position.y = 1.39;
    g.add(wax);
    this.fx = makeFlame(0.16, 0.26, 4.5, kelvin(2100), 0.55, 1.9);
    this.fx.group.position.set(0, 1.53, 0);
    this.fx.group.visible = false;
    g.add(this.fx.group);
    level.root.add(g);
    this.flamePos = base.clone().add(new THREE.Vector3(0, 1.65, 0));
    this.light = level.addLight(this.flamePos, 2100, 9, 11, 0.12);
    this.light.on = false;
    level.collision.addStatic(new THREE.CylinderGeometry(0.14, 0.16, 1.4, 6), new THREE.Matrix4().makeTranslation(base.x, base.y + 0.7, base.z), "metal");
  }

  ignite() {
    this.lit = true;
    this.light.on = true;
    this.fx.group.visible = true;
    this.glass.emissiveIntensity = 1.6;
  }

  douse() {
    this.lit = false;
    this.light.on = false;
    this.fx.group.visible = false;
    this.glass.emissiveIntensity = 0;
  }
}

export class Ember {
  taken = false;
  readonly group = new THREE.Group();
  readonly light: LightSource;
  readonly home: THREE.Vector3;
  private phase: number;

  constructor(level: Level, pos: THREE.Vector3, seed: number) {
    this.home = pos.clone();
    this.phase = seed * 1.7;
    const f = makeFlame(0.2, 0.32, 3.2, new THREE.Color(1.0, 0.72, 0.42), 0.5, 1.3, seed);
    f.group.position.y = -0.1;
    this.group.add(f.group);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.19, 0.006, 6, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.3, 0.5) }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.14;
    this.group.add(ring);
    this.group.position.copy(pos);
    level.root.add(this.group);
    this.light = level.addLight(this.group.position, 2500, 2.2, 4.5, 0.2);
  }

  update(t: number) {
    if (this.taken) return;
    const st = quantize(t, 12);
    this.group.position.set(this.home.x, this.home.y + Math.sin(st * 2 + this.phase) * 0.09, this.home.z);
    this.group.children[1].rotation.z = st * 1.3 + this.phase;
    this.light.pos.copy(this.group.position);
  }

  setTaken(v: boolean) {
    this.taken = v;
    this.group.visible = !v;
    this.light.on = !v;
  }
}

class Crumbler {
  private state: "idle" | "cracking" | "gone" = "idle";
  private timer = 0;
  private mesh: THREE.Mesh;
  private collider: Collider;
  private shards: Shard[];
  private home: THREE.Vector3;
  private level: Level;
  private mat: THREE.Material;

  constructor(level: Level, center: THREE.Vector3, size: THREE.Vector3, mat: THREE.Material, seed: number, ry: number, surface: Surface) {
    this.level = level;
    this.mat = mat;
    this.home = center.clone();
    this.mesh = new THREE.Mesh(sculptBox(size.x, size.y, size.z, { seed, noise: 0.05, bevel: 0.05, seg: 5 }), mat);
    this.mesh.position.copy(center);
    this.mesh.rotation.y = ry;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    level.root.add(this.mesh);
    this.collider = level.collision.addDynamic(new THREE.BoxGeometry(size.x, size.y, size.z), this.mesh, surface);
    this.collider.onStand = () => this.trigger();
    this.shards = voronoiShards(size, gridSeeds(size, 3, 1, 3, seed + 5));
  }

  private trigger() {
    if (this.state !== "idle") return;
    this.state = "cracking";
    this.timer = 0.6;
    this.level.events.sound("crumble", 0.4);
    this.level.bursts.emit(this.home, { count: 24, color: new THREE.Color(0.16, 0.13, 0.1), speed: 0.8, life: 0.9, size: 0.05, gravity: 5, spread: 1.2 });
  }

  update(dt: number, t: number) {
    if (this.state === "cracking") {
      this.timer -= dt;
      const st = quantize(t, 24);
      this.mesh.position.set(this.home.x + noise3(st * 31, 0, 0) * 0.04, this.home.y - (0.6 - this.timer) * 0.08, this.home.z + noise3(0, st * 29, 0) * 0.04);
      if (this.timer <= 0) this.fall();
    } else if (this.state === "gone") {
      this.timer -= dt;
      if (this.timer <= 0) this.reset();
    }
  }

  private fall() {
    this.state = "gone";
    this.timer = 4.5;
    this.collider.enabled = false;
    this.mesh.visible = false;
    this.level.events.sound("crumble");
    this.level.events.shake(0.22);
    for (const s of this.shards) {
      const m = new THREE.Mesh(s.geometry, this.mat);
      m.position.copy(s.center).applyQuaternion(this.mesh.quaternion).add(this.mesh.position);
      m.quaternion.copy(this.mesh.quaternion);
      m.castShadow = true;
      this.level.rigid.spawnDebris(
        m,
        this.level.root,
        s.half,
        new THREE.Vector3(s.center.x * 1.6, -0.5 - Math.random(), s.center.z * 1.6),
        new THREE.Vector3((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 5),
        2.6,
      );
    }
    this.level.bursts.emit(this.home, { count: 80, color: new THREE.Color(0.2, 0.16, 0.12), speed: 2, life: 1.4, size: 0.09, gravity: 3, spread: 1.4 });
  }

  reset() {
    this.state = "idle";
    this.collider.enabled = true;
    this.mesh.visible = true;
    this.mesh.position.copy(this.home);
  }
}

export class Chandelier {
  readonly group = new THREE.Group();
  private body: CANNON.Body;
  private light: LightSource;

  constructor(level: Level, anchor: THREE.Vector3, length: number, radius: number, kick: number) {
    const { mats } = level;
    const disc = finalize(new THREE.CylinderGeometry(radius * 0.93, radius * 0.84, 0.16, 28, 1), { smooth: false, ao: 0.1 });
    const plate = new THREE.Mesh(disc, mats.woodDyn);
    plate.castShadow = plate.receiveShadow = true;
    this.group.add(plate);
    const ring = new THREE.Mesh(finalize(new THREE.TorusGeometry(radius, 0.075, 10, 48).rotateX(Math.PI / 2), { ao: 0 }), mats.brassDyn);
    ring.castShadow = true;
    this.group.add(ring);
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a);
      const m = new THREE.Mesh(colored(new THREE.CylinderGeometry(r, r, d.length(), 5), 1), mats.iron);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      m.castShadow = true;
      this.group.add(m);
    };
    const hub = new THREE.Vector3(0, 2.2, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      rod(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius), hub, 0.022);
    }
    rod(hub, new THREE.Vector3(0, length, 0), 0.045);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const c = new THREE.Mesh(candle(0.045, 0.2 + (i % 3) * 0.05, i), mats.tallow);
      c.position.set(x, 0.05, z);
      this.group.add(c);
      if (i % 2 === 0) {
        const f = makeFlame(0.08, 0.15, 3.5, kelvin(1900), 0.25, 0.6, i);
        f.group.position.set(x, 0.27 + (i % 3) * 0.05, z);
        this.group.add(f.group);
      }
    }
    level.root.add(this.group);
    this.body = level.rigid.addPendulum(this.group, anchor, length, 55, new THREE.Vector3(radius, 0.1, radius));
    this.body.velocity.set(kick, 0, kick * 0.4);
    const collider = level.collision.addDynamic(new THREE.CylinderGeometry(radius + 0.05, radius + 0.05, 0.18, 24), this.group, "wood");
    collider.onStand = (point, impact) => {
      level.rigid.impulse(this.body, new THREE.Vector3(0, -(impact * 4 + 1.0), 0), point);
    };
    this.light = level.addLight(anchor.clone().setY(anchor.y - length + 0.6), 1950, 5, 7, 0.15);
  }

  update() {
    this.light.pos.set(0, 0.6, 0).applyQuaternion(this.group.quaternion).add(this.group.position);
    // keep the pendulum from being driven wild by repeated landings
    const v = this.body.velocity;
    const sp = v.length();
    if (sp > 2.4) v.scale(2.4 / sp, v);
  }

  get position() {
    return this.group.position;
  }
}

class Swinger {
  private pivot = new THREE.Group();
  private bob = new THREE.Vector3();
  private prev = new THREE.Vector3();
  private cooldown = 0;
  private level: Level;
  private length: number;
  private amp: number;
  private speed: number;
  private phase: number;
  private axis: THREE.Vector3;
  private radius: number;

  constructor(level: Level, anchor: THREE.Vector3, length: number, amp: number, speed: number, phase: number, axis: THREE.Vector3, radius: number) {
    this.level = level;
    this.length = length;
    this.amp = amp;
    this.speed = speed;
    this.phase = phase;
    this.axis = axis.clone().normalize();
    this.radius = radius;
    this.pivot.position.copy(anchor);
    const { mats } = level;
    const linkGeo = chainLinkGeometry(0.18);
    const links = new THREE.InstancedMesh(linkGeo, mats.iron, Math.floor((length - radius) / 0.15));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < links.count; i++) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i % 2 ? Math.PI / 2 : 0);
      m.compose(new THREE.Vector3(0, -i * 0.15 - 0.1, 0), q, new THREE.Vector3(1, 1, 1));
      links.setMatrixAt(i, m);
    }
    links.castShadow = true;
    this.pivot.add(links);
    const r = radius;
    const bell = new THREE.Mesh(
      lathe(
        [
          [0.001, r * 1.05],
          [r * 0.35, r * 1.0],
          [r * 0.62, r * 0.7],
          [r * 0.72, -r * 0.1],
          [r * 0.95, -r * 0.55],
          [r * 1.08, -r * 0.8],
          [r * 0.9, -r * 0.78],
          [r * 0.001, -r * 0.6],
        ],
        32,
        7,
        0.012,
      ),
      mats.brassDyn,
    );
    bell.position.y = -length;
    bell.castShadow = true;
    this.pivot.add(bell);
    const eye = new THREE.Mesh(new THREE.TorusGeometry(r * 0.74, 0.012, 6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.7, 0.12) }));
    eye.rotation.x = Math.PI / 2;
    eye.position.y = -length;
    this.pivot.add(eye);
    level.root.add(this.pivot);
  }

  update(dt: number, t: number, p: PlayerProbe) {
    const angle = this.amp * Math.sin(this.speed * t + this.phase);
    this.pivot.quaternion.setFromAxisAngle(this.axis, angle);
    this.prev.copy(this.bob);
    this.bob.set(0, -this.length, 0).applyQuaternion(this.pivot.quaternion).add(this.pivot.position);
    this.cooldown -= dt;
    if (Math.abs(angle) < 0.04 && this.cooldown < 0.6 && this.bob.distanceTo(p.center) < 9) {
      if (Math.random() < 0.3) this.level.events.sound("chain");
    }
    if (this.cooldown <= 0 && this.bob.distanceTo(p.center) < this.radius + 0.28) {
      this.cooldown = 1.1;
      const v = this.bob.clone().sub(this.prev).divideScalar(Math.max(dt, 1e-3));
      v.y = 0;
      if (v.lengthSq() < 0.5) v.copy(p.center).sub(this.bob).setY(0);
      v.normalize().multiplyScalar(7.5);
      v.y = 4.5;
      this.level.events.damage(16, v, "bell");
      this.level.events.sound("bell", 0.45);
      this.level.events.shake(0.55);
    }
  }
}

/** Ash moths: drawn to an open flame, scattered by a dash, ignorant of a cupped one. */
export class MothSwarm {
  private mesh: THREE.InstancedMesh;
  private home: THREE.Vector3;
  private center: THREE.Vector3;
  private seeds: number[] = [];
  private scatter = 0;
  private soundT = 0;
  private level: Level;
  private last = -1;

  constructor(level: Level, home: THREE.Vector3, n: number, seed: number) {
    this.level = level;
    this.home = home.clone();
    this.center = home.clone();
    const g = new THREE.BufferGeometry();
    const v = [0, 0, 0.03, -0.1, 0.02, -0.04, -0.07, 0.01, 0.06, 0, 0, 0.03, 0.07, 0.01, 0.06, 0.1, 0.02, -0.04];
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a7d6c, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x17110b });
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    level.root.add(this.mesh);
    const rng = new Rng(seed);
    for (let i = 0; i < n; i++) this.seeds.push(rng.range(0, 100));
  }

  update(dt: number, t: number, p: PlayerProbe) {
    const head = p.center.clone();
    head.y += 0.45;
    const d = head.distanceTo(this.center);
    const fromHome = head.distanceTo(this.home);
    this.scatter = Math.max(0, this.scatter - dt * 0.35);
    if (p.dashing && d < 1.7 && this.scatter < 0.2) {
      this.scatter = 1;
      this.level.events.sound("moth");
    }
    const attracted = !p.cupped && fromHome < 6 && this.scatter < 0.2;
    const target = attracted ? head : this.home;
    const speed = attracted ? 1.7 : 1.1;
    const to = target.clone().sub(this.center);
    const len = to.length();
    if (len > 0.05) this.center.addScaledVector(to, Math.min(1, (speed * dt) / len));
    if (this.center.distanceTo(head) < 0.65 && !p.cupped && this.scatter < 0.2) {
      this.level.events.damage(9 * dt, null, "moth");
      this.soundT -= dt;
      if (this.soundT <= 0) {
        this.level.events.sound("moth");
        this.soundT = 0.35;
      }
    }
    const st = quantize(t, 12);
    if (st === this.last || d > 40) return;
    this.last = st;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const spread = 0.55 + this.scatter * 2.4;
    for (let i = 0; i < this.seeds.length; i++) {
      const k = this.seeds[i];
      pos.set(
        noise3(st * 1.4 + k, k, 0) * spread * 1.6,
        noise3(k, st * 1.7 + k, 3) * spread,
        noise3(7, k, st * 1.5 + k) * spread * 1.6,
      );
      pos.add(this.center);
      e.set(noise3(st * 3, k, 1) * 0.6, st * 2 + k, noise3(st * 3, k, 2) * 0.8);
      q.setFromEuler(e);
      const flap = Math.floor(st * 12 + i) % 2 ? 1 : 0.35;
      s.set(flap, 1, 1);
      m.compose(pos, q, s);
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class RoseWindow {
  private intact = new THREE.Group();
  private shards: Shard[];
  shattered = false;
  private level: Level;
  readonly center: THREE.Vector3;
  private radius: number;
  private light: LightSource;

  constructor(level: Level, center: THREE.Vector3, radius: number) {
    this.level = level;
    this.center = center;
    this.radius = radius;
    const { mats } = level;
    const pane = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), mats.glass);
    this.intact.add(pane);
    this.intact.position.copy(center);
    level.root.add(this.intact);
    const frame = new THREE.Mesh(finalize(new THREE.TorusGeometry(radius + 0.12, 0.26, 10, 72), { ao: 0 }), mats.stoneDry);
    frame.position.copy(center);
    frame.castShadow = true;
    level.root.add(frame);
    this.shards = voronoiShards(
      new THREE.Vector3(radius * 2, radius * 2, 0.06),
      radialSeeds(radius, 46, new THREE.Vector2(0.2, -0.4), 41),
      true,
    ).filter((s) => Math.hypot(s.center.x, s.center.y) < radius * 0.94);
    this.light = level.addLight(center.clone().add(new THREE.Vector3(0, -1, 2)), 2900, 10, 14, 0.04);
  }

  shatter() {
    if (this.shattered) return;
    this.shattered = true;
    this.intact.visible = false;
    this.light.intensity = 3;
    this.level.events.sound("shatter");
    this.level.events.shake(0.7);
    for (const s of this.shards) {
      const m = new THREE.Mesh(s.geometry, this.level.mats.glass);
      m.position.copy(s.center).add(this.center);
      m.castShadow = true;
      const out = new THREE.Vector3(s.center.x * 0.9, s.center.y * 0.5 + 1.5, 2.5 + Math.random() * 4);
      this.level.rigid.spawnDebris(
        m,
        this.level.root,
        s.half,
        out,
        new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8),
        3.8,
      );
    }
    this.level.bursts.emit(this.center, { count: 260, color: new THREE.Color(2.2, 1.0, 0.45), speed: 5, life: 2.2, size: 0.05, gravity: 6, spread: this.radius });
  }

  reset() {
    this.shattered = false;
    this.intact.visible = true;
    this.light.intensity = 10;
  }
}

export class GreatBell {
  readonly group = new THREE.Group();
  readonly rope: Chain;
  private body: CANNON.Body;
  private level: Level;
  private ringing = false;
  private lastSign = 0;
  tolls = 0;
  readonly ropeEnd = new THREE.Vector3();

  constructor(level: Level, anchor: THREE.Vector3) {
    this.level = level;
    const { mats } = level;
    const bell = new THREE.Mesh(
      lathe(
        [
          [0.001, 1.92],
          [0.36, 1.9],
          [0.58, 1.74],
          [0.7, 1.3],
          [0.8, 0.72],
          [1.02, 0.24],
          [1.3, 0.02],
          [1.24, -0.06],
          [1.04, 0.06],
          [0.86, 0.34],
          [0.62, 0.95],
          [0.5, 1.55],
          [0.001, 1.66],
        ],
        48,
        11,
        0.015,
      ),
      mats.brassDyn,
    );
    bell.position.y = -0.6;
    bell.castShadow = bell.receiveShadow = true;
    this.group.add(bell);
    for (const y of [0.1, 1.05]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(y < 0.5 ? 1.1 : 0.75, 0.018, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.62, 0.16) }));
      band.rotation.x = Math.PI / 2;
      band.position.y = y - 0.6;
      this.group.add(band);
    }
    const yoke = new THREE.Mesh(sculptBox(0.5, 0.75, 0.3, { seed: 5 }), mats.woodDyn);
    yoke.position.y = 1.65;
    this.group.add(yoke);
    const clapper = new THREE.Mesh(finalize(new THREE.SphereGeometry(0.2, 12, 10)), mats.brassDyn);
    clapper.position.y = -0.62;
    this.group.add(clapper);
    level.root.add(this.group);
    this.body = level.rigid.addPendulum(this.group, anchor, 2.1, 120, new THREE.Vector3(1, 1, 1));
    this.body.linearDamping = 0.08;
    this.body.angularDamping = 0.12;
    this.rope = new Chain(anchor.clone().add(new THREE.Vector3(0, -2.85, 0)), 12, 0.17, mats.tallow, chainLinkGeometry(0.17));
    level.root.add(this.rope.mesh);
  }

  ring() {
    this.ringing = true;
    this.tolls = 0;
    this.lastSign = 1;
    this.level.rigid.impulse(this.body, new THREE.Vector3(560, 0, 0), this.group.position.clone());
    this.toll();
  }

  private toll() {
    this.tolls++;
    this.level.events.sound("bell", 1.25);
    this.level.events.shake(0.8);
    this.level.bursts.emit(this.group.position, { count: 160, color: new THREE.Color(2.4, 1.4, 0.55), speed: 7, up: 0.2, life: 1.8, size: 0.06, gravity: 0.5, spread: 1 });
  }

  update(dt: number, pushers: Sphere[]) {
    if (this.ringing) {
      const s = Math.sign(this.body.velocity.x);
      if (s !== 0 && s !== this.lastSign) {
        this.lastSign = s;
        if (this.tolls < 5) {
          this.toll();
          this.level.rigid.impulse(this.body, new THREE.Vector3(s * 220, 0, 0), this.group.position.clone());
        } else this.ringing = false;
      }
    }
    this.rope.anchor.set(0, -0.8, 0).applyQuaternion(this.group.quaternion).add(this.group.position);
    this.rope.update(dt, new THREE.Vector3(), pushers);
    this.ropeEnd.copy(this.rope.points[this.rope.points.length - 1]);
  }

  reset() {
    this.ringing = false;
    this.tolls = 0;
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();
  }
}

export class Level {
  readonly root = new THREE.Group();
  readonly lights: LightSource[] = [];
  readonly lanterns: Lantern[] = [];
  readonly embers: Ember[] = [];
  readonly chandeliers: Chandelier[] = [];
  rose: RoseWindow | null = null;
  bell: GreatBell | null = null;
  private crumblers: Crumbler[] = [];
  private movers: ((t: number) => void)[] = [];
  private swingers: Swinger[] = [];
  private moths: MothSwarm[] = [];
  private cloths: { cloth: Cloth; center: THREE.Vector3; wind: THREE.Vector3 }[] = [];
  private chains: { chain: Chain; center: THREE.Vector3 }[] = [];
  private whispers: { pos: THREE.Vector3; r: number; text: string; done: boolean }[] = [];
  private waters: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [];
  private splats: THREE.Mesh[] = [];
  private splatHead = 0;
  private rng = new Rng(1234);

  readonly scene: THREE.Scene;
  readonly mats: Materials;
  readonly tex: TextureLib;
  readonly collision: CollisionWorld;
  readonly rigid: RigidWorld;
  readonly bursts: Bursts;
  readonly events: LevelEvents;

  constructor(scene: THREE.Scene, mats: Materials, tex: TextureLib, collision: CollisionWorld, rigid: RigidWorld, bursts: Bursts, events: LevelEvents) {
    this.scene = scene;
    this.mats = mats;
    this.tex = tex;
    this.collision = collision;
    this.rigid = rigid;
    this.bursts = bursts;
    this.events = events;
    scene.add(this.root);
    const splatMat = new THREE.MeshStandardMaterial({ map: tex.decalWax, transparent: true, depthWrite: false, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -4, emissive: 0x231507 });
    const splatGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(splatGeo, splatMat);
      m.visible = false;
      m.receiveShadow = true;
      m.renderOrder = 3;
      this.splats.push(m);
      this.root.add(m);
    }
  }

  addLight(pos: THREE.Vector3, k: number, intensity: number, radius: number, flicker: number): LightSource {
    const l: LightSource = { pos: pos.clone(), color: kelvin(k), intensity, radius, flicker, on: true, seed: this.rng.range(0, 100) };
    this.lights.push(l);
    return l;
  }

  /** Adds a static, shadowed, (optionally) collidable mesh. */
  solid(geo: THREE.BufferGeometry, mat: THREE.Material, pos: THREE.Vector3 | [number, number, number], o: SolidOpts = {}) {
    const m = new THREE.Mesh(geo, mat);
    if (Array.isArray(pos)) m.position.set(...pos);
    else m.position.copy(pos);
    m.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, "YXZ");
    m.castShadow = o.cast ?? true;
    m.receiveShadow = o.receive ?? true;
    m.layers.enable(LAYER_STATIC);
    m.updateMatrixWorld(true);
    m.matrixAutoUpdate = false;
    this.root.add(m);
    const col = o.collide ?? true;
    if (col) this.collision.addStatic(col === true ? geo : col, m.matrixWorld, o.surface ?? "stone");
    return m;
  }

  /** Box helper: sculpted visual, clean box collider. */
  block(mat: THREE.Material, cx: number, cy: number, cz: number, w: number, h: number, d: number, o: SolidOpts & { noise?: number; seed?: number } = {}) {
    const geo = sculptBox(w, h, d, { seed: o.seed ?? Math.floor(cx * 7 + cz * 13 + cy * 3), noise: o.noise ?? 0.05, seg: 3.4 });
    const collide = o.collide === false ? false : new THREE.BoxGeometry(w, h, d);
    return this.solid(geo, mat, [cx, cy, cz], { ...o, collide });
  }

  instanced(geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], o: { collider?: THREE.BufferGeometry; cast?: boolean; surface?: Surface; jitter?: number; receive?: boolean } = {}) {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const c = new THREE.Color();
    list.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      const j = o.jitter ?? 0.18;
      const v = 1 + (this.rng.next() - 0.5) * 2 * j;
      mesh.setColorAt(i, c.setRGB(v, v * (1 + (this.rng.next() - 0.5) * 0.08), v * (1 + (this.rng.next() - 0.5) * 0.12)));
      if (o.collider) this.collision.addStatic(o.collider, m, o.surface ?? "stone");
    });
    mesh.castShadow = o.cast ?? true;
    mesh.receiveShadow = o.receive ?? true;
    mesh.layers.enable(LAYER_STATIC);
    mesh.computeBoundingSphere();
    this.root.add(mesh);
    return mesh;
  }

  decal(target: THREE.Mesh, pos: THREE.Vector3, normal: THREE.Vector3, size: number, map: THREE.Texture, emissive?: THREE.Color) {
    const helper = new THREE.Object3D();
    helper.position.copy(pos);
    helper.lookAt(pos.clone().add(normal));
    helper.rotateZ(this.rng.range(-0.4, 0.4));
    const geo = new DecalGeometry(target, pos, helper.rotation, new THREE.Vector3(size, size, 0.6));
    const mat = new THREE.MeshStandardMaterial({
      map,
      transparent: true,
      depthWrite: false,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    if (emissive) {
      mat.emissive = emissive;
      mat.emissiveMap = map;
    }
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.renderOrder = 2;
    this.root.add(m);
    return m;
  }

  splat(point: THREE.Vector3, normal: THREE.Vector3, size: number) {
    const m = this.splats[this.splatHead];
    this.splatHead = (this.splatHead + 1) % this.splats.length;
    m.visible = true;
    m.position.copy(point).addScaledVector(normal, 0.012);
    m.lookAt(m.position.clone().add(normal));
    m.rotateZ(Math.random() * TAU);
    m.scale.setScalar(size);
  }

  addLantern(base: THREE.Vector3, spawn: THREE.Vector3, yaw: number, name: string) {
    const l = new Lantern(this, base, spawn, yaw, name);
    this.lanterns.push(l);
    return l;
  }

  addEmber(x: number, y: number, z: number) {
    this.embers.push(new Ember(this, new THREE.Vector3(x, y, z), this.embers.length + 1));
  }

  addCrumbler(center: THREE.Vector3, size: THREE.Vector3, mat: THREE.Material, ry = 0, surface: Surface = "stone") {
    this.crumblers.push(new Crumbler(this, center, size, mat, this.crumblers.length + 3, ry, surface));
  }

  addMover(mesh: THREE.Object3D, collider: THREE.BufferGeometry, motion: (t: number, o: THREE.Object3D) => void, surface: Surface = "wood") {
    motion(0, mesh);
    this.root.add(mesh);
    this.collision.addDynamic(collider, mesh, surface);
    this.movers.push((t) => motion(t, mesh));
  }

  addChandelier(anchor: THREE.Vector3, length: number, radius: number, kick: number) {
    this.chandeliers.push(new Chandelier(this, anchor, length, radius, kick));
  }

  addSwinger(anchor: THREE.Vector3, length: number, amp: number, speed: number, phase: number, axis: THREE.Vector3, radius: number) {
    this.swingers.push(new Swinger(this, anchor, length, amp, speed, phase, axis, radius));
  }

  addMoths(home: THREE.Vector3, n = 16) {
    this.moths.push(new MothSwarm(this, home, n, this.moths.length + 8));
  }

  addBanner(top: THREE.Vector3, width: number, length: number, ry: number, mat: THREE.Material, wind: THREE.Vector3) {
    const right = new THREE.Vector3(Math.cos(ry), 0, -Math.sin(ry));
    const cols = 8;
    const cloth = new Cloth(cols, 14, width, length, mat, (c, out) => out.copy(top).addScaledVector(right, (c / (cols - 1) - 0.5) * width), 0, 0.28);
    this.root.add(cloth.mesh);
    this.cloths.push({ cloth, center: top.clone(), wind: wind.clone() });
  }

  addChain(anchor: THREE.Vector3, segments: number, segLen = 0.2) {
    const chain = new Chain(anchor, segments, segLen, this.mats.iron, chainLinkGeometry(segLen));
    this.root.add(chain.mesh);
    this.chains.push({ chain, center: anchor.clone().add(new THREE.Vector3(0, (-segments * segLen) / 2, 0)) });
  }

  addWhisper(x: number, y: number, z: number, r: number, text: string) {
    this.whispers.push({ pos: new THREE.Vector3(x, y, z), r, text, done: false });
  }

  addWater(x0: number, x1: number, z0: number, z1: number, y: number) {
    this.waters.push({ x0, x1, z0, z1, y });
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, this.mats.water);
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.receiveShadow = true;
    this.root.add(m);
  }

  waterAt(p: THREE.Vector3) {
    return this.waters.find((w) => p.x > w.x0 && p.x < w.x1 && p.z > w.z0 && p.z < w.z1 && p.y < w.y + 0.05);
  }

  get emberCount() {
    return this.embers.filter((e) => e.taken).length;
  }

  update(dt: number, t: number, p: PlayerProbe, simulate: boolean) {
    for (const m of this.movers) m(t);
    for (const c of this.crumblers) c.update(dt, t);
    for (const c of this.chandeliers) c.update();
    for (const s of this.swingers) s.update(dt, t, p);
    for (const m of this.moths) m.update(dt, t, p);
    for (const e of this.embers) {
      e.update(t);
      if (simulate && !e.taken && e.group.position.distanceTo(p.center) < 0.8) {
        e.setTaken(true);
        this.bursts.emit(e.group.position, { count: 60, color: new THREE.Color(3, 1.8, 0.7), speed: 2.4, life: 1.1, size: 0.045, gravity: -0.6 });
        this.events.sound("ember");
        this.events.ember();
      }
    }
    if (simulate) {
      for (const l of this.lanterns) {
        if (!l.lit && l.base.distanceTo(p.pos) < 2.35) {
          l.ignite();
          this.bursts.emit(l.flamePos, { count: 90, color: new THREE.Color(3, 1.4, 0.4), speed: 2.6, life: 1.3, size: 0.04, gravity: 1.5 });
          this.events.sound("lantern");
          this.events.lantern(l);
        }
      }
      for (const w of this.whispers) {
        if (!w.done && w.pos.distanceTo(p.center) < w.r) {
          w.done = true;
          this.events.whisper(w.text, 5.5);
        }
      }
    }
    const pushers: Sphere[] = [{ c: p.center, r: 0.45 }];
    const wind = new THREE.Vector3();
    for (const c of this.cloths) {
      if (c.center.distanceTo(p.pos) > 34) continue;
      wind.copy(c.wind).multiplyScalar(1 + noise3(t * 0.6, c.center.x, c.center.z) * 1.4);
      c.cloth.update(dt, wind, t, pushers);
    }
    for (const c of this.chains) {
      if (c.center.distanceTo(p.pos) > 30) continue;
      wind.set(noise3(t * 0.4, c.center.y, 0) * 4, 0, noise3(0, c.center.x, t * 0.4) * 4);
      c.chain.update(dt, wind, pushers);
    }
    this.bell?.update(dt, pushers);
  }

  resetDynamic() {
    this.crumblers.forEach((c) => c.reset());
    this.rigid.clearDebris();
  }

  resetAll() {
    this.resetDynamic();
    this.embers.forEach((e) => e.setTaken(false));
    this.lanterns.forEach((l) => l.douse());
    this.whispers.forEach((w) => (w.done = false));
    this.splats.forEach((s) => (s.visible = false));
    this.rose?.reset();
    this.bell?.reset();
  }
}
