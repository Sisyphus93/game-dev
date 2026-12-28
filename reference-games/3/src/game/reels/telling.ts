/**
 * Reel Four. White card, black border. The set is stationery: roads of crepe,
 * piles of mourning cards, chairs that go round without music. 6500 K and no
 * shadows to speak of. The last hive is standing at the end of the aisle.
 */
import * as THREE from "three";
import type { BeeGroup } from "../actors/swarm";
import { lerp, noise3, rng, TAU, v3 } from "../core/math";
import { RAPIER } from "../core/physics";
import type { Builder } from "../world/builder";
import { Crumble, Hive, Mover, smoker } from "../world/entities";
import { chunk, type G, mat4, merge, type P3, place, prism, ribbon, spline, stack, tube } from "../world/geo";
import { card, chairParts, crepeStrips, lily, twigs } from "../world/props";
import type { Reel, Set, Stage } from "./types";

const END: P3 = [2.4, 25.85, -43.4];
let last: SuitHive | null = null;
let carry: BeeGroup | null = null;

/** The thirteenth telling. Same three knocks, on a waistcoat. */
export class SuitHive {
  told = false;
  knocks = 0;
  hidden = true;
  pos = v3(...END);
  top = v3(END[0], END[1] + 2.2, END[2]);
  line = "Bees, bees. It was me.";
  private timer = 0.6;
  private away = 0;
  constructor(private stage: () => Stage | null) {}
  inRange(p: THREE.Vector3) {
    return !this.hidden && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 2.1 && Math.abs(p.y - this.pos.y) < 1;
  }
  advance(dt: number): "knock" | "told" | null {
    if (this.told) return null;
    this.away = 0;
    this.timer -= dt;
    if (this.timer > 0) return null;
    this.timer = 1.25;
    this.knocks++;
    const s = this.stage();
    if (s) {
      s.suit.form = 0.72 - this.knocks * 0.1;
      s.swarm.blast.set(this.top.x, this.top.y, this.top.z, 40);
    }
    if (this.knocks < 3) return "knock";
    this.told = true;
    s?.suit.vanish();
    s?.finish();
    return "told";
  }
  fixed(dt: number) {
    if (!this.told && this.knocks > 0) {
      this.away += dt;
      if (this.away > 1.5) {
        this.knocks = 0;
        this.timer = 0.5;
      }
    }
  }
}

let stageRef: Stage | null = null;

