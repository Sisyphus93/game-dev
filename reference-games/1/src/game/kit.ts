import { Vector3, type BufferGeometry } from 'three';
import { nextTask, rng, V, xf } from './core/math';
import { Surf } from './physics/world';
import type { MatKey, Overrides } from './render/materials';
import type { Atlas } from './render/textures';
import { denture, jawCast, type JawSpec } from './scan/jaw';
import { scan } from './scan/mesher';
import {
  apothecaryBottle, articulatorBow, block, bobbin, bunsen, bur, card, coin, crumb, cyl, doorknob, instrument, merge, mixingBowl, orb, placed,
  pulley, ring, rod, spline, sweep, turned, waxSheet,
} from './scan/props';
import { crown, looseTooth, shard, toothSeeds, toothT, type ToothKind } from './scan/teeth';

export interface Part { geo: BufferGeometry; mat: MatKey; o?: Overrides }
export interface Prefab { parts: Part[]; col?: BufferGeometry; surf: Surf }

/** Everything the stages are dressed with. Built once, at boot, then only instanced. */
export class Kit {
  p: Record<string, Prefab> = {};
  tooth: Record<ToothKind, BufferGeometry> = {} as never;
  hero!: BufferGeometry;
  shards: { geo: BufferGeometry; seed: Vector3 }[] = [];
  gums!: BufferGeometry;
  constructor(public atlas: Atlas) {}

  async build(step: (p: number, label: string) => void) {
    const casts: [string, JawSpec][] = [
      ['l0', { upper: false, seed: 3, missing: [] }],
      ['l1', { upper: false, seed: 11, missing: [2, 6] }],
      ['l2', { upper: false, seed: 29, missing: [0, 4, 5] }],
      ['u0', { upper: true, seed: 5, missing: [] }],
      ['u1', { upper: true, seed: 17, missing: [3, 8] }],
      ['h0', { upper: false, seed: 23, missing: [6], open: true }],
    ];
    const min: [number, number, number] = [-3.95, -0.15, -2.95], max: [number, number, number] = [3.95, 2.75, 3.75];
    for (let i = 0; i < casts.length; i++) {
      const [id, spec] = casts[i];
      step(i / 10, 'Pouring casts');
      await nextTask();
      const hi = scan(jawCast(spec), { min, max, cell: 0.118, ao: 0.75 });
      const lo = scan(jawCast(spec), { min, max, cell: 0.23, ao: 0.8 });
      const col = scan(jawCast(spec), { min, max, cell: 0.3, plain: true });
      this.p[id] = { parts: [{ geo: hi, mat: 'plaster' }], col, surf: Surf.Plaster };
      this.p[id + 'w'] = { parts: [{ geo: hi, mat: 'plasterWhite' }], col, surf: Surf.Plaster };
      this.p[id + 'r'] = { parts: [{ geo: hi, mat: 'plasterRose' }], col, surf: Surf.Plaster };
      this.p[id + 'far'] = { parts: [{ geo: lo, mat: 'plaster' }], col, surf: Surf.Plaster };
    }
    step(0.6, 'Drawing teeth');
    await nextTask();
    for (const k of ['i1', 'i2', 'c', 'm1', 'm2'] as ToothKind[])
      this.tooth[k] = scan(looseTooth(k), { min: [-0.55, -0.75, -0.5], max: [0.55, 0.8, 0.5], cell: 0.052, ao: 0.2, thick: 0.3 });
    this.hero = scan(toothT, { min: [-0.56, -0.04, -0.5], max: [0.56, 1.2, 0.5], cell: 0.03, ao: 0.16, thick: 0.34 });
    step(0.7, 'Scoring enamel');
    await nextTask();
    const seeds = toothSeeds(9);
    seeds.forEach((s, i) => this.shards.push({
      geo: scan(shard(toothT, seeds, i), { min: [-0.56, -0.04, -0.5], max: [0.56, 1.2, 0.5], cell: 0.05, ao: 0.2, thick: 0.3 }), seed: V(...s),
    }));
    step(0.8, 'Carving gums');
    await nextTask();
    this.gums = scan(denture(4), { min: [-2.9, -1.25, -1.7], max: [2.9, 0.45, 3.1], cell: 0.085, ao: 0.5, thick: 0.5 });
    // one giant molar in its own collar of gum, for the last stage
    const G = 4.6;
    const giant = (x: number, y: number, z: number) => {
      const t = crown('m2', x / G, (y - 0.3) / G, z / G) * G;
      return t;
    };
    this.p.giant = { parts: [{ geo: scan(giant, { min: [-2.4, -0.7, -2.1], max: [2.4, 3.2, 2.1], cell: 0.15, ao: 1.1, thick: 1 }), mat: 'tooth' }], col: scan(giant, { min: [-2.4, -0.7, -2.1], max: [2.4, 3.2, 2.1], cell: 0.34, plain: true }), surf: Surf.Bone };
    step(0.9, 'Laying out instruments');
    await nextTask();
    this.props();
    step(1, 'Laying out instruments');
  }

