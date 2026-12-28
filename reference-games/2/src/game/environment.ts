import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { DEG, clamp, fbm3, kelvin, noise3, polar, radialYaw, rng, saturate, smoothstep, type StopClock } from './core';
import { BoxCollider, World } from './colliders';
import { candleGeo, chippedBox, deadTreeGeo, grassTuftGeo, instanced, jitter, merge, orientSegment, rockGeo, taperedTube, tombstoneGeo, trs, worldUV } from './geo';
import { createFlameMaterial, flameGeometry, glowSprite, type Materials, type SharedUniforms } from './materials';
import { Verlet } from './physics';
import { Moths } from './particles';
import { cobwebTexture, drawingTexture, moonTexture, sootTexture } from './textures';
import type { Lantern } from './level';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const towerRadius = (y: number) => 2.74 - y * 0.011;
export const MOON_DIR = polar(287, 1, 0.62).normalize();

const PATHS: THREE.Vector2[][] = [
  [[0, 18], [0.6, 13], [-0.3, 8], [0, 3.2]],
  [[0.6, 13], [6, 11], [10.5, 7.8]],
  [[0.6, 13], [-6, 12], [-11, 12.6]],
  [[-0.3, 8], [-7, 4], [-8, -3], [-5, -9.5]],
  [[-0.3, 8], [7, 3], [8.5, -4], [3, -9]],
].map((l) => l.map(([x, z]) => new THREE.Vector2(x, z)));

function pathDistance(x: number, z: number) {
  let best = 99;
  for (const line of PATHS)
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1];
      const dx = b.x - a.x, dz = b.y - a.y;
      const t = clamp(((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.y - dz * t));
    }
  return Math.min(best, Math.abs(Math.hypot(x, z) - 4.2) + 0.1);
}

const POND = { x: 13.63, z: 4.96, r: 4.4 };

/** Areas that scatter must leave clear for gameplay. */
function blocked(x: number, z: number, pad: number) {
  const d = (ax: number, az: number) => Math.hypot(x - ax, z - az);
  if (d(POND.x, POND.z) < POND.r + pad) return true;
  if (d(0, -13) < 3.6 + pad || d(5.4, -12.2) < 2.4 + pad) return true;
  if (d(-12.4, 3.8) < 2.6 + pad || d(-10.6, 3.3) < 1.6 + pad) return true;
  if (d(0, 16) < 2.2 + pad || d(0, 10.2) < 2.4 + pad) return true;
  for (const [deg, r] of [[128, 17.8], [136, 17.3], [144, 16.5], [152, 15.6], [158, 14.5]]) {
    const p = polar(deg, r);
    if (d(p.x, p.z) < 1.1 + pad) return true;
  }
  return Math.hypot(x, z) < 3.4 + pad;
}

interface Cloth {
  v: Verlet;
  mesh: THREE.Mesh;
  cols: number;
  rows: number;
  phase: number;
}

export class Environment {
  readonly group = new THREE.Group();
  private cloths: Cloth[] = [];
  private villagers!: THREE.InstancedMesh;
  private wicks!: THREE.InstancedMesh;
  private villagerData: Array<{ p: THREE.Vector3; yaw: number; s: number }> = [];
  readonly moths: Moths;
  private water!: THREE.MeshStandardMaterial;
  private windowSky!: THREE.MeshBasicMaterial;
  private moonMat!: THREE.MeshBasicMaterial;
  private acc = 0;
  private mats: Materials;
  private shared: SharedUniforms;

  constructor(mats: Materials, shared: SharedUniforms, world: World, levelRoot: THREE.Group) {
    this.mats = mats;
    this.shared = shared;
    this.water = mats.water;
    this.buildGround();
    this.buildTable();
    this.buildTower();
    this.buildAttic();
    this.buildGiants();
    this.buildScatter(world);
    this.buildForeground();
    this.buildCloths();
    this.buildVillagers(world);
    this.group.updateMatrixWorld(true);
    levelRoot.updateMatrixWorld(true);
    this.buildDecals(levelRoot);
    this.moths = new Moths(150, shared);
    this.group.add(this.moths.mesh);
    this.moths.setCenter(0, 150, V(0, -60, 0));
  }

  private add<T extends THREE.Object3D>(o: T, cast = false, receive = true) {
    o.traverse((c) => {
      c.castShadow = cast;
      c.receiveShadow = receive;
    });
    this.group.add(o);
    return o;
  }