function build(b: Builder): Set {
  const { ctx } = b,
    r = rng(1313);

  card(b, [0, 0, 0], 6.6, 5.2, 0, 1);
  const road = (pts: P3[], w: number, bank: (t: number) => number, seg = 70) => {
    const g = ribbon(spline(pts), (t) => w * (1 + 0.05 * Math.sin(t * 40)), 0.07, bank, seg);
    b.put("crepe", g, { solid: "mesh" });
  };
  road([[0, 0.03, -2.0], [0.4, 0.62, -5.6], [3.4, 1.8, -9.3], [8.2, 3.1, -10.5], [12.4, 4.3, -7.8], [13.8, 4.95, -4.0]], 1.8, (t) => -0.2 * Math.sin(t * Math.PI));
  card(b, [14.0, 5.1, -1.6], 3.2, 2.6, 0.08, 4);

  const seat = (seed: number) => chairParts(seed, "ink", "ink");
  const cSh = () => [RAPIER.ColliderDesc.roundCuboid(0.55, 0.03, 0.54, 0.03).setTranslation(0, -0.06, 0), RAPIER.ColliderDesc.cuboid(0.5, 0.6, 0.04).setTranslation(0, 0.62, -0.5)];
  const Y = v3(0, 1, 0);
  (
    [
      [13.8, 5.9, 2.0, 2.9, 0],
      [11.4, 6.7, 4.8, -2.2, 1.6],
      [8.0, 7.5, 5.6, -1.4, 3.1],
    ] as const
  ).forEach(([x, y, z, a, ph], i) => {
    new Mover(ctx, b, seat(i), cSh(), (t, p, q) => {
      p.set(x, y + 0.34 * Math.sin(t * 1.15 + ph), z);
      q.setFromAxisAngle(Y, a + 0.12 * Math.sin(t * 0.7 + ph));
    }, ph);
  });
  card(b, [3.4, 8.1, 5.4], 5.2, 4.8, 0, 7);
  const h10 = new Hive(ctx, b, { at: [3.1, 8.1, 5.7], yaw: 1.4, pale: true, plinth: "paper", line: "They still had the house key in their hand." });

  const torn = (x: number, y: number, z: number, w: number, d: number, yaw = 0) =>
    new Crumble(ctx, b, { at: [x, y - 0.06, z], outline: [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], h: 0.12, key: "paper", tint: [0.98, 0.98, 0.97], inner: [0.9, 0.9, 0.88], yaw, shards: 10, delay: 0.85 });
  torn(-2.6, 8.5, 4.8, 2.4, 2.4, 0.15);
  torn(-7.4, 9.0, 3.0, 2.4, 2.4, -0.2);
  // one chair too many, going round
  for (let i = 0; i < 5; i++)
    new Mover(ctx, b, seat(i * 3), cSh(), (t, p, q) => {
      const a = (i / 5) * TAU + t * 0.36;
      p.set(-9.2 + Math.cos(a) * 4.0, 9.7 + 0.1 * Math.sin(t * 2 + i * 2), -4.3 + Math.sin(a) * 4.0);
      q.setFromAxisAngle(Y, -a + Math.PI / 2);
    });
  card(b, [-10.8, 10.6, -12.8], 5.2, 5, 0, 11);
  const h11 = new Hive(ctx, b, { at: [-11.1, 10.6, -13.2], yaw: 0.6, pale: true, plinth: "paper", line: "It was Thursday. It has been Thursday for a long time now." });
  card(b, [-5.6, 10.3, -14.4], 2.7, 2.7, 0.3, 14);
  smoker(b, [-5.6, 10.3, -14.4], 7.7, 7.5, 1.3);
  road([[-3.5, 16.95, -14.2], [0.6, 17.8, -11.0], [5.0, 18.8, -11.6], [7.5, 19.8, -15.0]], 1.6, (t) => -0.26 * Math.sin(t * Math.PI), 50);
  torn(7.3, 20.6, -18.5, 2.3, 2.3, 0.4);
  road([[4.7, 21.35, -20.8], [1.4, 22.2, -22.1], [-2.2, 23.1, -20.6], [-3.1, 23.9, -17.0]], 1.6, (t) => -0.24 * Math.sin(t * Math.PI), 50);
  card(b, [0.6, 24.7, -15.4], 5.2, 5, 0, 17);
  const h12 = new Hive(ctx, b, { at: [-0.1, 24.7, -14.7], yaw: Math.PI - 0.5, pale: true, plinth: "paper", line: "I have told every hive. Nobody looks at me. Nobody has set me a place." });

  // the aisle
  road([[1.9, 24.72, -17.2], [2.3, 24.95, -24], [2.4, 25.3, -32], [2.4, 25.8, -41]], 2.4, () => 0, 60);
  card(b, END, 6.4, 6, 0, 21);
  const wood = chairParts(3, "ink", "ink");
  const ms: THREE.Matrix4[] = [];
  for (let i = 0; i < 11; i++)
    for (const s of [-1, 1])
      for (const k of [0, 1]) {
        if (i === 6 && s < 0 && k === 0) continue; // the place they should have kept
        const z = -20.4 - i * 1.75,
          t = (-17.2 - z) / 24;
        ms.push(mat4([2.35 + s * (2.15 + k * 1.3) + (r() - 0.5) * 0.14, lerp(24.75, 25.75, t) - 0.05, z + (r() - 0.5) * 0.2], [0, Math.PI + s * 0.12 + (r() - 0.5) * 0.2, 0], 0.92));
      }
  wood.forEach(([k, g]) => b.inst(k, g, ms));
  for (const [k, g] of chairParts(8, "wood", "straw", 0.6)) b.put(k, g, { at: [0.2, 24.94, -30.9], rot: [0, Math.PI - 0.1, 0] });
  for (let i = 0; i < 9; i++) {
    lily(b, [END[0] - 2.7 + (i % 5) * 0.32, END[1], END[2] - 1.9 + 0.3 * Math.sin(i * 3)], 0.9 + 0.4 * r(), i);
    lily(b, [END[0] + 1.6 + (i % 5) * 0.32, END[1], END[2] - 1.9 + 0.3 * Math.cos(i * 3)], 0.9 + 0.4 * r(), i + 20);
  }
  for (const [x, y, z] of [
    [-2.8, 0, -1.9],
    [2.8, 0, -1.9],
    [5.4, 8.1, 7.3],
    [-13.0, 10.6, -10.8],
    [2.7, 24.7, -13.4],
    [END[0] - 2.4, END[1], END[2] + 2.4],
    [END[0] + 2.4, END[1], END[2] + 2.4],
  ]) {
    b.candle([x, y, z], 0.9, 2.2, 1900);
    b.put("ink", stack([[0.18, 0], [0.16, 0.03], [0.05, 0.05], [0.05, 0.09], [0.11, 0.12]], 14), { at: [x, y, z] });
  }
  for (const [x, y, z, s] of [
    [-3.0, 0, 1.6, 2],
    [-2.7, 0, 1.9, 5],
    [2.9, 0, 1.8, 7],
    [1.3, 8.1, 7.4, 3],
    [-12.9, 10.6, -14.9, 4],
    [2.8, 24.7, -17.4, 6],
  ])
    lily(b, [x, y, z], 1.05, s);

  /* ---- cut-paper wood standing in the white, every way you turn ---- */
  const cut: G[] = [];
  for (let i = 0; i < 40; i++) {
    const a = i * 2.39996,
      k = 24 + ((i * 7.3) % 26),
      x = 1 + Math.cos(a) * k,
      z = -14 + Math.sin(a) * k * 1.25,
      y = -8 + ((i * 11) % 34);
    if (Math.abs(x - 2.4) < 7 && z < -14) continue;
    const base = v3(x, y - 14, z),
      gs: G[] = [];
    gs.push(tube(spline([[base.x, base.y - 12, base.z], [base.x + 0.4, base.y + 5, base.z], [base.x - 0.3, base.y + 13, base.z + 0.3]]), (t) => lerp(0.62, 0.22, t), 12, 6, { amp: 0.2, seed: i }));
    for (let q = 0; q < 4; q++) twigs(b, v3(base.x, base.y + 6 + q * 2.2, base.z), v3(Math.cos(q * 2.2 + i), 0.55, Math.sin(q * 2.2 + i)), 5.4 - q * 0.7, 0.2, 1, gs);
    cut.push(...gs);
  }
  b.put("ink", merge(cut), { shadow: false });
  // cards by the hundred, falling and not landing
  const sheet = merge(prismCard());
  const fall: THREE.Matrix4[] = [];
  for (let i = 0; i < 190; i++) {
    const a = r() * TAU,
      k = 7 + r() * 26;
    fall.push(mat4([1 + Math.cos(a) * k, -14 + r() * 50, -12 + Math.sin(a) * k * 1.3], [r() * 6, r() * 6, r() * 6], 0.55 + r() * 0.8));
  }
  b.inst("ink", sheet, fall, { shadow: false });
  const face = place(chunk(0.94, 0.03, 0.62, { r: 0.006, amp: 0.02, freq: 2 }), [0, 0, 0]);
  b.inst("paper", face, fall, { shadow: false });
  crepeStrips(b, Array.from({ length: 40 }, (_, i) => [2 + Math.cos(i * 2.4) * (4 + (i % 9) * 1.6), 6 + ((i * 6.1) % 27), -12 + Math.sin(i * 2.4) * (4 + (i % 7) * 2.4)] as P3), 2.6);

  last = new SuitHive(() => stageRef);
  b.entities.push(last);
  carry = ctx.swarm.group(0.3);
  ctx.swarm.ball(carry, v3(...END).setY(END[1] + 2), -0.4);
  void noise3;
  return { hives: [h10, h11, h12, last as unknown as Hive], door: null };
}
function prismCard(): G[] {
  return [prism([[-0.5, -0.34], [0.5, -0.34], [0.5, 0.34], [-0.5, 0.34]], 0.022, { bevel: 0.004, amp: 0.02, sub: 2 })];
}

