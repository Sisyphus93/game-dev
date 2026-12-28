import { rng, xf } from '../core/math';
import { Surf } from '../physics/world';
import { cyl, orb, placed, rod, spline } from '../scan/props';
import { V } from '../core/math';
import type { P3, StageDef } from './builder';
import { articulator, flame, pan, shadeTab, waxRaft } from './machines';

const H = Math.PI / 2;

/**
 * II — Wax. The bench at night: a tray of molten baseplate wax under gas light.
 * The route swings side to side while she walks the other side of it.
 */
export const stage2: StageDef = {
  id: 1,
  roman: 'II',
  name: 'Wax',
  line: 'She pays a coin for every one. She is buying a mouth.',
  look: {
    key: { pos: [-62, 44, -8], target: [2, 0, -42], kelvin: 9800, lux: 4.6, angle: 0.62, penumbra: 0.5 },
    practicals: [
      { pos: [5.5, 3.6, -14.5], kelvin: 1900, cd: 90, flicker: 0.22 },
      { pos: [-10.6, 6.6, -45.4], kelvin: 1900, cd: 105, flicker: 0.22 },
      { pos: [7, 7.6, -69], kelvin: 1950, cd: 100, flicker: 0.22 },
    ],
    fog: { density: 0.0105, base: -3, fall: 0.05, albedo: [0.8, 0.92, 1], g: 0.6, ambient: 0.75 },
    exposure: 1.12, shade: [0.72, 0.82, 1.0], room: 0.55, roomGain: 1.5, glow: [1.2, 1.6, 2],
  },
  gi: { min: [-28, -6, -98], max: [28, 24, 16], cell: 4 },
  her: { mode: 'stalk', from: 0.07, floor: -3.8, patience: 1.3, rail: [[-13, 10, -12], [-13, 10, -17], [-9, 10.5, -14], [-2, 11, -16], [6, 12, -40], [8, 12.5, -42], [4, 13, -38], [-6, 13.5, -62], [-9, 13.5, -66], [-4, 14, -64], [12, 15, -62], [12, 16, -88]] },
  hints: [
    [0.0, 'Warm wax. It holds you for about a breath.', 'Warm wax. It holds you for about a breath.'],
    [0.16, 'Wait for it to open its mouth.', 'Wait for it to open its mouth.'],
    [0.34, 'Dash in the air to cross what a jump cannot.', 'DASH in the air to cross what a jump cannot.'],
  ],

  build(b, s) {
    const r = rng(202), wood = Surf.Wood;
    b.box(90, 2, 130, xf(0, -7.2, -42), 'woodX', wood, { wob: 0.08 });
    // enamel tray lip
    for (const q of [-1, 1]) b.box(2, 5, 116, xf(q * 27, -3.6, -42), 'enamel', Surf.Enamel, { r: 0.5, wob: 0.08 });
    b.box(56, 5, 2, xf(0, -3.6, 15), 'enamel', Surf.Enamel, { r: 0.5, wob: 0.08 }).box(56, 5, 2, xf(0, -3.6, -99), 'enamel', Surf.Enamel, { r: 0.5, wob: 0.08 });

    b.box(12, 7, 9, xf(0, -3.5, 6), 'woodX', wood, { r: 0.18 });
    s.knob(-4.6, 0, 6.6, H);
    b.use('coin', xf(4.4, 0, 8.6)).use('coin', xf(4.6, 0.26, 8.4, 1)).use('coin', xf(4.3, 0.52, 8.7, 2)).use('crumbs', xf(3, 0, 4.4), false);

    // --- wax rafts
    waxRaft(b, 'wax0', 2.4, 0.1, -2.2, 0.2);
    waxRaft(b, 'wax1', 7, 0.4, -7, -0.4);
    waxRaft(b, 'wax2', 11.2, 0.75, -11.6, 0.7);
    for (let i = 0; i < 11; i++) b.use(i % 4 ? 'coin' : 'silver', xf(1.4 + Math.sin(i * 2.1) * 0.13, -3.6 + i * 0.28, -10.2 + Math.cos(i * 1.7) * 0.13, i));
    s.lig('E', 1.4, -0.42, -10.2);
    b.use('bunsen', xf(5.5, -5.4, -14.6)); flame(b, s, 5.5, 1.0, -14.6, 1.25);

    // --- the first bite
    articulator(b, s, 17, -1.95, -17.4, -2.45, 4.6, 0.1, 'l0', 'u0');

    // --- a rubber hose, sagging between clamps
    const hose: P3[] = [[14.8, 0.35, -20.6], [13.6, 1.5, -24], [9.6, 2.9, -27], [4, 2.5, -27.6], [-1.6, 3.6, -29.6], [-6.2, 4.75, -32.6]];
    b.rail(spline(hose), 0.56, 'rubber', Surf.Rubber, 80, 14);
    for (const [x, y, z] of [hose[2], hose[4]]) b.add(placed(cyl(0.22, 0.26, y + 7, 12), xf(x, (y - 7) / 2 - 0.4, z)), 'iron').add(orb(0.72, 16), 'brass', xf(x, y - 0.35, z));
    b.use('bottle0', xf(5.6, -5.6, -22.6, 0.4)); // stand on the cork
    s.lig('F', 5.6, 3.88, -22.6);

    // --- cork, doorknob, shade guide
    b.add(placed(cyl(3.1, 2.7, 11.6, 30), xf(-9, -0.8, -35.2)), 'woodY', xf(), wood);
    s.knob(-10.9, 5, -36, 0.9);
    shadeTab(b, s, -11.6, 5.35, -41.4, 0.3);
    shadeTab(b, s, -14.6, 5.95, -46.2, 1.1);
    shadeTab(b, s, -11.4, 6.6, -51, -0.5);
    shadeTab(b, s, -6.4, 7.1, -54, 0.8);
    b.use('bunsen', xf(-10.6, -1.2, -46.2)); flame(b, s, -10.6, 5.2, -46.2, 1.15);
    b.add(cyl(2.2, 2.4, 6, 24), 'iron', xf(-10.6, -4.2, -46.2));
    waxRaft(b, 'wax1', -20.4, 6.1, -45.6, 1.2, 1.6);
    s.lig('I', -21.8, 6.1, -45.4);
    b.add(cyl(1.3, 1.5, 12.2, 20), 'plasterRose', xf(-21.8, 0, -45.4), Surf.Plaster);

    // --- assay pans
    pan(b, s, -0.6, 26, -57.2, 18.9, 2, { x: 1.7, z: 0.5, period: 5.2, phase: 0 });
    pan(b, s, 6.4, 27, -59.4, 19.4, 2, { x: 1.9, z: 0.6, period: 5.6, phase: 0.45 });
    b.add(placed(rod(V(-6, 26.4, -56), V(16, 27.6, -61), 0.3), xf()), 'brass');
    for (let i = 0; i < 14; i++) b.use('coin', xf(3.4 + Math.sin(i * 1.9) * 0.12, -3.6 + i * 0.7, -64.4 + Math.cos(i) * 0.12, i));
    b.add(cyl(1.25, 1.25, 10, 20), 'brass', xf(3.4, 0.6, -64.4), Surf.Brass);
    s.lig('G', 3.4, 5.8, -64.4);

    // --- two more bites, out of step
    articulator(b, s, 14.4, 5.0, -63.6, 2.6, 4.2, 0.35, 'l1', 'u1');
    b.add(cyl(2.6, 3, 9.4, 26), 'plaster', xf(14.4, 0.3, -63.6), Surf.Plaster);
    articulator(b, s, 12.2, 6.2, -73.4, -2.3, 4.2, 0.85, 'l0', 'u0');
    b.add(cyl(2.6, 3, 10.6, 26), 'plaster', xf(12.2, 0.9, -73.4), Surf.Plaster);
    s.knob(16.6, 8.0, -69.0, -2.2);
    b.add(cyl(2.4, 2.6, 13, 24), 'woodY', xf(17.4, 1.5, -68.6), wood);
    b.use('bunsen', xf(7, -0.6, -69.4)); flame(b, s, 7, 5.8, -69.4, 1.1);
    b.add(cyl(2.2, 2.4, 5, 24), 'iron', xf(7, -3.1, -69.4));

    // --- rubber bowl, then a stair of coins
    b.use('bowl', xf(3.2, 5.7, -78.4, 0, 0.1, 0.06));
    b.add(cyl(2, 2.4, 10, 24), 'woodY', xf(3.2, 0.9, -78.4), wood);
    s.lig('H', 3.2, 6.1, -78.4);
    s.vial(5.4, 6.5, -79.4);
    for (let i = 0; i < 6; i++) {
      const a = -0.5 - i * 0.52, x = -4.6 + Math.sin(a) * 3.9 + 1.4, z = -82.4 + Math.cos(a) * 3.9, h = 9.2 + i * 0.95;
      b.add(cyl(1.2, 1.35, h + 6, 20), 'brass', xf(x, (h - 6) / 2 - 0.2, z), Surf.Brass).use('silver', xf(x, h - 0.32, z, i));
    }
    b.box(9, 1.2, 6, xf(-8.6, 14.2, -89), 'woodX', wood, { r: 0.16 });
    b.add(cyl(1.6, 1.8, 20, 24), 'woodY', xf(-8.6, 4, -89), wood);
    s.knob(-9, 14.8, -90, 0.35, true);

    s.thread([
      [-0.8, 0, 6.4], [1.4, 0, 1.6], [2.4, 0.1, -2.2], [7, 0.4, -7], [11.2, 0.75, -11.6], [15.4, 0.4, -15.6], [17, 0.3, -18.6], [14.4, 1.0, -21.6], [13.4, 2.1, -24.2],
      [9.6, 3.5, -27], [4, 3.1, -27.6], [-1.6, 4.2, -29.6], [-6.4, 5.2, -33], [-9.4, 5, -36], [-11.6, 5.35, -41.4], [-14.6, 5.95, -46.2], [-11.4, 6.6, -51], [-6.4, 7.1, -54],
      [-0.6, 7.3, -57.2], [6.4, 7.8, -59.4], [13, 7.3, -62.8], [16.4, 7.9, -66.6], [16.2, 8, -69.4], [12.6, 8.4, -73], [7.6, 8.8, -76.6], [3.2, 6.3, -78.4], [-1.4, 9.2, -79.4], [-6.6, 11.6, -81.4], [-7.2, 13.6, -85.8], [-8.6, 14.8, -88.2],
    ]);

    // --- the rest of the bench, all the way round
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283, x = Math.sin(a) * (33 + r() * 5), z = -42 + Math.cos(a) * (62 + r() * 5);
      b.use('bottle' + Math.floor(r() * 4), xf(x, -6.2, z, a + Math.PI + (r() - 0.5), 0, 0, 1 + r() * 0.5), false);
    }
    const spots: [string, number, number, number][] = [['bottle2', -21, -20, 1], ['bottle3', 22, -30, 1.1], ['bottle1', -23.5, -62, 1.2], ['bottle3', 23, -80, 1], ['bottle0', -19, 6, 1.1], ['bottle2', 21, 4, 1], ['bottle1', 21, -48, 1], ['bottle0', -20, -76, 1.2]];
    for (const [id, x, z, k] of spots) b.use(id, xf(x, -6.2, z, r() * 6, 0, 0, k));
    const casts: P3[] = [[-9, -4.4, 0], [-15, -4.6, -9], [-8, -4.8, -22], [22, -4.6, -10], [21.5, -4.6, -40], [12, -4.8, -36], [-20, -4.6, -32], [1.5, -4.8, -40], [10, -4.6, -49], [-1, -4.8, -68], [-17, -4.6, -58], [-15, -4.8, -84], [20, -4.6, -92], [6, -4.8, -90]];
    casts.forEach(([x, y, z], i) => b.use(['l0', 'u1', 'l2', 'u0', 'l1'][i % 5] + ['r', '', 'w', ''][i % 4], xf(x, y, z, r() * 6, (r() - 0.5) * 0.4, (r() - 0.5) * 0.4)));
    for (let i = 0; i < 9; i++) b.use('tool' + (i % 4), xf(-24 + r() * 48, -4 + r() * 2, -90 + i * 11, r() * 6, H - 0.35 - r() * 0.3, 0), false);
    // jars of instruments, standing like trees
    for (const [x, z] of [[-24, -45], [24, -20], [19, -54], [-23, -88]] as [number, number][]) {
      b.add(cyl(2.4, 2.4, 8, 26), 'glass', xf(x, -2.4, z), Surf.Glass);
      for (let i = 0; i < 6; i++) b.use('tool' + (i % 4), xf(x + Math.sin(i * 1.05) * 1.3, -5, z + Math.cos(i * 1.05) * 1.3, i * 1.3, Math.cos(i * 1.05) * 0.17, -Math.sin(i * 1.05) * 0.17, 1.15), false);
    }
    s.goo = { y: -3.1, kind: 'melt', mesh: null as never };
    s.killY = -6;
  },
};
