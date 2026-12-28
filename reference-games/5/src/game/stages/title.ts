import { Vector3 } from 'three';
import { TAU } from '../core/math';
import { LY, lathe, rbox, tube, type Surf } from '../geo/kit';
import { ClothPanel, Siblings } from '../actors/entities';
import type { StageDef } from '../types';
import { T, V3, type StageKit } from './kit';

/** Coil-built letterforms: each stroke is one hand-rolled snake of clay. */
const GLYPH: Record<string, { s: [number, number][][]; loop?: boolean }> = {
  B: { s: [[[0, 0], [0.01, 0.5], [0, 1]], [[-0.02, 0.98], [0.5, 1], [0.78, 0.87], [0.76, 0.64], [0.5, 0.54], [0.02, 0.53]], [[0.1, 0.52], [0.6, 0.52], [0.92, 0.38], [0.9, 0.13], [0.58, 0.01], [-0.02, 0.02]]] },
  O: { s: [[[0.46, 1.02], [0.12, 0.88], [-0.02, 0.5], [0.1, 0.13], [0.46, -0.01], [0.82, 0.12], [0.95, 0.5], [0.82, 0.87]]], loop: true },
  N: { s: [[[0.01, -0.01], [0, 0.5], [0.02, 1]], [[-0.03, 1.0], [0.44, 0.5], [0.92, 0.0]], [[0.9, 0], [0.91, 0.5], [0.89, 1.03]]] },
  E: { s: [[[0.86, 0.98], [0.4, 1.01], [0, 0.99]], [[0.01, 1.02], [0, 0.5], [0.01, -0.02]], [[0, 0.02], [0.45, 0], [0.88, 0.03]], [[0.02, 0.52], [0.36, 0.53], [0.7, 0.51]]] },
  D: { s: [[[0, -0.01], [0.01, 0.5], [0, 1.01]], [[-0.03, 0.99], [0.44, 1], [0.86, 0.77], [0.92, 0.47], [0.82, 0.2], [0.44, 0.0], [-0.03, 0.02]]] },
  R: { s: [[[0.01, -0.02], [0, 0.5], [0.01, 1]], [[-0.02, 0.98], [0.5, 1.01], [0.82, 0.86], [0.8, 0.63], [0.5, 0.51], [0.02, 0.5]], [[0.34, 0.5], [0.62, 0.26], [0.92, -0.01]]] },
  Y: { s: [[[-0.01, 1.02], [0.22, 0.72], [0.45, 0.47]], [[0.92, 1.0], [0.68, 0.72], [0.45, 0.47], [0.44, 0.22], [0.45, -0.02]]] },
};

function word(k: StageKit, text: string, x0: number, y: number, z: number, pitch: number, surf: (i: number) => Surf) {
  const H = 3.05, W = 1.95, R = 0.27;
  [...text].forEach((ch, i) => {
    const g = GLYPH[ch], a = (k.rng() - 0.5) * 0.16, tilt = (k.rng() - 0.5) * 0.07;
    g.s.forEach((s, j) => {
      const pts = s.map(([u, v]) => new Vector3((u - 0.45) * W, R + v * H, (k.rng() - 0.5) * 0.06 + j * 0.05));
      k.add(tube(pts, (t) => R * (0.9 + 0.12 * Math.sin(t * 9 + j + i)), { rad: 14, closed: g.loop, amp: 0.035, freq: 2.4, seed: i * 7 + j + 3, dents: 3, dentR: 0.24, seg: 34 }), T(x0 + i * pitch, y, z, a, 0, tilt), surf(i));
    });
  });
}

