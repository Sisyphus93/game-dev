import { Mesh, Vector3 } from 'three';
import { TAU, kelvinWB } from '../core/math';
import { LY, lathe, rbox, toBuffer, type Surf } from '../geo/kit';
import { Basin, ClothPanel, Exit, Hint, RopeBoard, Siblings, SwingLamp, WitnessCone } from '../actors/entities';
import type { StageDef } from '../types';
import { T, V3, type StageKit } from './kit';

type Side = 'S' | 'E' | 'N' | 'W';

/** II. The drying loft: a square atrium walled with ware-racks. Climb the four sides like a stair with the middle missing. */
export function leather(k: StageKit): StageDef {
  const wood: Surf = { l: LY.WOOD, c: [0.82, 0.76, 0.68] }, wood2: Surf = { l: LY.WOOD, c: [0.6, 0.55, 0.5] };
  for (let i = 0; i < 10; i++) k.slab(-17.1 + i * 3.8, 0.02 * (i % 3), 0, 3.74, 38, { l: LY.WOOD, h: 0.8, seg: 1.3, dents: 0, amp: 0.03, c: [0.5, 0.48, 0.46], wet: 0.25 });
  // plaster shell, brick to waist height
  const wall = (x: number, z: number, ry: number, i: number) => {
    k.add(rbox(39, 40, 1, { r: 0.1, seg: 2.2, amp: 0.16, seed: 60 + i }), T(x, 20, z, ry), { l: LY.PLASTER, c: [0.52, 0.55, 0.5] });
    k.add(rbox(39, 3.2, 1.3, { r: 0.1, seg: 1.8, amp: 0.1, seed: 70 + i }), T(x * 0.99, 1.5, z * 0.99, ry), { l: LY.BRICK, c: [0.75, 0.8, 0.75] });
  };
  wall(0, -19.2, 0, 0); wall(0, 19.2, 0, 1); wall(19.2, 0, Math.PI / 2, 2); wall(-19.2, 0, Math.PI / 2, 3);
  k.add(rbox(40, 1, 40, { r: 0.1, seg: 3, amp: 0.2 }), T(0, 41, 0), wood2, { ghost: true });
  for (let i = -2; i <= 2; i++) k.add(rbox(38, 1.1, 0.9, { r: 0.08, seg: 1.2, amp: 0.05, seed: i + 9 }), T(0, 38.6, i * 7.6), wood2);

  // ------------------------------------------------ racks
  const put = (s: Side, along: number, depth: number): [number, number, number] => s === 'S' ? [along, depth, 0] : s === 'N' ? [along, -depth, 0] : s === 'E' ? [depth, along, Math.PI / 2] : [-depth, along, Math.PI / 2];
  const shelf = (s: Side, y: number, a0: number, a1: number) => {
    const L = a1 - a0, c = (a0 + a1) / 2;
    for (let i = 0; i < 3; i++) { const [x, z, ry] = put(s, c + (i - 1) * 0.12, 11.86 + i * 1.7); k.slab(x, y - (i === 1 ? 0.015 : 0), z, L + (i % 2) * 0.3, 1.62, { ry, h: 0.32, l: LY.WOOD, dents: 0, amp: 0.025, seg: 0.6, c: wood.c }); }
    for (let a = a0 + 0.6; a <= a1; a += Math.max(3, (L - 1.2) / Math.max(1, Math.round((L - 1.2) / 5)))) { const [x, z, ry] = put(s, a, 13.6); k.slab(x, y - 0.32, z, 0.4, 5.1, { ry, h: 0.42, l: LY.WOOD, dents: 0, amp: 0.02, c: wood2.c }); }
  };
  const pots = ['jar', 'bowl', 'jug', 'cup', 'bottle', 'plates'] as const;
  for (const s of ['S', 'E', 'N', 'W'] as Side[]) {
    for (const a of [-15.5, -5.2, 5.2, 15.5]) for (const d of [11.05, 16.4]) { const [x, z] = put(s, a, d); k.add(rbox(0.46, 38, 0.46, { r: 0.06, seg: 1.6, amp: 0.03, seed: a + d }), T(x, 19, z), wood2); }
    for (let lv = 0; lv < 11; lv++) {
      const y = 1.7 + lv * 3.15, [x, z, ry] = put(s, 0, 17.5);
      k.slab(x, y, z, 35, 1.9, { ry, h: 0.24, l: LY.WOOD, dents: 0, amp: 0.03, seg: 1.4, c: wood2.c });
      for (let i = 0; i < 9; i++) {
        if (k.rng() < 0.16) continue;
        const [px, pz] = put(s, -15.4 + i * 3.7 + k.rng() * 1.6, 17.4 + (k.rng() - 0.5) * 0.4);
        k.pot(pots[Math.floor(k.rng() * 6)], T(px, y, pz, k.rng() * TAU, 0, 0, 0.75 + k.rng() * 0.75), { l: k.rng() < 0.45 ? LY.WET : LY.DRY, c: k.rng() < 0.5 ? [1.3, 1.2, 1.05] : [0.86, 0.8, 0.72] }, { collide: false });
      }
    }
  }

  // ------------------------------------------------ the climb
  k.plank(V3(-4, 0.05, 3), V3(-4, 2.62, 11.4), 1.9);
  shelf('S', 2.6, -12, 2);
  k.ent(new RopeBoard(k, 5.4, 3.5, 13.1, 2.5, 2.5, { len: 12 }));
  k.ent(new RopeBoard(k, 9.1, 4.4, 12.3, 2.4, 2.4, { len: 12 }));
  shelf('E', 5.2, -14.6, 9);
  k.ent(new RopeBoard(k, 8.7, 6.3, -9.1, 2.5, 2.5, { len: 13 }));
  shelf('N', 7.8, -9, 6.6);
  k.coil([V3(-7.4, 7.24, -13.0), V3(-9.6, 7.4, -13.5), V3(-12.2, 8.4, -12.9), V3(-13.6, 9.4, -10.4), V3(-13.4, 9.66, -7.9)], 0.55, { l: LY.WET, c: [1.5, 1.35, 1.15] });
  shelf('W', 10.2, -9.2, 9);
  k.plank(V3(-11.3, 10.22, 0), V3(-4.7, 10.95, 0), 1.15);
  k.ent(new RopeBoard(k, -1.2, 11.7, 0, 3.0, 3.0, { len: 17, mass: 5 }));
  // lamp-ring in the middle of the air
  k.bat(3.9, 12.3, -0.4, 1.55, { h: 0.4, l: LY.IRON });
  for (let i = 0; i < 3; i++) { const a = i * 2.09 + 0.5; k.rope(V3(3.9 + Math.cos(a) * 0.6, 38, -0.4 + Math.sin(a) * 0.6), V3(3.9 + Math.cos(a) * 1.35, 12.2, -0.4 + Math.sin(a) * 1.35), 0, 0.06, { l: LY.IRON }); }
  k.ent(new RopeBoard(k, 5.6, 12.5, 4.2, 2.4, 2.4, { len: 17 }));
  k.ent(new RopeBoard(k, 5.0, 12.6, 8.2, 2.3, 2.3, { len: 17 }));
  shelf('S', 12.6, -5, 12.6);
  k.slab(14, 13.9, 9.3, 2.1, 1.9, { l: LY.WOOD, h: 0.4, dents: 0 });
  shelf('E', 15.4, -12, 6);
  const helix: Vector3[] = [V3(12.6, 14.85, -7.2), V3(11.2, 14.85, -7.6)];
  for (let i = 0; i <= 9; i++) { const a = (i / 9) * Math.PI * 1.5; helix.push(V3(7.4 + Math.cos(a) * 2.8, 14.92 + i * 0.325, -8.1 + Math.sin(a) * 2.8)); }
  helix.push(V3(8.4, 17.86, -12.4));
  k.coil(helix, 0.56, { l: LY.WET, c: [1.5, 1.35, 1.15] });
  shelf('N', 18.4, -10.4, 10);
  k.slab(-5.8, 19.7, -14.0, 1.9, 1.9, { l: LY.WOOD, h: 1.3, dents: 2 });
  k.add(lathe([[0, 0], [1.0, 0], [1.4, 0.5], [1.55, 1.2], [1.4, 2.0], [1.5, 2.2], [1.62, 2.32], [1.6, 2.46], [1.1, 2.5], [0, 2.5]], { seg: 30, amp: 0.03, dents: 5, dentR: 0.5 }), T(-8.9, 18.4, -13.4), { l: LY.DRY, c: [0.95, 0.88, 0.78] });
  shelf('W', 21.6, -10, 9.4);
  k.slab(-18.4, 21.6, 4.6, 3.6, 3.4, { l: LY.WOOD, h: 0.4, dents: 0 });
  k.ent(new Exit(k, V3(-16.6, 21.6, 4.6), Math.PI / 2, 4600));

  // ------------------------------------------------ in the way
  // storage jar on its side: walk in
  k.add(lathe([[0, 0], [1.4, 0], [1.95, 0.5], [2.08, 1.6], [2.0, 3.2], [1.82, 4.3], [1.78, 4.8], [1.9, 5.1], [1.72, 5.14], [1.58, 4.8], [1.62, 4.2], [1.8, 3.2], [1.86, 1.6], [1.66, 0.6], [1.1, 0.24], [0, 0.24]], { seg: 40, amp: 0.03, rings: 0.012, seed: 5 }), T(13.5, 7.12, -14.4, 0, Math.PI / 2), { l: LY.WET, c: [1.55, 1.4, 1.2] });
  const obst: [Side, number, number, number, 'jar' | 'jug' | 'bottle' | 'saggar' | 'plates', number][] = [['S', -9, 14.6, 2.6, 'jar', 1.3], ['S', -10.8, 13.4, 2.6, 'jug', 1.2], ['S', -0.6, 15.2, 2.6, 'bottle', 1.3], ['E', 1.4, 15.0, 5.2, 'jar', 1.2], ['E', -4, 15.2, 5.2, 'saggar', 0.8], ['N', 4, 15.2, 7.8, 'jug', 1.3], ['N', -2.4, 14.9, 7.8, 'jar', 1.4], ['N', -4.6, 15.3, 7.8, 'bottle', 1.2], ['W', 7, 14.8, 10.2, 'jar', 1.4], ['W', 3.6, 15.4, 10.2, 'plates', 0.9], ['S', 1.2, 15.0, 12.6, 'jar', 1.4], ['S', -2.8, 14.2, 12.6, 'bottle', 1.5], ['E', 2.6, 15.0, 15.4, 'jug', 1.4], ['E', -3.2, 15.3, 15.4, 'saggar', 0.9], ['N', 0.6, 15.3, 18.4, 'jar', 1.2], ['W', -2, 15.1, 21.6, 'jar', 1.3], ['W', -6.6, 14.6, 21.6, 'bottle', 1.5]];
  for (const [s, a, d, y, kind, sc] of obst) { const [x, z] = put(s, a, d); k.pot(kind, T(x, y, z, k.rng() * TAU, 0, 0, sc), { l: k.rng() < 0.5 ? LY.WET : LY.DRY, c: [1.2, 1.1, 0.95] }); }
  for (const [s, a, y, h] of [['E', 4.4, 5.2, 4.3], ['E', -1.4, 5.2, 4.3], ['N', 1.4, 7.8, 4.4], ['S', 6.6, 12.6, 4.4], ['E', 1.0, 15.4, 4.4], ['N', -1.6, 18.4, 4.2], ['W', -4.4, 21.6, 4.4]] as [Side, number, number, number][]) {
    const [x0, z0] = put(s, a, 11.5), [x1, z1] = put(s, a + 0.2, 16.0);
    k.ent(new ClothPanel(k, V3(x0, y + h, z0), V3(x1, y + h, z1), h - 0.12, { c: [1.25, 1.2, 1.05], nx: 12, ny: 14, wind: 0.7 }));
    k.rope(V3(x0, y + h + 0.05, z0), V3(x1, y + h + 0.05, z1), 0.02, 0.07);
  }
  // long drapes down the shaft
  k.ent(new ClothPanel(k, V3(-7.8, 33, 7.4), V3(-3.4, 33, 9.6), 12, { nx: 10, ny: 20, wind: 1.4 }));
  k.ent(new ClothPanel(k, V3(4.2, 35, -4.4), V3(7.4, 35, -2.0), 11, { nx: 9, ny: 18, wind: 1.4 }));
  for (const [x, z] of [[-6.4, -6], [6.6, 1.6], [-7, 3.4], [1.6, 7], [-1.8, -8.4], [9.6, -3]]) k.rope(V3(x, 38, z), V3(x + (k.rng() - 0.5), 1 + k.rng() * 8, z + (k.rng() - 0.5)), 0.01, 0.09);
  for (let i = 0; i < 26; i++) k.pot(pots[i % 6], T((k.rng() - 0.5) * 30, 0.02, (k.rng() - 0.5) * 30, k.rng() * TAU, i % 4 ? 0 : 1.5, 0, 0.8 + k.rng() * 0.7), { l: i % 2 ? LY.WET : LY.DRY, c: [1.1, 1, 0.9] });

  // window behind the east racks
  k.root.add(new Mesh(toBuffer(rbox(0.2, 9, 8, { r: 0.02, seg: 4, amp: 0 }), { l: LY.PLASTER }), k.mats.lit(kelvinWB(7200, 3700), 2.2)).translateX(18.6).translateY(25).translateZ(-1));
  for (let i = 0; i < 5; i++) k.add(rbox(0.3, 9.2, 0.26, { r: 0.04, seg: 2, amp: 0.01 }), T(18.4, 25, -5 + i * 2), wood2, { collide: false });
  k.light(V3(15.4, 26, -1), 7200, 150, 30, { gi: true });

  k.ent(new SwingLamp(k, V3(1, 33.4, 1), 6.4, 3.4, true));
  k.ent(new Siblings(k, [
    { p: [-7.4, 2.6, 15], yaw: Math.PI, pose: 0 }, { p: [15, 5.2, -7.2], yaw: -1.6, pose: 2 }, { p: [-6.6, 7.8, -14.9], yaw: 0.2, pose: 1 },
    { p: [-15, 10.2, 1.8], yaw: 1.5, pose: 0 }, { p: [-15.1, 10.2, 5.2], yaw: 1.6, pose: 2 }, { p: [10.8, 12.6, 15], yaw: Math.PI, pose: 0 }, { p: [15, 15.4, -9.6], yaw: -1.5, pose: 1 }, { p: [7.4, 18.4, -15], yaw: 0, pose: 0 }, { p: [-14.9, 21.6, 0.4], yaw: 1.5, pose: 2 },
  ], false));

  k.ent(new Basin(k, V3(-9, 0.03, 2.4), 0.3));
  k.ent(new Basin(k, V3(13.4, 5.2, 7.0), Math.PI));
  k.ent(new Basin(k, V3(-13.6, 10.2, -4.4), 0));
  k.ent(new Basin(k, V3(9.0, 12.6, 14.0), Math.PI / 2));
  k.ent(new Basin(k, V3(4.6, 18.4, -13.8), -Math.PI / 2));
  k.ent(new WitnessCone(k, 0, V3(13.5, 5.3, -12.4), 'The first one cracked at the neck. She said sorry to it.', 0));
  k.ent(new WitnessCone(k, 1, V3(4.2, 12.3, -0.6), "She can't see you. She works by feel. She always did, after.", 1.4));
  k.ent(new WitnessCone(k, 2, V3(-8.9, 20.9, -13.6), "Keep still when she's near. A thing that doesn't move is finished.", 0.4));
  k.ent(new Hint(V3(-9, 0, 0), 4, 'She feels footfalls. When a shadow gathers under you, get out of it. Then stand still.'));

  return {
    spawn: { p: V3(-9, 0.1, -1.6), yaw: 0.4 }, killY: -4,
    route: [
      { p: [-4, 0.1, 2.4] }, { p: [-4, 2.6, 12.2] }, { p: [1.4, 2.6, 13.2] }, { p: [5.4, 3.5, 13.1], a: 'jump' }, { p: [9.1, 4.4, 12.3], a: 'jump' }, { p: [12.2, 5.2, 7.8], a: 'jump' }, { p: [12.6, 5.2, -7.6] },
      { p: [13.5, 5.4, -10.8], a: 'jump', r: 0.7 }, { p: [12.4, 5.2, -7.4], r: 0.7 }, { p: [11.4, 5.2, -8.2] }, { p: [8.7, 6.3, -9.1], a: 'jump' }, { p: [5.4, 7.8, -12.4], a: 'jump' }, { p: [-7.6, 7.8, -12.9] }, { p: [-9.8, 8, -13.5], r: 0.45 }, { p: [-12.2, 8.95, -12.9], r: 0.45 }, { p: [-13.5, 9.95, -10.2], r: 0.45 }, { p: [-12.6, 10.2, -6.6] },
      { p: [-11.4, 10.2, 0] }, { p: [-5.2, 10.9, 0], r: 0.4 }, { p: [-1.2, 11.7, 0], a: 'jump' }, { p: [3.6, 12.3, -0.4], a: 'jump' }, { p: [5.6, 12.5, 4.2], a: 'jump' }, { p: [5.0, 12.6, 8.2], a: 'jump' }, { p: [5.6, 12.6, 12.2], a: 'jump' }, { p: [12, 12.6, 12] }, { p: [14, 13.9, 9.3], a: 'jump' }, { p: [13, 15.4, 5], a: 'jump' }, { p: [12.4, 15.4, -7.2] },
      { p: [10.1, 15.5, -8.1], r: 0.5 }, { p: [9.38, 15.95, -6.1], r: 0.5 }, { p: [7.4, 16.4, -5.3], r: 0.5 }, { p: [5.4, 16.8, -6.1], r: 0.5 }, { p: [4.6, 17.2, -8.1], r: 0.5 }, { p: [5.4, 17.7, -10.1], r: 0.5 }, { p: [8, 18.4, -12.6], r: 0.8 },
      { p: [-3.8, 18.4, -13] }, { p: [-5.8, 19.7, -14], a: 'jump' }, { p: [-8.6, 20.9, -12.6], a: 'jump' }, { p: [-12, 21.6, -9], a: 'jump' }, { p: [-13, 21.6, 4.6] }, { p: [-15.2, 21.6, 4.6] }, { p: [-16.8, 21.6, 4.6], r: 0.6 },
    ],
    env: {
      wb: 3700,
      key: { pos: V3(1, 32.8, 1), target: V3(1, 0, 1), K: 2700, I: 1650, angle: 1.03, pen: 0.45, cookie: 'lamp', near: 1.8, far: 56 },
      sky: { up: [0.02, 0.018, 0.015], side: [0.02, 0.018, 0.015], down: [0.01, 0.01, 0.01] }, dome: false,
      fog: { density: 0.019, base: 0, falloff: 0.015, g: 0.35, tint: [1, 0.96, 0.86] },
      exposure: 1.3, look: { lo: [0.86, 1.08, 1.0], hi: [1.08, 1.0, 0.86], sat: 0.96, con: 1.1, fade: 0.012 },
      gi: { min: V3(-18.4, 0.5, -18.4), max: V3(18.4, 38, 18.4), cell: 2.45, gain: 1.15 },
      dust: 0.35, dustTint: [0.6, 0.55, 0.47], wetY: -99, reverb: { len: 1.7, tone: 3000, wet: 0.24 }, bed: 'loft',
      maker: { gain: 1, presses: 4, gap: 1.15, tell: 1.0 },
    },
  };
}
