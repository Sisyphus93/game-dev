import { Mesh, Quaternion, Vector3 } from 'three';
import { TAU, kelvinWB } from '../core/math';
import { LY, lathe, rbox, toBuffer, tube, transformGeo, mergeGeo, type Surf } from '../geo/kit';
import { Basin, Drip, Exit, Hint, Mover, RopeBoard, SwingLamp, WitnessCone } from '../actors/entities';
import { mouldHalf } from '../actors/figure';
import type { StageDef, Step } from '../types';
import { T, V3, type StageKit } from './kit';

const PL: [number, number, number] = [0.74, 0.8, 0.86];

/** I. The slip house: a drowned cellar around a machine that stirs liquid clay. Hub, three spokes, one way out. */
export function slip(k: StageKit): StageDef {
  const brick: Surf = { l: LY.BRICK, c: [0.55, 0.68, 0.8], wet: 0.55 };
  k.add(lathe([[0.02, 27], [9, 27.4], [20, 27], [31, 25.5], [36, 22], [37.6, 16], [37.2, 8], [37.8, -4]], { seg: 72, amp: 0.14, seed: 3 }), null, brick, { ghost: true });
  k.add(lathe([[38.5, -0.62], [26, -0.62], [13, -0.62], [0.02, -0.62]], { seg: 40, amp: 0 }), null, { l: LY.WET, c: [0.7, 0.75, 0.8], wet: 1 }, { draw: false });
  const rows: [number, number][] = [];
  for (let i = 0; i <= 40; i++) rows.push([38 * Math.pow(1 - i / 40, 1.25), 0]);
  const surf = new Mesh(toBuffer(lathe(rows, { seg: 84, amp: 0 }), { l: LY.WET, c: [1.0, 1.05, 1.1], wet: 1, v: 0.1 }), k.mats.slip);
  surf.receiveShadow = true; k.root.add(surf);

  // ------------------------------------------------ the dock where you were poured
  for (let i = 0; i < 5; i++) k.slab(-3.7 + i * 1.86, 1.2 + (i % 2) * 0.02, 27, 1.78, 6.2, { l: LY.WOOD, h: 0.32, amp: 0.03, dents: 0, c: [0.7, 0.72, 0.74] });
  for (const x of [-4, 0, 4]) for (const z of [24.6, 29.4]) k.slab(x, 0.95, z, 0.6, 0.6, { h: 2.4, l: LY.WOOD, dents: 0, c: [0.5, 0.5, 0.5] });
  const cast: Surf = { l: LY.PLASTER, c: PL };
  k.add(mouldHalf(6, true), T(0, 1.24, 29.35, Math.PI, 0.06), cast);
  k.add(mouldHalf(0, true), T(3.0, 1.62, 27.2, 0.5, -Math.PI / 2 + 0.03), cast);
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.31 + (i > 2 ? 0.02 : 0), x = Math.sin(a) * 33.2, z = Math.cos(a) * 33.2;
    k.slab(x, 0.75, z, 3.1, 2.4, { ry: a, h: 1.9, c: [0.6, 0.66, 0.72], wet: 0.3 });
    k.add(mouldHalf(i + 1, false), T(x, 0.76, z, a, 0, (i % 2 ? 1 : -1) * 0.03), cast);
    k.add(mouldHalf(0, false), T(x + Math.sin(a) * 0.3, 0.76, z + Math.cos(a) * 0.3, a + Math.PI), cast);
    for (const h of [0.75, 1.85]) k.add(tube([V3(-1.1, h, -0.8), V3(1.1, h + 0.04, -0.8), V3(1.15, h, 0.75), V3(-1.15, h, 0.75)], 0.07, { closed: true, rad: 7, strands: 3, twist: 20, amp: 0, seg: 48 }), T(x, 0.76, z, a), { l: LY.CLOTH, c: [0.45, 0.42, 0.4] }, { collide: false });
  }

  // ------------------------------------------------ stepping moulds to the hub
  const S = (x: number, y: number, z: number, w: number, ry: number) => k.slab(x, y, z, w, w * 0.94, { ry, c: PL, h: 0.85, pier: -1.6, pierC: [0.5, 0.56, 0.62] });
  S(0.4, 1.1, 21.5, 3.0, 0.14); S(-2.4, 1.35, 17.6, 2.8, -0.2); S(0.8, 1.7, 13.5, 2.8, 0.3); S(-0.8, 2.1, 9.3, 2.6, -0.1);

  // ------------------------------------------------ the blunger
  k.bat(0, 2.4, 0, 5, { h: 1.3, l: LY.PLASTER, c: [0.7, 0.76, 0.82], stem: -2, stemR: 2.6 });
  k.add(lathe([[1.5, 2.3], [1.35, 2.9], [1.05, 3.3], [0.95, 8.6], [1.5, 8.9], [1.6, 10.2], [1.1, 10.6], [0.8, 14], [0.8, 27.5]], { seg: 20, amp: 0.03 }), null, { l: LY.IRON });
  const board = transformGeo(rbox(2.7, 0.34, 2.7, { r: 0.08, seg: 0.5, amp: 0.02, seed: 71 }), T(0, 0, 0));
  for (let i = 0; i < 3; i++) {
    const a0 = (i / 3) * TAU + 0.6;
    k.ent(new Mover(k, board, { l: LY.WOOD, c: [0.7, 0.7, 0.72] }, (t, p, q) => { const a = a0 + t * 0.27; p.set(Math.cos(a) * 8.5, 3.23 + Math.sin(t * 0.7 + i) * 0.05, Math.sin(a) * 8.5); q.setFromAxisAngle(new Vector3(0, 1, 0), -a); }));
  }
  const spokes = mergeGeo([0, 1, 2].flatMap((i) => { const a = (i / 3) * TAU + 0.6, c = Math.cos(a), s = Math.sin(a); return [
    tube([V3(0, 9.5, 0), V3(c * 4.5, 9.6, s * 4.5), V3(c * 9.2, 9.4, s * 9.2)], 0.24, { rad: 9, amp: 0.02 }),
    ...[-1, 1].map((d) => tube([V3(c * 8.5 - s * d * 1.15, 9.5, s * 8.5 + c * d * 1.15), V3(c * 8.5 - s * d * 1.15, 6.5, s * 8.5 + c * d * 1.15), V3(c * 8.5 - s * d * 1.15, 3.4, s * 8.5 + c * d * 1.15)], 0.07, { rad: 7, amp: 0 })),
  ]; }));
  const rig = new Mesh(toBuffer(spokes, { l: LY.IRON }), k.mats.scan); rig.castShadow = rig.receiveShadow = true; k.root.add(rig);
  const m0 = k.ents[k.ents.length - 3] as Mover, qy = new Quaternion();
  k.ent({ frame: (_d, a) => { rig.quaternion.copy(qy.setFromAxisAngle(new Vector3(0, 1, 0), -(m0.t - (1 - a) / 120) * 0.27)); } });

  // ------------------------------------------------ west: a rolled coil to the mould stack
  k.coil([V3(-3.6, 1.72, 0.4), V3(-5.6, 1.3, 0.9), V3(-8.6, 0.35, 2.4), V3(-12.6, 1.3, 0.2), V3(-16.8, 3.2, -2.2), V3(-20.4, 4.4, 0.2), V3(-23.2, 4.62, 2.8)], 0.62, { l: LY.WET, c: [1.25, 1.25, 1.25], wet: 0.7 });
  S(-25.2, 5.2, 4.2, 4.4, 0.2); S(-28.2, 6.55, 0.6, 3.2, -0.15); S(-25.8, 7.9, -2.9, 3.0, 0.3);
  k.plank(V3(-24.2, 7.85, -4.0), V3(-10.4, 1.25, -6.8), 1.7, { c: [0.66, 0.66, 0.68] });
  S(-6.9, 1.0, -4.5, 2.4, 0.5);

  // ------------------------------------------------ east: up and around the settling pillar
  S(7.7, 1.0, -1.2, 2.5, 0.2); S(12.0, 1.7, -3.3, 2.6, -0.3); S(15.6, 2.85, -1.7, 2.3, 0.1);
  k.add(lathe([[2.8, -2], [2.5, 0.6], [2.2, 1.2], [2.15, 6], [2.3, 6.3], [2.2, 6.6], [2.1, 12], [2.6, 12.6]], { seg: 26, amp: 0.07, dents: 9, dentR: 0.8, seed: 12 }), T(21, 0, -3), { l: LY.BRICK, c: [0.62, 0.72, 0.8], wet: 0.4 });
  for (let i = 0; i < 7; i++) { const a = Math.PI - i * 0.76; k.slab(21 + Math.cos(a) * 3.3, 4.15 + i * 1.33, -3 + Math.sin(a) * 3.3, 2.3, 1.75, { ry: -a, h: 0.5, c: PL, seed: 100 + i }); }
  k.bat(21, 13.4, -3, 2.45, { h: 0.7, c: PL });
  // and a long coil down to the gantry
  k.coil([V3(20.2, 12.85, -4.2), V3(18.2, 12.6, -5.6), V3(15.4, 11.3, -8), V3(12.2, 9.3, -10.8), V3(8.8, 7.0, -12.6), V3(5.6, 4.9, -13.8), V3(3.2, 4.05, -14.6)], 0.62, { l: LY.WET, c: [1.25, 1.25, 1.25], wet: 0.6 });

  // ------------------------------------------------ north: gantry, hung boards, the arch
  for (let i = 0; i < 4; i++) k.slab(-3.4 + i * 2.28, 4.6, -15.5, 2.2, 5.2, { l: LY.IRON, h: 0.28, dents: 2, amp: 0.02 });
  for (const x of [-4, 4]) for (const z of [-13.4, -17.6]) k.add(rbox(0.4, 6.6, 0.4, { r: 0.05, seg: 0.8, amp: 0.01 }), T(x, 1.2, z), { l: LY.IRON });
  k.ent(new RopeBoard(k, -7.0, 5.4, -16.2, 2.5, 2.5, { len: 17 }));
  S(-11.3, 6.5, -17.8, 3.1, 0.25);
  k.ent(new RopeBoard(k, 6.7, 5.5, -18.8, 2.5, 2.5, { len: 17 }));
  k.slab(10.9, 6.5, -23.6, 6.4, 5.8, { h: 1.4, l: LY.BRICK, c: [0.8, 0.85, 0.9], pier: -1.6, dents: 3 });
  for (const s of [-1, 1]) k.slab(11 + s * 3.7, 13, -28.6, 3.4, 5.6, { h: 9, l: LY.BRICK, c: [0.7, 0.78, 0.85], dents: 6, seg: 0.8 });
  k.slab(11, 14.6, -28.4, 11.4, 6.2, { h: 4.0, l: LY.BRICK, c: [0.7, 0.78, 0.85], dents: 6, seg: 0.8 });
  k.slab(11, 6.5, -28.6, 4.4, 5.6, { h: 1.2, l: LY.BRICK, seg: 0.8 });
  k.slab(11, 11.5, -31.2, 5, 0.8, { h: 6, l: LY.BRICK, seg: 0.8 });
  k.ent(new Exit(k, V3(11, 6.5, -25.6), 0, 2500));

  // ------------------------------------------------ dressing, all the way round
  k.ring(26, 24, 34, (x, z, a, i) => {
    if (z > 20 && Math.abs(x) < 14) return;
    if (z < -20 && x > 3 && x < 20) return;
    if (Math.hypot(x - 21, z + 3) < 6.5 || Math.hypot(x + 26, z - 1) < 7.5) return;
    if (i % 3 === 0) {
      const R = 2 + k.rng() * 1.4, H = 2.6 + k.rng() * 2.4;
      k.add(lathe([[R * 0.86, -1.5], [R * 0.95, 0.4], [R, H * 0.6], [R * 1.05, H], [R * 0.95, H + 0.05], [R * 0.9, H * 0.72], [0.02, H * 0.7]], { seg: 26, amp: 0.05, dents: 5, dentR: 0.7, seed: i, warp: 0.1 }), T(x, 0, z, 0, (k.rng() - 0.5) * 0.12, (k.rng() - 0.5) * 0.12), { l: i % 2 ? LY.WET : LY.WOOD, c: [0.8, 0.85, 0.9], wet: 0.5 });
    } else {
      let y = -0.8; const n = 2 + Math.floor(k.rng() * 4);
      for (let j = 0; j < n; j++) { const h = 0.9 + k.rng() * 0.5, w = 2.6 - j * 0.16 + k.rng() * 0.5; k.slab(x + (k.rng() - 0.5) * 0.4, y + h, z + (k.rng() - 0.5) * 0.4, w, w * 0.8, { h, ry: -a + (k.rng() - 0.5) * 0.7, c: PL, seg: 0.6 }); y += h; }
    }
  });
  k.ring(44, 11.5, 35, (x, z, _a, i) => {
    if (Math.abs(x) < 4.6 && z > 4) return;
    k.pot((['jar', 'bowl', 'jug', 'cup', 'bottle'] as const)[i % 5], T(x, -0.55 + k.rng() * 0.3, z, k.rng() * TAU, (k.rng() - 0.5) * 1.3, (k.rng() - 0.5) * 1.3, 0.8 + k.rng() * 0.7), { l: LY.WET, c: [1.15, 1.15, 1.15], wet: 0.6 }, { collide: Math.hypot(x, z) > 14 });
  });
  const pipe: Surf = { l: LY.IRON, c: [0.9, 1, 1.1] };
  for (const [y, r, a0, a1, R] of [[14.5, 35.6, 0.2, 2.9, 0.62], [17.2, 35.2, 2.2, 5.4, 0.45], [11.8, 35.9, 3.4, 6.2, 0.8], [20, 34, 5.2, 7.6, 0.5]] as const) {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 14; i++) { const a = a0 + ((a1 - a0) * i) / 14; pts.push(V3(Math.cos(a) * r, y + Math.sin(i * 1.7) * 0.12, Math.sin(a) * r)); }
    k.add(tube(pts, R, { rad: 12, amp: 0.02 }), null, pipe, { collide: false });
  }
  for (let i = 0; i < 9; i++) { const a = i * 0.71 + 0.3, r = 35.4; k.add(tube([V3(Math.cos(a) * r, -1, Math.sin(a) * r), V3(Math.cos(a) * r, 9, Math.sin(a) * r), V3(Math.cos(a) * (r - 1), 15, Math.sin(a) * (r - 1))], 0.34, { rad: 10, amp: 0.02 }), null, pipe, { collide: false }); }
  for (const [x, z] of [[4.4, 19], [-5.4, 13], [-6, 23], [12.6, 4.2], [-15, 5.4], [16.6, -9], [-14.6, -11.6], [2.6, -23], [24, 8], [-20, 17], [18.6, 18], [-3.6, -26]]) k.rope(V3(x, 26, z), V3(x + (k.rng() - 0.5) * 2, 0.2 + k.rng() * 3, z + (k.rng() - 0.5) * 2), 0.02, 0.1 + k.rng() * 0.06);
  for (const [x, z, ry, rz] of [[-17, 21, 0.4, 0.42], [21, 21, -0.7, -0.5], [-20, -20, 2.2, 0.38]]) k.add(rbox(1.7, 21, 0.5, { r: 0.12, seg: 0.9, amp: 0.05, seed: x + 40 }), T(x, 7, z, ry, 0.1, rz), { l: LY.WOOD, c: [0.55, 0.56, 0.6], wet: 0.3 });

  // the skylight the key comes through
  k.root.add(new Mesh(toBuffer(lathe([[4.6, 26.4], [0.02, 26.4]], { seg: 24, amp: 0, from: 0, to: TAU }), { l: LY.PLASTER }), k.mats.lit(kelvinWB(7600, 4700), 2.6)).translateX(7.7).translateZ(9.8).rotateX(Math.PI).translateY(-52.8));
  for (let i = -3; i <= 3; i++) k.add(rbox(0.22, 0.4, 9.2, { r: 0.05, seg: 1, amp: 0.02 }), T(7.7 + i * 1.25, 26.1, 9.8), { l: LY.IRON }, { ghost: true, collide: false });

  const bulb = k.light(V3(-1.2, 9.4, -13.4), 2450, 46, 24, { gi: true, flicker: 0.05 });
  k.ent(new SwingLamp(k, V3(-1.2, 9.8, -13.4), 14, 0.7, false, bulb));
  const bulb2 = k.light(V3(-5.6, 6.6, 24.6), 2450, 26, 18, { gi: true, flicker: 0.05 });
  k.ent(new SwingLamp(k, V3(-5.6, 7.0, 24.6), 16, 0.5, false, bulb2));

  k.ent(new Basin(k, V3(-2.6, 1.2, 26.4), 0));
  k.ent(new Basin(k, V3(2.9, 2.4, 1.9), Math.PI));
  k.ent(new Basin(k, V3(-2.5, 4.6, -14.9), Math.PI));
  k.ent(new WitnessCone(k, 0, V3(-25.8, 7.9, -2.9), 'She poured you on a Tuesday. You took the mould well.', 0.8));
  k.ent(new WitnessCone(k, 1, V3(21, 13.4, -2.6), 'There were five before you. They are upstairs, drying.', 2.2));
  k.ent(new WitnessCone(k, 2, V3(-11.3, 6.5, -17.8), 'Bone china is half bone. Ask her where she got the bone.', -0.5));
  k.ent(new Hint(V3(0, 1.2, 27), 3, '{move} to move, {look} to look. {jump} to jump; hold it to go higher.'));
  k.ent(new Hint(V3(-2.4, 1.35, 17.6), 2.6, 'You are unfired clay. The slip will take you back.'));
  k.ent(new Hint(V3(0, 2.4, 3.4), 3.4, '{dash} to smear across a gap. It costs you water; basins give it back.'));
  k.ent(new Hint(V3(0, 4.6, -15), 4, '{cam} to look out through your own eyes.'));
  k.ring(9, 8, 30, (x, z) => { k.ent(new Drip(V3(x, 25.6, z), 0, 2.6 + k.rng() * 3)); });

  const route: Step[] = [
    { p: [0, 1.2, 25] }, { p: [0.4, 1.1, 21.5], a: 'jump' }, { p: [-2.4, 1.35, 17.6], a: 'jump' }, { p: [0.8, 1.7, 13.5], a: 'jump' }, { p: [-0.8, 2.1, 9.3], a: 'jump' }, { p: [-1.4, 2.4, 3.6], a: 'jump' },
    { p: [-3.4, 2.4, 0.4] }, { p: [-8.6, 0.97, 2.4], r: 0.5 }, { p: [-12.6, 1.92, 0.2], r: 0.5 }, { p: [-16.8, 3.8, -2.2], r: 0.5 }, { p: [-20.4, 5, 0.2], r: 0.5 }, { p: [-25, 5.2, 4], r: 0.8 },
    { p: [-28, 6.55, 0.8], a: 'jump' }, { p: [-26.4, 7.9, -2.4], a: 'jump' }, { p: [-24, 7.8, -4.2], r: 0.5 }, { p: [-10.7, 1.4, -6.75], r: 0.5 }, { p: [-6.9, 1.0, -4.5], a: 'jump' }, { p: [-3, 2.4, -2.2], a: 'jump' },
    { p: [4.3, 2.4, -0.8] }, { p: [7.7, 1.0, -1.2], a: 'jump' }, { p: [12, 1.7, -3.3], a: 'jump' }, { p: [15.6, 2.85, -1.7], a: 'jump' },
    ...Array.from({ length: 7 }, (_, i): Step => { const a = Math.PI - i * 0.76; return { p: [21 + Math.cos(a) * 3.5, 4.15 + i * 1.33, -3 + Math.sin(a) * 3.5], a: 'jump', r: 0.6 }; }),
    { p: [20.6, 13.4, -3.6], a: 'jump' }, { p: [18.4, 13.3, -5.5], r: 0.45 }, { p: [15.4, 12, -8], r: 0.45 }, { p: [12.2, 10, -10.8], r: 0.45 }, { p: [8.8, 7.7, -12.6], r: 0.45 }, { p: [3.2, 4.7, -14.8], r: 0.8 },
    { p: [-4.0, 4.6, -16.2] }, { p: [-7.0, 5.4, -16.2], a: 'jump' }, { p: [-11.2, 6.5, -17.4], a: 'jump' }, { p: [-7.0, 5.4, -16.2], a: 'jump' }, { p: [-3, 4.6, -16.4], a: 'jump' }, { p: [3.6, 4.6, -17] }, { p: [6.7, 5.5, -18.8], a: 'jump' }, { p: [10.6, 6.5, -22.6], a: 'jump' }, { p: [11, 6.5, -24.4] }, { p: [11, 6.5, -26], r: 0.6 },
  ];

  return {
    spawn: { p: V3(0, 1.24, 28.0), yaw: Math.PI }, killY: -3, slip: 0, route,
    env: {
      wb: 4700,
      key: { pos: V3(14.4, 50, 20), target: V3(-1, 0, -2.5), K: 7600, I: 7400, angle: 0.62, pen: 0.5, cookie: 'grate', near: 12, far: 80 },
      sky: { up: [0.05, 0.06, 0.08], side: [0.02, 0.024, 0.03], down: [0.01, 0.01, 0.012] }, dome: false,
      fog: { density: 0.03, base: 0, falloff: 0.11, g: 0.5, tint: [0.86, 0.95, 1.05] },
      exposure: 1.35, look: { lo: [0.8, 0.98, 1.16], hi: [1.05, 1.0, 0.93], sat: 0.95, con: 1.1, fade: 0.012 },
      gi: { min: V3(-37, -0.4, -37), max: V3(37, 25.4, 37), cell: 2.85, gain: 1.2 },
      dust: 0.12, dustTint: [0.5, 0.54, 0.58], wetY: 0.55, reverb: { len: 4.2, tone: 1900, wet: 0.42 }, bed: 'cellar',
      maker: { gain: 0.8, presses: 3, gap: 1.35, tell: 1.15 },
    },
  };
}
