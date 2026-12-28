import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  bakeAO,
  candle,
  colored,
  column,
  deadTree,
  fencePost,
  finalize,
  gothicArch,
  grassTuft,
  gravestone,
  ribbon,
  rock,
  sculptBox,
  skull,
  taperedTube,
} from "./geometry";
import { GreatBell, Level, RoseWindow, makeFlame } from "./level";
import { Rng, TAU, fbm3, kelvin, smoothstep } from "./math";

export const SPAWN = new THREE.Vector3(0, 0.3, 34.2);
export const TOWER = new THREE.Vector3(0, 0, -56);
export const DECK_Y = 30;

export const towerPoint = (deg: number, r: number, y: number) => {
  const a = THREE.MathUtils.degToRad(deg);
  return new THREE.Vector3(TOWER.x + Math.sin(a) * r, y, TOWER.z + Math.cos(a) * r);
};

export const pathX = (z: number) => Math.sin(z * 0.18) * 1.8;

export function yardHeight(x: number, z: number) {
  const off = Math.abs(x - pathX(z));
  let h = fbm3(x * 0.33, 0.7, z * 0.33, 3) * 0.6 * smoothstep(0.9, 3.2, off);
  h += fbm3(x * 1.4, 3.1, z * 1.4, 2) * 0.07;
  h += smoothstep(3, -4.6, z) * 1.6;
  return h;
}

const M = (x: number, y: number, z: number, ry = 0, s: number | [number, number, number] = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")),
    Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s),
  );

