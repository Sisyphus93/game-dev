import * as THREE from "three";
import type { Sound } from "../core/audio";
import { kelvin, rng, TAU, v3 } from "../core/math";
import type { Physics } from "../core/physics";
import type { StopClock } from "../core/stopmotion";
import type { MatFlags, Materials, MatKey } from "../render/materials";
import type { Column } from "../render/pipeline";
import type { Quality } from "../render/quality";
import type { Swarm } from "../actors/swarm";
import { chunk, ensure, type G, mat4, merge, type P3, paint, place, type RGB, stack, type Turf } from "./geo";
import { Puffs, Strings } from "./particles";

export interface PlayerView {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  grounded: boolean;
}

export interface Ctx {
  phys: Physics;
  mats: Materials;
  q: Quality;
  puffs: Puffs;
  swarm: Swarm;
  sound: Sound;
  clocks: { ones: StopClock; twos: StopClock; threes: StopClock; fours: StopClock };
  player: PlayerView;
  time: number;
  shake: (amount: number) => void;
  noise: (amount: number) => void;
}

export interface Entity {
  fixed?(dt: number): void;
  frame?(dt: number): void;
  dispose?(): void;
}

export interface Lamp {
  p: THREE.Vector3;
  c: THREE.Color;
  I: number;
  r: number;
  seed: number;
  level: number;
}
export interface Updraft {
  p: THREE.Vector3;
  r: number;
  h: number;
  v: number;
}

export interface PutOpts {
  at?: P3 | THREE.Vector3;
  rot?: P3 | THREE.Quaternion;
  s?: number | P3;
  solid?: "hull" | "mesh";
  tint?: RGB;
  fl?: MatFlags;
  shadow?: boolean;
}

export class Builder {
  group = new THREE.Group();
  lamps: Lamp[] = [];
  columns: Column[] = [];
  updrafts: Updraft[] = [];
  entities: Entity[] = [];
  strings = new Strings();
  /** collider handle -> called every step the puppet stands on it */
  tread = new Map<number, (p: THREE.Vector3) => void>();
  rnd = rng(1212);
  private lists = new Map<string, { key: MatKey; fl: MatFlags; shadow: boolean; geos: G[] }>();
  private owned: G[] = [];
  private stubs: THREE.Matrix4[] = [];
  private stubTint: RGB[] = [];
  private stalks: THREE.Matrix4[] = [];

  constructor(public ctx: Ctx) {}

