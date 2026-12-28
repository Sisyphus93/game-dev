/**
 * Reel Two. The inside of the house with its floors gone. Everything that was
 * put out for the funeral has been hung on thread. 5400 K daylight through
 * the west windows, 1850 K tallow, arsenic paper.
 */
import { clamp, damp, lerp, rng, TAU, v3 } from "../core/math";
import type { Builder } from "../world/builder";
import { Crumble, disc, Door, Hive, Hung, smoker } from "../world/entities";
import { chunk, type G, line, mat4, merge, type P3, place, sphere, spline, stack, torus, tube } from "../world/geo";
import { chairParts, chimney, clock, coveredMirror, crepeStrips, cup, dish, floor, tableParts, wall } from "../world/props";
import type { Reel, Set } from "./types";

const W = 13,
  Y0 = -10,
  Y1 = 30;
const SUN: P3 = [-0.78, 0.5, 0.36];

function build(b: Builder): Set {
  const { ctx } = b,
    r = rng(77);

  /* ---- shell ---- */
  const win = (u: number, y: number, w = 2.3, h = 3.5) => ({ u, y, w, h });
  wall(b, [-W, W], [-W, -W], Y0, Y1, [win(3.2, 1.4), win(12, 2.6, 2.3, 3.8), win(19.4, 8.6), win(6.2, 11.6, 2.6, 4), win(13.2, 16.6), win(12.6, 23.0, 2.8, 4.2), win(21, 19.2, 2, 3)]);
  wall(b, [-W, -W], [W, -W], Y0, Y1, []);
  wall(b, [W, -W], [W, W], Y0, Y1, [win(10.4, 6.8, 1.6, 2.4)]);
  wall(b, [W, W], [-W, W], Y0, Y1, [win(5.2, 18.6), win(17.6, 4.8, 2.3, 3.6)]);
  chimney(b, 1.75, Y0, 28.4);
  // rafters and a torn roof
  for (let i = 0; i < 9; i++) b.put("darkwood", chunk(0.3, 0.42, 26.4, { seed: i, axis: 1, amp: 0.03 }), { at: [-11.6 + i * 2.9, Y1 - 1.2 + 0.2 * Math.sin(i * 5), 0], rot: [0, 0.02 * Math.sin(i * 3), 0] });
  b.put("darkwood", merge(Array.from({ length: 30 }, (_, i) => place(chunk(26.6, 0.05, 0.72, { seed: i, axis: 0.5, amp: 0.05 }), [0, 0, -12.6 + i * 0.87], [0, 0, 0]))), { at: [0, Y1 - 0.7, 0], solid: "mesh", tint: [0.5, 0.45, 0.4] });
  // hearths, one above another, all still warm
  for (const [y, s] of [
    [0.2, 1],
    [10.6, 1],
    [21.4, -1],
  ]) {
    b.put("hole", place(chunk(1.35, 1.35, 0.12, { r: 0.05 }), [0, y + 0.75, s * 1.72]), { shadow: false });
    b.put("darkwood", chunk(2.1, 0.14, 0.4, { axis: 0.5, seed: y }), { at: [0, y + 1.62, s * 1.9], solid: "hull" });
    for (const x of [-0.86, 0.86]) b.put("darkwood", chunk(0.2, 1.6, 0.24, { seed: x + y }), { at: [x, y + 0.8, s * 1.86] });
    b.put("ember", merge([place(chunk(0.5, 0.16, 0.2, { amp: 0.06, freq: 5 }), [-0.14, 0.12, 0]), place(chunk(0.34, 0.14, 0.18, { amp: 0.06, freq: 6 }), [0.24, 0.1, 0.03], [0, 0.5, 0])]), { at: [0, y, s * 1.84], shadow: false });
    b.lamp([0, y + 0.5, s * 2.4], 1700, 3.2, 7);
  }

  /* ---- climb ---- */
  floor(b, 0, 0, 9.4, 7.6, 5, "x", 1);
  // a flight of stairs with nothing under it
  const A = v3(4.9, 0, 8.8),
    B = v3(9.2, 2.4, 4.5),
    yaw = Math.atan2(-(B.z - A.z), B.x - A.x);
  for (let i = 0; i < 8; i++) {
    const t = (i + 0.5) / 8,
      p = A.clone().lerp(B, t);
    p.y = 0.3 * (i + 1);
    b.put("wood", chunk(0.8, 0.09, 2.1, { seed: i * 3, axis: 1, amp: 0.016 }), { at: [p.x, p.y - 0.045, p.z], rot: [0, yaw, 0] });
    b.put("darkwood", chunk(0.05, 0.27, 2.0, { seed: i, axis: 1 }), { at: [p.x + Math.cos(yaw) * -0.35, p.y - 0.22, p.z + Math.sin(yaw) * 0.35], rot: [0, yaw, 0] });
    b.solid(place(chunk(0.8, 0.3, 2.1, { r: 0.02, amp: 0 }), [p.x, p.y - 0.15, p.z], [0, yaw, 0]), "hull", ctx.mats.albedo("wood"));
    if (i % 2) b.put("darkwood", stack([[0.04, 0], [0.055, 0.2], [0.03, 0.5], [0.05, 0.8], [0.035, 1.05]], 7, { amp: 0.05 }), { at: [p.x - Math.sin(yaw) * -0.98, p.y, p.z - Math.cos(yaw) * -0.98] });
  }
  new Hung(ctx, b, { at: [9.7, 3.05, 1.0], yaw: 0.12, parts: tableParts(2.7, 1.7, 1.1, 3), half: [1.35, 0.08, 0.85], rope: 8.5, spread: 0.7, weight: 4 });
  new Hung(ctx, b, { at: [9.1, 3.55, -2.0], yaw: 2.4, parts: chairParts(2), half: [0.6, 0.05, 0.58], rope: 9.5, spread: 0.6, weight: 11 });
  floor(b, 9.1, 3.75, -7.3, 5.4, 5.2, "z", 4);
  const h4 = new Hive(ctx, b, { at: [9.4, 3.75, -7.9], yaw: -0.4, line: "The clocks are stopped and the mirrors are covered. They have laid the table for after." });
  clock(b, [11.4, 3.75, -10.2], -0.7);
  coveredMirror(b, [12.55, 3.75, -6.4], -Math.PI / 2, 1.5, 2.4);

  const pl = (at: P3, rad: number) => new Crumble(ctx, b, { at, outline: disc(22, rad), h: 0.16, key: "plate", shards: 13, inner: [0.86, 0.8, 0.72], delay: 0.7 });
  for (const at of [
    [4.7, 4.5, -9.3],
    [1.4, 5.3, -8.8],
    [-1.9, 6.1, -9.3],
  ] as P3[]) {
    pl(at, 1.08);
    // the shelf bracket each one sits on
    b.put("darkwood", chunk(0.5, 0.1, 13 + at[2] + 0.6, { axis: 1, seed: at[0] }), { at: [at[0], at[1] - 0.2, (-13 + at[2]) / 2 - 0.2] });
    b.put("iron", tube(spline([[at[0], at[1] - 0.26, at[2] + 0.2], [at[0], at[1] - 1.1, -11.4], [at[0], at[1] - 1.6, -12.8]]), 0.045, 10, 6));
  }
  floor(b, -7.6, 6.9, -8.5, 5.6, 4.8, "x", 6);
  clock(b, [-10.0, 6.9, -10.9], 0.35, 0.05);
  // banister: ripped off its stair, curving along the window wall
  const rail = spline([[-7.7, 6.88, -6.5], [-9.5, 7.6, -3.4], [-9.9, 8.6, 0.6], [-9.1, 9.5, 4.1], [-7.7, 9.96, 6.9]]);
  b.put("darkwood", tube(rail, 0.27, 60, 9, { amp: 0.03, flat: 1 }), { solid: "mesh" });
  for (let i = 1; i < 22; i++) {
    const p = rail.getPointAt(i / 22);
    if (i % 5 === 2) continue;
    b.put("darkwood", stack([[0.03, -1.35 - 0.3 * r()], [0.055, -1.0], [0.03, -0.6], [0.06, -0.3], [0.04, -0.15]], 7, { amp: 0.05, seed: i }), { at: p, rot: [(r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.16] });
  }
  floor(b, -7.5, 10.2, 9.3, 5.8, 4.9, "x", 8);
  const h5 = new Hive(ctx, b, { at: [-8.0, 10.2, 9.0], yaw: 1.2, line: "There is one chair at that table nobody will sit in. It is the low one." });
  // the table laid for after, bolted to the wall it was dragged to
  for (const [k, g] of tableParts(1.9, 1.0, 1.0, 9)) b.put(k, g, { at: [-10.9, 11.2, 11.6], solid: "hull" });
  for (const [x, z, t] of [
    [-11.4, 11.7, 0],
    [-10.7, 11.5, 0.2],
    [-10.2, 11.8, 0],
  ]) {
    dish(b, [x, 11.21, z], 0.2);
    cup(b, [x + 0.24, 11.2, z - 0.18], t);
  }
  b.candle([-10.95, 11.2, 11.75], 0.4, 2.2);
  for (const [k, g] of chairParts(5, "darkwood", "straw", 0.55)) b.put(k, g, { at: [-9.9, 10.75, 10.4], rot: [0, 2.6, 0] });

  const seats: [number, number, number, number][] = [
    [-2.5, 11.0, 9.8, 0.3],
    [0.7, 11.8, 8.8, -0.5],
    [3.9, 12.55, 9.6, 0.9],
  ];
  seats.forEach(([x, y, z, a], i) => new Hung(ctx, b, { at: [x, y, z], yaw: a, parts: chairParts(i * 7), half: [0.6, 0.05, 0.58], rope: 8 + i, spread: 0.55, weight: 11 }));
  floor(b, 8.4, 13.3, 8.8, 4.8, 4.9, "z", 10);
  coveredMirror(b, [12.55, 13.3, 9.6], -Math.PI / 2, 1.3, 2.1);
  smoker(b, [9.3, 13.3, 7.4], 6.3, 7.4, 1.25);

  // the bed, still made
  const bed: [MatParts, G][] = [
    ["darkwood", merge([place(chunk(2.4, 0.2, 4.3, { axis: 1 }), [0, -0.34, 0]), place(chunk(2.5, 1.5, 0.12, { seed: 4, arch: 0.3 }), [0, 0.2, -2.15]), place(chunk(2.5, 0.9, 0.12, { seed: 5 }), [0, -0.12, 2.15]), ...[-1, 1].flatMap((x) => [-1, 1].map((z) => place(stack([[0.06, -1.1], [0.09, -0.6], [0.07, 0.2]], 8), [x * 1.18, 0, z * 2.12])))])],
    ["sheet", merge([place(chunk(2.3, 0.3, 4.1, { amp: 0.07, freq: 1.7, r: 0.1 }), [0, -0.15, 0]), place(chunk(0.95, 0.24, 0.6, { amp: 0.06, freq: 3, r: 0.1 }), [-0.55, 0.08, -1.6]), place(chunk(0.95, 0.24, 0.6, { amp: 0.06, freq: 3, r: 0.1, seed: 4 }), [0.55, 0.08, -1.62])])],
    ["crepe", place(chunk(2.36, 0.34, 1.3, { amp: 0.05, r: 0.1 }), [0, -0.14, 1.2])],
  ];
  new Hung(ctx, b, { at: [9.0, 18.2, 2.0], yaw: 0.06, parts: bed, half: [1.18, 0.15, 2.1], rope: 9.5, spread: 0.74, weight: 3 });

  // hearthstones prised out of the chimney
  for (const [x, y, z] of [
    [4.1, 18.9, 0.2],
    [3.3, 19.7, -3.1],
    [0, 20.5, -4.0],
    [-3.4, 21.25, -3.1],
  ]) {
    const a = Math.atan2(x, z);
    b.put("stone", chunk(1.75, 0.3, 1.45, { seed: x * 3 + y, amp: 0.05, r: 0.05 }), { at: [x, y - 0.15, z], rot: [0, a, 0], solid: "hull" });
    b.put("iron", tube(line([x, y - 0.3, z], [x * 0.36, y - 0.7, z * 0.36]), 0.07, 4, 6));
  }
  floor(b, -8.7, 22, -0.6, 5.8, 7.2, "z", 14);
  const h6 = new Hive(ctx, b, { at: [-7.9, 22, 1.0], yaw: 1.9, line: "The master is at the window. He is alive. He is looking straight through me." });
  // him
  {
    const m = mat4([-11.7, 22, -0.95], [0, -Math.PI / 2, 0]);
    const add = (k: MatParts, g: G) => b.put(k, g.applyMatrix4(m));
    add("wool", stack([[0.2, 0.02, 0.17], [0.21, 0.9, 0.18], [0.24, 1.5, 0.19], [0.32, 2.2, 0.21], [0.36, 2.5, 0.19], [0.14, 2.72, 0.12]], 18, { amp: 0.08, tint: [2.2, 1.7, 1.3] }));
    for (const x of [-1, 1]) add("wool", tube(spline([[x * 0.34, 2.5, 0], [x * 0.46, 1.9, 0.06], [x * 0.34, 1.42, 0.2]]), (t) => lerp(0.13, 0.08, t), 12, 9, { amp: 0.1, tint: [2.2, 1.7, 1.3] }));
    add("linen", stack([[0.13, 2.7], [0.12, 2.82]], 14));
    add("clay", merge([place(chunk(0.32, 0.42, 0.36, { r: 0.15, amp: 0.02, freq: 5 }), [0, 3.02, 0.02], [0.1, 0, 0]), place(chunk(0.09, 0.14, 0.09, { r: 0.04 }), [0.34, 1.36, 0.22]), place(chunk(0.09, 0.14, 0.09, { r: 0.04 }), [-0.34, 1.36, 0.22])]));
    add("straw", place(chunk(0.35, 0.2, 0.38, { r: 0.09, amp: 0.04, freq: 6, tint: [0.35, 0.32, 0.3] }), [0, 3.2, -0.02]));
    b.solid(place(chunk(0.8, 3, 0.6, { r: 0.1, amp: 0 }), [0, 1.5, 0]).applyMatrix4(m), "hull");
  }
  // the cradle
  b.put("darkwood", merge([place(chunk(1.3, 0.5, 0.7, { taper: 1.15 }), [0, 0.42, 0]), place(chunk(0.08, 0.95, 0.72, {}), [-0.68, 0.6, 0]), ...[-0.45, 0.45].map((x) => tube(spline([[x, 0.18, -0.55], [x, 0.05, 0], [x, 0.18, 0.55]]), 0.05, 8, 6))]), { at: [-10.2, 22, -3.3], rot: [0, 0.5, 0], solid: "hull" });
  b.put("sheet", chunk(1.15, 0.2, 0.62, { amp: 0.06, freq: 4, r: 0.08 }), { at: [-10.2, 22.72, -3.3], rot: [0, 0.5, 0] });
  floor(b, -2.6, 23, -9.5, 5, 4.2, "x", 17);
  const door = new Door(ctx, b, [-2.6, 23, -10.7], 0);

  /* ---- everything else on threads, all the way round ---- */
  const ceil = Y1 - 1.4;
  const hang = (at: P3, parts: [MatParts, G][], rot: P3, eyes: P3[]) => {
    const m = mat4(at, rot);
    parts.forEach(([k, g]) => b.put(k, g.applyMatrix4(m)));
    for (const e of eyes) {
      const p = v3(...e).applyMatrix4(m),
        q = v3(p.x + (r() - 0.5) * 0.6, ceil, p.z + (r() - 0.5) * 0.6);
      b.strings.add(() => p, () => q);
    }
  };
  const E: P3[] = [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5]];
  for (const [at, rot] of [
    [[5.6, 7.2, 4.6], [0.4, 1, 0.3]],
    [[-5.4, 3.8, 5.6], [0.2, 2.6, -0.5]],
    [[5.2, 16.4, -5.6], [-0.5, 0.4, 0.4]],
    [[-5.2, 14.8, -4.4], [0.9, 1.7, 0.2]],
    [[2.2, 24.6, 6.2], [0.2, 3.4, 0.6]],
    [[-3.4, 18.8, 6.0], [-0.3, 5, 0.5]],
    [[10.6, 9.6, -8.6], [0.4, 0.3, -0.4]],
  ] as [P3, P3][])
    hang(at, chairParts(at[0]), rot, E);
  for (let i = 0; i < 46; i++) {
    const a = r() * TAU,
      k = 4.4 + r() * 7.4,
      y = -2 + r() * 27,
      at: P3 = [Math.cos(a) * k, y, Math.sin(a) * k];
    if (Math.abs(at[0]) < 2.6 && Math.abs(at[2]) < 2.6) continue;
    const kind = i % 4;
    const g: [MatParts, G][] = kind === 0 ? [["plate", place(stack([[0.14, 0], [0.18, 0.012], [0.29, 0.05], [0.28, 0.06], [0.17, 0.024], [0.01, 0.02]], 20), [0, -0.05, 0])]] : kind === 1 ? [["brass", merge([stack([[0.12, -0.05], [0.05, 0], [0.03, 0.14], [0.05, 0.2], [0.06, 0.22]], 12), place(torus(0.09, 0.01, 6, 14), [0, 0.02, 0.1])])]] : kind === 2 ? [["boot", merge([chunk(0.42, 0.09, 0.3, { r: 0.02, seed: i }), place(chunk(0.4, 0.06, 0.28, { r: 0.01, tint: [18, 17, 14] }), [0.012, 0, 0])])]] : [["plate", merge([stack([[0.05, -0.08], [0.09, -0.05], [0.115, 0.02], [0.12, 0.07], [0.1, 0.066], [0.02, -0.02]], 14), place(sphere(0.02), [0, 0.07, 0])])]];
    hang(at, g, [(r() - 0.5) * 1.6, r() * 6, (r() - 0.5) * 1.6], [[0, 0.05, 0]]);
  }
  for (const [x, y, z] of [
    [-12.4, 1.2, 8.4],
    [12.4, 9.0, 3.2],
    [-3.0, 0.02, 10.9],
    [3.1, 0.02, 11.2],
    [-5.6, 6.92, -10.3],
    [6.6, 13.32, 10.6],
    [-11.1, 22.02, 2.4],
    [-4.7, 23.02, -11.1],
    [-0.5, 23.02, -11.1],
    [11.2, 3.77, -5.2],
  ])
    b.candle([x, y, z], 0.34 + r() * 0.2, 2.4, 1850);
  crepeStrips(b, Array.from({ length: 34 }, (_, i) => [Math.cos(i * 2.4) * (3.2 + (i % 7) * 1.35), 4 + ((i * 5.3) % 24), Math.sin(i * 2.4) * (3.2 + (i % 5) * 1.75)] as P3), 2.1);

  return { hives: [h4, h5, h6], door };
}
type MatParts = Parameters<Builder["put"]>[0];