export const telling: Reel = {
  name: "The Telling",
  card: "There are three hives left, and then there is one more.",
  start: [0, 0.1, 1.2],
  yaw: Math.PI,
  killY: -14,
  surface: "paper",
  gi: { min: [-17, -5, -47], max: [18, 31, 12], res: [12, 12, 18], gain: 1 },
  sun: { dir: [0.34, 0.88, 0.32], K: 6500, I: 2.1, span: 17 },
  sky: (d, o) => {
    const k = 0.72 + 0.3 * d.y;
    o.setRGB(k, k, k * 1.01);
  },
  clear: 0xffffff,
  look: {
    exposure: 1.02,
    bloom: 0.09,
    halation: 0.03,
    vignette: 0.35,
    grain: 0.085,
    ao: 0.9,
    grade: { gamma: [1.5, 1.5, 1.48], gain: [1.02, 1.01, 0.99], sat: 0.82, toe: [0.98, 0.98, 1.04], shoulder: [1.01, 1.0, 0.975], base: [0.02, 0.019, 0.02] },
    fog: { air: 0.03, ground: 0.05, base: -8, falloff: 0.3, noise: 0.35, g: 0.2, far: 75, sky: 1, ambient: 1.25, sun: 0.5, albedo: [1, 1, 1] },
  },
  wind: [0.1, 0.07],
  windSound: 0.25,
  motes: { count: 700, box: [15, 11, 15], drift: [0.05, -0.28, 0.04], size: 0.018, albedo: [0.02, 0.02, 0.02], sun: 0 },
  build,
  open: (s) => {
    stageRef = s;
    s.suit.constrain = null;
    s.suit.put(v3(...END), 0);
  },
  onRespawn: (s) => {
    s.suit.put(v3(...END), 0);
  },
  script: (s) => {
    if (!last) return;
    last.hidden = s.told < 3;
    // when it is over they come to the Teller, gently
    if (last.told && carry) {
      const p = s.player.pos;
      s.swarm.each(carry, (i, o) => {
        const a = i * 2.39996 + s.time * 0.9,
          k = 0.32 + 0.55 * ((i * 0.618) % 1);
        o.set(p.x + Math.cos(a) * k, p.y + 0.1 + 1.35 * ((i * 0.381) % 1), p.z + Math.sin(a) * k, 0.2);
      });
    }
  },
};
