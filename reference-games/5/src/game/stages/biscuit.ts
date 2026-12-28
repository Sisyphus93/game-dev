import { Vector3 } from 'three';
import { DEG, TAU } from '../core/math';
import { LY, lathe, rbox, tube, type Surf } from '../geo/kit';
import { Basin, Crumble, Draught, HandLift, Hint, RisingFire, RopeBoard, Siblings, WitnessCone } from '../actors/entities';
import type { StageDef, Step } from '../types';
import { T, V3, type StageKit } from './kit';

const WALL: [number, number][] = [[7.7, 52], [7.7, 50], [8.1, 46], [9.2, 41], [11.2, 35], [13.6, 28], [15.4, 21], [16.8, 13], [17.2, 5], [17.6, -12]];
const wallR = (y: number) => { for (let i = 0; i + 1 < WALL.length; i++) { const [r0, y0] = WALL[i], [r1, y1] = WALL[i + 1]; if (y <= y0 && y >= y1) return r0 + ((r1 - r0) * (y0 - y)) / (y0 - y1); } return 17; };
const pol = (deg: number, r: number, y = 0) => V3(Math.cos(deg * DEG) * r, y, Math.sin(deg * DEG) * r);

/** IV. Inside the bottle kiln. One spiral, fire below, weather above. */
export function biscuit(k: StageKit): StageDef {
  const brick: Surf = { l: LY.BRICK, c: [1.05, 0.95, 0.9], v: 0.24 }, sag: Surf = { l: LY.BRICK, c: [1.7, 1.25, 1.0], uv: 0.35, v: 0.2 }, iron: Surf = { l: LY.IRON };
  const inner: [number, number][] = [];
  for (let y = 52; y >= -12; y -= 2) inner.push([wallR(Math.min(52, y)) + (Math.floor(y / 2) % 2 ? 0.07 : 0), y]);
  k.add(lathe(inner, { seg: 84, amp: 0.13, freq: 1.4, seed: 4 }), null, brick, { ghost: true });
  k.add(lathe([[17.4, 0], [12, 0], [6, 0], [0.02, 0]], { seg: 48, amp: 0.05 }), null, { l: LY.BRICK, c: [0.8, 0.76, 0.74] });

  const arc = (a0: number, a1: number, r0: number, y: number, h = 0.9) => {
    const r1 = wallR(y) + 0.4, n = Math.max(2, Math.round((Math.abs(a1 - a0) * DEG * (r0 + r1)) / 2 / 1.5));
    for (let i = 0; i < n; i++) { const a = a0 + ((a1 - a0) * (i + 0.5)) / n, p = pol(a, (r0 + r1) / 2), d = ((Math.abs(a1 - a0) / n) * DEG * r1) + 0.1; k.slab(p.x, y + ((i * 7) % 3) * 0.012, p.z, r1 - r0, d, { ry: -a * DEG, h, l: LY.BRICK, c: [1.15, 1, 0.92], dents: 3, amp: 0.05, seed: 300 + i + Math.floor(y) }); }
  };
  const lid = (a: number, r: number, y: number, R: number, down: number) => {
    const p = pol(a, r);
    let t = y, i = 0;
    while (t > down && i < 9) { const s = R * (1 - (i % 2) * 0.04); k.add(lathe([[0, 0], [s * 0.96, 0], [s, 0.08], [s * 0.98, 1.05], [s * 1.02, 1.12], [s * 0.98, 1.26], [s * 0.5, 1.28], [0, 1.28]], { seg: 24, amp: 0.035, dents: 3, dentR: 0.35, seed: i + a }), T(p.x + (i ? (k.rng() - 0.5) * 0.12 : 0), t - 1.28, p.z + (i ? (k.rng() - 0.5) * 0.12 : 0), k.rng() * TAU), sag); t -= 1.29; i++; }
    if (t > down) { const w = pol(a, wallR(t) + 0.5); k.add(tube([V3(p.x, t + 0.1, p.z), V3((p.x + w.x) / 2, t - 0.1, (p.z + w.z) / 2), w.setY(t - 0.9)], 0.26, { rad: 8, amp: 0.02 }), null, iron); }
  };

  // ------------------------------------------------ setting floor
  lid(62, 12, 1.35, 1.5, 0.1); lid(44, 12.4, 2.7, 1.5, 0.1); lid(26, 12.6, 4.0, 1.5, 0.1);
  arc(12, -27, 11.2, 5.3);
  k.ent(new RopeBoard(k, pol(-40, 12.2).x, 6.3, pol(-40, 12.2).z, 2.4, 2.4, { len: 15, ry: 40 * DEG }));
  k.ent(new RopeBoard(k, pol(-57, 12.0).x, 7.4, pol(-57, 12.0).z, 2.4, 2.4, { len: 15, ry: 57 * DEG }));
  arc(-70, -106, 11.0, 8.5);
  // iron bar out to the middle of nothing
  k.coil([pol(-88, 12.2, 8.05), pol(-89, 8, 8.35), pol(-86, 4.6, 8.75), pol(-80, 1.4, 9.0)], 0.44, iron, { rad: 12, amp: 0.02 });
  k.bat(0, 9.6, 0, 2.1, { h: 0.7, l: LY.BRICK, c: [1.6, 1.2, 1], stem: 0, stemR: 1.1 });
  lid(-150, 4.95, 10.2, 1.15, 9);
  k.ent(new Draught(k, pol(-150, 8.7).x, pol(-150, 8.7).z, 1.95, 6.5, 17.4, 9.5));
  arc(-138, -178, 11.0, 15);
  [[-190, 16.0], [-203.5, 17.1], [-217, 18.2]].forEach(([a, y]) => { const p = pol(a, 12.4); k.ent(new Crumble(k, p.x, y, p.z, 2.1, 2.1, { ry: -a * DEG, n: 13, surf: { l: LY.BRICK, c: [1.5, 1.2, 1] }, hold: 0.7 })); });
  arc(-228, -264, 10.6, 19.4);
  const bar: Vector3[] = []; for (let i = 0; i <= 8; i++) { const a = -258 - i * 10.2; bar.push(pol(a, 11.7 - i * 0.05, 18.98 + (i * 4.4) / 8)); }
  k.coil(bar, 0.46, iron, { rad: 12, amp: 0.02 });
  arc(-336, -382, 9.8, 23.8);
  k.ent(new Draught(k, pol(-399, 9.0).x, pol(-399, 9.0).z, 1.9, 20.5, 34, 10.5));
  arc(-414, -448, 8.4, 31.4);
  lid(-484, 8.5, 32.6, 1.55, 31); lid(-531, 8.4, 33.8, 1.55, 32); lid(-579, 8.2, 35.0, 1.55, 33.5);
  arc(-608, -676, 6.7, 36.4);

  // ------------------------------------------------ rim, and weather
  k.add(lathe([[7.7, 47], [7.7, 50.05], [8.2, 50.2], [10.6, 50.1], [11.2, 49.9], [11.3, 48.6], [10.2, 46], [12.4, 38], [15.8, 28], [18.6, 18], [19.2, 2]], { seg: 72, amp: 0.1, seed: 9 }), null, { l: LY.BRICK, c: [0.8, 0.86, 0.95], wet: 0.6 }, { ghost: true });
  for (let i = 0; i < 24; i++) { const a = (i / 24) * 360 + k.rng() * 4; if (k.rng() < 0.25) continue; const p = pol(a, 9.9); k.slab(p.x, 50.5 + k.rng() * 0.25, p.z, 1.9, 1.1, { h: 0.5, ry: -a * DEG, l: LY.BRICK, c: [0.8, 0.86, 0.95], wet: 0.6 }); }

  // ------------------------------------------------ bungs of saggars, bars, chains: every azimuth
  k.ring(30, 9.5, 15.4, (x, z, a, i) => {
    const deg = ((a / DEG) % 360 + 360) % 360;
    if (deg > 8 && deg < 118) return;
    const n = 1 + Math.floor(k.rng() * 4), s = 0.85 + k.rng() * 0.5;
    for (let j = 0; j < n; j++) k.pot('saggar', T(x + (k.rng() - 0.5) * 0.1, j * s * 1.0, z + (k.rng() - 0.5) * 0.1, k.rng() * TAU, 0, 0, s), { l: LY.BRICK, c: [1.6, 1.2, 0.95], uv: 0.35 }, { tone: 0.8 + (i % 3) * 0.15 });
  });
  for (let y = 3; y < 48; y += 4.6) { const r = wallR(y) - 0.12, p: Vector3[] = []; for (let i = 0; i < 24; i++) p.push(pol(i * 15, r, y)); k.add(tube(p, 0.17, { closed: true, rad: 6, seg: 72, amp: 0.01 }), null, iron, { collide: false }); }
  k.ring(70, 1, 1, (_x, _z, a) => { const y = 6 + k.rng() * 40, r = wallR(y) - 0.15; k.add(rbox(0.9, 0.42, 0.7, { r: 0.05, seg: 0.4, amp: 0.05, seed: y }), T(Math.cos(a * 7.3) * r, y, Math.sin(a * 7.3) * r, -a * 7.3), brick, { collide: false }); });
  for (const [a, r, y0, y1] of [[80, 7, 14, 40], [-20, 6.4, 13, 40], [150, 8.6, 20, 42], [-120, 5.6, 22, 44], [30, 9, 9, 36], [200, 9.6, 23, 40]] as const) { const p = pol(a, r); k.rope(V3(p.x * 0.9, y1, p.z * 0.9), V3(p.x, y0, p.z), 0.01, 0.12, iron); }
  k.ent(new Siblings(k, [{ p: pol(-344, 13.2, 23.8).toArray() as [number, number, number], yaw: 0.6, pose: 1 }, { p: pol(-168, 15, 15).toArray() as [number, number, number], yaw: 1.2, pose: 2 }, { p: pol(-256, 14.2, 19.4).toArray() as [number, number, number], yaw: -2, pose: 0 }], false));

  const fire = k.ent(new RisingFire(k, -3.5, 3.2, 40, 17.4));
  k.ent(new Basin(k, pol(-12, 14.0, 5.3), 2.6));
  k.ent(new Basin(k, pol(-240, 13.6, 19.4), 0));
  k.ent(new Basin(k, pol(-431, 10.6, 31.4), -2.4));
  k.ent(new Basin(k, pol(-648, 9.0, 36.4), 1.2));
  k.ent(new WitnessCone(k, 0, V3(-0.3, 9.6, 0.4), "She isn't angry. She's trying to get the chin right.", 0.5));
  k.ent(new WitnessCone(k, 1, pol(-360, 12.4, 23.8), "If you are fired you'll last a thousand years. You won't move again.", 1.5));
  const hand = k.ent(new HandLift(k, V3(0.3, 37.3, -1.2), 14, 51.0, 35.6));
  const last = k.ent(new WitnessCone(k, 2, V3(0.3, 37.3, -1.2), "It's raining outside. You were always fond of the rain.", 0));
  last.follow = hand.col; last.offset.set(0.4, 0.12, -2.0);
  k.ent({ fixed: () => { hand.ready = last.got; }, frame: (_d, _a, c) => { const p = c.player.body.pos; if (p.y > 49.7 && Math.hypot(p.x, p.z) > 6.5 && c.player.body.grounded) c.emit({ t: 'ending' }); } });
  k.ent(new Hint(pol(-150, 5, 10), 2.2, 'Step into the draught. It will carry you.'));
  void fire;

  const P = (a: number, r: number, y: number, o: Partial<Step> = {}): Step => ({ p: pol(a, r, y).toArray() as [number, number, number], ...o });
  const route: Step[] = [
    P(72, 12, 0), P(62, 12, 1.35, { a: 'jump' }), P(44, 12.4, 2.7, { a: 'jump' }), P(26, 12.6, 4.0, { a: 'jump' }), P(8, 12.6, 5.3, { a: 'jump' }), P(-24, 12.2, 5.3), P(-40, 12.2, 6.3, { a: 'jump' }), P(-57, 12.0, 7.4, { a: 'jump' }), P(-73, 12.0, 8.5, { a: 'jump' }), P(-88, 12.0, 8.5),
    P(-89, 8, 8.8, { r: 0.4 }), P(-86, 4.6, 9.2, { r: 0.4 }), P(-80, 0.6, 9.6, { r: 0.6 }), P(-150, 1.4, 9.6, { r: 0.4 }), P(-150, 4.95, 10.2, { a: 'jump', r: 0.6 }), P(-150, 8.7, 16.4, { a: 'lift', r: 1.2 }), P(-152, 12.6, 15, { a: 'walk', r: 1 }), P(-176, 12.4, 15),
    P(-190, 12.4, 16, { a: 'jump', r: 0.6 }), P(-203.5, 12.4, 17.1, { a: 'jump', r: 0.6 }), P(-217, 12.4, 18.2, { a: 'jump', r: 0.6 }), P(-231, 12.4, 19.4, { a: 'jump' }), P(-256, 11.7, 19.4, { r: 0.4 }),
    ...[2, 3, 4, 5, 6, 7].map((i) => P(-258 - i * 10.2, 11.7 - i * 0.05, 19.44 + (i * 4.4) / 8, { r: 0.4 })), P(-344, 11.4, 23.8), P(-360, 11.2, 23.8), P(-379, 10.8, 23.8, { r: 0.6 }), P(-399, 9.0, 32.6, { a: 'lift', r: 1.2 }), P(-418, 9.8, 31.4, { r: 1 }), P(-446, 9.2, 31.4, { r: 0.5 }),
    P(-484, 8.5, 32.6, { a: 'dash', r: 0.9 }), P(-531, 8.4, 33.8, { a: 'dash', r: 0.9 }), P(-579, 8.2, 35.0, { a: 'dash', r: 0.9 }), P(-612, 8.2, 36.4, { a: 'jump' }), P(-630, 7.0, 36.4, { r: 0.5, w: 3.6 }), { p: [0.3, 37.4, -1.4], a: 'jump', r: 1.4 }, { p: [0.6, 37.4, -2.6], r: 0.9 }, { p: [0.4, 51, -1.0], a: 'wait', r: 2.4, t: 16 }, { p: [-1.6, 50.2, -9.2], a: 'dash', r: 1.6 },
  ];

  return {
    spawn: { p: V3(1.2, 0.06, 12.4), yaw: Math.PI }, killY: -6, route,
    env: {
      wb: 3900,
      key: { pos: V3(9, 118, 6), target: V3(0, 20, 0), K: 9000, I: 21000, angle: 0.135, pen: 0.35, cookie: 'none', near: 40, far: 126 },
      sky: { up: [0.1, 0.15, 0.24], side: [0.05, 0.075, 0.12], down: [0.02, 0.025, 0.035] }, dome: true,
      fog: { density: 0.022, base: 0, falloff: 0.004, g: 0.45, tint: [1, 0.96, 0.94] },
      exposure: 1.35, look: { lo: [0.94, 0.96, 1.12], hi: [1.08, 0.99, 0.88], sat: 1.02, con: 1.12, fade: 0.008 },
      gi: { min: V3(-17, -2, -17), max: V3(17, 52, 17), cell: 2.75, gain: 1.35 },
      dust: 0.1, dustTint: [0.32, 0.28, 0.26], wetY: -99, reverb: { len: 3.4, tone: 1500, wet: 0.36 }, bed: 'kiln',
      maker: { gain: 0.95, presses: 3, gap: 1.05, tell: 0.95 },
    },
  };
}