/** Displaced heightfield slab with a cut-earth skirt, like a slice of a model-maker's base. */
function terrain(x0: number, x1: number, z0: number, z1: number) {
  const nx = Math.ceil((x1 - x0) / 0.4);
  const nz = Math.ceil((z1 - z0) / 0.4);
  const verts: number[] = [];
  const idx: number[] = [];
  const px = (i: number) => x0 + ((x1 - x0) * i) / nx;
  const pz = (j: number) => z0 + ((z1 - z0) * j) / nz;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) verts.push(px(i), yardHeight(px(i), pz(j)), pz(j));
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const c = a + nx + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  const skirt = (count: number, at: (k: number) => [number, number], flip: boolean) => {
    const base = verts.length / 3;
    for (let k = 0; k <= count; k++) {
      const [x, z] = at(k);
      const h = yardHeight(x, z);
      verts.push(x, h, z, x, -3.2, z);
    }
    for (let k = 0; k < count; k++) {
      const t = base + k * 2;
      if (flip) idx.push(t, t + 2, t + 1, t + 2, t + 3, t + 1);
      else idx.push(t, t + 1, t + 2, t + 2, t + 1, t + 3);
    }
  };
  skirt(nx, (k) => [px(k), z1], false);
  skirt(nx, (k) => [px(k), z0], true);
  skirt(nz, (k) => [x0, pz(k)], false);
  skirt(nz, (k) => [x1, pz(k)], true);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return bakeAO(g, { ao: 0, tint: 0.3, seed: 4 });
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function buildYard(L: Level) {
  const { mats } = L;
  const rng = new Rng(101);
  L.solid(terrain(-13, 13, 17.5, 40), mats.ground, [0, 0, 0], { surface: "earth" });
  L.solid(terrain(-13, 13, -6.4, 12), mats.ground, [0, 0, 0], { surface: "earth" });
  L.addWater(-13, 13, 12, 17.5, -1.9);
  L.rigid.addStaticBox(new THREE.Vector3(0, -0.6, 28.75), new THREE.Vector3(13, 0.5, 11.25));
  L.rigid.addStaticBox(new THREE.Vector3(0, -0.6, 3), new THREE.Vector3(13, 0.5, 9));
  // ravine walls
  for (const z of [17.6, 11.9]) {
    for (let x = -12; x <= 12; x += 2.4) L.solid(rock(0.9, x * 3 + z, 1.3, 3), mats.stoneDry, [x + rng.range(-0.4, 0.4), -1.1, z + (z > 15 ? 0.25 : -0.25)], { collide: false });
  }

  // the open grave you wake in
  L.solid(sculptBox(1.3, 0.16, 2.5, { seed: 3, seg: 6 }), mats.wood, [0, 0.04, 34.4], { surface: "wood", collide: box(1.3, 0.16, 2.5) });
  L.solid(sculptBox(1.25, 0.1, 2.3, { seed: 8, seg: 6 }), mats.wood, [1.35, 0.42, 34.6], { rz: 1.1, surface: "wood", collide: false });
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU;
    const x = Math.cos(a) * 1.35;
    const z = 34.4 + Math.sin(a) * 2.05;
    if (z < 32.8) continue;
    L.solid(rock(rng.range(0.16, 0.34), i, 0.6, 2), mats.ground, [x - 0.1, 0.03, z], { ry: rng.range(0, TAU), collide: false });
  }
  L.solid(gravestone(0, 5), mats.stone, [-1.75, -0.02, 35.3], { ry: Math.PI - 0.45, rz: 0.08, collide: box(0.66, 1.0, 0.2, 0, 0.5, 0) });

  // gravestones (instanced, four carved variants)
  const variants = [gravestone(0, 11), gravestone(1, 23), gravestone(2, 37), gravestone(3, 53)];
  const colliders = [
    box(0.66, 1.0, 0.18, 0, 0.48, 0),
    mergeGeometries([box(0.2, 1.3, 0.15, 0, 0.62, 0), box(0.74, 0.18, 0.15, 0, 0.9, 0)])!,
    box(0.4, 1.5, 0.4, 0, 0.75, 0),
    mergeGeometries([box(0.19, 1.35, 0.15, 0, 0.66, 0), box(0.7, 0.17, 0.14, 0, 1.0, 0)])!,
  ];
  const lists: THREE.Matrix4[][] = [[], [], [], []];
  const clearings: [number, number, number][] = [
    [0, 34.4, 3],
    [7.5, 23, 3.8],
    [4.7, 23.6, 1.6],
    [-7.8, 22.4, 2.6],
    [-6.6, 6.5, 2.6],
    [-6.8, 1.2, 2.6],
    [-4.4, 8.4, 1.2],
    [2.4, -4.8, 2],
    [-1.8, 18.6, 1.8],
    [4.2, 17.8, 1.6],
    [-0.5, 10.8, 1.8],
    [4.1, 11.5, 1.6],
  ];
  const free = (x: number, z: number, pad: number) =>
    Math.abs(x - pathX(z)) > pad && !clearings.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r);
  for (let z = -2.6; z < 38; z += 2.35) {
    if (z > 10.6 && z < 18.8) continue;
    if (Math.abs(z - 27) < 1.3) continue;
    for (let x = -11.3; x <= 11.4; x += 2.05) {
      const jx = x + rng.range(-0.55, 0.55);
      const jz = z + rng.range(-0.4, 0.4);
      if (!free(jx, jz, 1.9) || rng.next() < 0.34) continue;
      const v = rng.int(0, 3);
      const s = rng.range(0.82, 1.15);
      lists[v].push(M(jx, yardHeight(jx, jz) - 0.06, jz, rng.range(-0.3, 0.3), s, rng.range(-0.1, 0.14), rng.range(-0.12, 0.12)));
    }
  }
  variants.forEach((geo, i) => L.instanced(geo, mats.stone, lists[i], { collider: colliders[i] }));

  // low boundary wall (first leap)
  for (let x = -12.4; x <= 12.4; x += 1.55) {
    const h = 0.68 + rng.next() * 0.18;
    const y = yardHeight(x, 27);
    L.block(mats.stoneDry, x, y + h / 2 - 0.1, 27, 1.6, h, 0.55, { seed: Math.floor(x * 9) });
  }
  L.solid(gothicArch(1.25, 1.7, 1.0, 0.16), mats.iron, [pathX(27), yardHeight(pathX(27), 27) + 0.5, 27.0], { collide: false });

  // mausoleum with stepped approach (ember one)
  L.block(mats.masonry, 7.5, 1.1, 23, 3.6, 2.2, 3.4);
  L.block(mats.stone, 7.5, 2.32, 23, 4.0, 0.26, 3.8);
  L.solid(gothicArch(0.55, 1.0, 0.55, 0.11), mats.stone, [5.66, 0, 23], { ry: Math.PI / 2, collide: false });
  L.solid(sculptBox(0.08, 1.5, 0.95, { seed: 2 }), mats.iron, [5.69, 0.75, 23], { collide: false });
  for (const dz of [-1.5, 1.5]) L.solid(column(0.17, 2.1, 9 + dz, false), mats.stone, [5.45, 0, 23 + dz], { collide: box(0.36, 2.2, 0.36, 0, 1.1, 0) });
  L.block(mats.stone, 4.55, 0.45, 24.9, 1.15, 0.9, 1.15);
  L.block(mats.stone, 4.85, 0.85, 21.0, 1.15, 1.7, 1.15);
  L.addEmber(8, 3.1, 23);

  // broken colonnade ascent (ember two)
  const stumps: [number, number, number][] = [
    [-6.0, 22.8, 0.9],
    [-7.9, 21.3, 1.75],
    [-9.4, 23.2, 2.6],
  ];
  for (const [x, z, top] of stumps) {
    L.solid(column(0.5, top + 0.15, Math.floor(x * 13)), mats.stone, [x, -0.15, z], {
      collide: new THREE.CylinderGeometry(0.56, 0.56, top + 0.15, 14).translate(0, (top + 0.15) / 2, 0),
    });
  }
  L.addEmber(-9.4, 3.3, 23.2);

  // curved root bridge over the ink ravine
  const bridge = [
    new THREE.Vector3(-1.6, -0.1, 18.6),
    new THREE.Vector3(-3.3, 0.75, 16.6),
    new THREE.Vector3(-3.3, 0.95, 14.2),
    new THREE.Vector3(-1.7, 0.7, 12.6),
    new THREE.Vector3(-0.5, -0.05, 11.0),
  ];
  L.solid(ribbon(bridge, 1.35, 0.36, 60, 9, 0.05), mats.bark, [0, 0, 0], { surface: "wood" });
  for (const off of [-0.72, 0.72]) {
    const pts = bridge.map((p, i) => new THREE.Vector3(p.x + off + Math.sin(i * 2.1 + off) * 0.14, p.y - 0.12, p.z));
    L.solid(taperedTube(pts, 0.17, 0.11, 7, 40, 5 + off), mats.bark, [0, 0, 0], { collide: false });
  }
  for (let i = 1; i < 4; i++) {
    const p = bridge[i];
    L.solid(taperedTube([p.clone().add(new THREE.Vector3(0.2, -0.25, 0)), p.clone().add(new THREE.Vector3(0.6, -1.3, 0.2)), p.clone().add(new THREE.Vector3(0.3, -2.6, 0.1))], 0.12, 0.04, 6, 12, i), mats.bark, [0, 0, 0], { collide: false });
  }
  // stepping stones: the riskier shortcut
  const stones: [number, number, number][] = [
    [3.8, 16.2, 0.02],
    [5.3, 14.5, 0.22],
    [4.0, 12.9, 0.28],
  ];
  for (const [x, z, top] of stones) {
    const g = column(0.52, 2.8, Math.floor(z * 5), false);
    L.solid(g, mats.stone, [x, top - 2.8, z], { collide: new THREE.CylinderGeometry(0.56, 0.56, 2.8, 14).translate(0, 1.4, 0) });
  }

  // crypt roofs (ember three requires a flare dash)
  L.block(mats.stone, -4.4, 0.45, 8.6, 1.0, 1.1, 1.0);
  L.block(mats.masonry, -6.6, 0.6, 6.5, 3.0, 1.45, 2.6);
  L.block(mats.stone, -6.6, 1.38, 6.5, 3.25, 0.18, 2.85);
  L.block(mats.masonry, -6.8, 1.3, 1.1, 2.8, 2.6, 2.3);
  L.block(mats.stone, -6.8, 2.68, 1.1, 3.05, 0.18, 2.55);
  L.addEmber(-6.8, 3.45, 1.1);

  // hill steps to the chapel door
  for (let i = 0; i < 7; i++) {
    const z = 0.6 - i * 0.82;
    const y = yardHeight(pathX(z) * 0.3, z - 0.3);
    L.block(mats.stoneDry, pathX(z) * 0.3, y - 0.07, z - 0.2, 2.6, 0.22, 0.85, { seed: i + 40 });
  }

  // dead trees ring every azimuth of the field
  const trees = [deadTree(7), deadTree(19), deadTree(31)];
  const trunk = new THREE.CylinderGeometry(0.2, 0.28, 2.4, 7).translate(0, 1.2, 0);
  const tl: THREE.Matrix4[][] = [[], [], []];
  const treeSpots: [number, number][] = [
    [-11.8, 37], [11.6, 36.5], [-12, 30], [12.1, 28.6], [-12.2, 19.2], [12, 19], [-10.8, 10.4], [11.4, 9.8], [8.6, 4.2],
    [-11.8, -1.8], [11.8, -2.6], [6.6, 33.5], [-7.4, 31.4], [10, 15], [-10.4, 14.6], [3.5, 38.8], [-4, 39.2], [9.5, -0.5],
  ];
  treeSpots.forEach(([x, z], i) => tl[i % 3].push(M(x, z > 12 && z < 17.5 ? -2 : yardHeight(x, z) - 0.1, z, rng.range(0, TAU), rng.range(0.9, 1.5))));
  trees.forEach((g, i) => L.instanced(g, mats.bark, tl[i], { collider: trunk, surface: "wood" }));

  // perimeter railings + invisible diorama glass
  const post = fencePost(1.0);
  const fl: THREE.Matrix4[] = [];
  for (let z = -5.6; z <= 39.6; z += 0.36) {
    for (const x of [-12.8, 12.8]) if (!(z > 12 && z < 17.5) && rng.next() > 0.06) fl.push(M(x, yardHeight(x, z) - 0.05, z, 0, rng.range(0.85, 1.1), rng.range(-0.05, 0.05), rng.range(-0.08, 0.08)));
  }
  for (let x = -12.8; x <= 12.8; x += 0.36) fl.push(M(x, yardHeight(x, 39.7) - 0.05, 39.7, 0, rng.range(0.85, 1.1), rng.range(-0.08, 0.08)));
  L.instanced(post, mats.iron, fl, { jitter: 0.3 });
  L.collision.addStatic(box(0.5, 9, 47), M(-13.15, 2, 16.8), "metal");
  L.collision.addStatic(box(0.5, 9, 47), M(13.15, 2, 16.8), "metal");
  L.collision.addStatic(box(27, 9, 0.5), M(0, 2, 40.2), "metal");

  // rocks, skulls, grass
  const rocks = [rock(0.4, 2), rock(0.28, 9, 0.6), rock(0.62, 15, 0.8)];
  const rl: THREE.Matrix4[][] = [[], [], []];
  for (let i = 0; i < 150; i++) {
    const x = rng.range(-12.4, 12.4);
    const z = rng.range(-5.6, 39.4);
    if ((z > 11.4 && z < 18.2) || !free(x, z, 1.5)) continue;
    rl[i % 3].push(M(x, yardHeight(x, z) - 0.05, z, rng.range(0, TAU), rng.range(0.4, 1.0)));
  }
  rocks.forEach((g, i) => L.instanced(g, mats.stoneDry, rl[i], { cast: i === 2 }));
  const sl: THREE.Matrix4[] = [];
  for (let i = 0; i < 28; i++) {
    const x = rng.range(-12, 12);
    const z = rng.range(-4, 38);
    if (z > 11 && z < 18.5) continue;
    sl.push(M(x, yardHeight(x, z) + 0.08, z, rng.range(0, TAU), rng.range(0.7, 1.05), rng.range(-0.6, 0.3), rng.range(-0.5, 0.5)));
  }
  L.instanced(skull(4), mats.bone, sl);
  const gl: THREE.Matrix4[] = [];
  for (let i = 0; i < 1500; i++) {
    const x = rng.range(-12.7, 12.7);
    const z = rng.range(-6, 39.6);
    if ((z > 11.8 && z < 17.7) || Math.abs(x - pathX(z)) < 0.8) continue;
    gl.push(M(x, yardHeight(x, z) - 0.02, z, rng.range(0, TAU), rng.range(0.55, 1.35)));
  }
  L.instanced(grassTuft(3), mats.grass, gl, { cast: false, jitter: 0.35 });

  // votive candle clusters
  const candleGeo = candle(0.06, 0.24, 6);
  const cl: THREE.Matrix4[] = [];
  const clusters: [number, number, boolean][] = [
    [-1.7, 35.6, true],
    [2.9, 29.3, true],
    [-3.6, 21.0, false],
    [3.4, 8.2, true],
    [-2.4, -4.9, true],
  ];
  for (const [cx, cz, lit] of clusters) {
    for (let i = 0; i < 7; i++) {
      const x = cx + rng.range(-0.45, 0.45);
      const z = cz + rng.range(-0.35, 0.35);
      const s = rng.range(0.6, 1.4);
      const y = yardHeight(x, z) - 0.02;
      cl.push(M(x, y, z, rng.range(0, TAU), s));
      if (lit && i % 3 === 0) {
        const f = makeFlame(0.07, 0.13, 3.2, kelvin(1900), 0.22, 0.55, i + cz);
        f.group.position.set(x, y + 0.25 * s, z);
        L.root.add(f.group);
      }
    }
    if (lit) L.addLight(new THREE.Vector3(cx, yardHeight(cx, cz) + 0.55, cz), 1850, 2.6, 6, 0.25);
  }
  L.instanced(candleGeo, mats.tallow, cl, { cast: false });

  L.addLantern(new THREE.Vector3(1.8, yardHeight(1.8, -4.8), -4.8), new THREE.Vector3(1.0, 1.75, -4.3), 0, "The Chapel Door");
  L.addMoths(new THREE.Vector3(1.0, 1.4, 5.0), 14);

  L.addWhisper(0, 0.6, 34, 2, "You wake in a shallow grave. Yours is the last flame in the Dollmaker's little world.");
  L.addWhisper(0.6, 0.6, 29.4, 2.6, "Leap the old wall. Hold the leap longer to rise higher.");
  L.addWhisper(-0.8, 0.6, 20.2, 3, "The ink drowns any flame. Cross by the root \u2014 or dare the stones.");
  L.addWhisper(0, 0.8, 9.2, 3.6, "Something tall walks among the graves. Cup your flame (E) and it cannot find you.");
  L.addWhisper(-4.6, 1.8, 7.4, 2, "Flare (Shift) to cross what legs alone cannot.");
}

