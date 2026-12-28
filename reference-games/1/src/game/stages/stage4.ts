import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import { clamp, noise3, rng, V, xf } from '../core/math';
import { Surf } from '../physics/world';
import { Arch } from '../scan/jaw';
import { block, cyl, fin, merge, orb, placed, rod, turned } from '../scan/props';
import type { P3, StageDef } from './builder';
import { burHazard } from './machines';

const arch = new Arch(20, 24, 9, 0);
const N = 20, PITCH = arch.length / N;
const slot = (i: number) => arch.at(-arch.length / 2 + (i + 0.5) * PITCH);
/** Lower arch, left to right. A gap is the only safe place when it closes. */
const LOWER = 'xx.xxx.xxx.xxxx.xx.x'.split('');

/** Gum swept along the arch, flattened on top, swollen between sockets. */
function gumArch(top: number, thick: number, half: number, up: boolean) {
  const nu = 150, nv = 22, pos: number[] = [], idx: number[] = [], bake: number[] = [];
  for (let i = 0; i <= nu; i++) {
    const s = (i / nu - 0.5) * arch.length * 1.03, p = arch.at(clamp(s, -arch.length / 2 + 0.01, arch.length / 2 - 0.01));
    const over = Math.abs(s) - arch.length / 2, tx = Math.cos(p.a), tz = -Math.sin(p.a);
    const cx = p.x + (over > 0 ? tx * over * Math.sign(s) : 0), cz = p.z + (over > 0 ? tz * over * Math.sign(s) : 0), end = over > 0 ? 0.35 : 1;
    const f = ((s / PITCH + 1000) % 1) - 0.5;
    for (let j = 0; j <= nv; j++) {
      const a = (j / nv) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
      const w = half * end * (1 + 0.07 * Math.cos(f * Math.PI * 2)), sx = Math.sign(c) * Math.pow(Math.abs(c), 0.62) * w;
      const sy = Math.sign(q) * Math.pow(Math.abs(q), 0.55) * (thick / 2) * end;
      const x = cx + Math.sin(p.a) * sx, z = cz + Math.cos(p.a) * sx, n = noise3(x * 0.5, sy + 4, z * 0.5) * 0.22 + noise3(x * 1.7, sy, z * 1.7) * 0.06;
      pos.push(x, (up ? top + thick / 2 : top - thick / 2) + sy * (1 + n * 0.3) + (Math.abs(q) > 0.6 ? n * 0.4 : 0), z + n * 0.5);
      bake.push(255 * clamp(0.62 + 0.38 * Math.abs(q), 0, 1), 190, 120, 255);
      if (i < nu && j < nv) { const A = i * (nv + 1) + j, B = A + 1, C = A + nv + 1, E = C + 1; idx.push(A, C, B, B, C, E); }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('bake', new BufferAttribute(new Uint8Array(bake), 4, true));
  g.setIndex(idx); g.computeVertexNormals();
  return fin(g);
}

/** Shared with the finale: how far the upper jaw is raised, 0 closed. */
export const bite = { y: 9.5 };
const PERIOD = 7.4, LIFT = 9.5;

/**
 * IV — Occlusion. The mouth she has been building, with one gap in it.
 * Round the lower arch while the upper one bites, up the hinge, back along the
 * top of the moving jaw, and out through the door.
 */
export const stage4: StageDef = {
  id: 3,
  roman: 'IV',
  name: 'Occlusion',
  line: 'There is one gap left in her. It is exactly your size.',
  look: {
    key: { pos: [-10, 84, 40], target: [0, 0, 6], kelvin: 4700, lux: 9.5, angle: 0.44, penumbra: 0.5 },
    practicals: [
      { pos: [0, 2.4, 8], kelvin: 1800, cd: 120, flicker: 0.12 },
      { pos: [-30, 14, -22], kelvin: 9500, cd: 150 },
      { pos: [31, 13, -14], kelvin: 8600, cd: 120 },
    ],
    fog: { density: 0.0125, base: -3, fall: 0.04, albedo: [1, 0.86, 0.8], g: 0.5, ambient: 0.62 },
    exposure: 1.05, shade: [0.95, 0.78, 0.76], room: 3.6, roomGain: 0.7, glow: [1.2, 1.6, 2],
  },
  gi: { min: [-36, -5, -34], max: [38, 34, 34], cell: 4.4 },
  her: { mode: 'crown', from: 0.045, home: [0, 6.6, 3], floor: -1.6, patience: 1.5 },
  hints: [[0.03, 'When the shadow comes down, be in a gap.', 'When the shadow comes down, be in a gap.'], [0.6, 'Up the hinge. Ride her upper jaw.', 'Up the hinge. Ride her upper jaw.']],

  build(b, s) {
    const r = rng(404), G = b.kit.p.giant;
    b.add(gumArch(0.5, 5, 3.5, false), 'gum', xf(), Surf.Wax);

    // --- start
    b.box(11, 5, 8, xf(-20.5, 0.4, -15.6), 'woodX', Surf.Wood, { r: 0.18 });
    s.knob(-24.6, 2.9, -15.4, Math.PI / 2);

    LOWER.forEach((k, i) => {
      if (k === '.') return;
      const p = slot(i);
      b.use('giant', xf(p.x, 0.02 + noise3(i, 3, 3) * 0.12, p.z, p.a + noise3(i, 1, 1) * 0.12, noise3(i, 5, 1) * 0.05, noise3(i, 8, 1) * 0.05));
    });
    const on = (i: number, lift = 2.6): P3 => { const p = slot(i); return [p.x, lift, p.z]; };
    s.lig('O', ...on(2, 0.45)); s.lig('P', ...on(6, 0.45)); s.lig('Q', ...on(10, 0.45));
    const mid = slot(10);
    s.knob(mid.x + Math.sin(mid.a) * 2.1, 0.45, mid.z + Math.cos(mid.a) * 2.1, mid.a + Math.PI);
    s.lig('R', ...on(15, 0.45)); s.vial(...on(18, 0.5));
    burHazard(b, s, null, slot(8).x, 2.4, slot(8).z, 0, 0.62, 0.8);
    burHazard(b, s, null, slot(13).x, 2.4, slot(13).z, 1, 0.62, 0.8);
    burHazard(b, s, null, slot(4).x, 2.4, slot(4).z, 1, 0.55, 0.75);

    // --- the upper jaw, one moving piece
    const up = new Group(), gum = gumArch(5.5, 2.8, 3.3, true);
    up.add(b.mesh(gum, 'gum'));
    const teeth: BufferGeometry[] = [];
    for (let i = 0; i < N; i++) { const p = slot(i); teeth.push(placed(G.parts[0].geo, xf(p.x, 5.75, p.z, p.a + noise3(i, 9, 4) * 0.1, 0, Math.PI))); }
    const tm = new Mesh(merge(teeth), b.lib.get('tooth')); tm.castShadow = tm.receiveShadow = true; up.add(tm);
    // brass bow over the top: the running surface
    const planks: BufferGeometry[] = [];
    for (let i = 0; i < 46; i++) { const p = arch.at((i / 45 - 0.5) * arch.length * 0.98); planks.push(placed(block(2.05, 0.34, 3.3, 0.08), xf(p.x, 8.42, p.z, p.a))); }
    const deck = merge(planks); up.add(b.mesh(deck, 'brass'));
    let slammed = false;
    b.mover(up, [{ geo: deck, surf: Surf.Brass }], (_m, t) => {
      const k = (t % PERIOD) / PERIOD;
      const y = k < 0.5 ? 1 : k < 0.62 ? 1 - 0.018 * Math.abs(Math.sin(t * 34)) : k < 0.645 ? 1 - ((k - 0.62) / 0.025) ** 2 : k < 0.74 ? 0 : (k - 0.74) / 0.26;
      bite.y = LIFT * (k >= 0.74 ? y * y * (3 - 2 * y) : y);
      up.position.y = bite.y;
    });
    const mouth = V(0, 3, 14);
    s.ticks.push((w) => {
      const k = (w.t % PERIOD) / PERIOD;
      if (k > 0.5 && k < 0.6 && !slammed) { slammed = true; w.noise('creak', mouth, 1); w.noise('raise', mouth); w.boom(mouth, 0.35); }
      if (k > 0.64 && slammed) { slammed = false; w.noise('jaw', mouth, 1.4); w.noise('stab', mouth); w.boom(w.pos, 0.95); }
      if (k > 0.628 && k < 0.75 && w.pos.y > 1.15 && w.pos.y < bite.y + 6.6 && arch.dist(w.pos.x, w.pos.z) < 2.7) w.die('crush');
    });

    // --- the hinge: brass post, coins driven into it
    const hx = 26.4, hz = -13;
    b.add(turned([[0, -4], [0.9, -4], [0.9, 21.5], [1.3, 21.8], [1.3, 22.6], [0, 22.8]], 26), 'brass', xf(hx, 0, hz), Surf.Brass);
    b.box(8, 5, 6, xf(21.8, 0.2, -13), 'woodX', Surf.Wood, { r: 0.18 });
    s.knob(19.2, 2.7, -14.2, 0.6);
    for (let i = 0; i < 8; i++) {
      const a = -1.9 + i * 0.86, y = 4.35 + i * 1.72;
      b.use('silver', xf(hx + Math.sin(a) * 2.5, y - 0.33, hz + Math.cos(a) * 2.5, i));
      b.add(rod(V(hx, y - 0.4, hz), V(hx + Math.sin(a) * 2.2, y - 0.4, hz + Math.cos(a) * 2.2), 0.16), 'iron');
    }
    b.box(4.4, 0.6, 4.4, xf(24.4, 17.2, -8.6), 'woodX', Surf.Wood, { r: 0.12 });
    b.add(rod(V(hx, 17, hz), V(24.4, 17, -8.6), 0.24), 'iron');

    // --- what is left of the door
    b.box(7.4, 0.7, 5, xf(0, 18.7, 17.2), 'woodX', Surf.Wood, { r: 0.12 });
    b.box(7.4, 11, 0.7, xf(0, 24.4, 14.9), 'woodY', Surf.Wood, { r: 0.12 });
    b.box(5.4, 4, 0.3, xf(0, 26.6, 15.3), 'woodY', Surf.Wood, { r: 0.1 });
    for (const q of [-1, 1]) b.add(rod(V(q * 3.4, 19, 17.2), V(q * 3.4, 56, 15), 0.05), 'thread', xf(), null, { over: { glow: 0.1 } });
    s.knob(1.2, 19.05, 16.4, 0.12, true);
    s.lig('S', arch.at(18).x, 8.6, arch.at(18).z);
    s.ligs[s.ligs.length - 1].rides = up; // sits on the moving bow

    const ringPts: P3[] = [];
    for (let i = 0; i < N; i++) ringPts.push(on(i, LOWER[i] === '.' ? 0.6 : 2.7));
    const back: P3[] = [];
    for (let i = 17; i >= 10; i--) { const p = slot(i); back.push([p.x, 14.5, p.z]); }
    s.thread([[-21, 2.9, -15.4], [-20.4, 2.9, -12.4], ...ringPts, [20.6, 2.7, -11.4], [22.6, 3, -13], ...Array.from({ length: 8 }, (_, i) => { const a = -1.9 + i * 0.86; return [hx + Math.sin(a) * 2.5, 4.4 + i * 1.72, hz + Math.cos(a) * 2.5] as P3; }), [24.4, 17.6, -8.8], ...back, [1, 17.6, 21.4], [0.6, 19.1, 17.6]]);

    // --- surroundings: her other attempts
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * 6.283, k = 1.7 + r() * 1.6, q = 37 + r() * 7;
      b.use(['l0', 'u0', 'l2', 'u1', 'l1'][i % 5] + (i % 3 ? 'far' : 'r'), xf(Math.sin(a) * q, -5 + r() * 2, 4 + Math.cos(a) * q, a + Math.PI + (r() - 0.5), (r() - 0.5) * 0.5, (r() - 0.5) * 0.5, k), false);
    }
    for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.2; b.use('tool' + (i % 4), xf(Math.sin(a) * 31, -5, 4 + Math.cos(a) * 32, a + 2, 0.24, 0.12, 2.1), false); }
    for (let i = 0; i < 16; i++) { const a = r() * 6.28, q = 8 + r() * 20, y = 24 + r() * 14, x = Math.sin(a) * q, z = 4 + Math.cos(a) * q; b.add(rod(V(x, y, z), V(x + r(), 60, z + r()), 0.03, 5), 'thread', xf(), null, { over: { glow: 0.12 } }); b.add(b.kit.tooth[(['i1', 'c', 'm1', 'm2', 'i2'] as const)[i % 5]], 'tooth', xf(x, y - 0.4, z, r() * 6, r(), r(), 1.5)); }
    b.add(merge([cyl(4.2, 5.4, 3.2, 40), orb(1.4).translate(0, 1.6, 0)]), 'gum', xf(0, -2.4, 3));
    s.goo = { y: -2.3, kind: 'spit', mesh: null as never };
    s.killY = -5;
  },
};