let awake = 0;
export const stairs: Reel = {
  name: "The Stairs",
  card: "The house has been listening to its own walls since Thursday.",
  start: [0, 0.1, 9.0],
  yaw: Math.PI,
  killY: -7,
  surface: "wood",
  gi: { min: [-13, -8, -13], max: [13, 29, 13], res: [14, 20, 14], gain: 1.15 },
  sun: { dir: SUN, K: 5400, I: 13, span: 17 },
  sky: (d, o) => {
    const k = 0.5 + 0.9 * clamp(d.y + 0.2);
    o.setRGB(0.92 * k, 1.0 * k, 1.12 * k);
  },
  clear: 0xaab4bc,
  look: {
    exposure: 1.5,
    bloom: 0.085,
    halation: 0.2,
    vignette: 0.6,
    grain: 0.085,
    ao: 0.95,
    grade: { gamma: [1.32, 1.27, 1.34], gain: [1.0, 1.03, 0.95], sat: 1.05, toe: [0.82, 1.02, 0.98], shoulder: [1.02, 1.01, 0.9], base: [0.012, 0.016, 0.014] },
    fog: { air: 0.021, ground: 0.09, base: -7, falloff: 0.55, noise: 0.55, g: 0.42, far: 42, sky: 0.5, ambient: 0.75, sun: 1, albedo: [0.95, 0.97, 0.92] },
  },
  wind: [0.06, 0.04],
  windSound: 0.45,
  motes: { count: 1100, box: [13, 10, 13], drift: [0.05, -0.045, 0.03], size: 0.0115, albedo: [1, 0.97, 0.88], sun: 0.4 },
  build,
  open: (s) => {
    s.suit.vanish();
    s.suit.constrain = (p) => {
      const k = Math.hypot(p.x, p.z);
      if (k < 4.3) {
        // walk round the chimney rather than through it
        const a = Math.atan2(p.z, p.x) + 0.02;
        p.x = Math.cos(a) * 4.3;
        p.z = Math.sin(a) * 4.3;
      }
      p.x = clamp(p.x, -11.6, 11.6);
      p.z = clamp(p.z, -11.6, 11.6);
    };
    awake = 0;
  },
  onTold: (s) => {
    if (s.told === 1) s.suit.put(v3(-0.6, 0, 9.4), 0.6);
  },
  onRespawn: (s, p) => {
    if (s.told > 0) s.suit.put(v3(-p.x, p.y - 6, -p.z), 0);
    awake = 0;
  },
  script: (s, dt) => {
    if (s.told < 1 || s.suit.mode === "gone") return;
    // it has no eyes: it goes where the noise was
    awake = damp(awake, s.hum > 0.16 ? 1 : 0, s.hum > 0.16 ? 3 : 0.45, dt);
    s.suit.mode = "hunt";
    if (s.hum > 0.16) s.suit.target.copy(s.player.pos);
    s.suit.speed = awake * (1.1 + 2.7 * s.hum);
  },
};