function buildNave(L: Level) {
  const { mats } = L;
  const rng = new Rng(202);
  L.addWater(-12, 12, -47.6, -6.9, -1.6);

  // chapel facade with the great door (z = -6.6)
  const facadeL = L.block(mats.masonry, -7.4, 2.4, -6.75, 11.6, 11.2, 0.8, { seed: 71, noise: 0.07 });
  const facadeR = L.block(mats.masonry, 7.4, 2.0, -6.75, 11.6, 10.4, 0.8, { seed: 73, noise: 0.07 });
  L.block(mats.masonry, 0, 7.1, -6.75, 3.3, 3.2, 0.8, { seed: 75 });
  L.block(mats.masonry, 0, -0.75, -6.75, 3.3, 4.6, 0.8, { seed: 76 });
  for (let x = -12; x <= 12; x += 2.2) {
    if (Math.abs(x) < 2) continue;
    const h = rng.range(0.4, 2.2);
    L.block(mats.masonry, x, (x < 0 ? 8.0 : 7.2) + h / 2 - 0.1, -6.75, rng.range(1.2, 2), h, 0.75, { seed: Math.floor(x * 11), noise: 0.12 });
  }
  L.solid(gothicArch(1.75, 2.3, 1.7, 0.26), mats.stone, [0, 1.55, -6.3], { collide: false });
  L.solid(gothicArch(2.25, 2.4, 2.2, 0.18), mats.stone, [0, 1.3, -6.25], { collide: false });
  for (const x of [-6.2, 6.2]) L.solid(gothicArch(1.1, 2.0, 1.4, 0.2), mats.stone, [x, 2.4, -6.3], { collide: false });
  L.decal(facadeL, new THREE.Vector3(-3.1, 3.0, -6.35), new THREE.Vector3(0, 0, 1), 1.9, L.tex.decalScratch);
  L.decal(facadeR, new THREE.Vector3(3.6, 3.7, -6.35), new THREE.Vector3(0, 0, 1), 1.5, L.tex.decalSigil, new THREE.Color(0.9, 0.35, 0.08));

  // entry landing
  L.block(mats.masonry, 0, 1.08, -8.6, 5, 1.04, 3.2, { seed: 81 });
  L.solid(column(0.35, 3.0, 4), mats.stone, [-3.0, -1.9, -9.8], { collide: false });
  L.solid(column(0.35, 3.0, 6), mats.stone, [3.0, -1.9, -9.8], { collide: false });

  // nave walls: piers, sill walls, lancet windows and ruined clerestory
  const archGeo = gothicArch(2.35, 3.4, 2.6, 0.24);
  const archL: THREE.Matrix4[] = [];
  for (const x of [-11.2, 11.2]) {
    for (let i = 0; i <= 7; i++) {
      const z = -8 - i * 5.6;
      const h = 11 + rng.range(-1.2, 1.4);
      L.block(mats.masonryWet, x, h / 2 - 3, z, 1.25, h, 1.25, { seed: i * 3 + (x > 0 ? 100 : 0) });
      L.solid(sculptBox(1.6, 0.35, 1.6, { seed: i }), mats.stone, [x, h - 2.9, z], { collide: false });
      if (i < 7) {
        const zc = z - 2.8;
        L.block(mats.masonryWet, x, -0.4, zc, 0.8, 5.2, 4.4, { seed: i * 5 + 7 });
        archL.push(M(x, 1.9, zc, Math.PI / 2));
        const top = rng.range(0.3, 2.4);
        if (rng.next() > 0.25) L.block(mats.masonry, x, 8.1 + top / 2, zc + rng.range(-0.6, 0.6), 0.7, top, rng.range(2.2, 4.2), { seed: i * 9, noise: 0.14 });
      }
    }
  }
  L.instanced(archGeo, mats.stone, archL);
  // broken transverse ribs overhead
  const rib = gothicArch(11, 0.6, 5.6, 0.3, 9);
  L.instanced(rib, mats.stoneDry, [M(0, 7.6, -13.6), M(0, 8.0, -30.4), M(0, 8.4, -41.6)]);
  L.collision.addStatic(box(0.5, 18, 41), M(-11.9, 5, -27), "stone");
  L.collision.addStatic(box(0.5, 18, 41), M(11.9, 5, -27), "stone");

  // floating pews (bob on the ink)
  const seat = sculptBox(2.2, 0.28, 0.8, { seed: 12, seg: 7 });
  const back = sculptBox(2.2, 0.62, 0.1, { seed: 13, seg: 7 }).translate(0, 0.36, 0.38);
  const ends = [-1.06, 1.06].map((x) => sculptBox(0.12, 0.66, 0.86, { seed: 14 }).translate(x, 0.1, 0));
  const pewGeo = mergeGeometries([seat, back, ...ends])!;
  const floaters: { x: number; z: number; top: number; ry: number; w: number; d: number; pew: boolean }[] = [
    { x: 0.6, z: -12.6, top: 1.0, ry: 0.12, w: 2.2, d: 0.8, pew: true },
    { x: -2.2, z: -15.0, top: 1.1, ry: -0.22, w: 2.2, d: 0.8, pew: true },
    { x: 0.2, z: -17.6, top: 1.2, ry: 0.06, w: 2.2, d: 0.8, pew: true },
    { x: -4.8, z: -13.6, top: 0.5, ry: 0.5, w: 2.1, d: 1.0, pew: false },
    { x: -6.4, z: -17.4, top: 0.7, ry: -0.3, w: 2.1, d: 1.0, pew: false },
    { x: -5.6, z: -21.0, top: 1.1, ry: 0.9, w: 2.1, d: 1.0, pew: false },
    { x: -4.0, z: -26.8, top: 1.5, ry: -0.6, w: 1.9, d: 1.1, pew: false },
    { x: -2.6, z: -30.2, top: 2.2, ry: 0.35, w: 1.7, d: 1.2, pew: false },
  ];
  floaters.forEach((f, i) => {
    const mesh = new THREE.Mesh(f.pew ? pewGeo : sculptBox(f.w, 0.28, f.d, { seed: 20 + i, seg: 6, noise: 0.06 }), mats.woodDyn);
    mesh.castShadow = mesh.receiveShadow = true;
    L.addMover(mesh, box(f.w, 0.28, f.d), (t, o) => {
      o.position.set(f.x + Math.sin(t * 0.37 + i) * 0.14, f.top - 0.14 + Math.sin(t * 1.15 + i * 1.9) * 0.07, f.z + Math.cos(t * 0.29 + i) * 0.1);
      o.rotation.set(Math.sin(t * 0.9 + i) * 0.035, f.ry + Math.sin(t * 0.21 + i) * 0.08, Math.sin(t * 0.73 + i * 2) * 0.045);
    });
  });

  // fallen pillar climbing toward the gallery
  const a = new THREE.Vector3(0.7, 0.55, -18.9);
  const b = new THREE.Vector3(4.9, 2.0, -23.4);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const pillar = column(0.56, len, 33, true).translate(0, -len / 2, 0);
  const pm = L.solid(pillar, mats.stone, a.clone().add(b).multiplyScalar(0.5), { collide: false });
  pm.quaternion.copy(q);
  pm.updateMatrix();
  pm.updateMatrixWorld(true);
  L.collision.addStatic(new THREE.CylinderGeometry(0.58, 0.58, len + 0.3, 18), pm.matrixWorld, "stone");

  // gallery balcony (ember four)
  L.block(mats.masonry, 7.75, 2.3, -25.4, 2.7, 0.5, 6.0, { seed: 91 });
  for (const z of [-23, -25.4, -27.8]) {
    L.solid(sculptBox(2.2, 0.4, 0.4, { seed: 4 }), mats.stone, [8.8, 1.8, z], { rz: 0.45, collide: false });
    L.solid(column(0.14, 0.9, 5), mats.stone, [8.95, 2.55, z - 0.5], { collide: false });
  }
  L.addEmber(8.3, 3.3, -27.8);

  // crumbling masonry over the flood
  L.addCrumbler(new THREE.Vector3(5.0, 2.45, -29.7), new THREE.Vector3(1.7, 0.36, 1.7), mats.masonryDyn, 0.2);
  L.addCrumbler(new THREE.Vector3(2.5, 2.65, -31.1), new THREE.Vector3(1.6, 0.36, 1.6), mats.masonryDyn, -0.3);
  L.addCrumbler(new THREE.Vector3(0.1, 2.85, -32.5), new THREE.Vector3(1.6, 0.36, 1.6), mats.masonryDyn, 0.45);

  // side chapel and drowned column (embers five-seven)
  L.block(mats.masonry, -9.5, 1.45, -23, 2.4, 0.5, 2.8, { seed: 95 });
  L.solid(gothicArch(1.1, 1.6, 1.1, 0.18), mats.stone, [-10.5, 1.6, -23], { ry: Math.PI / 2, collide: false });
  L.addEmber(-9.8, 2.45, -23);
  L.solid(column(0.55, 4.1, 17), mats.stone, [-2.7, -2.2, -22.7], { collide: new THREE.CylinderGeometry(0.6, 0.6, 4.1, 14).translate(0, 2.05, 0) });
  L.addEmber(-2.7, 2.7, -22.7);

  // hanging chandeliers (rigid-body pendulums)
  L.addChandelier(new THREE.Vector3(-2.8, 10.4, -34.4), 7.0, 1.2, 0.7);
  L.addChandelier(new THREE.Vector3(-5.4, 10.9, -37.9), 6.7, 1.2, -0.6);

  // organ loft
  const organ: [number, number][] = [
    [-39.6, 4.9],
    [-41.7, 5.65],
    [-43.8, 6.4],
  ];
  const pipes: THREE.Matrix4[] = [];
  for (const [z, top] of organ) {
    L.block(mats.wood, -8.6, top - 0.2, z, 1.7, 0.4, 1.6, { seed: Math.floor(z) });
    for (let k = 0; k < 7; k++) {
      const h = top - 0.4 + 1.6 - ((k * 37) % 9) * 0.06;
      pipes.push(M(-9.85 - (k % 2) * 0.22, -1.6 + h / 2, z - 0.75 + k * 0.25, 0, [1, h, 1]));
    }
  }
  L.instanced(finalize(new THREE.CylinderGeometry(0.11, 0.11, 1, 12, 1), { ao: 0, smooth: false }), mats.brass, pipes);
  L.addEmber(-8.8, 7.25, -43.9);

  // curved rib walkway to the belfry
  const ribPath = [
    new THREE.Vector3(-6.9, 4.55, -40.4),
    new THREE.Vector3(-4.6, 5.3, -43.0),
    new THREE.Vector3(-1.8, 5.75, -43.4),
    new THREE.Vector3(0.6, 5.7, -44.2),
    new THREE.Vector3(1.4, 5.45, -45.6),
  ];
  L.solid(ribbon(ribPath, 1.15, 0.42, 54, 21, 0.04), mats.stone, [0, 0, 0]);
  L.solid(taperedTube(ribPath.map((p) => p.clone().add(new THREE.Vector3(0, -0.55, 0))), 0.24, 0.24, 6, 40, 3), mats.stoneDry, [0, 0, 0], { collide: false });

  // tower threshold
  L.block(mats.masonry, 1.6, 5.3, -46.3, 6.2, 0.6, 2.6, { seed: 97 });
  L.solid(column(0.55, 7.4, 8), mats.stone, [3.8, -1.9, -46], { collide: false });
  L.solid(column(0.55, 7.4, 12), mats.stone, [-0.6, -1.9, -46], { collide: false });

  // north wall, door to the belfry and the rose window above
  L.block(mats.masonryWet, -6.4, 4.2, -48.1, 10.4, 14.4, 0.9, { seed: 111, noise: 0.07 });
  L.block(mats.masonryWet, 7.4, 3.6, -48.1, 8.6, 13.2, 0.9, { seed: 112, noise: 0.07 });
  L.block(mats.masonry, 1.0, 1.0, -48.1, 4.4, 8.2, 0.9, { seed: 113 });
  L.block(mats.masonry, -1.1, 12.6, -48.1, 1.0, 9.6, 0.9, { seed: 114 });
  L.block(mats.masonry, 3.3, 11.0, -48.1, 0.6, 6.0, 0.9, { seed: 115 });
  L.solid(gothicArch(1.75, 1.6, 1.3, 0.2), mats.stone, [1.0, 5.55, -47.55], { collide: false });
  for (let x = -11; x <= 11; x += 2.3) {
    if (x > -2 && x < 4) continue;
    L.block(mats.masonry, x, 11.6 + rng.range(-0.3, 0.8), -48.1, 1.6, rng.range(1, 2.4), 0.8, { seed: Math.floor(x * 5), noise: 0.14 });
  }
  L.rose = new RoseWindow(L, new THREE.Vector3(0.6, 11.4, -47.75), 2.7);
  L.block(mats.stone, 1.0, 5.35, -50.1, 3.0, 0.5, 3.6, { seed: 116 });

  // drowned rubble, banners, chains and altar candles
  const rubble = [rock(0.7, 5), rock(1.1, 13, 0.6)];
  const r0: THREE.Matrix4[] = [];
  const r1: THREE.Matrix4[] = [];
  for (let i = 0; i < 60; i++) {
    const x = rng.sign() * rng.range(4.5, 10.4);
    const z = rng.range(-46, -9);
    (i % 2 ? r0 : r1).push(M(x, -1.75 + rng.range(-0.2, 0.25), z, rng.range(0, TAU), rng.range(0.5, 1.2), rng.range(-0.4, 0.4)));
  }
  L.instanced(rubble[0], mats.masonryWet, r0);
  L.instanced(rubble[1], mats.masonryWet, r1);
  for (const [x, z, ry] of [
    [-10.3, -13.6, Math.PI / 2],
    [10.3, -19.2, -Math.PI / 2],
    [-10.3, -30.4, Math.PI / 2],
    [10.3, -36, -Math.PI / 2],
  ]) {
    L.addBanner(new THREE.Vector3(x, 6.6, z), 1.6, 3.8, ry, mats.banner, new THREE.Vector3(x < 0 ? 1.6 : -1.6, 0, 0.6));
  }
  L.addChain(new THREE.Vector3(3.2, 12.6, -13.6), 26);
  L.addChain(new THREE.Vector3(-4.4, 12.8, -30.4), 24);
  L.addChain(new THREE.Vector3(5.6, 12.6, -30.4), 30);
  L.addChain(new THREE.Vector3(-2.4, 13.0, -41.6), 16);

  const candleGeo = candle(0.07, 0.3, 8);
  const cl: THREE.Matrix4[] = [];
  for (const [x, y, z] of [
    [-1.9, 1.6, -7.6],
    [1.9, 1.6, -7.6],
    [8.6, 2.55, -23.2],
    [-9.8, 1.7, -24.1],
    [-0.9, 5.6, -46.9],
    [3.8, 5.6, -45.4],
  ]) {
    for (let i = 0; i < 4; i++) {
      const cx = x + rng.range(-0.2, 0.2);
      const cz = z + rng.range(-0.2, 0.2);
      const s = rng.range(0.6, 1.2);
      cl.push(M(cx, y, cz, 0, s));
      if (i < 2) {
        const f = makeFlame(0.07, 0.13, 3.2, kelvin(1900), 0.2, 0.55, i + z);
        f.group.position.set(cx, y + 0.31 * s, cz);
        L.root.add(f.group);
      }
    }
    L.addLight(new THREE.Vector3(x, y + 0.6, z), 1900, 2.4, 6, 0.22);
  }
  L.instanced(candleGeo, mats.tallow, cl, { cast: false });
  L.instanced(skull(12), mats.bone, [M(-9.3, 1.82, -22, 0.8), M(8.8, 2.68, -26.2, -1.9), M(-1.6, 1.72, -9.3, 2.8)]);

  L.addLantern(new THREE.Vector3(3.5, 5.6, -46.4), new THREE.Vector3(1.8, 5.75, -46), 0, "The Belfry Threshold");
  L.addMoths(new THREE.Vector3(1.6, 3.8, -27), 16);

  L.addWhisper(0, 2.2, -8.6, 2.2, "The nave has drowned. Ride what floats; trust nothing that cracks.");
  L.addWhisper(3, 3.4, -22.5, 3, "His lamp sweeps the flood. A cupped flame is a hidden flame.");
  L.addWhisper(0.2, 3.6, -32.5, 2, "The great wheels of light still swing. Leap on their backswing.");
}