  /** glue a model part into the static set */
  put(key: MatKey, g: G, o: PutOpts = {}): G {
    place(g, o.at, o.rot, o.s);
    if (o.tint) {
      const c = g.getAttribute("color");
      for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * o.tint[0], c.getY(i) * o.tint[1], c.getZ(i) * o.tint[2]);
    }
    const id = `${key}|${JSON.stringify(o.fl ?? {})}|${o.shadow !== false}`;
    let l = this.lists.get(id);
    if (!l) this.lists.set(id, (l = { key, fl: o.fl ?? {}, shadow: o.shadow !== false, geos: [] }));
    l.geos.push(g);
    if (o.solid) this.solid(g, o.solid, this.meanAlbedo(key, g));
    return g;
  }
  meanAlbedo(key: MatKey, g: G) {
    const a = this.ctx.mats.albedo(key),
      c = g.getAttribute("color"),
      m = v3();
    const st = Math.max(1, Math.floor(c.count / 40));
    let n = 0;
    for (let i = 0; i < c.count; i += st, n++) m.add(v3(c.getX(i), c.getY(i), c.getZ(i)));
    m.divideScalar(n);
    return a.multiply(new THREE.Color(m.x, m.y, m.z));
  }
  solid(g: G, kind: "hull" | "mesh", albedo?: THREE.Color) {
    if (kind === "mesh") return this.ctx.phys.mesh(g, albedo);
    return this.ctx.phys.hull(new Float32Array(g.getAttribute("position").array), albedo) ?? this.ctx.phys.mesh(g, albedo);
  }

  /** a movable model: one mesh per material, texture pinned to the object */
  prop(parts: [MatKey, G][], fl: MatFlags = {}): THREE.Group {
    const gr = new THREE.Group();
    const by = new Map<MatKey, G[]>();
    for (const [k, g] of parts) by.set(k, [...(by.get(k) ?? []), g]);
    for (const [k, gs] of by) {
      const g = merge(gs);
      this.owned.push(g);
      const m = new THREE.Mesh(g, this.ctx.mats.get(k, "rest", fl));
      m.castShadow = m.receiveShadow = true;
      gr.add(m);
    }
    this.group.add(gr);
    return gr;
  }

  inst(key: MatKey, g: G, ms: THREE.Matrix4[], o: { fl?: MatFlags; shadow?: boolean; tints?: RGB[]; rest?: boolean } = {}) {
    if (!ms.length) return null;
    ensure(g);
    this.owned.push(g);
    const m = new THREE.InstancedMesh(g, this.ctx.mats.get(key, o.rest === false ? "world" : "rest", o.fl), ms.length);
    ms.forEach((x, i) => m.setMatrixAt(i, x));
    if (o.tints) o.tints.forEach((t, i) => m.setColorAt(i, new THREE.Color(...t)));
    m.castShadow = o.shadow !== false;
    m.receiveShadow = true;
    m.frustumCulled = false;
    if (o.fl?.wind) m.customDepthMaterial = this.ctx.mats.windDepth();
    this.group.add(m);
    return m;
  }

  lamp(p: P3 | THREE.Vector3, K: number, I: number, r = 7): Lamp {
    const l = { p: p instanceof THREE.Vector3 ? p : v3(...p), c: kelvin(K), I, r, seed: this.rnd() * 100, level: 1 };
    this.lamps.push(l);
    return l;
  }

  /** a tallow candle with its own replacement-animated flame */
  candle(at: P3, h = 0.42, I = 2.6, K = 1850): Lamp {
    const s = this.rnd() * 50;
    this.put("paper", stack([[0.075, 0], [0.07, h * 0.5], [0.066, h - 0.03], [0.05, h], [0.03, h - 0.012]], 9, { amp: 0.16, seed: s, tint: [0.92, 0.84, 0.62] }), { at });
    const g = this.flame(v3(at[0], at[1] + h + 0.02, at[2]), 1);
    const l = this.lamp(v3(at[0], at[1] + h + 0.16, at[2]), K, I);
    this.entities.push({
      frame: () => {
        g.visible = l.level > 0.05;
      },
    });
    return l;
  }
  flame(p: THREE.Vector3, size: number) {
    const g = this.prop([["flame", stack([[0.012, 0], [0.03, 0.035], [0.034, 0.07], [0.02, 0.13], [0.004, 0.19]], 7, {})]]);
    g.position.copy(p);
    g.scale.setScalar(size);
    g.children[0].castShadow = false;
    const seed = this.rnd() * 99;
    this.entities.push({
      frame: () => {
        const t = this.ctx.clocks.twos;
        if (!t.fresh) return;
        const n = Math.sin(t.n * 12.99 + seed) * 43758.5,
          k = n - Math.floor(n);
        g.scale.set(size * (0.85 + 0.3 * k), size * (0.8 + 0.55 * (1 - k)), size * (0.85 + 0.3 * k));
        g.rotation.set((k - 0.5) * 0.35, k * 6, (0.5 - k) * 0.3);
      },
    });
    return g;
  }

  smoke(p: P3, r: number, h: number, d: number) {
    this.columns.push({ p: v3(...p), r, h, d });
  }

  /** rows of cut straw standing on a turf top, as a reaper leaves them */
  stubble(t: Turf, at: P3, maxR: number, dens = 1, rowAngle = 0.35, clear: [number, number, number][] = []) {
    const r = this.rnd,
      gap = 0.3,
      ca = Math.cos(rowAngle),
      sa = Math.sin(rowAngle);
    for (let u = -maxR; u < maxR; u += gap)
      for (let v = -maxR; v < maxR; v += 0.085) {
        if (r() > dens * 0.62) continue;
        const x0 = u + (r() - 0.5) * 0.11,
          z0 = v + (r() - 0.5) * 0.1;
        const x = x0 * ca - z0 * sa,
          z = x0 * sa + z0 * ca,
          rho = Math.hypot(x, z);
        if (rho > t.radius(Math.atan2(z, x)) * 0.955) continue;
        if (clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr)) continue;
        const h = 0.12 + 0.17 * r() ** 1.6;
        this.stubs.push(mat4([at[0] + x, at[1] + t.height(x, z) - 0.02, at[2] + z], [(r() - 0.5) * 0.5, r() * TAU, (r() - 0.5) * 0.5], [1, h, 1]));
        const k = 0.62 + r() * 0.5;
        this.stubTint.push([k, k * (0.93 + r() * 0.1), k * (0.85 + r() * 0.2)]);
      }
  }
  stalk(x: number, y: number, z: number, h = 0.9) {
    const r = this.rnd;
    this.stalks.push(mat4([x, y - 0.03, z], [(r() - 0.5) * 0.28, r() * TAU, (r() - 0.5) * 0.28], [1, h * (0.78 + 0.4 * r()), 1]));
  }

  finish() {
    const q = this.ctx.q;
    for (const l of this.lists.values()) {
      const g = merge(l.geos);
      l.geos.forEach((x) => x.dispose());
      this.owned.push(g);
      const m = new THREE.Mesh(g, this.ctx.mats.get(l.key, "world", l.fl));
      m.castShadow = l.shadow;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    const thin = <T,>(a: T[]) => {
      // deterministic shuffle so low tiers thin evenly rather than by row
      const r = rng(5),
        idx = a.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      return idx.slice(0, Math.ceil(a.length * q.foliage));
    };
    if (this.stubs.length) {
      const k = thin(this.stubs);
      const g = stack([[0.021, 0], [0.018, 1]], 4, { tint: (_x, y) => (y > 0.98 ? [1.35, 1.25, 1.05] : [0.45 + 0.6 * y, 0.42 + 0.55 * y, 0.4 + 0.45 * y]) });
      this.inst("stalk", g, k.map((i) => this.stubs[i]), { tints: k.map((i) => this.stubTint[i]), rest: false });
    }
    if (this.stalks.length) {
      const k = thin(this.stalks);
      const stem = stack([[0.011, 0], [0.009, 0.45], [0.007, 0.82]], 3, { tint: (_x, y) => [0.5 + 0.5 * y, 0.5 + 0.45 * y, 0.45 + 0.3 * y] });
      const ear = stack([[0.008, 0.78], [0.034, 0.83], [0.02, 0.86], [0.036, 0.9], [0.018, 0.94], [0.024, 0.97], [0.003, 1.06]], 5, { tint: [1.15, 0.95, 0.72] });
      this.inst("stalk", merge([stem, ear]), k.map((i) => this.stalks[i]), { fl: { wind: true, fade: true }, rest: false });
    }
    const s = this.strings.build(this.ctx.mats.get("ink", "world"));
    if (s) this.group.add(s);
  }

  dispose() {
    this.entities.forEach((e) => e.dispose?.());
    this.owned.forEach((g) => g.dispose());
    this.group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) m.dispose();
    });
  }
}

/** stock lumber */
export const plank = (l: number, w: number, t: number, seed: number, tint: RGB = [1, 1, 1]) => chunk(l, t, w, { seed, amp: 0.018, freq: 0.9, r: 0.03, cell: 0.7, axis: 0.5, tint });
export const post = (h: number, r: number, seed: number, tint: RGB = [1, 1, 1]) =>
  stack([[r * 1.05, 0], [r, h * 0.33], [r * 0.96, h * 0.66], [r * 0.9, h - 0.03], [r * 0.7, h]], 8, { amp: 0.2, seed, tint });
export { paint };