  private buildGround() {
    const rings = 64, segs = 180;
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const c = new THREE.Color(), dirt = new THREE.Color('#8f8073'), path = new THREE.Color('#d8c3a2'), moss = new THREE.Color('#77876a');
    for (let i = 0; i <= rings; i++) {
      const r = (i / rings) * 21.05;
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const pd = Math.hypot(x - POND.x, z - POND.z);
        const dip = 1 - smoothstep(POND.r - 0.9, POND.r + 0.15, pd);
        const edge = smoothstep(20.2, 21.05, r);
        const bump = (fbm3(x * 0.9, 0, z * 0.9, 4) - 0.5) * 0.09 * smoothstep(0.2, 1.2, pathDistance(x, z));
        pos.push(x, bump - dip * 0.55 - edge * 0.25 - 0.015, z);
        uv.push(x * 0.23, z * 0.23);
        const pw = 1 - smoothstep(0.45, 1.15, pathDistance(x, z) + (noise3(x * 2, 0, z * 2) - 0.5) * 0.6);
        c.copy(dirt).lerp(moss, smoothstep(0.45, 0.7, fbm3(x * 0.25 + 7, 0, z * 0.25, 3))).lerp(path, pw * 0.85);
        let ao = 1;
        ao *= 0.45 + 0.55 * smoothstep(2.7, 4.3, Math.hypot(x, z));
        ao *= 0.55 + 0.45 * smoothstep(1.8, 3.2, Math.max(Math.abs(x) - 0.6, Math.abs(z + 13)));
        ao *= 0.6 + 0.4 * smoothstep(1.4, 2.6, Math.hypot(x + 12.4, z - 3.8));
        ao *= 1 - dip * 0.6 - edge * 0.4;
        col.push(c.r * ao, c.g * ao, c.b * ao);
      }
    }
    const row = segs + 1;
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < segs; j++) {
        const a = i * row + j, b = a + row;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.add(new THREE.Mesh(g, this.mats.ground));

    const cliff = new THREE.CylinderGeometry(21.05, 20.2, 1.3, 180, 4, true);
    jitter(cliff, 0.35, 1.3, 3);
    worldUV(cliff, 0.3);
    const cl = new THREE.Mesh(cliff, this.mats.stoneDark);
    cl.position.y = -0.92;
    this.add(cl);

    const water = new THREE.Mesh(new THREE.RingGeometry(19.8, 27.2, 128, 1).rotateX(-Math.PI / 2), this.water);
    water.position.y = -0.62;
    this.add(water);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(POND.r - 0.05, 64).rotateX(-Math.PI / 2), this.water);
    pond.position.set(POND.x, -0.12, POND.z);
    this.add(pond);
    for (const geo of [water.geometry, pond.geometry]) worldUV(geo, 0.18);
  }

  private buildTable() {
    const top = new THREE.Mesh(worldUV(new THREE.CylinderGeometry(34, 34, 1.6, 96), 0.13), this.mats.woodDark);
    top.position.y = -2.05;
    this.add(top);
    const rim = new THREE.Mesh(worldUV(new THREE.TorusGeometry(27.45, 0.55, 10, 128).rotateX(Math.PI / 2), 0.35), this.mats.wood);
    rim.position.y = -0.95;
    this.add(rim, true);
    for (let i = 0; i < 4; i++) {
      const leg = new THREE.Mesh(worldUV(new THREE.CylinderGeometry(1.6, 1.1, 20, 10), 0.2), this.mats.woodDark);
      leg.position.copy(polar(45 + i * 90, 28, -12.6));
      this.add(leg);
    }
  }

  private buildTower() {
    const rand = rng(12);
    const drums: THREE.BufferGeometry[] = [];
    const rings: THREE.BufferGeometry[] = [];
    let y = -0.3;
    let k = 0;
    while (y < 24.3) {
      const h = Math.min(1.25 + rand() * 0.6, 24.4 - y);
      const r0 = towerRadius(y) + (rand() - 0.5) * 0.12, r1 = towerRadius(y + h) + (rand() - 0.5) * 0.12;
      const g = new THREE.CylinderGeometry(r1, r0, h, 40, 5, true);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
        const n = (fbm3(x * 1.2 + k, yy * 1.6, z * 1.2, 3) - 0.5) * 0.2;
        p.setXYZ(i, x * (1 + n / 2.6), yy, z * (1 + n / 2.6));
      }
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8 + k * 0.13, (uv.getY(i) * h + y) * 0.45);
      g.computeVertexNormals();
      drums.push(g.translate(0, y + h / 2, 0));
      rings.push(worldUV(new THREE.TorusGeometry(towerRadius(y) + 0.02, 0.09 + rand() * 0.08, 6, 48).rotateX(Math.PI / 2).translate(0, y, 0), 0.8));
      y += h;
      k++;
    }
    const tower = new THREE.Mesh(merge(drums), this.mats.towerBrick);
    tower.name = 'tower';
    this.add(tower, true);
    this.add(new THREE.Mesh(merge(rings), this.mats.stoneDark), true);

    // Wax drips crawling down the tower.
    const drips: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 70; i++) {
      const a = rand() * 360, top = 3 + rand() * 21.3;
      const len = 0.8 + rand() * 3.5;
      const rr = towerRadius(top) + 0.06;
      const pts = [polar(a, rr - 0.1, top), polar(a + (rand() - 0.5) * 6, rr, top - len * 0.3), polar(a + (rand() - 0.5) * 8, rr + 0.02, top - len * 0.7), polar(a + (rand() - 0.5) * 8, rr + 0.03, Math.max(0.1, top - len))];
      drips.push(taperedTube(pts, 0.05 + rand() * 0.08, 0.04 + rand() * 0.04, 7, 14, 0.6, i));
      drips.push(new THREE.SphereGeometry(0.08 + rand() * 0.06, 8, 6).scale(1, 1.3, 1).translate(pts[3].x, pts[3].y, pts[3].z));
    }
    const collar = candleGeo(towerRadius(24) + 0.35, 1.0, 9, 26);
    drips.push(collar.translate(0, 23.35, 0));
    this.add(new THREE.Mesh(worldUV(merge(drips), 0.5), this.mats.wax), true);

    // Arched doorway & narrow windows.
    const door = new THREE.Shape();
    door.moveTo(-0.55, 0);
    door.lineTo(-0.55, 1.2);
    door.absarc(0, 1.2, 0.55, Math.PI, 0, true);
    door.lineTo(0.55, 0);
    const dm = new THREE.Mesh(new THREE.ShapeGeometry(door, 16), this.mats.black);
    dm.position.set(0, 0, towerRadius(0) + 0.1);
    this.add(dm);
    const arch = new THREE.Mesh(worldUV(new THREE.TorusGeometry(0.62, 0.13, 8, 20, Math.PI), 0.8), this.mats.stoneDark);
    arch.position.set(0, 1.2, towerRadius(1) + 0.12);
    this.add(arch, true);
    const lit: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], frames: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 18; i++) {
      const a = rand() * 360, h = 3.5 + i * 1.15;
      const r = towerRadius(h) + 0.1;
      const place = (g: THREE.BufferGeometry, off = 0) => g.translate(0, h, r + off).rotateY(radialYaw(a));
      (i % 5 === 2 ? lit : dark).push(place(new THREE.PlaneGeometry(0.24, 0.6)));
      frames.push(place(new THREE.BoxGeometry(0.4, 0.1, 0.16).translate(0, -0.36, 0)));
      frames.push(place(new THREE.BoxGeometry(0.36, 0.1, 0.12).translate(0, 0.36, 0)));
    }
    this.add(new THREE.Mesh(merge(lit), this.mats.windowGlow));
    this.add(new THREE.Mesh(merge(dark), this.mats.windowDark));
    this.add(new THREE.Mesh(worldUV(merge(frames), 0.8), this.mats.stoneDark), true);
  }

  private buildAttic() {
    const wall = new THREE.CylinderGeometry(62, 62, 90, 64, 1, true);
    const uv = wall.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 12, uv.getX(i) * 40);
    const wm = this.mats.woodDark.clone();
    wm.side = THREE.BackSide;
    wm.color.set('#3a2d28');
    const walls = new THREE.Mesh(wall, wm);
    walls.position.y = 20;
    this.add(walls, false, false);
    const floor = new THREE.Mesh(worldUV(new THREE.CircleGeometry(62, 64).rotateX(-Math.PI / 2), 0.08), this.mats.woodDark);
    floor.position.y = -22;
    this.add(floor, false, false);

    const beams: THREE.BufferGeometry[] = [];
    for (let i = -3; i <= 3; i++) {
      beams.push(chippedBox(120, 1.6, 1.6, i + 5, 0.15, 0.15).translate(0, 44 + Math.abs(i) * 0.5, i * 15));
    }
    beams.push(chippedBox(2, 2, 120, 13, 0.2, 0.15).translate(0, 47, 0));
    for (const a of [20, 70, 130, 200, 255, 330]) {
      const p = polar(a, 57, 14);
      beams.push(chippedBox(2.2, 74, 2.2, a, 0.2, 0.15).translate(p.x, p.y, p.z));
    }
    this.add(new THREE.Mesh(merge(beams), this.mats.woodDark), false, false);

    // Arched moon window.
    const win = new THREE.Group();
    win.position.copy(polar(287, 59.5, 14));
    win.lookAt(0, 14, 0);
    const shape = new THREE.Shape();
    shape.moveTo(-9, -12);
    shape.lineTo(-9, 10);
    shape.absarc(0, 10, 9, Math.PI, 0, true);
    shape.lineTo(9, -12);
    this.windowSky = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.045, 0.09) });
    const sky = new THREE.Mesh(new THREE.ShapeGeometry(shape, 32), this.windowSky);
    win.add(sky);
    this.moonMat = new THREE.MeshBasicMaterial({ map: moonTexture(), transparent: true, color: new THREE.Color(1.9, 2.0, 2.3) });
    const moon = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), this.moonMat);
    moon.position.set(1.5, 11, 0.2);
    win.add(moon);
    const bars: THREE.BufferGeometry[] = [];
    for (const x of [-9, -3, 3, 9]) bars.push(new THREE.BoxGeometry(0.55, x === -9 || x === 9 ? 22 : 28, 0.6).translate(x, x === -9 || x === 9 ? -1 : 2, 0.4));
    for (const y of [-12, -3, 6, 10]) bars.push(new THREE.BoxGeometry(18.6, 0.55, 0.6).translate(0, y, 0.4));
    bars.push(new THREE.TorusGeometry(9, 0.55, 8, 40, Math.PI).translate(0, 10, 0.4));
    bars.push(new THREE.BoxGeometry(21, 1.3, 1.8).translate(0, -12.6, 0.8));
    win.add(new THREE.Mesh(worldUV(merge(bars), 0.2), this.mats.woodDark));
    this.group.add(win);
  }

  /** Oversized desk objects around the diorama – far bokeh framing that sells the miniature. */
  private buildGiants() {
    const rand = rng(44);
    const candleA = candleGeo(1.5, 9, 61, 14), candleB = candleGeo(1.1, 6, 67, 10);
    const spots = [[8, 30, 1.0, 0], [52, 31.5, 1.3, 1], [104, 30, 0.9, 1], [150, 31, 1.4, 0], [196, 30, 0.8, 1], [246, 32, 1.15, 0], [318, 30, 1.0, 1], [342, 31, 1.45, 0]] as const;
    spots.forEach(([a, r, s, v], i) => {
      const m = new THREE.Mesh(v ? candleB : candleA, this.mats.wax);
      m.position.copy(polar(a, r, -1.3));
      m.scale.setScalar(s);
      this.add(m, false, true);
      if (i % 4 === 3) return;
      const h = (v ? 6 : 9) * s - 1.45;
      const flame = new THREE.Mesh(flameGeometry(5.5 * s), createFlameMaterial(this.shared, i * 5.3, 0.31 * 5.5 * s, 2.6));
      flame.position.copy(polar(a, r, h));
      this.group.add(flame);
      const glow = glowSprite(kelvin(1800), 9 * s, 0.32);
      glow.position.copy(polar(a, r, h + 1));
      this.group.add(glow);
    });

    const covers = ['#4b1a1a', '#1d2c3d', '#2c3a21', '#4a3418', '#332038'];
    const bookGeo = merge([
      new THREE.BoxGeometry(5.2, 0.25, 3.6).translate(0, 0.47, 0),
      new THREE.BoxGeometry(5.2, 0.25, 3.6).translate(0, -0.47, 0),
      new THREE.BoxGeometry(0.3, 1.19, 3.6).translate(-2.55, 0, 0),
    ]);
    worldUV(bookGeo, 0.4);
    const pageGeo = worldUV(new THREE.BoxGeometry(4.8, 0.7, 3.4).translate(0.05, 0, 0), 0.6);
    const paper = new THREE.MeshStandardMaterial({ color: '#8d7f62', roughness: 0.95 });
    for (const [a, r] of [[30, 30.5], [128, 30], [222, 31], [292, 30.5], [176, 31.5]]) {
      let y = -0.75;
      const n = 2 + Math.floor(rand() * 4);
      for (let i = 0; i < n; i++) {
        const mat = this.mats.wood.clone();
        mat.color.set(covers[Math.floor(rand() * covers.length)]);
        const book = new THREE.Group();
        book.add(new THREE.Mesh(bookGeo, mat), new THREE.Mesh(pageGeo, paper));
        book.position.copy(polar(a + (rand() - 0.5) * 3, r, y));
        book.rotation.y = radialYaw(a) + (rand() - 0.5) * 0.5;
        const s = 1 - i * 0.07;
        book.scale.set(s, 1, s);
        this.add(book, false, true);
        y += 1.22;
      }
    }

    const glass = new THREE.MeshStandardMaterial({ color: '#5a7a80', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.2, envMapIntensity: 2.2 });
    const jar = new THREE.LatheGeometry([[0.01, 0], [2, 0.1], [2.2, 0.8], [2.2, 4.6], [1.3, 5.4], [1.3, 6.2]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
    for (const a of [72, 84, 272]) {
      const j = new THREE.Mesh(jar, glass);
      j.position.copy(polar(a, a === 84 ? 33 : 30, -1.25));
      this.group.add(j);
      const moth = new THREE.Mesh(rockGeo(1.2, a, 2, 0.6, 0.5), this.mats.tar);
      moth.position.copy(polar(a, a === 84 ? 33 : 30, -0.3));
      this.group.add(moth);
    }

    // A cracked porcelain doll head, watching.
    const head = new THREE.Group();
    const skull = new THREE.SphereGeometry(4.2, 64, 48);
    const p = skull.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      for (const ex of [-1.55, 1.55]) {
        const d = v.distanceTo(V(ex, 0.3, 3.85));
        if (d < 1.15) v.addScaledVector(v.clone().normalize(), -(1.15 - d) * 0.75);
      }
      const nose = v.distanceTo(V(0, -0.7, 4.1));
      if (nose < 0.8) v.z += (0.8 - nose) * 0.55;
      v.y *= 1.06;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    skull.computeVertexNormals();
    const uvs = skull.attributes.uv;
    for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) * 4, uvs.getY(i) * 2);
    head.add(new THREE.Mesh(skull, this.mats.porcelain));
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.82, 24, 18), new THREE.MeshStandardMaterial({ color: '#dfe8ef', roughness: 0.05 }));
    eyeL.position.set(-1.5, 0.32, 3.15);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 16), new THREE.MeshStandardMaterial({ color: '#1d3b52', roughness: 0.02, emissive: '#0a1d2c' }));
    iris.position.set(-1.48, 0.28, 3.88);
    const hole = new THREE.Mesh(new THREE.SphereGeometry(0.85, 16, 12), this.mats.black);
    hole.position.set(1.5, 0.3, 2.9);
    const lips = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.13, 8, 20, Math.PI), new THREE.MeshStandardMaterial({ color: '#4d1414', roughness: 0.4 }));
    lips.position.set(0, -1.9, 3.75);
    lips.rotation.x = -0.45;
    const crack = [V(-0.2, 4.4, 1.0), V(0.5, 3.6, 2.6), V(0.2, 2.6, 3.45), V(1.1, 1.6, 3.9), V(1.45, 1.15, 3.95)];
    const crackMesh = new THREE.Mesh(taperedTube(crack, 0.08, 0.03, 5, 20, 1.4, 3), this.mats.black);
    head.add(eyeL, iris, hole, lips, crackMesh);
    head.position.copy(polar(212, 31, 2.2));
    head.lookAt(0, 6, 0);
    head.rotateZ(0.5);
    this.add(head, false, true);

    for (const [a, r, c] of [[262, 29.5, '#73262a'], [118, 30.5, '#2a4a5a']] as const) {
      const spool = new THREE.Group();
      const wood = worldUV(merge([new THREE.CylinderGeometry(1.8, 1.8, 0.4, 32).translate(0, 1.6, 0), new THREE.CylinderGeometry(1.8, 1.8, 0.4, 32).translate(0, -1.6, 0)]), 0.3);
      const thread = this.mats.scarf.clone();
      thread.color.set(c);
      spool.add(new THREE.Mesh(wood, this.mats.wood), new THREE.Mesh(worldUV(new THREE.CylinderGeometry(1.35, 1.35, 2.8, 32), 1.5), thread));
      spool.position.copy(polar(a, r, 0.55));
      this.add(spool);
    }
  }

  private buildScatter(world: World) {
    const rand = rng(2024);
    const sample = (rMin: number, rMax: number, pad: number, tries = 30) => {
      for (let i = 0; i < tries; i++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rMin * rMin + rand() * (rMax * rMax - rMin * rMin));
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (!blocked(x, z, pad)) return V(x, 0, z);
      }
      return null;
    };

    // Grass & pebbles.
    for (let variant = 0; variant < 2; variant++) {
      const mx: THREE.Matrix4[] = [];
      for (let i = 0; i < 900; i++) {
        const p = sample(3.2, 20.4, -0.2);
        if (!p || pathDistance(p.x, p.z) < 0.75 - rand() * 0.3) continue;
        p.y = -0.02;
        mx.push(trs(p, rand() * 6.3, 0.6 + rand() * 0.9));
      }
      this.add(instanced(grassTuftGeo(variant + 1), this.mats.foliage, mx));
    }
    const pebbles: THREE.Matrix4[] = [];
    for (let i = 0; i < 600; i++) {
      const p = sample(3, 20.6, -0.6);
      if (!p) continue;
      p.y = 0.0;
      pebbles.push(trs(p, rand() * 6.3, 0.3 + rand() * rand() * 1.1, rand(), rand()));
    }
    this.add(instanced(rockGeo(0.09, 3, 1, 0.7), this.mats.stone, pebbles));

    // Tombstone rows in every sector.
    const tombs: THREE.Matrix4[][] = [[], [], []];
    const placed: THREE.Vector3[] = [];
    for (let i = 0; i < 260 && placed.length < 78; i++) {
      const p = sample(5.4, 19.2, 0.45);
      if (!p || pathDistance(p.x, p.z) < 1.25 || placed.some((q) => q.distanceTo(p) < 1.7)) continue;
      placed.push(p);
      const kind = Math.floor(rand() * 3);
      const s = 0.72 + rand() * 0.45;
      const yaw = Math.atan2(p.x, p.z) + (rand() - 0.5) * 0.45;
      const lean = (rand() - 0.5) * 0.24;
      p.y = -0.04;
      tombs[kind].push(trs(p, yaw, s, (rand() - 0.5) * 0.14, lean));
      const h = (kind === 1 ? 1.18 : kind === 0 ? 1.08 : 0.95) * s;
      world.add(new BoxCollider(V(p.x, h / 2 - 0.04, p.z), V(0.34 * s, h / 2, 0.12 * s), yaw), 'stone').camera = false;
    }
    tombs.forEach((mx, k) => this.add(instanced(tombstoneGeo(k, k + 3), this.mats.tomb, mx), true));

    // Iron fence around the rim with broken gaps.
    const post = worldUV(merge([
      new THREE.CylinderGeometry(0.035, 0.045, 1.1, 6).translate(0, 0.55, 0),
      new THREE.ConeGeometry(0.07, 0.2, 4).translate(0, 1.2, 0),
      new THREE.BoxGeometry(0.62, 0.05, 0.05).translate(0.31, 0.88, 0),
      new THREE.BoxGeometry(0.62, 0.05, 0.05).translate(0.31, 0.25, 0),
      new THREE.CylinderGeometry(0.018, 0.018, 0.9, 4).translate(0.21, 0.5, 0),
      new THREE.CylinderGeometry(0.018, 0.018, 0.9, 4).translate(0.42, 0.5, 0),
    ]), 1);
    const fence: THREE.Matrix4[] = [];
    const n = 205;
    for (let i = 0; i < n; i++) {
      if (noise3(i * 0.17, 2, 3) > 0.62) continue;
      const a = (i / n) * 360;
      fence.push(trs(polar(a, 20.45, -0.12), radialYaw(a), 1, (rand() - 0.5) * 0.2, (rand() - 0.5) * 0.16));
    }
    this.add(instanced(post, this.mats.iron, fence), true);

    // Pale mushrooms in clusters.
    const shroom = merge([
      new THREE.CylinderGeometry(0.018, 0.03, 0.14, 6).translate(0, 0.07, 0),
      new THREE.SphereGeometry(0.07, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 0.13, 0),
    ]);
    const shroomMat = new THREE.MeshStandardMaterial({ color: '#b9b0c8', roughness: 0.6, emissive: '#223850', emissiveIntensity: 0.55 });
    const shrooms: THREE.Matrix4[] = [];
    for (let c = 0; c < 40; c++) {
      const p = sample(3.4, 20, 0);
      if (!p) continue;
      for (let i = 0; i < 3 + rand() * 4; i++) shrooms.push(trs(p.clone().add(V((rand() - 0.5) * 0.6, -0.01, (rand() - 0.5) * 0.6)), rand() * 6, 0.45 + rand() * 1.1, (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.4));
    }
    this.add(instanced(shroom, shroomMat, shrooms));

    // Snuffed candle stubs.
    const stubs: THREE.Matrix4[] = [];
    for (let i = 0; i < 70; i++) {
      const p = sample(3.4, 20, 0.2);
      if (p && pathDistance(p.x, p.z) < 2) stubs.push(trs(p.setY(-0.02), rand() * 6, V(1, 0.5 + rand() * 1.5, 1)));
    }
    this.add(instanced(candleGeo(0.07, 0.18, 33, 5), this.mats.waxPale, stubs), true);

    // Dead trees around the rim and behind landmarks.
    const trees: THREE.Matrix4[][] = [[], [], []];
    [[10, 19.4], [44, 19.8], [74, 19.6], [112, 19.3], [186, 18.6], [214, 19.6], [242, 18.4], [300, 19.2], [332, 19.8], [352, 17.5], [228, 9], [300, 12.5]].forEach(([a, r], i) => {
      const p = polar(a, r, -0.1);
      const s = r < 15 ? 0.7 : 0.9 + rand() * 0.5;
      trees[i % 3].push(trs(p, rand() * 6.3, s));
      world.add(new BoxCollider(V(p.x, 1.2 * s, p.z), V(0.24 * s, 1.3 * s, 0.24 * s), rand()), 'wood').camera = false;
    });
    trees.forEach((mx, k) => this.add(instanced(deadTreeGeo(17 + k * 5, 5.6), this.mats.bark, mx), true));
  }

  private buildForeground() {
    const rand = rng(808);
    const textures = [cobwebTexture(1), cobwebTexture(2)];
    const web = (p: THREE.Vector3, size: number, ry: number, rz: number, i = 0) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size).translate(size / 2, -size / 2, 0),
        new THREE.MeshStandardMaterial({ map: textures[i % 2], alphaTest: 0.22, side: THREE.DoubleSide, color: '#aab4c4', emissive: '#10141c', roughness: 1 }),
      );
      m.position.copy(p);
      m.rotation.set(0, ry, rz);
      this.group.add(m);
    };
    web(V(-1.5, 2.6, 2.95), 1.4, 0.1, 0);
    web(V(1.4, 3.6, -11.4), 1.2, Math.PI, 0, 1);
    web(polar(156, 11.3, 4.4), 1.4, radialYaw(156) + 0.2, 0, 1);
    for (let i = 0; i < 16; i++) {
      const a = i * 22.5 + rand() * 10;
      if (a > 25 && a < 125) continue;
      const r = 22.5 + rand() * 3;
      web(polar(a, r, 3 + rand() * 18), 2 + rand() * 2.5, radialYaw(a) + (rand() - 0.5), -rand() * 1.2, i);
    }

    // Hanging chains from the rafters, all around.
    const link = new THREE.TorusGeometry(0.16, 0.04, 5, 9).scale(1, 1.4, 1);
    const links: THREE.Matrix4[] = [];
    for (let i = 0; i < 18; i++) {
      const a = i * 20 + rand() * 9;
      const r = 22 + rand() * 5;
      const bottom = 2 + rand() * 17;
      let k = 0;
      for (let y = 44; y > bottom; y -= 0.36) links.push(trs(polar(a, r + Math.sin(y * 0.3 + i) * 0.1, y), k++ % 2 ? Math.PI / 2 : 0, 1));
      const hook = new THREE.Mesh(worldUV(new THREE.TorusGeometry(0.4, 0.07, 6, 16, Math.PI * 1.4), 1), this.mats.iron);
      hook.position.copy(polar(a, r, bottom - 0.45));
      this.group.add(hook);
    }
    this.add(instanced(link, this.mats.iron, links));

    // Gnarled roots that frame the view from below.
    for (let i = 0; i < 9; i++) {
      const a = i * 40 + 17;
      const pts = [polar(a, 26, -1.5), polar(a + 4, 24.5, 1.2 + rand()), polar(a - 3, 23, 2.3 + rand() * 2), polar(a + 2, 22.4, 4 + rand() * 3)];
      this.add(new THREE.Mesh(taperedTube(pts, 0.55, 0.03, 8, 28, 0.6, i), this.mats.bark), false);
    }
  }

  private cloth(a: THREE.Vector3, b: THREE.Vector3, drop: number, cols: number, rows: number, mat: THREE.Material) {
    const v = new Verlet();
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const p = a.clone().lerp(b, i / cols);
        p.y -= (j / rows) * drop;
        v.add(p, j === 0 ? 0 : 1);
      }
    const id = (i: number, j: number) => j * (cols + 1) + i;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        if (i < cols) v.link(id(i, j), id(i + 1, j), 0.9);
        if (j < rows) v.link(id(i, j), id(i, j + 1), 1);
        if (i < cols && j < rows) {
          v.link(id(i, j), id(i + 1, j + 1), 0.3);
          v.link(id(i + 1, j), id(i, j + 1), 0.3);
        }
      }
    const geo = new THREE.PlaneGeometry(1, 1, cols, rows);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6), this.mats.woodDark);
    orientSegment(pole, a.clone().lerp(b, -0.08), a.clone().lerp(b, 1.08));
    this.group.add(pole);
    this.cloths.push({ v, mesh, cols, rows, phase: this.cloths.length * 1.7 });
  }

  private buildCloths() {
    const m = this.mats;
    const banner = (deg: number, r: number, y: number, w: number, drop: number, mat: THREE.Material) => {
      const t = V(-Math.sin(deg * DEG), 0, Math.cos(deg * DEG)).multiplyScalar(w / 2);
      const c = polar(deg, r, y);
      this.cloth(c.clone().add(t), c.clone().sub(t), drop, 8, 12, mat);
    };
    banner(90, 3.15, 5.4, 1.3, 2.3, m.ragRed);
    banner(215, 3.0, 10.4, 1.1, 2.0, m.rag);
    banner(330, 3.0, 15.6, 1.1, 2.2, m.ragRed);
    banner(130, 2.95, 19.2, 1.0, 2.1, m.rag);
    banner(163, 11.2, 4.2, 1.1, 1.9, m.rag);
    banner(238, 12.15, 5.3, 1.0, 1.6, m.ragRed);
    banner(326, 9.2, 7.55, 0.9, 1.4, m.rag);
    this.cloth(V(-6.5, 3.0, 7.5), V(-3.6, 3.1, 8.6), 1.1, 12, 6, m.rag);
    for (const p of [V(-6.5, 0, 7.5), V(-3.6, 0, 8.6)]) {
      const pole = new THREE.Mesh(taperedTube([p, p.clone().add(V(0.05, 1.6, 0)), p.clone().add(V(0, 3.15, 0))], 0.09, 0.06, 6, 6, 0.3), m.bark);
      this.add(pole, true);
    }
    for (let i = 0; i < 90; i++) this.stepCloths(1 / 60, i / 60);
    this.syncCloths();
  }

  private stepCloths(dt: number, t: number) {
    const wind = new THREE.Vector3();
    for (const c of this.cloths) {
      const gust = 0.6 + Math.sin(t * 0.7 + c.phase) * 0.5 + Math.sin(t * 2.9 + c.phase * 3) * 0.3;
      wind.set(Math.sin(t * 0.4 + c.phase) * 2.6 * gust, -9, Math.cos(t * 0.53 + c.phase) * 2.6 * gust);
      c.v.step(dt, wind, 0.975, 4, (p) => {
        const r = Math.hypot(p.x, p.z), min = towerRadius(p.y) + 0.14;
        if (p.y < 24 && r < min) {
          p.x *= min / r;
          p.z *= min / r;
        }
      });
    }
  }

  private syncCloths() {
    for (const c of this.cloths) {
      const pos = c.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const p = c.v.pos[i];
        pos.setXYZ(i, p.x, p.y, p.z);
      }
      pos.needsUpdate = true;
      c.mesh.geometry.computeVertexNormals();
    }
  }

  private buildVillagers(world: World) {
    const body = new THREE.LatheGeometry([[0.001, 0], [0.19, 0.01], [0.17, 0.12], [0.11, 0.34], [0.08, 0.44], [0.001, 0.46]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
    const head = new THREE.SphereGeometry(0.135, 14, 12).scale(1, 1.08, 1).translate(0, 0.56, 0);
    const wick = new THREE.CylinderGeometry(0.008, 0.012, 0.09, 5).translate(0.012, 0.73, 0);
    const paint = (g: THREE.BufferGeometry, c: number, ao = false) => {
      const col = new Float32Array(g.attributes.position.count * 3);
      const k = new THREE.Color(c);
      for (let i = 0; i < g.attributes.position.count; i++) {
        const a = ao ? 0.5 + 0.5 * saturate(g.attributes.position.getY(i) / 0.4) : 1;
        col.set([k.r * a, k.g * a, k.b * a], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };
    const parts = [paint(body, 0xffffff, true), paint(head, 0xffffff), paint(wick, 0x050403)];
    for (const x of [-0.048, 0.048]) parts.push(paint(new THREE.SphereGeometry(0.027, 8, 6).scale(1, 1.4, 0.6).translate(x, 0.575, 0.125), 0x020101));
    parts.push(paint(new THREE.BoxGeometry(0.05, 0.012, 0.02).translate(0, 0.515, 0.13), 0x120806));
    const geo = merge(parts);
    worldUV(geo, 1.6);
    const spots: THREE.Vector3[] = [
      V(1.7, 0, 12.2), V(2.2, 0, 11.6), V(-4.6, 0, 9.2), V(5.4, 0, 7.6), V(-9.2, 0, 8.8), V(8.4, 0, 9.8), V(-3.4, 0, 5.1), V(3.8, 0, 4.4),
      V(-10.5, 0, -3), V(-6.8, 0, -6.4), V(6.2, 0, -7.8), V(10.8, 0, -4.2), V(1.6, 0, -9.4), V(-1.9, 0, -16.6), V(3.2, 0, -17.4), V(-13.6, 0, -8),
      V(14.8, 0, -7.5), V(-15.2, 0, 9.6), V(6.8, 0, 14.9), V(-5.9, 0, 16.2),
      polar(212, 10.4, 5.4), polar(266, 11.1, 6.9), polar(323, 12, 8.0), polar(64, 9.3, 11.2), polar(178, 8.2, 15.2), polar(108, 7, 22.4),
    ];
    const rand = rng(606);
    this.villagerData = spots.map((p) => ({ p, yaw: rand() * Math.PI * 2, s: 0.82 + rand() * 0.36 }));
    this.villagers = new THREE.InstancedMesh(geo, this.mats.villager, spots.length);
    this.villagers.castShadow = this.villagers.receiveShadow = true;
    this.villagers.frustumCulled = false;
    this.group.add(this.villagers);
    // Little flames that wake, one by one, at dawn.
    const flameMat = new THREE.MeshBasicMaterial({ color: kelvin(2100).multiplyScalar(3.2), transparent: true, blending: THREE.AdditiveBlending });
    this.wicks = new THREE.InstancedMesh(flameGeometry(0.5), flameMat, spots.length);
    this.wicks.frustumCulled = false;
    this.wicks.count = 0;
    this.group.add(this.wicks);
    for (const v of this.villagerData) world.add(new BoxCollider(V(v.p.x, v.p.y + 0.34, v.p.z), V(0.13, 0.34, 0.13), 0), 'wax').camera = false;
    this.writeVillagers();
  }

  private writeVillagers() {
    this.villagerData.forEach((v, i) => this.villagers.setMatrixAt(i, trs(v.p, v.yaw, v.s)));
    this.villagers.instanceMatrix.needsUpdate = true;
  }

  private buildDecals(levelRoot: THREE.Group) {
    const ray = new THREE.Raycaster();
    const helper = new THREE.Object3D();
    const meshes: THREE.Object3D[] = [];
    for (const root of [levelRoot, this.group])
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh && !(m.material as THREE.Material).transparent) meshes.push(o);
      });
    const project = (from: THREE.Vector3, to: THREE.Vector3, size: number, map: THREE.Texture, color = 0xffffff, spin = 0, opacity = 0.95) => {
      ray.set(from, to.clone().sub(from).normalize());
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit || !hit.face) return;
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      helper.position.copy(hit.point);
      helper.lookAt(hit.point.clone().add(n));
      helper.rotateZ(spin);
      const geo = new DecalGeometry(hit.object as THREE.Mesh, hit.point, helper.rotation, V(size, size, 0.6));
      const mat = new THREE.MeshStandardMaterial({ map, color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.8 });
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      this.group.add(m);
    };
    const d0 = drawingTexture(0), d1 = drawingTexture(1), d2 = drawingTexture(2);
    project(V(-1.4, 0.52, 13), V(-1.4, 0.5, 10), 0.8, d0, 0xd8d0c0, -0.06);
    project(V(0.2, 1.2, -5), V(0.2, 1.2, -13), 2.0, d0, 0xd8d0c0, 0.05);
    project(polar(160, 18, 1.4), polar(163, 12, 1.4), 1.9, d1, 0xd8d0c0, 0.08);
    project(polar(78, 7, 1.5), polar(78, 0, 1.5), 1.8, d1, 0xc8c0b0, -0.05);
    project(polar(150, 8, 12.8), polar(150, 0, 12.8), 1.9, d0, 0xc8c0b0, 0.1);
    project(polar(96, 8, 25.9), polar(96, 2.4, 25.9), 0.9, d2, 0xd0c8b8);
    project(polar(60, 9, 7.4), polar(60, 0, 7.4), 2.2, d2, 0xc8c0b0, 0.05);
    const soot = sootTexture(4);
    for (const [a, y] of [[40, 2], [140, 6.5], [250, 3], [310, 9], [200, 14], [20, 17], [110, 21]]) project(polar(a, 9, y), polar(a, 0, y), 2.4, soot, 0xffffff, a * DEG, 0.9);
    project(V(0, 5, -12), V(0.6, 0, -12), 2, soot, 0xffffff, 1, 0.8);
  }

  update(dt: number, stop: StopClock, camera: THREE.Camera, player: THREE.Vector3, lanterns: Lantern[], firstPerson: boolean) {
    this.acc += dt;
    let n = 0;
    while (this.acc > 1 / 60 && n++ < 3) {
      this.acc -= 1 / 60;
      this.stepCloths(1 / 60, stop.time);
    }
    if (this.acc > 0.1) this.acc = 0;
    const map = this.water.normalMap!;
    map.offset.set(stop.time * 0.012, stop.time * 0.019);
    if (!stop.stepped) return;
    this.syncCloths();
    // The snuffed villagers only turn their faces when you are not looking.
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const to = new THREE.Vector3();
    let changed = false;
    for (const v of this.villagerData) {
      to.copy(v.p).sub(camera.position);
      const dist = to.length();
      if (to.divideScalar(dist).dot(fwd) > 0.5 && dist < 30) continue;
      const yaw = Math.atan2(player.x - v.p.x, player.z - v.p.z);
      if (Math.abs(yaw - v.yaw) > 0.1) {
        v.yaw = yaw;
        changed = true;
      }
    }
    if (changed) this.writeVillagers();
    // Moths drawn to every living flame.
    lanterns.forEach((l, i) => this.moths.setCenter(i * 13, i * 13 + 13, l.lit ? l.flamePos : V(0, -60, 0)));
    // A few follow your own flame (kept out of the lens in first person).
    const own = lanterns.length * 13;
    this.moths.setCenter(own, own + 11, firstPerson ? V(0, -60, 0) : V(player.x, player.y + 1.6, player.z));
  }

  setDawn(t: number) {
    this.windowSky.color.setRGB(0.02 + t * 1.6, 0.045 + t * 0.8, 0.09 + t * 0.36);
    this.moonMat.color.setRGB(1.9 + t * 5, 2.0 + t * 3.2, 2.3 + t * 0.8);
    // In every little window the lamps come back.
    this.mats.windowDark.emissive.copy(kelvin(2200)).multiplyScalar(saturate(t * 1.4 - 0.3));
    this.wicks.count = t > 0 ? this.villagerData.length : 0;
    this.villagerData.forEach((v, i) => {
      const k = saturate((t - 0.15 - (i / this.villagerData.length) * 0.7) / 0.08);
      const s = k * v.s;
      this.wicks.setMatrixAt(i, trs(V(v.p.x + 0.012 * v.s, v.p.y + 0.76 * v.s, v.p.z), 0, V(s, s, s)));
    });
    this.wicks.instanceMatrix.needsUpdate = true;
  }
}