function gearGeometry(r: number) {
  const disc = finalize(new THREE.CylinderGeometry(r, r, 0.3, 36, 1), { smooth: false, ao: 0.1 });
  const teeth: THREE.BufferGeometry[] = [disc];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const t = finalize(new THREE.BoxGeometry(0.2, 0.28, 0.2), { smooth: false, ao: 0.1 });
    t.rotateY(-a);
    t.translate(Math.cos(a) * (r + 0.07), 0, Math.sin(a) * (r + 0.07));
    teeth.push(t);
  }
  for (let i = 0; i < 4; i++) {
    const spoke = finalize(new THREE.BoxGeometry(r * 1.7, 0.08, 0.16), { smooth: false, ao: 0 });
    spoke.rotateY((i / 4) * Math.PI);
    spoke.translate(0, 0.17, 0);
    teeth.push(spoke);
  }
  const hub = finalize(new THREE.CylinderGeometry(0.2, 0.2, 0.18, 12), { smooth: false });
  hub.translate(0, 0.22, 0);
  teeth.push(hub);
  return mergeGeometries(teeth)!;
}

function arc(from: number, to: number, r: number, y0: number, y1: number) {
  const pts: THREE.Vector3[] = [];
  const steps = Math.max(3, Math.ceil(Math.abs(to - from) / 10));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push(towerPoint(from + (to - from) * t, r, y0 + (y1 - y0) * t));
  }
  return pts;
}

