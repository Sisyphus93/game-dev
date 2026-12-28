import { TAU } from '../core/math';
import { LY, lathe, rbox, tube, type Surf } from '../geo/kit';
import { box, cone, gable, smax, smin, surfaceNets } from '../geo/sdf';
import { noise3 } from '../core/math';
import { Basin, Crumble, Exit, Hint, Siblings, WitnessCone } from '../actors/entities';
import type { StageDef, Step } from '../types';
import { T, V3, house, type StageKit } from './kit';

const CH: [number, number, number] = [0.98, 0.95, 0.89];

/** III. The model village: three turntables in white daylight. She made it a town. She made it neighbours. */
export function bonedry(k: StageKit): StageDef {
  const chalk: Surf = { l: LY.DRY, c: CH, sss: 0.08, v: 0.14 }, chalk2: Surf = { l: LY.DRY, c: [0.84, 0.8, 0.72], sss: 0.08, v: 0.2 };
  const A = V3(0, 0, 18), Bc = V3(-26, 3.4, -2), C = V3(3, 6.5, -22);
  k.bat(A.x, 0, A.z, 12.5, { h: 1.5, l: LY.DRY, c: CH, stem: -26, stemR: 3 });
  k.bat(Bc.x, 3.4, Bc.z, 10, { h: 1.4, l: LY.DRY, c: CH, stem: -26, stemR: 2.6 });
  k.bat(C.x, 6.5, C.z, 11.8, { h: 1.6, l: LY.DRY, c: CH, stem: -26, stemR: 3 });

  // ------------------------------------------------ first table
  k.add(house(4.4, 3.1, 4.6, 1.9, { seed: 1, chimney: true }), T(-6.4, 0, 20.4, 0.7), chalk);
  k.add(house(4.4, 2.3, 4.2, 1.6, { seed: 2 }), T(6.4, 0, 20.6, -2.6), chalk2);
  k.add(house(4.6, 3.8, 4.6, 2.2, { seed: 3 }), T(5.4, 0, 13.0, Math.PI / 2 + 0.08), chalk);
  k.add(house(3.8, 3, 4, 1.8, { seed: 4, lean: -0.02 }), T(-6.8, 0, 12.2, 1.25), chalk2);
  k.slab(9.7, 1.3, 17.6, 1.9, 1.7, { l: LY.DRY, c: CH, h: 1.4, ry: 0.4 });
  k.add(lathe([[1.35, -0.1], [1.35, 0.7], [1.3, 0.85], [1.05, 0.85], [1.02, 0.1], [0, 0.08]], { seg: 24, amp: 0.05, dents: 4, dentR: 0.3 }), T(-0.4, 0, 16.4), chalk);
  for (const s of [-1, 1]) k.add(rbox(0.2, 2.3, 0.2, { r: 0.05, seg: 0.4, amp: 0.02 }), T(-0.4 + s * 1.15, 1.1, 16.4), chalk2);
  k.add(rbox(2.9, 0.22, 0.24, { r: 0.05, seg: 0.4, amp: 0.02 }), T(-0.4, 2.3, 16.4), chalk2);

  // ------------------------------------------------ second table: the ring
  k.add(house(3.9, 3.2, 4.2, 1.8, { seed: 5, chimney: true }), T(-32.0, 3.4, -4.8, 1.0), chalk);
  k.add(house(3.7, 2.6, 3.8, 1.7, { seed: 6 }), T(-27.4, 3.4, -8.9, 0.25), chalk2);
  k.add(house(3.9, 2.9, 4, 1.8, { seed: 7, lean: 0.02 }), T(-31.6, 3.4, 3.6, 2.2), chalk);

  // ------------------------------------------------ third table: the church
  k.add(house(6.4, 5.0, 9.2, 3.0, { seed: 8 }), T(4.5, 6.5, -21.4, 0), chalk);
  const tw = surfaceNets((x, y, z) => {
    let d = box(0, 6, 0, 2.2, 6.4, 2.2, 0.15)(x, y, z);
    d = smax(d, -box(0, 8.6, 0, 0.45, 0.9, 3, 0.2)(x, y, z), 0.08); d = smax(d, -box(0, 8.6, 0, 3, 0.9, 0.45, 0.2)(x, y, z), 0.08);
    d = smin(d, box(0, 11.9, 0, 2.6, 0.24, 2.6, 0.1)(x, y, z), 0.12);
    for (const [a, b] of [[2.1, 2.1], [-2.1, 2.1], [2.1, -2.1], [-2.1, -2.1]]) d = smin(d, box(a, 13.6, b, 0.32, 2.0, 0.32, 0.08)(x, y, z), 0.12);
    const cap = Math.max(cone(0, 15.2, 0, 0, 20.4, 0, 3.0, 0.1)(x, y, z) * 0.8, 15.3 - y);
    d = smin(d, smax(cap, -box(0, 14.9, 0, 1.7, 0.9, 1.7)(x, y, z), 0.1), 0.12);
    return d + noise3(x * 0.8, y * 0.8, z * 0.8) * 0.09 + noise3(x * 2.6, y * 2.6, z * 2.6) * 0.03;
  }, [-3.6, -0.6, -3.6], [3.6, 21, 3.6], 0.2);
  k.add(tw, T(4.5, 6.5, -29.8), chalk);
  const L: [number, number, number, boolean][] = [[7.7, 7.85, -28.5, false], [7.7, 9.25, -31.2, false], [5.2, 10.65, -33.1, true], [2.0, 12.05, -32.6, false], [1.3, 13.45, -29.7, true], [1.5, 14.85, -26.9, false], [4.4, 16.25, -26.5, true], [7.7, 17.5, -28.2, false]];
  L.forEach(([x, y, z, soft], i) => { if (soft) k.ent(new Crumble(k, x, y, z, 1.9, 1.8, { h: 0.42, n: 11, hold: 0.8 })); else k.slab(x, y, z, 1.9, 1.8, { l: LY.DRY, c: CH, h: 0.46, seed: 200 + i }); });

  // ------------------------------------------------ between tables
  const cr = (x: number, y: number, z: number, s: number, ry: number) => k.ent(new Crumble(k, x, y, z, s, s, { ry, n: 14 }));
  cr(-12.6, 1.1, 8.35, 2.2, 0.65); cr(-15.4, 2.3, 6.2, 2.2, 0.65);
  k.slab(-15.0, 4.3, -9.65, 2.5, 2.4, { l: LY.DRY, c: CH, ry: -0.6, h: 0.8 }); cr(-9.3, 5.3, -13.5, 2.5, -0.6);
  k.add(rbox(0.5, 30, 0.5, { r: 0.1, seg: 1.4, amp: 0.05 }), T(-15.0, -11.5, -9.65), { l: LY.IRON });

  // the kiln stands over all of it
  const kx = 4.5, kz = -62.5;
  k.add(lathe([[21, -28], [20.2, -10], [19.6, 4], [19.3, 16], [18.6, 24], [16, 33], [12, 42], [8.8, 50], [7.6, 57], [8.2, 60], [7.4, 60.2], [6.8, 57]], { seg: 72, amp: 0.2, seed: 6 }), T(kx, 0, kz), { l: LY.BRICK, c: [1.15, 1.05, 0.98] });
  for (const y of [6, 14.5, 25, 36]) { const r = y < 20 ? 19.7 : y < 30 ? 18.5 : 14.9, p = []; for (let i = 0; i < 20; i++) p.push(V3(kx + Math.cos((i / 20) * TAU) * r, y, kz + Math.sin((i / 20) * TAU) * r)); k.add(tube(p, 0.28, { closed: true, rad: 7, seg: 60, amp: 0.02 }), null, { l: LY.IRON }, { collide: false }); }
  k.plank(V3(4.5, 18.55, -31.8), V3(4.5, 17.0, -39.2), 1.7);
  k.slab(4.5, 17, -41.2, 7, 4.6, { l: LY.BRICK, h: 1.2, dents: 2 });
  k.ent(new Exit(k, V3(4.5, 17, -42.4), 0, 1900));

  // ------------------------------------------------ props around every rim
  const rim = (cx: number, y: number, cz: number, R: number, n: number) => k.ring(n, R * 0.72, R * 0.95, (x, z, a, i) => {
    if (i % 4 === 0) k.add(rbox(1.5 + k.rng(), 0.7 + k.rng() * 0.4, 0.34, { r: 0.08, seg: 0.3, amp: 0.05, dents: 3, dentR: 0.25, seed: i + cx }), T(x, y + 0.3, z, -a + Math.PI / 2), chalk);
    else k.pot(i % 3 ? 'crumb' : 'peg', T(x, y + (i % 3 ? 0.06 : 0.6), z, k.rng() * TAU, 0, (k.rng() - 0.5) * 0.3, 0.8 + k.rng()), { l: LY.DRY, c: CH }, { collide: i % 3 === 0 });
  }, cx, cz);
  rim(A.x, 0, A.z, 12.5, 34); rim(Bc.x, 3.4, Bc.z, 10, 28); rim(C.x, 6.5, C.z, 11.8, 32);
  // the bench, a long way down, and her tools standing round it
  k.slab(0, -26, -14, 150, 120, { l: LY.WOOD, h: 1, seg: 9, dents: 0, c: [0.7, 0.66, 0.6] });
  const tool = (x: number, z: number, h: number, lean: number, ry: number, l: number, r: number) => k.add(tube([V3(0, -28, 0), V3(0.3, -28 + h * 0.5, 0), V3(0, -28 + h, 0)], (t) => r * (0.8 + 0.5 * Math.sin(t * 7)), { rad: 12, amp: 0.05, seg: 26 }), T(x, 0, z, ry, lean), { l, c: [0.9, 0.84, 0.76] }, { collide: false });
  tool(-44, 24, 74, 0.12, 0.3, LY.WOOD, 1.6); tool(-39, 30, 66, -0.14, 1.2, LY.WOOD, 1.2); tool(36, 12, 70, 0.1, 2.4, LY.WOOD, 1.8); tool(41, 18, 60, -0.1, 0.9, LY.IRON, 0.8); tool(-46, -30, 80, 0.06, 0.5, LY.WOOD, 2.2); tool(34, -34, 74, -0.08, 2.0, LY.IRON, 1.0); tool(18, 44, 58, 0.14, 0.2, LY.WOOD, 1.3); tool(-16, 48, 62, -0.1, 2.9, LY.WOOD, 1.5);
  for (const [x, z, s] of [[-46, 4, 13], [40, -10, 12], [-34, -44, 15], [36, 34, 11], [-30, 42, 12]]) k.pot('jug', T(x, -26, z, k.rng() * TAU, 0, 0, s * 1.9), { l: LY.WET, c: [1.6, 1.5, 1.35] }, { collide: false });
  for (const [a, b, s] of [[V3(-38, 22, 26), V3(30, 26, 8), 3], [V3(-40, 24, -26), V3(28, 27, -34), 3]] as const) {
    k.rope(a, b, s, 0.12);
    for (let i = 1; i < 9; i++) { const p = a.clone().lerp(b, i / 9), y = p.y - s * 4 * (i / 9) * (1 - i / 9) - 0.6; k.pot(i % 2 ? 'cup' : 'bottle', T(p.x, y - 0.9, p.z, k.rng() * TAU, 0, 0, 1.1), { l: LY.DRY, c: CH }, { collide: false }); }
  }

  // ------------------------------------------------ neighbours
  k.ent(new Siblings(k, [{ p: [-2.4, 0, 21.6], yaw: 2.6, pose: 0 }, { p: [-3.4, 0, 22.3], yaw: 2.2, pose: 2 }, { p: [2.2, 0, 14.0], yaw: 0.2, pose: 1 }, { p: [1.2, 0, 9.4], yaw: 0, pose: 0 }, { p: [-3.4, 0, 14.4], yaw: 1, pose: 0 }, { p: [9.4, 0, 23.2], yaw: -2.4, pose: 0 }], false));
  const ringed = [0, 1, 2, 3, 4, 5, 6].map((i) => { const a = (i / 7) * TAU + 0.2; return { p: [Bc.x + Math.cos(a) * 3.3, 3.4, Bc.z + Math.sin(a) * 3.3] as [number, number, number], yaw: Math.atan2(-Math.cos(a), -Math.sin(a)), pose: ([1, 0, 1, 2, 1, 0, 1] as const)[i] }; });
  const ring = k.ent(new Siblings(k, ringed, true));
  const yard = k.ent(new Siblings(k, [{ p: [0.2, 6.5, -15.4], yaw: 0, pose: 0 }, { p: [8.6, 6.5, -15.8], yaw: 0, pose: 1 }, { p: [-3.8, 6.5, -23.4], yaw: 0.6, pose: 0 }, { p: [10.4, 6.5, -23.6], yaw: 0, pose: 0 }], true));

  k.ent(new Basin(k, V3(0.6, 0, 26.6), Math.PI));
  k.ent(new Basin(k, V3(-19.4, 3.4, 2.4), Math.PI * 1.4));
  k.ent(new Basin(k, V3(-4.0, 6.5, -16.6), Math.PI * 0.8));
  k.ent(new WitnessCone(k, 0, V3(5.6, 5.95, 13.0), 'She gave them faces. Then she took the faces back.', 0.2));
  const c2 = k.ent(new WitnessCone(k, 1, V3(Bc.x, 3.4, Bc.z), 'None of them looked enough like her.', 1));
  k.ent(new WitnessCone(k, 2, V3(4.5, 18.55, -29.6), 'The doctor gave her the ashes in a biscuit tin. It was a small tin.', 0));
  let told = false;
  k.ent({ tick: (c) => { if (c2.got && !ring.awake) { ring.awake = yard.awake = true; c.audio.play('wake', c2.p, 1); if (!told) { told = true; c.emit({ t: 'hint', text: 'They are dry, and you are not. Watch them, or {dash} through them.' }); } } } });
  k.ent(new Hint(V3(0.6, 0, 26), 3, 'Bone dry clay breaks. Cracked slabs will not hold you for long.'));

  const route: Step[] = [
    { p: [3.6, 0, 24.6] }, { p: [8.8, 0, 23.6], r: 0.8 }, { p: [10.8, 0, 19.6], r: 0.7 }, { p: [9.7, 1.3, 17.6], a: 'jump', r: 0.6 }, { p: [7.6, 3.4, 19.8], a: 'jump', r: 0.7 }, { p: [6.0, 3.6, 18.9], r: 0.7 }, { p: [6.0, 4.6, 14.6], a: 'jump', r: 0.9 }, { p: [5.4, 6.0, 13.4], r: 0.8 },
    { p: [-1.4, 0, 12.8], r: 1.4, t: 9 }, { p: [-2.6, 0, 9.6], r: 1 }, { p: [-9.0, 0, 10.0], r: 1.0 }, { p: [-12.6, 1.1, 8.35], a: 'jump' }, { p: [-15.4, 2.3, 6.2], a: 'jump' }, { p: [-19.6, 3.4, 3.4], a: 'jump', r: 1 }, { p: [-25.3, 3.4, -1.5], r: 0.7 },
    { p: [-21.4, 3.4, -4.6], r: 1.2 }, { p: [-18.2, 3.4, -7.4], r: 0.6 }, { p: [-15.0, 4.3, -9.65], a: 'jump' }, { p: [-9.3, 5.3, -13.5], a: 'dash' }, { p: [-5.2, 6.5, -16.6], a: 'jump', r: 1.1 },
    { p: [-1.6, 6.5, -20], r: 1.2 }, { p: [-1.2, 6.5, -26.0], r: 1 }, { p: [4.4, 6.5, -26.9], r: 0.8 }, { p: [9.6, 6.5, -27.2], r: 0.8 },
    ...L.map(([x, y, z]): Step => ({ p: [x, y, z], a: 'jump', r: 0.65 })), { p: [5.6, 18.65, -29.4], a: 'jump', r: 0.9 }, { p: [4.5, 18.5, -31.8], r: 0.8 }, { p: [4.5, 17, -39.6], r: 0.7 }, { p: [4.5, 17, -41.2] }, { p: [4.5, 17, -42.8], r: 0.6 },
  ];

  return {
    spawn: { p: V3(-1.4, 0.02, 28.0), yaw: Math.PI }, killY: -13, route,
    env: {
      wb: 4600,
      key: { pos: V3(38, 54, 40), target: V3(-6, 2, -8), K: 5200, I: 21500, angle: 0.52, pen: 0.4, cookie: 'window', near: 20, far: 130 },
      sky: { up: [0.62, 0.6, 0.56], side: [0.5, 0.475, 0.43], down: [0.2, 0.185, 0.165] }, dome: true,
      fog: { density: 0.0105, base: -18, falloff: 0.026, g: 0.6, tint: [1, 0.97, 0.91] },
      exposure: 0.78, look: { lo: [0.94, 0.98, 1.05], hi: [1.04, 1.0, 0.93], sat: 0.84, con: 1.05, fade: 0.02 },
      gi: { min: V3(-38, -6, -46), max: V3(18, 28, 32), cell: 3.1, gain: 1 },
      dust: 0.55, dustTint: [0.8, 0.77, 0.71], wetY: -99, reverb: { len: 0.9, tone: 4200, wet: 0.14 }, bed: 'chalk',
      maker: { gain: 1.15, presses: 5, gap: 1.0, tell: 0.9 },
    },
  };
}

export { gable };