/** Two ware-boards. The figure stands where a letter ought to be. */
export function title(k: StageKit): StageDef {
  const wood: Surf = { l: LY.WOOD, c: [0.8, 0.76, 0.72] };
  k.add(rbox(34, 0.6, 5.4, { r: 0.1, seg: 0.7, amp: 0.03, seed: 2 }), T(0, -0.3, 0.6), wood);
  k.add(rbox(34, 0.6, 4.2, { r: 0.1, seg: 0.7, amp: 0.03, seed: 3 }), T(0, 3.9, -4.1), wood);
  for (const x of [-13, -4.6, 6.2, 14]) k.add(rbox(0.7, 4.2, 0.7, { r: 0.08, seg: 0.6, amp: 0.03, seed: x }), T(x, 1.75, -4.6), wood);
  k.add(rbox(60, 1, 26, { r: 0.1, seg: 2, amp: 0.05, seed: 6 }), T(0, -6.5, 4), wood);
  k.add(rbox(60, 34, 1, { r: 0.1, seg: 2.4, amp: 0.2, seed: 7 }), T(0, 8, -13), { l: LY.BRICK, c: [0.5, 0.55, 0.6] });

  word(k, 'BONE', -4.2, 4.2, -3.6, 2.75, (i) => ({ l: LY.DRY, c: i === 2 ? [0.86, 0.8, 0.72] : [0.95, 0.9, 0.84], sss: 0.35, v: 0.16 }));
  word(k, 'DRY', -4.2, 0, 0.9, 2.75, (i) => ({ l: i === 2 ? LY.WET : LY.DRY, c: i === 2 ? [1.7, 1.55, 1.4] : [0.95, 0.9, 0.84], sss: 0.35, v: 0.16, wet: i === 2 ? 0.25 : 0 }));

  // shelf stock, out of focus
  for (let i = 0; i < 26; i++) { const x = -16 + i * 1.32 + k.rng() * 0.4; if (x > -6.4 && x < 6.4) continue; k.pot((['jar', 'bottle', 'jug', 'bowl', 'cup'] as const)[i % 5], T(x, 4.2, -4.3 + k.rng(), k.rng() * TAU, 0, 0, 0.9 + k.rng() * 0.5), { l: i % 3 ? LY.DRY : LY.WET }); }
  for (let i = 0; i < 9; i++) k.pot((['jug', 'plates', 'jar'] as const)[i % 3], T(-15 + k.rng() * 7, 0, -1.2 + k.rng() * 2.4, k.rng() * TAU, 0, 0, 0.8 + k.rng() * 0.4), { l: LY.DRY });
  for (let i = 0; i < 60; i++) k.pot('crumb', T(-12 + k.rng() * 24, 0.03, -1.6 + k.rng() * 4.4, k.rng() * TAU, k.rng(), 0, 0.2 + k.rng() * 0.6), { l: i % 2 ? LY.DRY : LY.WET }, { collide: false });
  k.add(lathe([[0, 0], [0.55, 0], [0.9, 0.1], [0.96, 0.36], [0.9, 0.37], [0.82, 0.16], [0, 0.1]], { seg: 30, amp: 0.015 }), T(9.3, 0, 1.6), { l: LY.GLAZE, sss: 0.4 });
  // a sibling line, faces gone
  k.ent(new Siblings(k, [{ p: [7.4, 0, -0.9], yaw: -0.4, pose: 0 }, { p: [9.0, 0, -1.2], yaw: -0.5, pose: 2 }, { p: [10.7, 0, -0.7], yaw: -0.7, pose: 0 }, { p: [12.3, 0, -1.3], yaw: -0.6, pose: 1 }, { p: [14.0, 0, -0.8], yaw: -0.8, pose: 0 }], false));
  k.ent(new ClothPanel(k, V3(-17, 13, -2.6), V3(-8.6, 13.4, -4.8), 11.5, { nx: 17, ny: 18, wind: 0.8 }));
  k.rope(V3(-20, 13.6, -2.4), V3(20, 14.2, -5.4), 1.1);
  k.rope(V3(5, 16, 5.5), V3(6.6, -6, 6.2), 0.1, 0.2);

  return {
    spawn: { p: V3(4.15, 0.02, 1.15), yaw: -0.18 }, killY: -20, route: [],
    env: {
      wb: 4400,
      key: { pos: V3(-27, 21, 19), target: V3(1.4, 2.6, -1.4), K: 5900, I: 4300, angle: 0.33, pen: 0.55, cookie: 'window', near: 8, far: 70 },
      sky: { up: [0.05, 0.055, 0.065], side: [0.035, 0.036, 0.04], down: [0.02, 0.018, 0.016] }, dome: false,
      fog: { density: 0.017, base: -4, falloff: 0.02, g: 0.55, tint: [0.92, 0.95, 1] },
      exposure: 1.25, look: { lo: [0.86, 1.0, 1.12], hi: [1.06, 1.0, 0.92], sat: 0.92, con: 1.08, fade: 0.012 },
      gi: { min: V3(-19, -6, -13), max: V3(19, 17, 13), cell: 2.3, gain: 1.15 },
      dust: 0.5, dustTint: [0.62, 0.58, 0.52], wetY: -99, reverb: { len: 2.6, tone: 2600, wet: 0.3 }, bed: 'title',
      maker: { gain: 0, presses: 0, gap: 1, tell: 1 },
    },
  };
}