function buildBelfry(L: Level) {
  const { mats } = L;
  const rng = new Rng(303);
  L.addWater(-12, 12, -72, -48.4, -1.6);

  // the shaft
  const shaft = finalize(new THREE.CylinderGeometry(4, 4.35, 33, 48, 30), { ao: 0.4, tint: 0.1 });
  L.solid(shaft, mats.masonry, [TOWER.x, 13.4, TOWER.z]);
  const ring = finalize(new THREE.TorusGeometry(4.12, 0.14, 8, 72).rotateX(Math.PI / 2), { ao: 0 });
  const rings: THREE.Matrix4[] = [];
  for (let y = 1; y <= 29; y += 4.6) rings.push(M(TOWER.x, y, TOWER.z));
  L.instanced(ring, mats.stone, rings);
  const slit = gothicArch(0.32, 0.9, 0.55, 0.09);
  const slits: THREE.Matrix4[] = [];
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x120804, emissive: kelvin(2000), emissiveIntensity: 1.7 });
  const pane = new THREE.PlaneGeometry(0.5, 1.2);
  for (let i = 0; i < 20; i++) {
    const deg = (i * 137) % 360;
    const y = 2.4 + i * 1.33;
    const p = towerPoint(deg, 4.06 + (29 - y) * 0.009, y);
    const ry = THREE.MathUtils.degToRad(deg);
    slits.push(M(p.x, p.y - 0.6, p.z, ry));
    const w = new THREE.Mesh(pane, glowMat);
    w.position.copy(towerPoint(deg, 4.02 + (29 - y) * 0.0105, y + 0.02));
    w.rotation.y = ry;
    L.root.add(w);
    if (i % 3 === 0) L.addLight(towerPoint(deg, 5.0, y), 2000, 2.2, 5, 0.1);
  }
  L.instanced(slit, mats.stone, slits);
  const buttress = sculptBox(0.55, 7, 0.7, { seed: 6 });
  const bl: THREE.Matrix4[] = [];
  for (let i = 0; i < 8; i++) {
    const p = towerPoint(i * 45 + 22, 4.45, 0.5);
    bl.push(M(p.x, p.y, p.z, THREE.MathUtils.degToRad(i * 45 + 22)));
  }
  L.instanced(buttress, mats.masonryWet, bl);

  const corbel = taperedTube([new THREE.Vector3(0, -1.1, -0.9), new THREE.Vector3(0, -0.7, -0.1), new THREE.Vector3(0, -0.22, 0.4)], 0.12, 0.3, 6, 10, 2);
  const corbels: THREE.Matrix4[] = [];
  const ledge = (deg: number, top: number, r = 5.2, w = 1.6, d = 1.35, mat: THREE.Material = mats.stone) => {
    const p = towerPoint(deg, r, top - 0.21);
    const ry = THREE.MathUtils.degToRad(deg);
    L.block(mat, p.x, p.y, p.z, w, 0.42, d, { ry, seed: Math.floor(deg + top * 7) });
    if (r < 6) {
      const c = towerPoint(deg, r - 0.55, top - 0.2);
      corbels.push(M(c.x, c.y, c.z, ry));
    }
  };

  // A: first curved ramp
  L.solid(ribbon(arc(2, 62, 5.15, 5.56, 7.2), 1.55, 0.4, 44, 31, 0.04), mats.stone, [0, 0, 0]);
  // B: broken ledges
  ledge(82, 7.75);
  ledge(108, 8.6);
  ledge(134, 9.4);
  // C: the clockwork (rotating cogs)
  const gear = gearGeometry(1.15);
  const gearCol = new THREE.CylinderGeometry(1.2, 1.2, 0.3, 28);
  [
    { deg: 160, top: 10.15, spin: 0.75 },
    { deg: 190, top: 10.95, spin: -0.85 },
  ].forEach((g) => {
    const mesh = new THREE.Mesh(gear, mats.brassDyn);
    mesh.castShadow = mesh.receiveShadow = true;
    const p = towerPoint(g.deg, 5.6, g.top - 0.15);
    L.addMover(mesh, gearCol, (t, o) => {
      o.position.copy(p);
      o.rotation.y = t * g.spin;
    }, "metal");
    const axle = towerPoint(g.deg, 4.6, g.top - 0.45);
    L.solid(sculptBox(0.24, 0.24, 2.0, { seed: 2 }), mats.iron, axle, { ry: THREE.MathUtils.degToRad(g.deg), collide: false });
  });
  // D: censer ramp
  L.solid(ribbon(arc(211, 260, 5.15, 11.25, 13.15), 1.45, 0.4, 40, 41, 0.04), mats.stone, [0, 0, 0]);
  const tangent = (deg: number) => {
    const a = THREE.MathUtils.degToRad(deg);
    return new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
  };
  L.addSwinger(towerPoint(235, 5.2, 18.1), 5.4, 0.3, 1.9, 0, tangent(235), 0.42);
  // E: balcony lantern
  ledge(274, 13.2, 5.45, 2.8, 2.3);
  // F: crumbling planks
  const plank = new THREE.Vector3(1.55, 0.32, 1.3);
  [
    [297, 13.9],
    [319, 14.7],
    [341, 15.45],
  ].forEach(([deg, top]) => {
    const p = towerPoint(deg, 5.2, top - 0.16);
    L.addCrumbler(p, plank, mats.woodDyn, THREE.MathUtils.degToRad(deg), "wood");
    const c = towerPoint(deg, 4.35, top - 0.5);
    L.solid(sculptBox(0.22, 0.2, 0.9, { seed: 3 }), mats.iron, c, { ry: THREE.MathUtils.degToRad(deg), collide: false });
  });
  // a sound stone landing: somewhere to wait for the counterweight
  ledge(4, 16.2, 5.2, 1.6, 1.4);
  // G: counterweight lift
  const lift = new THREE.Mesh(
    mergeGeometries([
      sculptBox(1.65, 0.32, 1.65, { seed: 61, seg: 6 }),
      finalize(new THREE.TorusGeometry(0.62, 0.04, 6, 28).rotateX(Math.PI / 2).translate(0, 0.18, 0), {}),
    ])!,
    mats.woodDyn,
  );
  lift.castShadow = lift.receiveShadow = true;
  const liftBase = towerPoint(26, 5.6, 0);
  L.addMover(lift, box(1.65, 0.32, 1.65), (t, o) => {
    const k = 0.5 - 0.5 * Math.cos(t * 0.78);
    o.position.set(liftBase.x, 16.25 + smoothstep(0.08, 0.92, k) * 3.35, liftBase.z);
    o.rotation.y = THREE.MathUtils.degToRad(26);
  });
  for (const dr of [-0.9, 0.9]) {
    const p = towerPoint(26, 5.6 + dr, 18.5);
    L.solid(colored(new THREE.CylinderGeometry(0.035, 0.035, 8, 6), 1), mats.iron, p, { collide: false });
  }
  L.solid(ribbon(arc(46, 72, 5.15, 19.85, 20.15), 1.5, 0.42, 24, 51, 0.04), mats.stone, [0, 0, 0]);
  // ember eight: a jutting corbel
  ledge(58, 20.45, 8.6, 1.4, 1.4);
  L.solid(taperedTube([towerPoint(58, 4.2, 18.4), towerPoint(58, 6.4, 19.4), towerPoint(58, 8.6, 20.05)], 0.45, 0.25, 8, 24, 8), mats.stoneDry, [0, 0, 0], { collide: false });
  const e8 = towerPoint(58, 8.8, 21.25);
  L.addEmber(e8.x, e8.y, e8.z);
  // H: flare gaps
  ledge(101, 20.95, 5.2, 1.5);
  ledge(146, 21.7, 5.2, 1.5);
  ledge(192, 22.4, 5.2, 1.5);
  // I: bell gauntlet
  L.solid(ribbon(arc(206, 271, 5.15, 22.7, 25.42), 1.45, 0.4, 56, 61, 0.04), mats.stone, [0, 0, 0]);
  L.addSwinger(towerPoint(224, 5.2, 29.6), 5.55, 0.27, 1.65, 0.6, tangent(224), 0.55);
  L.addSwinger(towerPoint(249, 5.2, 31.4), 6.35, 0.25, 1.75, 2.7, tangent(249), 0.55);
  // J: last lantern
  ledge(283, 25.45, 5.45, 2.7, 2.1);
  // gargoyle (ember nine)
  ledge(302, 26.35, 8.3, 1.25, 1.25);
  L.solid(taperedTube([towerPoint(302, 4.2, 25), towerPoint(302, 6.6, 25.4), towerPoint(302, 8.4, 25.95), towerPoint(302, 9.6, 26.5)], 0.42, 0.12, 8, 24, 18), mats.stoneDry, [0, 0, 0], { collide: false });
  const e9 = towerPoint(302, 8.45, 27.1);
  L.addEmber(e9.x, e9.y, e9.z);
  // K: narrow spiral
  L.solid(ribbon(arc(300, 337, 5.1, 26.1, 27.6), 1.15, 0.34, 34, 71, 0.03), mats.stone, [0, 0, 0]);
  L.solid(ribbon(arc(354, 388, 5.1, 28.1, 29.45), 1.15, 0.34, 32, 81, 0.03), mats.stone, [0, 0, 0]);
  L.instanced(corbel, mats.stoneDry, corbels);

  // summit deck and bell frame
  const deck = finalize(new THREE.CylinderGeometry(4.62, 4.2, 0.6, 48, 2), { smooth: false, ao: 0.2 });
  L.solid(deck, mats.masonry, [TOWER.x, DECK_Y - 0.3, TOWER.z]);
  L.solid(finalize(new THREE.TorusGeometry(4.55, 0.12, 8, 72).rotateX(Math.PI / 2), { ao: 0 }), mats.stone, [TOWER.x, DECK_Y - 0.02, TOWER.z], { collide: false });
  for (let i = 0; i < 4; i++) {
    const deg = 45 + i * 90;
    const p = towerPoint(deg, 3.7, DECK_Y + 3);
    L.block(mats.wood, p.x, p.y, p.z, 0.42, 6, 0.42, { ry: THREE.MathUtils.degToRad(deg), seed: i + 120 });
    L.solid(gothicArch(2.55, 2.2, 2.2, 0.17), mats.stoneDry, towerPoint(i * 90, 2.65, DECK_Y + 0.6), { ry: THREE.MathUtils.degToRad(i * 90), collide: false });
    const tip = towerPoint(deg, 3.7, DECK_Y + 6.8);
    L.solid(finalize(new THREE.ConeGeometry(0.34, 1.7, 6), { smooth: false }), mats.iron, tip, { collide: false });
  }
  L.block(mats.wood, TOWER.x, DECK_Y + 5.9, TOWER.z, 5.6, 0.4, 0.45, { collide: false, seed: 130 });
  L.block(mats.wood, TOWER.x, DECK_Y + 5.9, TOWER.z, 0.45, 0.4, 5.6, { collide: false, seed: 131 });
  // steps up the frame for the final ember
  L.block(mats.wood, -3.3, DECK_Y + 0.55, TOWER.z + 1.0, 0.9, 1.1, 0.9, { seed: 132 });
  L.block(mats.wood, -3.55, DECK_Y + 2.15, TOWER.z - 0.9, 1.0, 0.3, 1.0, { seed: 133 });
  L.addEmber(-3.55, DECK_Y + 3.05, TOWER.z - 0.9);
  L.bell = new GreatBell(L, new THREE.Vector3(TOWER.x, DECK_Y + 5.65, TOWER.z));

  // candles, chains, banners
  const candleGeo = candle(0.08, 0.34, 9);
  const cl: THREE.Matrix4[] = [];
  for (let i = 0; i < 26; i++) {
    const p = towerPoint(i * (360 / 26), 4.28, DECK_Y);
    cl.push(M(p.x, p.y, p.z, 0, rng.range(0.5, 1.4)));
    if (i % 3 === 0) {
      const f = makeFlame(0.08, 0.15, 3.4, kelvin(1900), 0.2, 0.55, i);
      f.group.position.set(p.x, DECK_Y + 0.34 * cl[cl.length - 1].elements[5] + 0.02, p.z);
      L.root.add(f.group);
    }
  }
  L.instanced(candleGeo, mats.tallow, cl, { cast: false });
  L.addLight(towerPoint(20, 3.6, DECK_Y + 0.8), 1900, 3, 8, 0.2);
  L.addLight(towerPoint(200, 3.6, DECK_Y + 0.8), 1900, 3, 8, 0.2);
  L.addChain(towerPoint(118, 6.6, 17), 26);
  L.addChain(towerPoint(168, 7.0, 19), 30);
  L.addChain(towerPoint(310, 6.8, 24), 24);
  L.addChain(towerPoint(40, 6.4, 33), 28);
  L.addBanner(towerPoint(96, 4.5, 16.4), 1.3, 3.4, THREE.MathUtils.degToRad(96), mats.banner, new THREE.Vector3(2.4, 0, -1));
  L.addBanner(towerPoint(318, 4.5, 23), 1.3, 3.4, THREE.MathUtils.degToRad(318), mats.banner, new THREE.Vector3(-2.4, 0, 1));

  const l3 = towerPoint(274, 6.25, 13.2);
  L.addLantern(l3, towerPoint(274, 5.1, 13.35), THREE.MathUtils.degToRad(274 + 90 + 180), "The Clock Balcony");
  const l4 = towerPoint(283, 6.25, 25.45);
  L.addLantern(l4, towerPoint(283, 5.1, 25.6), THREE.MathUtils.degToRad(283 + 90 + 180), "Below the Bell");
  L.addMoths(towerPoint(342, 5.6, 28.6), 12);

  L.addWhisper(0.5, 6.3, -50.6, 2.4, "Up, little wick. The morning bell hangs above the dark.");
  const w1 = towerPoint(150, 5.4, 10.4);
  L.addWhisper(w1.x, w1.y, w1.z, 2.4, "The clock still turns. Let the cogs carry you.");
  const w2 = towerPoint(80, 5.4, 21);
  L.addWhisper(w2.x, w2.y, w2.z, 2.4, "The stair is broken here. Leap, then flare.");
  L.addWhisper(TOWER.x, DECK_Y + 1, TOWER.z, 5.4, "Take the rope. Ring in the morning.");
}

export function buildStages(L: Level) {
  buildYard(L);
  buildNave(L);
  buildBelfry(L);
}