  private props() {
    const A = this.atlas.rect, P = this.p;
    const put = (id: string, surf: Surf, parts: Part[], col?: BufferGeometry | true) => {
      P[id] = { parts, surf, col: col === true ? merge(parts.filter((q) => q.mat !== 'paper').map((q) => q.geo)) : col };
    };
    // checkpoint: a doorknob on a scrap of door
    const plate = block(0.62, 1.15, 0.07, 0.03);
    put('knob', Surf.Wood, [
      { geo: merge([placed(block(1.25, 2.1, 0.5, 0.07, 0.02), xf(0, 1.05, 0)), placed(block(1.5, 0.28, 0.72, 0.06), xf(0, 0.14, 0))]), mat: 'woodY' },
      { geo: merge([placed(plate, xf(0, 1.32, 0.27)), placed(doorknob(), xf(0, 1.5, 0.3, 0, 0, 0, 0.78)), placed(ring(0.1, 0.03, 16, 6), xf(0, 0.98, 0.31))]), mat: 'brass' },
    ], placed(block(1.25, 2.1, 0.5, 0.07), xf(0, 1.05, 0)));

    // ligature: needle, bobbin
    const b = bobbin(0.34, 0.72);
    put('needle', Surf.Steel, [
      { geo: merge([turned([[0, 0], [0.05, 0.3], [0.05, 2.0], [0, 2.05]], 8)]), mat: 'steel' },
      { geo: placed(b.wood, xf(0, 0.62, 0)), mat: 'woodY' },
      { geo: placed(b.thread, xf(0, 0.62, 0)), mat: 'thread' },
    ]);

    put('coin', Surf.Brass, [{ geo: coin(1.5, 0.26), mat: 'brass' }], true);
    put('silver', Surf.Steel, [{ geo: coin(1.7, 0.3), mat: 'steel' }], true);

    for (let i = 0; i < 4; i++) {
      const r = [2.3, 1.7, 2.7, 1.9][i], h = [9, 7, 10.5, 12][i];
      const cork = turned([[0, h * 0.95], [r * 0.3, h * 0.95], [r * 0.34, h * 1.05], [r * 0.34, h * 1.05], [0, h * 1.055]], 16);
      put('bottle' + i, Surf.Glass, [
        { geo: apothecaryBottle(r, h), mat: 'glass' },
        { geo: cork, mat: 'woodY' },
        { geo: placed(card(r * 1.75, r * 1.2, A['bottle' + i], r + 0.02), xf(0, h * 0.36, 0)), mat: 'paper' },
      ], merge([cyl(r, r, h * 0.7, 14).translate(0, h * 0.35, 0), cyl(r * 0.38, r * 0.8, h * 0.3, 12).translate(0, h * 0.85, 0)]));
    }
    // clove-oil vial: restores a layer
    put('vial', Surf.Glass, [
      { geo: apothecaryBottle(0.3, 1.05), mat: 'glass' },
      { geo: turned([[0, 0.98], [0.11, 0.98], [0.13, 1.12], [0.13, 1.12], [0, 1.13]], 12), mat: 'woodY' },
      { geo: placed(card(0.5, 0.36, A.bottle0, 0.31), xf(0, 0.36, 0)), mat: 'paper' },
    ]);

    const bb = bunsen();
    put('bunsen', Surf.Brass, [{ geo: bb.iron, mat: 'iron' }, { geo: bb.brass, mat: 'brass' }], true);
    for (const k of [0, 1, 2, 3] as const) put('tool' + k, Surf.Steel, [{ geo: instrument(k, 16), mat: 'steel' }]);
    put('bowl', Surf.Rubber, [{ geo: mixingBowl(4.6, 3), mat: 'rubber' }], true);
    for (const k of [0, 1] as const) put('bur' + k, Surf.Steel, [{ geo: bur(k, 5), mat: 'steel' }], true);
    put('pulley', Surf.Brass, [{ geo: pulley(3.2, 0.9, 5), mat: 'brass' }], true);
    put('pulleyS', Surf.Steel, [{ geo: pulley(1.9, 0.7, 4), mat: 'steel' }], true);

    // seafoam cabinet drawer, closed size 6 × 2.9 × 7, front face at z = 0
    const dr = merge([
      placed(block(6, 2.55, 0.5, 0.1, 0.02), xf(0, -0.17, -0.25)),
      placed(block(5.3, 0.3, 6.5, 0.05), xf(0, 0.8, -3.7)),
      placed(block(5.6, 0.25, 6.6, 0.05), xf(0, -1.2, -3.7)),
      placed(block(0.25, 2.2, 6.6, 0.05), xf(-2.7, -0.2, -3.7)), placed(block(0.25, 2.2, 6.6, 0.05), xf(2.7, -0.2, -3.7)),
      placed(block(5.6, 2.2, 0.25, 0.05), xf(0, -0.2, -6.9)),
    ]);
    const cup = merge([placed(sweep(spline([[-0.8, 0, 0], [-0.6, -0.12, 0.45], [0, -0.16, 0.62], [0.6, -0.12, 0.45], [0.8, 0, 0]]), 0.11, 18, 8), xf(0, -0.6, 0)), placed(orb(0.17, 10), xf(-0.8, -0.6, 0)), placed(orb(0.17, 10), xf(0.8, -0.6, 0))]);
    for (let i = 0; i < 5; i++) put('drawer' + i, Surf.Enamel, [
      { geo: dr, mat: 'enamel' },
      { geo: cup, mat: 'brass' },
      { geo: placed(card(2.5, 0.9, A['name' + i * 2]), xf(0, 0.42, 0.02)), mat: 'paper' },
    ], placed(block(6, 2.55, 7, 0.1), xf(0, -0.24, -3.5)));

    // backlit film
    put('lightbox', Surf.Light, [
      { geo: merge([placed(block(11, 0.5, 0.9, 0.1), xf(0, 2.6, 0)), placed(block(11, 0.5, 0.9, 0.1), xf(0, -2.6, 0)), placed(block(0.5, 5.6, 0.9, 0.1), xf(-5.25, 0, 0)), placed(block(0.5, 5.6, 0.9, 0.1), xf(5.25, 0, 0)), placed(block(10.8, 5.4, 0.3, 0.05), xf(0, 0, -0.35))]), mat: 'enamel' },
      { geo: placed(card(10, 4.7, [0, 0, 1, 1]), xf(0, 0, 0.05)), mat: 'xray', o: { lit: 2.1 } },
    ], placed(block(10, 4.7, 0.2, 0.05), xf(0, 0, 0)));

    // boxwood rule, 24 long
    put('rule', Surf.Wood, [
      { geo: block(24, 0.34, 2.6, 0.06, 0.01), mat: 'woodX' },
      { geo: placed(card(23.8, 2.5, A.rule), xf(0, 0.176, 0, 0, -Math.PI / 2)), mat: 'paper' },
    ], block(24, 0.34, 2.6, 0.06));

    for (let i = 0; i < 3; i++) {
      const g = waxSheet([4.6, 5.4, 3.8][i], [4.2, 3.6, 5][i], 0.55, i + 1);
      put('wax' + i, Surf.Wax, [{ geo: g, mat: 'wax' }], g);
    }
    // shade guide: a tooth on a stalk, big enough to stand on
    const s = 2.5, sh = (x: number, y: number, z: number) => crown('m2', x / s, (y - 0.1) / s, z / s) * s;
    const o = { min: [-1.4, -0.5, -1.2] as [number, number, number], max: [1.4, 1.8, 1.2] as [number, number, number] };
    const sg = scan(sh, { ...o, cell: 0.1, ao: 0.6, thick: 0.6 });
    put('shade', Surf.Bone, [
      { geo: sg, mat: 'tooth' },
      { geo: merge([cyl(0.2, 0.24, 9, 12).translate(0, -4.7, 0), placed(turned([[0.2, 0], [0.62, 0.05], [0.7, 0.3], [0.7, 0.3], [0.3, 0.42]], 20), xf(0, -0.45, 0))]), mat: 'steel' },
    ], scan(sh, { ...o, cell: 0.22, plain: true }));

    put('bowLow', Surf.Brass, [{ geo: articulatorBow(7.4, 7, false, 4.4), mat: 'brass' }], true);
    put('bowUp', Surf.Brass, [{ geo: articulatorBow(7.4, 7, true, 4.4), mat: 'brass' }]);

    put('crumbs', Surf.Plaster, [{ geo: merge(Array.from({ length: 7 }, (_, i) => { const r = rng(i + 40); return placed(crumb(i, 0.1 + r() * 0.2), xf((r() - 0.5) * 2.4, 0.06, (r() - 0.5) * 2.4, r() * 6, r() * 6)); })), mat: 'plaster' }]);
    put('roll', Surf.Cloth, [{ geo: placed(turned([[0, 0], [0.62, 0.02], [0.78, 0.12], [0.8, 0.3], [0.8, 4.1], [0.76, 4.3], [0.6, 4.4], [0, 4.36]], 20), xf(0, 0.8, 2.2, 0, -Math.PI / 2)), mat: 'plasterWhite' }], true);
    put('strut', Surf.Brass, [{ geo: merge([rod(V(0, 0, 0), V(0, 6, 0), 0.22), orb(0.42, 14).translate(0, 6, 0), orb(0.42, 14)]), mat: 'brass' }], true);
  }
}

