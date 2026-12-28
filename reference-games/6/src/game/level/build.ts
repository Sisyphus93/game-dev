// Builds the diorama's visual geometry and interactive props from the level layout.
import * as THREE from "three";
import { DEG, mulberry32, polar } from "../math";
import { enhance, flameGeometry, flameMaterial, glowMaterial, kelvinColor, type Materials } from "../render/materials";
import { blotchDecal, canvasTexture, chalkDecal, grassTexture, webTexture, type ChalkKind, type TextureLib } from "../render/textures";
import { BELL, BUTTONS, CANDLES, HEADSTONES, LAMPS, MERE, PLATFORMS, TEARS, TOWER, URNS, splinePoint, type LampDef, type PlatformDef, type Vec3Tuple } from "../sim/layout";
import type { RigidBody } from "../sim/rigid";
import type { Mover, PlankState, SimWorld } from "../sim/world";
import { Batch, gearGeometry, headstoneGeometry, lumpyBox, lumpyCylinder, place, ribbonGeometry, taperTube, tint } from "./geo";

export interface LightSource {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  range: number;
  seed: number;
  active: boolean;
  priority: number;
}

export interface LampView {
  def: LampDef;
  light: LightSource;
  flame: THREE.Object3D;
  glass: THREE.MeshStandardMaterial;
  lit: boolean;
  ignite: number;
}

export interface PickupView {
  pos: THREE.Vector3;
  mesh: THREE.Object3D;
  taken: boolean;
  index: number;
}

export interface UrnView {
  pos: THREE.Vector3;
  mesh: THREE.Mesh;
  broken: boolean;
}

export interface PlankView {
  state: PlankState;
  mesh: THREE.Group;
  appear: number;
}

interface ChainView {
  body: RigidBody;
  local: THREE.Vector3;
  anchor: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Level {
  readonly group = new THREE.Group();
  readonly lights: LightSource[] = [];
  readonly lamps: LampView[] = [];
  readonly buttons: PickupView[] = [];
  readonly tears: PickupView[] = [];
  readonly urns: UrnView[] = [];
  readonly planks: PlankView[] = [];
  readonly bell = new THREE.Group();
  bellAngle = 0;
  bellVel = 0;
  private movers: { mover: Mover; mesh: THREE.Object3D }[] = [];
  private chains: ChainView[] = [];
  private chainMesh!: THREE.InstancedMesh;
  private batch = new Batch();
  private rnd = mulberry32(4471);
  private waterNormal: THREE.Texture;

  constructor(
    private mat: Materials,
    tex: TextureLib,
    private sim: SimWorld,
  ) {
    this.waterNormal = tex.earth.normalMap.clone();
    this.waterNormal.repeat.set(9, 9);
    this.waterNormal.needsUpdate = true;
    for (const p of PLATFORMS) this.buildPlatform(p);
    this.buildChains();
    this.buildTower();
    this.buildCrown();
    this.buildYard();
    this.buildMere();
    this.buildSurroundings();
    this.buildCandles();
    this.buildLamps();
    this.buildPickups();
    this.batch.build(this.group);
  }

  // ── helpers ──────────────────────────────────────────────────────────
  private r(a: number, b: number) {
    return a + this.rnd() * (b - a);
  }

  private add(mat: THREE.Material, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: { uv?: number | false; ao?: number; cast?: boolean; aoH?: number } = {}) {
    tint(geo, color, 0.14, o.ao ?? 0.35, o.aoH ?? 0.5, this.rnd() * 20);
    this.batch.add(mat, geo, { uv: o.uv, cast: o.cast });
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, color?: THREE.ColorRepresentation, uv = 0.55) {
    let g = geo;
    if (uv > 0) g = boxed(geo, uv);
    if (color !== undefined) tint(g, color, 0.12, 0.3, 0.4);
    else if (!g.attributes.color) tint(g, 0xffffff, 0, 0);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /** local platform coords → world (yaw-only) */
  private local(p: PlatformDef, lx: number, ly: number, lz: number): [number, number, number] {
    const c = Math.cos(p.yaw ?? 0);
    const s = Math.sin(p.yaw ?? 0);
    return [p.x + lx * c + lz * s, p.y + ly, p.z - lx * s + lz * c];
  }

  private stilt(x: number, y: number, z: number, bottom = -1.2, r = 0.08) {
    const j = () => this.r(-0.18, 0.18);
    const pts = [new THREE.Vector3(x, y, z), new THREE.Vector3(x + j(), (y + bottom) / 2, z + j()), new THREE.Vector3(x + j() * 2, bottom, z + j() * 2)];
    this.add(this.mat.bark, taperTube(pts, r, r * 1.25, 6, 8, 0.5, this.rnd() * 30), 0x8a776a, { uv: 0.8 });
  }

  private towerBrace(x: number, y: number, z: number) {
    const a = Math.atan2(x, z);
    const tx = Math.sin(a) * (TOWER.r - 0.1);
    const tz = Math.cos(a) * (TOWER.r - 0.1);
    const pts = [new THREE.Vector3(x, y, z), new THREE.Vector3((x + tx) / 2, y - 0.5, (z + tz) / 2), new THREE.Vector3(tx, y - 1.4, tz)];
    this.add(this.mat.iron, taperTube(pts, 0.09, 0.12, 6, 10), 0xffffff, { uv: 0.8 });
  }

  // ── platforms ────────────────────────────────────────────────────────
  private buildPlatform(p: PlatformDef) {
    const M = this.mat;
    const yaw = p.yaw ?? 0;
    const seed = this.rnd() * 100;
    switch (p.style) {
      case "island": {
        this.add(M.stone, place(lumpyBox(p.w, p.h - 0.1, p.d, 0.16, seed, 0.25), p.x, p.y - (p.h - 0.1) / 2 - 0.12, p.z), 0x9a94a0, { ao: 0.5 });
        this.add(M.earth, place(lumpyBox(p.w - 0.08, 0.24, p.d - 0.08, 0.05, seed + 3, 0.1, 3), p.x, p.y - 0.12, p.z), 0xd9d4c8, { ao: 0 });
        break;
      }
      case "mound": {
        this.add(M.stone, place(lumpyBox(p.w, p.h - 0.15, p.d, 0.18, seed, 0.3), ...this.local(p, 0, -(p.h - 0.15) / 2 - 0.15, 0), yaw), 0x8f8896, { ao: 0.45 });
        this.add(M.earth, place(lumpyBox(p.w - 0.05, 0.28, p.d - 0.05, 0.06, seed + 2, 0.12, 3), ...this.local(p, 0, -0.14, 0), yaw), 0xc9c4b8, { ao: 0 });
        break;
      }
      case "books": {
        const covers = [0x7c2d3b, 0x2c4a63, 0x6e5a2c, 0x3f2d63, 0x2f5a45];
        let top = p.y;
        let i = 0;
        while (top > MERE.level - 0.2) {
          const t = Math.min(this.r(0.36, 0.55), top - (-1.2));
          if (t < 0.15) break;
          const w = i === 0 ? p.w : p.w * this.r(0.88, 1.12);
          const d = i === 0 ? p.d : p.d * this.r(0.88, 1.12);
          const ry = yaw + (i === 0 ? 0 : this.r(-0.22, 0.22));
          const col = covers[Math.floor(this.rnd() * covers.length)];
          const cv = 0.07;
          this.add(M.felt, place(lumpyBox(w, cv, d, 0.012, seed + i, 0.02, 3), p.x, top - cv / 2, p.z, ry), col, { uv: 0.9 });
          this.add(M.felt, place(lumpyBox(w, cv, d, 0.012, seed + i + 4, 0.02, 3), p.x, top - t + cv / 2, p.z, ry), col, { uv: 0.9 });
          this.add(M.paper, place(lumpyBox(w - 0.12, t - cv * 2, d - 0.12, 0.008, seed + i, 0.02), p.x, top - t / 2, p.z, ry), 0xe6d8ba, { uv: 0.7, ao: 0.1 });
          const c = Math.cos(ry);
          const s = Math.sin(ry);
          const off = -w / 2 + 0.05;
          this.add(M.felt, place(lumpyBox(0.1, t, d, 0.01, seed + i + 9, 0.04), p.x + off * c, top - t / 2, p.z - off * s, ry), col, { uv: 0.9 });
          for (const by of [0.22, 0.78]) this.add(M.brass, place(new THREE.BoxGeometry(0.015, 0.025, d * 0.92), p.x + (off - 0.055) * c, top - t * by, p.z - (off - 0.055) * s, ry), 0xd7b36a);
          top -= t;
          i++;
        }
        break;
      }
      case "spool": {
        const r = p.r!;
        const bottom = p.y - p.h;
        this.add(M.wood, place(lumpyCylinder(r, r * 1.02, 0.24, 28, 0.015, seed, 1), p.x, p.y - 0.12, p.z), 0xd8b184, { uv: 0.9 });
        this.add(M.wood, place(lumpyCylinder(r * 1.02, r, 0.24, 28, 0.015, seed + 1, 1), p.x, bottom + 0.12, p.z), 0xc89d70, { uv: 0.9 });
        const threadCol = this.rnd() > 0.5 ? 0x9c1f2e : 0x1f6a6e;
        const core = new THREE.CylinderGeometry(r * 0.68, r * 0.68, p.h - 0.48, 32, 1, true);
        scaleUV(core, 3, p.h * 0.9);
        this.add(M.thread, place(core, p.x, bottom + p.h / 2, p.z), threadCol, { uv: false, ao: 0.2 });
        for (let k = 0; k < 9; k++) {
          const ty = bottom + 0.3 + this.rnd() * (p.h - 0.6);
          this.add(M.thread, place(new THREE.TorusGeometry(r * 0.7 + 0.01, 0.022, 5, 40), p.x, ty, p.z, 0, Math.PI / 2 + this.r(-0.06, 0.06), this.r(-0.06, 0.06)), threadCol, { ao: 0 });
        }
        this.add(M.dark, place(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 16), p.x, p.y + 0.002, p.z), 0x221512, { ao: 0 });
        this.add(
          M.thread,
          taperTube([new THREE.Vector3(p.x + r * 0.7, p.y - 0.4, p.z), new THREE.Vector3(p.x + r * 1.2, p.y - 0.9, p.z + 0.3), new THREE.Vector3(p.x + r * 1.4, MERE.level, p.z + 0.9)], 0.02, 0.02, 4, 16),
          threadCol,
          { uv: 1 },
        );
        break;
      }
      case "thimble": {
        const r = p.r!;
        const b = p.y - p.h;
        const prof = [
          new THREE.Vector2(r * 1.1, b),
          new THREE.Vector2(r * 1.12, b + 0.12),
          new THREE.Vector2(r * 1.02, b + 0.2),
          new THREE.Vector2(r * 0.97, p.y - 0.28),
          new THREE.Vector2(r * 0.92, p.y - 0.07),
          new THREE.Vector2(r * 0.7, p.y),
          new THREE.Vector2(0.001, p.y),
        ];
        const g = new THREE.LatheGeometry(prof, 36);
        scaleUV(g, 4, p.h * 1.2);
        this.add(M.thimble, place(g, p.x, 0, p.z), 0xffffff, { uv: false, ao: 0.3 });
        this.add(M.brass, place(new THREE.TorusGeometry(r * 1.1, 0.05, 8, 36), p.x, b + 0.2, p.z, 0, Math.PI / 2), 0xd8b87a);
        break;
      }
      case "button": {
        const r = p.r!;
        this.add(M.porcelain, place(lumpyCylinder(r, r * 0.98, p.h, 36, 0.008, seed, 1), p.x, p.y - p.h / 2, p.z), 0x9bb4c8, { uv: 0.6 });
        this.add(M.porcelain, place(new THREE.TorusGeometry(r - 0.12, 0.07, 8, 40), p.x, p.y - 0.04, p.z, 0, Math.PI / 2), 0x7d96ac, { uv: 0.6, ao: 0 });
        const holes: [number, number][] = [
          [0.22, 0.22],
          [-0.22, 0.22],
          [0.22, -0.22],
          [-0.22, -0.22],
        ];
        for (const [hx, hz] of holes) this.add(M.dark, place(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), p.x + hx, p.y + 0.004, p.z + hz), 0x1a1016, { ao: 0 });
        for (const a of [Math.PI / 4, -Math.PI / 4]) this.add(M.thread, place(new THREE.CylinderGeometry(0.028, 0.028, 0.66, 6), p.x, p.y + 0.012, p.z, a, 0, Math.PI / 2), 0xb1202e, { ao: 0 });
        this.add(M.iron, place(new THREE.CylinderGeometry(0.1, 0.14, p.y - p.h + 1.2, 10), p.x, (p.y - p.h - 1.2) / 2, p.z), 0xffffff);
        break;
      }
      case "root": {
        const pts = p.spline!;
        this.add(M.bark, ribbonGeometry(pts, p.w, p.h, 7, 0.05), 0x9c8676, { uv: 0.7, ao: 0.15 });
        for (let i = 0; i < 9; i++) {
          const t = 0.06 + (i / 9) * 0.9;
          const q = splinePoint(pts, t);
          const s = new THREE.Vector3(q[0] + this.r(-0.35, 0.35), q[1] - 0.25, q[2] + this.r(-0.35, 0.35));
          const e = new THREE.Vector3(s.x + this.r(-0.8, 0.8), this.r(-1.2, 0.4), s.z + this.r(-0.8, 0.8));
          const m = s.clone().lerp(e, 0.5).add(new THREE.Vector3(this.r(-0.4, 0.4), 0, this.r(-0.4, 0.4)));
          this.add(M.bark, taperTube([s, m, e], 0.09, 0.015, 6, 10, 0.6, i * 5), 0x7d6a5e, { uv: 0.9 });
        }
        break;
      }
      case "balcony": {
        this.add(M.stone, place(lumpyBox(p.w, p.h, p.d, 0.07, seed, 0.1), p.x, p.y - p.h / 2, p.z, yaw), 0xb1a9b3, { ao: 0.3 });
        this.add(M.stone, place(lumpyBox(p.w + 0.2, 0.12, p.d + 0.15, 0.03, seed + 2, 0.04), p.x, p.y - p.h - 0.06, p.z, yaw), 0x87808c);
        for (const lx of [-p.w / 2 + 0.3, 0, p.w / 2 - 0.3]) {
          this.add(M.stone, place(lumpyBox(0.28, 1.1, 0.45, 0.04, seed + lx, 0.06), ...this.local(p, lx, -p.h - 0.55, -p.d / 2 + 0.25), yaw, -0.55), 0x958c99);
        }
        for (const lx of [-p.w / 2 + 0.12, p.w / 2 - 0.12]) {
          const [x, y, z] = this.local(p, lx, 0.22, p.d / 2 - 0.12);
          this.add(M.stone, place(lumpyBox(0.14, 0.44, 0.14, 0.02, seed, 0.03), x, y, z, yaw), 0xa39aa8);
          this.add(M.stone, place(new THREE.IcosahedronGeometry(0.11, 1), x, y + 0.3, z), 0xa39aa8);
        }
        this.decalFlat(p, 0, 0, 1.4, 1.4, "arrow", 0.25, Math.PI / 2);
        break;
      }
      case "roof":
        this.buildRoof(p, seed);
        break;
      case "chimney": {
        const colH = p.y - 0.3 + 1.2;
        this.add(M.brick, place(lumpyBox(p.w * 0.66, colH, p.d * 0.66, 0.05, seed, 0.05, 3), ...this.local(p, 0, -0.3 - colH / 2, 0), yaw), 0xa89086, { uv: 0.75, ao: 0.5, aoH: 2 });
        this.add(M.brick, place(lumpyBox(p.w, 0.32, p.d, 0.03, seed + 1, 0.04, 3), ...this.local(p, 0, -0.16, 0), yaw), 0xc6a595, { uv: 0.9 });
        this.add(M.dark, place(new THREE.BoxGeometry(p.w * 0.5, 0.02, p.d * 0.5), ...this.local(p, 0, 0.002, 0), yaw), 0x140c0a, { ao: 0 });
        break;
      }
      case "plank": {
        const g = new THREE.Group();
        const board = this.mesh(lumpyBox(p.w - 0.04, p.h, p.d - 0.06, 0.02, seed, 0.03, 4), M.wood, 0xb48c66, 0.9);
        g.add(board);
        for (const lx of [-p.w / 2 + 0.2, p.w / 2 - 0.2]) {
          const tie = this.mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 14), M.burlap, 0xbfa77a, 1);
          tie.position.set(lx, 0, p.d / 2 - 0.08);
          tie.rotation.y = Math.PI / 2;
          g.add(tie);
          const nail = this.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 8), M.iron, 0xffffff, 1);
          nail.position.set(lx, p.h / 2, 0);
          g.add(nail);
        }
        g.position.set(p.x, p.y - p.h / 2, p.z);
        g.rotation.y = yaw;
        this.group.add(g);
        const state = this.sim.planks.find((s) => s.def === p)!;
        this.planks.push({ state, mesh: g, appear: 1 });
        for (const lz of [-p.d / 2 - 0.05, p.d / 2 + 0.05]) {
          const [x, y, z] = this.local(p, 0, -p.h - 0.05, lz);
          this.stilt(x, y, z, -1.2, 0.05);
        }
        break;
      }
      case "gutter": {
        const pts = p.spline!;
        this.add(M.iron, ribbonGeometry(pts, p.w, p.h, 3, 0.02), 0x9aa0b8, { uv: 0.8, ao: 0 });
        for (const side of [-1, 1]) {
          const lip: THREE.Vector3[] = [];
          for (let i = 0; i <= 14; i++) {
            const t = i / 14;
            const a = splinePoint(pts, Math.max(0, t - 0.02));
            const b = splinePoint(pts, Math.min(1, t + 0.02));
            const q = splinePoint(pts, t);
            const dx = b[0] - a[0];
            const dz = b[2] - a[2];
            const l = Math.hypot(dx, dz) || 1;
            lip.push(new THREE.Vector3(q[0] + (dz / l) * (p.w / 2) * side, q[1] - 0.02, q[2] - (dx / l) * (p.w / 2) * side));
          }
          this.add(M.brass, taperTube(lip, 0.055, 0.055, 6, 40), 0x8fae9c, { uv: 1 });
        }
        for (let i = 0; i <= 4; i++) {
          const q = splinePoint(pts, 0.08 + i * 0.21);
          this.stilt(q[0], q[1] - p.h, q[2]);
        }
        break;
      }
      case "beam": {
        const pts = p.spline!;
        this.add(M.wood, ribbonGeometry(pts, p.w, p.h, 11, 0.03), 0x8d6a52, { uv: 1.2, ao: 0 });
        for (let i = 0; i <= 3; i++) {
          const t = 0.1 + i * 0.27;
          const q = splinePoint(pts, t);
          const b = splinePoint(pts, t + 0.02);
          const yw = Math.atan2(b[0] - q[0], b[2] - q[2]);
          this.add(M.iron, place(new THREE.BoxGeometry(p.w + 0.12, 0.36, 0.1), q[0], q[1] - 0.2, q[2], yw), 0xffffff);
          this.towerBrace(q[0], q[1] - 0.35, q[2]);
        }
        break;
      }
      case "sign":
      case "swing": {
        const m = this.sim.moverById.get(p.id)!;
        const g = new THREE.Group();
        const boards = p.style === "sign" ? 2 : 3;
        for (let i = 0; i < boards; i++) {
          const bw = p.d / boards;
          const b = this.mesh(lumpyBox(p.w, p.h, bw - 0.04, 0.02, seed + i, 0.03, 4), M.wood, 0xa77e58, 0.9);
          b.position.z = -p.d / 2 + bw * (i + 0.5);
          g.add(b);
        }
        for (const sz of [-1, 1]) {
          const rim = this.mesh(new THREE.BoxGeometry(p.w + 0.04, 0.07, 0.05), M.iron, 0xffffff, 1);
          rim.position.set(0, -p.h / 2, (sz * p.d) / 2);
          g.add(rim);
        }
        if (p.style === "sign") {
          const tx = canvasTexture(256, 96, (c) => {
            c.fillStyle = "#3b1f22";
            c.fillRect(0, 0, 256, 96);
            c.strokeStyle = "#c9a24b";
            c.lineWidth = 6;
            c.strokeRect(7, 7, 242, 82);
            c.fillStyle = "#e8dcc0";
            c.font = "italic 34px Georgia, serif";
            c.textAlign = "center";
            c.fillText("Thimble & Thread", 128, 60);
          });
          const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 0.06), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.7 }));
          board.position.set(0, -0.62, 0);
          board.castShadow = true;
          g.add(board);
          for (const sx of [-0.6, 0.6]) {
            const link = this.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 4), M.iron, 0xffffff, 0);
            link.position.set(sx, -0.22, 0);
            g.add(link);
          }
        }
        this.group.add(g);
        this.movers.push({ mover: m, mesh: g });
        const ropes = this.sim.rigid.ropes.filter((r) => r.body === m.body);
        for (const r of ropes) this.chains.push({ body: r.body, local: r.local, anchor: r.anchor });
        // anchor beams reaching back to the tower
        const anchors = ropes.map((r) => r.anchor);
        const ay = anchors[0].y;
        for (const lx of [-p.w * 0.44, p.w * 0.44]) {
          const [x, , z] = this.local(p, lx, 0, p.d * 0.55);
          const a = Math.atan2(x, z);
          const tx = Math.sin(a) * (TOWER.r - 0.2);
          const tz = Math.cos(a) * (TOWER.r - 0.2);
          this.add(M.wood, taperTube([new THREE.Vector3(x, ay, z), new THREE.Vector3(tx, ay + 0.25, tz)], 0.12, 0.17, 7, 4), 0x6f5140, { uv: 1 });
          this.towerBrace(x, ay - 0.1, z);
        }
        break;
      }
      case "gear": {
        const m = this.sim.moverById.get(p.id)!;
        const g = new THREE.Group();
        const gear = this.mesh(gearGeometry(p.r!, Math.round(p.r! * 11), p.h), M.brass, 0xb8a27a, 1.1);
        g.add(gear);
        const hub = this.mesh(new THREE.CylinderGeometry(0.22, 0.26, p.h + 0.12, 12), M.iron, 0xffffff, 1);
        g.add(hub);
        const cap = this.mesh(new THREE.CylinderGeometry(p.r! * 0.3, p.r! * 0.3, 0.06, 20), M.brass, 0xb99055, 1);
        cap.position.y = p.h / 2 - 0.05;
        g.add(cap);
        for (let k = 0; k < 4; k++) {
          const bolt = this.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 8), M.iron, 0xffffff, 1);
          bolt.position.set(Math.cos((k / 4) * Math.PI * 2) * 0.18, p.h / 2 + 0.02, Math.sin((k / 4) * Math.PI * 2) * 0.18);
          g.add(bolt);
        }
        this.group.add(g);
        this.movers.push({ mover: m, mesh: g });
        this.add(M.iron, place(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 8), p.x, p.y - 1.2, p.z), 0xffffff);
        this.towerBrace(p.x, p.y - 1.8, p.z);
        this.add(M.brass, place(gearGeometry(p.r! * 0.55, 9, 0.2), p.x, p.y - 1.6, p.z, seed), 0x9d7b4a, { uv: 1.2 });
        break;
      }
      case "piston": {
        const m = this.sim.moverById.get(p.id)!;
        const g = new THREE.Group();
        g.add(this.mesh(lumpyBox(p.w, p.h, p.d, 0.02, seed, 0.05, 4), M.iron, 0xc0bccc, 0.9));
        const trim = this.mesh(new THREE.BoxGeometry(p.w + 0.06, 0.08, p.d + 0.06), M.brass, 0xd9b46c, 1);
        trim.position.y = p.h / 2 - 0.1;
        g.add(trim);
        const rod = this.mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.4, 10), M.brass, 0xc9b9a0, 1);
        rod.position.y = -p.h / 2 - 1.2;
        g.add(rod);
        g.rotation.y = yaw;
        this.group.add(g);
        this.movers.push({ mover: m, mesh: g });
        this.add(M.iron, place(new THREE.CylinderGeometry(0.3, 0.34, 1.8, 14), p.x, p.y - 3.1, p.z), 0xffffff);
        this.towerBrace(p.x, p.y - 2.8, p.z);
        break;
      }
      case "ledge":
      case "step": {
        this.add(M.stone, place(lumpyBox(p.w, p.h, p.d, 0.07, seed, 0.09), p.x, p.y - p.h / 2, p.z, yaw), p.style === "step" ? 0xc4bbc4 : 0xaaa2ad, { ao: 0.25 });
        const rOut = Math.hypot(p.x, p.z);
        const len = Math.max(0.4, rOut - TOWER.r + 0.2);
        this.add(M.stone, place(lumpyBox(0.45, 0.45, len, 0.05, seed + 5, 0.08), ...this.local(p, 0, -p.h - 0.2, -len / 2), yaw, -0.25), 0x8c8494);
        this.add(M.stone, place(lumpyBox(0.3, 0.7, 0.3, 0.04, seed + 6, 0.08), ...this.local(p, 0, -p.h - 0.55, -p.d / 2), yaw, -0.7), 0x8c8494);
        break;
      }
      case "crown":
        break;
    }
  }

  private buildRoof(p: PlatformDef, seed: number) {
    const M = this.mat;
    const yaw = p.yaw ?? 0;
    const rise = p.rise ?? 0;
    const a = Math.atan2(rise, p.d / 2);
    const L = p.d / 2 / Math.cos(a) + 0.14;
    const wallCols = [0x9a8272, 0x7c7a8c, 0x8a6f66, 0x6f7e75];
    const wall = wallCols[Math.floor(this.rnd() * wallCols.length)];
    for (const half of [1, -1]) {
      const [x, y, z] = this.local(p, 0, -p.h / 2 - 0.035, half * (p.d / 4 + 0.04));
      this.add(M.wood, place(lumpyBox(p.w + 0.14, p.h - 0.07, L, 0.025, seed + half, 0.04, 3), x, y, z, yaw, half * a), 0x7a5c48, { uv: 0.9, ao: 0 });
    }
    // shingles
    const cols = Math.max(4, Math.round(p.w / 0.34));
    const rows = Math.max(3, Math.round((p.d / 2) / 0.3));
    const shingle = tint(lumpyBox(p.w / cols - 0.025, 0.045, (p.d / 2 / rows) * 1.35, 0.008, seed, 0.012, 5), 0xffffff, 0, 0);
    const inst = new THREE.InstancedMesh(boxed(shingle, 1.1), M.shingle, cols * rows * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const col = new THREE.Color();
    const palette = this.rnd() > 0.5 ? [0x8d8aa6, 0x7b7590, 0x9c93a9, 0x6e7590] : [0xa0665c, 0x8a5650, 0x946d62, 0x7a5a62];
    let n = 0;
    for (const half of [1, -1]) {
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const lz = half * ((j + 0.5) / rows) * (p.d / 2);
          const lx = -p.w / 2 + ((i + 0.5 + (j % 2) * 0.25) / cols) * p.w - 0.04;
          const hy = rise / 2 - ((j + 0.5) / rows) * rise - 0.02 + this.r(-0.006, 0.006);
          const [x, y, z] = this.local(p, lx, hy, lz);
          e.set(half * (a - 0.06) + this.r(-0.03, 0.03), yaw + this.r(-0.04, 0.04), this.r(-0.03, 0.03), "YXZ");
          m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e), new THREE.Vector3(1, 1, 1));
          inst.setMatrixAt(n, m);
          col.set(palette[Math.floor(this.rnd() * palette.length)]).multiplyScalar(this.r(0.8, 1.15));
          inst.setColorAt(n, col);
          n++;
        }
      }
    }
    inst.castShadow = inst.receiveShadow = true;
    this.group.add(inst);
    const ridge = new THREE.CylinderGeometry(0.075, 0.075, p.w + 0.3, 8);
    this.add(M.wood, place(ridge, ...this.local(p, 0, rise / 2 - 0.04, 0), yaw, 0, Math.PI / 2), 0x5c4032, { uv: 1 });
    // attic
    const eave = -rise / 2 - p.h;
    this.add(M.wood, place(lumpyBox(p.w - 0.4, 1.1, p.d - 0.5, 0.05, seed + 9, 0.05, 3), ...this.local(p, 0, eave - 0.55, 0), yaw), wall, { uv: 0.7, ao: 0.45, aoH: 0.8 });
    this.add(M.wood, place(lumpyBox(p.w - 0.25, 0.14, p.d - 0.35, 0.02, seed + 10, 0.03, 3), ...this.local(p, 0, eave - 1.12, 0), yaw), 0x4f3a30, { uv: 1 });
    // gable timbers
    for (const lx of [-p.w / 2 + 0.22, p.w / 2 - 0.22]) {
      this.add(M.wood, place(new THREE.BoxGeometry(0.1, 1.05, 0.1), ...this.local(p, lx, eave - 0.55, p.d / 2 - 0.24), yaw, 0, lx < 0 ? 0.5 : -0.5), 0x3f2a20, { uv: 1 });
    }
    // crooked window
    const lit = this.rnd() < 0.3;
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.5),
      lit ? glowMaterial(kelvinColor(2100), 1.6) : new THREE.MeshStandardMaterial({ color: 0x0a0d16, roughness: 0.1, metalness: 0.3 }),
    );
    const [wx, wy, wz] = this.local(p, this.r(-0.5, 0.5), eave - 0.55, p.d / 2 - 0.23);
    win.position.set(wx, wy, wz);
    win.rotation.set(0, yaw, this.r(-0.15, 0.15));
    this.group.add(win);
    for (const [bx, by] of [
      [0, 0],
      [0, 1],
    ]) {
      const bar = this.mesh(new THREE.BoxGeometry(by ? 0.52 : 0.045, by ? 0.045 : 0.56, 0.04), M.wood, 0x2f1f18, 1);
      bar.position.set(wx, wy + bx, wz);
      bar.position.addScaledVector(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 0.02);
      bar.rotation.copy(win.rotation);
      this.group.add(bar);
    }
    for (const lx of [-p.w / 2 + 0.35, p.w / 2 - 0.35]) {
      for (const lz of [-p.d / 2 + 0.45, p.d / 2 - 0.45]) {
        const [x, y, z] = this.local(p, lx, eave - 1.15, lz);
        this.stilt(x, y, z);
      }
    }
  }

  private decalFlat(p: PlatformDef, lx: number, lz: number, w: number, h: number, kind: ChalkKind, opacity: number, spin: number) {
    const tex = chalkDecal(kind);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }),
    );
    const [x, y, z] = this.local(p, lx, 0.045, lz);
    m.position.set(x, y, z);
    m.rotation.set(-Math.PI / 2, 0, (p.yaw ?? 0) + spin, "XYZ");
    m.receiveShadow = true;
    this.group.add(m);
  }

  private buildChains() {
    const link = tint(new THREE.TorusGeometry(0.06, 0.016, 5, 10), 0xffffff, 0, 0);
    this.chainMesh = new THREE.InstancedMesh(link, this.mat.iron, Math.max(1, this.chains.length * 32));
    this.chainMesh.castShadow = true;
    this.chainMesh.frustumCulled = false;
    this.group.add(this.chainMesh);
    this.updateChains();
  }

  private updateChains() {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const twist = new THREE.Quaternion();
    const a = new THREE.Vector3();
    const d = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    let n = 0;
    for (const c of this.chains) {
      c.body.worldPoint(c.local, a);
      d.copy(a).sub(c.anchor);
      const len = d.length();
      d.divideScalar(len || 1);
      q.setFromUnitVectors(UP, d);
      const links = Math.min(32, Math.ceil(len / 0.1));
      for (let i = 0; i < 32; i++) {
        if (i < links) {
          pos.copy(c.anchor).addScaledVector(d, (i + 0.5) * (len / links));
          twist.setFromAxisAngle(UP, i % 2 === 0 ? 0 : Math.PI / 2);
          m.compose(pos, q.clone().multiply(twist), one);
        } else m.makeScale(0, 0, 0);
        this.chainMesh.setMatrixAt(n++, m);
      }
    }
    this.chainMesh.instanceMatrix.needsUpdate = true;
  }

  // ── the bell tower ───────────────────────────────────────────────────
  private buildTower() {
    const M = this.mat;
    const windows: [number, number][] = [
      [35, 4.6],
      [150, 8.0],
      [262, 3.2],
      [82, 9.0],
      [205, 14.4],
      [330, 14.0],
      [118, 18.3],
      [15, 18.6],
      [238, 21.3],
      [62, 26.3],
      [182, 24.2],
      [300, 26.6],
    ];
    const rowH = 0.5;
    const perRow = 28;
    const brick = tint(lumpyBox(((Math.PI * 2 * TOWER.r) / perRow) * 0.96, rowH * 0.93, 0.5, 0.04, 3, 0.07, 3.6), 0xffffff, 0.05, 0);
    const rows = Math.ceil((TOWER.top - TOWER.bottom) / rowH);
    const inst = new THREE.InstancedMesh(boxed(brick, 0.9), M.towerBrick, rows * perRow);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const col = new THREE.Color();
    let n = 0;
    for (let r = 0; r < rows; r++) {
      const y = TOWER.bottom + (r + 0.5) * rowH;
      for (let i = 0; i < perRow; i++) {
        const deg = ((i + (r % 2) * 0.5) / perRow) * 360;
        if (windows.some(([wd, wy]) => Math.abs(((deg - wd + 540) % 360) - 180) * DEG * TOWER.r < 0.75 && Math.abs(y - wy) < 0.85)) continue;
        const rr = TOWER.r - 0.22 + this.r(-0.035, 0.05) + (this.rnd() < 0.03 ? 0.09 : 0);
        const [x, , z] = polar(rr, deg);
        e.set(this.r(-0.02, 0.02), deg * DEG + this.r(-0.02, 0.02), this.r(-0.02, 0.02), "YXZ");
        m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e), new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(n, m);
        const t = this.rnd();
        col.set(t < 0.12 ? 0x7e8a6a : t < 0.2 ? 0xa0877c : t < 0.6 ? 0x948d9e : 0x827c8f).multiplyScalar(this.r(0.82, 1.14));
        inst.setColorAt(n, col);
        n++;
      }
    }
    inst.count = n;
    inst.castShadow = inst.receiveShadow = true;
    this.group.add(inst);
    this.add(M.dark, place(new THREE.CylinderGeometry(TOWER.r - 0.3, TOWER.r - 0.3, TOWER.top - TOWER.bottom, 40, 1, true), 0, (TOWER.top + TOWER.bottom) / 2, 0), 0x17131c, { ao: 0, cast: false });
    for (const [wd, wy] of windows) {
      const [x, , z] = polar(TOWER.r - 0.18, wd);
      const warm = this.rnd() < 0.45;
      const inner = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 1.6),
        warm ? glowMaterial(kelvinColor(1900), 0.3) : new THREE.MeshBasicMaterial({ color: 0x04050a }),
      );
      inner.position.set(x * 0.97, wy, z * 0.97);
      inner.rotation.y = wd * DEG;
      this.group.add(inner);
      const [fx, , fz] = polar(TOWER.r + 0.02, wd);
      const arch = new THREE.TorusGeometry(0.66, 0.13, 8, 18, Math.PI);
      this.add(M.stone, place(arch, fx, wy + 0.22, fz, wd * DEG), 0xc7bcc8, { uv: 0.9 });
      for (const sx of [-0.66, 0.66]) {
        const c = Math.cos(wd * DEG);
        const s = Math.sin(wd * DEG);
        this.add(M.stone, place(lumpyBox(0.22, 1.05, 0.22, 0.03, wd, 0.05), fx + sx * c, wy - 0.3, fz - sx * s, wd * DEG), 0xbdb2be, { uv: 0.9 });
      }
      this.add(M.stone, place(lumpyBox(1.6, 0.18, 0.42, 0.03, wy, 0.05), fx, wy - 0.88, fz, wd * DEG), 0xcfc4cc, { uv: 0.9 });
      for (const sx of [-0.22, 0.22]) {
        const c = Math.cos(wd * DEG);
        const s = Math.sin(wd * DEG);
        this.add(M.iron, place(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 6), fx * 0.985 + sx * c, wy - 0.1, fz * 0.985 - sx * s), 0xffffff);
      }
    }
    for (const y of [-0.6, 7.45, 14.75, 21.45]) {
      this.add(M.stone, place(new THREE.TorusGeometry(TOWER.r + 0.02, 0.17, 8, 80), 0, y, 0, 0, Math.PI / 2), 0xa79cab, { uv: 0.8 });
    }
    // chalk drawings and damp stains on the brickwork
    const chalks: [ChalkKind, number, number, number][] = [
      ["needle", 14, 4.4, 1.8],
      ["wake", 48, 13.6, 2.0],
      ["eye", 160, 7.0, 1.6],
      ["girl", -14, 24.4, 1.9],
      ["bell", 254, 25.6, 1.7],
      ["needle", 190, 18.2, 2.2],
      ["wake", 0, 27.0, 1.5],
    ];
    for (const [kind, deg, y, size] of chalks) this.curvedDecal(chalkDecal(kind), deg, y, size, size, 0.85);
    for (let i = 0; i < 14; i++) {
      const tex = i % 3 === 0 ? blotchDecal(20, 8, 6, i + 3, true) : blotchDecal(36, 52, 28, i + 9);
      this.curvedDecal(tex, this.r(0, 360), this.r(0, 27), this.r(1, 2.6), this.r(1, 2.4), 0.75);
    }
  }

  private curvedDecal(tex: THREE.Texture, deg: number, y: number, w: number, h: number, opacity: number) {
    const th = w / (TOWER.r + 0.1);
    const g = new THREE.CylinderGeometry(TOWER.r + 0.09, TOWER.r + 0.09, h, 14, 1, true, deg * DEG - th / 2, th);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.y = y;
    m.receiveShadow = true;
    this.group.add(m);
  }

  private buildCrown() {
    const M = this.mat;
    this.add(M.stone, place(lumpyCylinder(4.35, 4.25, 0.6, 48, 0.04, 2, 1), 0, 29 - 0.3, 0), 0xaea4b0, { uv: 0.6 });
    for (let i = 0; i < 20; i++) {
      const deg = i * 18 + 9;
      if (Math.abs(((deg - 196 + 540) % 360) - 180) < 30) continue;
      const [x, , z] = polar(4.15, deg);
      this.add(M.stone, place(lumpyBox(0.7, 0.34, 0.34, 0.04, i, 0.06), x, 29.16, z, deg * DEG), 0xbcb0bc);
    }
    for (let i = 0; i < 4; i++) {
      const [x, , z] = polar(2.7, 45 + i * 90);
      this.add(M.wood, place(lumpyBox(0.34, 3.6, 0.34, 0.03, i, 0.05, 2), x, 29 + 1.8, z, (45 + i * 90) * DEG), 0x6e4c38, { uv: 0.8 });
      const [x2, , z2] = polar(2.7, 90 + i * 90);
      void x2;
      void z2;
      this.add(M.wood, place(lumpyBox(3.95, 0.28, 0.28, 0.02, i + 7, 0.04, 2), Math.sin((90 + i * 90) * DEG) * 1.91, 32.75, Math.cos((90 + i * 90) * DEG) * 1.91, (90 + i * 90) * DEG), 0x6e4c38, { uv: 0.8 });
    }
    this.add(M.wood, place(lumpyBox(5.6, 0.36, 0.4, 0.02, 5, 0.05, 2), 0, 32.75, 0), 0x5c3e2e, { uv: 0.8 });
    // the Waking Bell
    const prof = [
      [1.02, 0],
      [1.08, 0.06],
      [0.96, 0.16],
      [0.78, 0.32],
      [0.66, 0.62],
      [0.6, 0.98],
      [0.52, 1.22],
      [0.34, 1.38],
      [0.001, 1.42],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const bellGeo = new THREE.LatheGeometry(prof, 40);
    scaleUV(bellGeo, 3, 1.5);
    const bell = this.mesh(bellGeo, M.brass, 0xc99a52, 0);
    (bell.material as THREE.Material).side = THREE.FrontSide;
    bell.position.y = -2.3;
    this.bell.add(bell);
    const inner = this.mesh(new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x * 0.93, v.y * 0.96)).reverse(), 32), M.dark, 0x2a1d10, 0);
    inner.position.y = -2.3;
    this.bell.add(inner);
    for (const [y, r] of [
      [-2.22, 1.02],
      [-1.95, 0.8],
      [-1.2, 0.57],
    ]) {
      const t = this.mesh(new THREE.TorusGeometry(r, 0.035, 6, 48), M.brass, 0xe9c178, 1);
      t.rotation.x = Math.PI / 2;
      t.position.y = y;
      this.bell.add(t);
    }
    const clapper = this.mesh(new THREE.SphereGeometry(0.2, 14, 10), M.iron, 0xffffff, 1);
    clapper.position.y = -2.3;
    this.bell.add(clapper);
    const rod = this.mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.0, 6), M.iron, 0xffffff, 1);
    rod.position.y = -1.3;
    this.bell.add(rod);
    const yoke = this.mesh(new THREE.BoxGeometry(1.0, 0.2, 0.24), M.iron, 0xffffff, 1);
    yoke.position.y = -0.85;
    this.bell.add(yoke);
    for (const sx of [-0.4, 0.4]) {
      const s = this.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), M.iron, 0xffffff, 1);
      s.position.set(sx, -0.42, 0);
      this.bell.add(s);
    }
    this.bell.position.set(BELL.x, 32.55, BELL.z);
    this.group.add(this.bell);
    const rope = this.mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 6), M.thread, 0xa3202c, 1);
    rope.position.set(1.1, -1.7, 0);
    this.bell.add(rope);
  }

  // ── stage I dressing ─────────────────────────────────────────────────
  private buildYard() {
    const M = this.mat;
    HEADSTONES.forEach(([x, z, w, h, yaw], i) => {
      if (i === 2 || i === 5) {
        // domino headstones
        this.add(M.dark, place(lumpyBox(w, h, 0.18, 0.01, i, 0.04, 4), x, h / 2, z, yaw), 0x17121b);
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const dots = i === 2 ? [[-0.12, 0.68], [0.12, 0.22], [0, 0.45]] : [[-0.12, 0.72], [0.12, 0.72], [-0.12, 0.28], [0.12, 0.28]];
        for (const [dx, dy] of dots) this.add(M.porcelain, place(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 12), x + dx * c + 0.095 * s, dy * h, z - dx * s + 0.095 * c, yaw, Math.PI / 2), 0xe8e0d0, { ao: 0 });
      } else {
        this.add(M.stone, place(headstoneGeometry(w, h, 0.18), x, -0.03, z, yaw, this.r(-0.05, 0.05), this.r(-0.07, 0.07)), 0xb4aeba, { uv: 1.1, ao: 0.5, aoH: 0.3 });
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        if (i % 3 === 0) {
          // a button sewn where a name should be
          const bx = x + 0.1 * s;
          const bz = z + 0.1 * c;
          this.add(M.porcelain, place(new THREE.TorusGeometry(0.11, 0.035, 8, 20), bx, h * 0.62, bz, yaw), 0xc08a8a, { ao: 0 });
          this.add(M.thread, place(new THREE.BoxGeometry(0.17, 0.02, 0.02), bx, h * 0.62, bz, yaw, 0, 0.78), 0x7a1420, { ao: 0 });
          this.add(M.thread, place(new THREE.BoxGeometry(0.17, 0.02, 0.02), bx, h * 0.62, bz, yaw, 0, -0.78), 0x7a1420, { ao: 0 });
        } else {
          this.add(M.dark, place(new THREE.BoxGeometry(w * 0.55, 0.035, 0.02), x + 0.095 * s, h * 0.62, z + 0.095 * c, yaw), 0x2a2430, { ao: 0 });
          this.add(M.dark, place(new THREE.BoxGeometry(w * 0.35, 0.03, 0.02), x + 0.095 * s, h * 0.45, z + 0.095 * c, yaw), 0x2a2430, { ao: 0 });
        }
      }
    });
    // wrought iron fence along the outer edge
    for (let x = -4.35; x <= 4.36; x += 0.36) {
      if (Math.abs(x - 0.6) < 0.5) continue;
      const h = this.r(0.6, 0.75);
      this.add(M.iron, place(new THREE.CylinderGeometry(0.025, 0.028, h, 6), x, h / 2, 23.9, 0, this.r(-0.06, 0.06), this.r(-0.08, 0.08)), 0xffffff);
      this.add(M.iron, place(new THREE.ConeGeometry(0.05, 0.13, 6), x, h + 0.05, 23.9), 0xffffff);
    }
    for (const [x0, x1] of [
      [-4.4, 0.05],
      [1.2, 4.4],
    ]) {
      for (const y of [0.18, 0.52]) this.add(M.iron, place(new THREE.BoxGeometry(x1 - x0, 0.035, 0.035), (x0 + x1) / 2, y, 23.9), 0xffffff);
    }
    this.tree(-4.9, -1.2, 23.6, 3.4, 3);
    this.tree(4.9, -1.2, 17.6, 2.6, 8);
    const chalkStart = PLATFORMS[0];
    this.decalFlat(chalkStart, 0.1, 1.2, 1.7, 1.7, "girl", 0.5, 0);
    this.decalFlat(chalkStart, -1.6, -0.6, 1.2, 1.2, "needle", 0.4, 0.4);
    this.decalFlat(chalkStart, 0.2, -1.9, 0.9, 0.9, "arrow", 0.45, Math.PI / 2);
    // grass, pebbles, toadstools
    this.scatterGrass([
      [0, 0.0, 20.5, 8.6, 6.6, 0, 240],
      ...PLATFORMS.filter((p) => p.style === "mound").map((p) => [p.x, p.y, p.z, p.w - 0.3, p.d - 0.3, p.yaw ?? 0, 70] as [number, number, number, number, number, number, number]),
    ]);
    const pebble = tint(new THREE.IcosahedronGeometry(0.06, 0), 0xffffff, 0, 0);
    const pb = new THREE.InstancedMesh(boxed(pebble, 2), M.towerBrick, 160);
    const mm = new THREE.Matrix4();
    for (let i = 0; i < 160; i++) {
      const x = this.r(-4.4, 4.4);
      const z = this.r(17.1, 23.9);
      mm.compose(new THREE.Vector3(x, 0.01, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(this.r(0, 3), this.r(0, 3), 0)), new THREE.Vector3(this.r(0.4, 1.3), this.r(0.3, 0.7), this.r(0.4, 1.3)));
      pb.setMatrixAt(i, mm);
      pb.setColorAt(i, new THREE.Color(0x9a94a4).multiplyScalar(this.r(0.6, 1.2)));
    }
    pb.receiveShadow = true;
    this.group.add(pb);
    const shrooms: [number, number, number][] = [
      [-4.2, 0, 17.5],
      [-4.0, 0, 17.8],
      [4.2, 0, 23.0],
      [-0.9, 0, 23.6],
      [4.1, 0, 17.4],
      [-4.3, 0, 20.2],
    ];
    for (const [x, y, z] of shrooms) this.toadstool(x, y, z, this.r(0.6, 1.2));
    for (let i = 0; i < 16; i++) {
      const [x, , z] = polar(this.r(17.4, 24), this.r(-70, 70));
      if (Math.abs(x) < 5.4 && z > 16 && z < 25) continue;
      this.toadstool(x, -1.2, z, this.r(1, 2.4));
    }
  }

  private scatterGrass(areas: [number, number, number, number, number, number, number][]) {
    const tex = grassTexture();
    const blade = new THREE.PlaneGeometry(0.34, 0.28);
    blade.translate(0, 0.13, 0);
    const cross = blade.clone().rotateY(Math.PI / 2);
    const g = new THREE.BufferGeometry();
    const pos = [...(blade.toNonIndexed().attributes.position.array as Float32Array), ...(cross.toNonIndexed().attributes.position.array as Float32Array)];
    const uv = [...(blade.toNonIndexed().attributes.uv.array as Float32Array), ...(cross.toNonIndexed().attributes.uv.array as Float32Array)];
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));
    const mat = enhance(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }), { sss: 0.6, sssColor: 0xbfe08a, gi: 1.5 });
    const total = areas.reduce((s, a) => s + a[6], 0);
    const inst = new THREE.InstancedMesh(g, mat, total);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let n = 0;
    for (const [cx, y, cz, w, d, yaw, count] of areas) {
      for (let i = 0; i < count; i++) {
        let lx = this.r(-w / 2, w / 2);
        let lz = this.r(-d / 2, d / 2);
        if (this.rnd() < 0.6) {
          if (this.rnd() < 0.5) lx = (Math.sign(lx) * w) / 2 - lx * 0.12;
          else lz = (Math.sign(lz) * d) / 2 - lz * 0.12;
        }
        const x = cx + lx * Math.cos(yaw) + lz * Math.sin(yaw);
        const z = cz - lx * Math.sin(yaw) + lz * Math.cos(yaw);
        const s = this.r(0.6, 1.25);
        m.compose(new THREE.Vector3(x, y - 0.02, z), q.setFromAxisAngle(UP, this.r(0, 6.3)), new THREE.Vector3(s, s * this.r(0.8, 1.3), s));
        inst.setMatrixAt(n, m);
        inst.setColorAt(n, new THREE.Color(0xf0f6c8).multiplyScalar(this.r(0.9, 1.6)));
        n++;
      }
    }
    inst.receiveShadow = true;
    this.group.add(inst);
  }

  private toadstool(x: number, y: number, z: number, s: number) {
    const M = this.mat;
    this.add(M.porcelain, place(new THREE.CylinderGeometry(0.035 * s, 0.055 * s, 0.2 * s, 8), x, y + 0.1 * s, z), 0xd8cbb8);
    const cap = new THREE.SphereGeometry(0.13 * s, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    this.add(M.felt, place(cap, x, y + 0.18 * s, z, 0, this.r(-0.2, 0.2), this.r(-0.2, 0.2), 1, 0.75, 1), 0x9a2632);
    for (let i = 0; i < 5; i++) {
      const a = this.r(0, 6.3);
      const e = this.r(0.3, 1.2);
      this.add(M.porcelain, place(new THREE.SphereGeometry(0.018 * s, 6, 4), x + Math.cos(a) * Math.sin(e) * 0.128 * s, y + 0.18 * s + Math.cos(e) * 0.096 * s, z + Math.sin(a) * Math.sin(e) * 0.128 * s), 0xf0e8d8, { ao: 0 });
    }
  }

  private tree(x: number, y: number, z: number, h: number, seed: number) {
    const rnd = mulberry32(seed * 131);
    const base = new THREE.Vector3(x, y, z);
    const branch = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
      const mid = start
        .clone()
        .addScaledVector(dir, len * 0.5)
        .add(new THREE.Vector3((rnd() - 0.5) * len * 0.4, (rnd() - 0.5) * len * 0.2, (rnd() - 0.5) * len * 0.4));
      const end = start.clone().addScaledVector(dir, len);
      this.add(this.mat.bark, taperTube([start, mid, end], rad, rad * 0.45, depth > 1 ? 8 : 5, depth > 1 ? 10 : 6, 0.5, rnd() * 40), 0x6d5c56, { uv: 1 });
      if (depth <= 0) return;
      const n = depth > 1 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const d2 = dir
          .clone()
          .add(new THREE.Vector3((rnd() - 0.5) * 2.2, rnd() * 0.5 - 0.05, (rnd() - 0.5) * 2.2))
          .normalize();
        const s = i === 0 ? end : mid.clone().lerp(end, rnd());
        branch(s, d2, len * (0.55 + rnd() * 0.25), rad * 0.45, depth - 1);
      }
    };
    branch(base, new THREE.Vector3((rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3).normalize(), h * 0.55, h * 0.065, 3);
  }

  // ── the black mere ───────────────────────────────────────────────────
  private buildMere() {
    const M = this.mat;
    const water = new THREE.Mesh(
      new THREE.RingGeometry(3.8, MERE.r, 96, 4),
      new THREE.MeshStandardMaterial({ color: 0x060b14, roughness: 0.2, metalness: 0.3, envMapIntensity: 0.5, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.45, 0.45) }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = MERE.level;
    water.receiveShadow = true;
    this.group.add(water);
    for (let i = 0; i < 40; i++) {
      const deg = (i / 40) * 360 + this.r(-2, 2);
      const [x, , z] = polar(16.75, deg);
      this.add(M.stone, place(lumpyBox(2.7, 0.55, 0.55, 0.12, i, 0.18, 3), x, -1.02, z, deg * DEG), 0x8c8694, { uv: 0.8 });
    }
    // half-sunk rocks
    const rockGeo = new THREE.IcosahedronGeometry(0.5, 2);
    const rp = rockGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(rp, i);
      const k = 1 + Math.sin(v.x * 7.1 + v.y * 3.3) * 0.12 + Math.sin(v.z * 9.7 - v.y * 5.1) * 0.1;
      rp.setXYZ(i, v.x * k, v.y * k * 0.7, v.z * k);
    }
    rockGeo.computeVertexNormals();
    tint(rockGeo, 0xffffff, 0, 0);
    const rocks = new THREE.InstancedMesh(boxed(rockGeo, 1), M.towerBrick, 110);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < 110; i++) {
      const rr = i < 40 ? this.r(4.1, 4.9) : this.r(5.5, 16);
      const [x, , z] = polar(rr, this.r(0, 360));
      const s = i < 40 ? this.r(0.4, 1.2) : this.r(0.2, 0.75);
      m.compose(new THREE.Vector3(x, MERE.level - 0.05, z), q.setFromEuler(new THREE.Euler(this.r(-0.3, 0.3), this.r(0, 6), this.r(-0.3, 0.3))), new THREE.Vector3(s, s * this.r(0.5, 1), s));
      rocks.setMatrixAt(i, m);
      rocks.setColorAt(i, new THREE.Color(0x6e6a7e).multiplyScalar(this.r(0.7, 1.2)));
    }
    rocks.castShadow = rocks.receiveShadow = true;
    this.group.add(rocks);
    // lost buttons floating on the resin
    const btn = tint(new THREE.TorusGeometry(0.16, 0.07, 8, 18), 0xffffff, 0, 0);
    btn.rotateX(Math.PI / 2);
    const floaters = new THREE.InstancedMesh(boxed(btn, 2), M.porcelain, 46);
    const cols = [0x9c3040, 0x2d5c72, 0xc8b48a, 0x4a3a6a];
    for (let i = 0; i < 46; i++) {
      const [x, , z] = polar(this.r(5, 15.8), this.r(0, 360));
      const s = this.r(0.6, 1.4);
      m.compose(new THREE.Vector3(x, MERE.level + 0.02, z), q.setFromEuler(new THREE.Euler(this.r(-0.15, 0.15), this.r(0, 6), this.r(-0.15, 0.15))), new THREE.Vector3(s, s, s));
      floaters.setMatrixAt(i, m);
      floaters.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    }
    floaters.receiveShadow = true;
    this.group.add(floaters);
  }

  // ── 360° framing scenery ─────────────────────────────────────────────
  private buildSurroundings() {
    const M = this.mat;
    // dead trees ringing the table
    const variants = [0, 1, 2].map((v) => this.treeGeometry(v + 2));
    for (let v = 0; v < 3; v++) {
      const inst = new THREE.InstancedMesh(variants[v], M.bark, 9);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      for (let i = 0; i < 9; i++) {
        let deg = (i / 9) * 360 + v * 13 + this.r(-8, 8);
        if (Math.abs(((deg + 540) % 360) - 180) < 32) deg += 60;
        const [x, , z] = polar(this.r(18.4, 25), deg);
        const s = this.r(0.8, 1.55);
        m.compose(new THREE.Vector3(x, -1.25, z), q.setFromAxisAngle(UP, this.r(0, 6.3)), new THREE.Vector3(s, s * this.r(0.9, 1.25), s));
        inst.setMatrixAt(i, m);
      }
      inst.castShadow = true;
      this.group.add(inst);
    }
    // the rest of Thimble Row: matchbox cottages
    for (let i = 0; i < 17; i++) {
      const deg = 68 + (i / 17) * 232 + this.r(-4, 4);
      const rr = this.r(19.5, 25);
      const [x, , z] = polar(rr, deg);
      const w = this.r(1.6, 2.8);
      const h = this.r(1.4, 3.4);
      const d = this.r(1.4, 2.2);
      const yaw = deg * DEG + this.r(-0.3, 0.3);
      const lean = this.r(-0.07, 0.07);
      const col = [0x8a7a70, 0x6c6a80, 0x80665e, 0x5f7068, 0x8c8272][i % 5];
      this.add(M.wood, place(lumpyBox(w, h, d, 0.06, i, 0.07, 2), x, -1.2 + h / 2, z, yaw, 0, lean), col, { uv: 0.6, ao: 0.5, aoH: 1.2 });
      const rh = this.r(0.6, 1.3);
      const a = Math.atan2(rh, d / 2);
      for (const half of [1, -1]) {
        const L = d / 2 / Math.cos(a) + 0.2;
        const cz = (half * d) / 4;
        this.add(M.slate, place(lumpyBox(w + 0.3, 0.14, L, 0.04, i + half, 0.04, 2), x + cz * Math.sin(yaw), -1.2 + h + rh / 2, z + cz * Math.cos(yaw), yaw, half * a, lean), 0x8a86a2, { uv: 0.8 });
      }
      const lit = this.rnd() < 0.45;
      for (const lx of [-w / 4, w / 4]) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.4), lit && lx < 0 ? glowMaterial(kelvinColor(2000), 1.4) : new THREE.MeshBasicMaterial({ color: 0x05060c }));
        // windows face the tower
        const fz = -d / 2 - 0.045;
        win.position.set(x + lx * Math.cos(yaw) + fz * Math.sin(yaw), -1.2 + h * 0.55, z - lx * Math.sin(yaw) + fz * Math.cos(yaw));
        win.rotation.y = yaw + Math.PI;
        this.group.add(win);
      }
    }
    // threads hanging from the dark above, each carrying some small lost thing
    for (let i = 0; i < 30; i++) {
      let deg = (i / 30) * 360 + this.r(-5, 5);
      if (Math.abs(((deg + 540) % 360) - 180) < 16) deg += 30;
      const [x, , z] = polar(this.r(10.6, 14.5), deg);
      const bottom = this.r(3.5, 27);
      const top = 46;
      this.add(M.thread, place(new THREE.CylinderGeometry(0.009, 0.009, top - bottom, 3), x, (top + bottom) / 2, z), i % 4 === 0 ? 0x9a1c28 : 0x8d8898, { ao: 0, cast: false });
      const kind = i % 4;
      if (kind === 0) {
        this.add(M.porcelain, place(new THREE.TorusGeometry(0.17, 0.07, 8, 20), x, bottom - 0.2, z, deg * DEG), 0x9a6a70);
      } else if (kind === 1) {
        this.add(M.brass, place(new THREE.TorusGeometry(0.11, 0.028, 6, 16), x, bottom - 0.1, z, deg * DEG), 0xc9a05a);
        this.add(M.brass, place(new THREE.BoxGeometry(0.045, 0.45, 0.045), x, bottom - 0.42, z, deg * DEG), 0xc9a05a);
        this.add(M.brass, place(new THREE.BoxGeometry(0.14, 0.05, 0.04), x, bottom - 0.6, z, deg * DEG), 0xc9a05a);
      } else if (kind === 2) {
        this.add(M.thimble, place(new THREE.CylinderGeometry(0.12, 0.16, 0.26, 16, 1, false), x, bottom - 0.13, z, 0, 0.2), 0xffffff, { uv: 1.5 });
      } else {
        this.add(M.felt, place(new THREE.OctahedronGeometry(0.19, 0), x, bottom - 0.2, z, deg, 0.4, 0.2, 1, 1.3, 0.5), 0x3b5a6a);
      }
    }
    // cobwebs
    const web = webTexture();
    const webMat = new THREE.MeshBasicMaterial({ map: web, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, color: 0x9fb0d8 });
    const webs: [number, number, number, number][] = [
      [11.5, 55, 6.5, 2.6],
      [10.8, 125, 9.4, 3.0],
      [10.2, 205, 10.5, 2.4],
      [9.8, 290, 13.2, 2.8],
      [10.4, 340, 7.6, 2.2],
      [9.2, 80, 18.6, 3.2],
      [9.6, 250, 22.8, 2.6],
      [8.4, 160, 26.0, 2.2],
      [17, 165, 2.6, 4.5],
      [18, -118, 3.0, 5],
    ];
    for (const [rr, deg, y, s] of webs) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), webMat);
      const [x, , z] = polar(rr, deg);
      m.position.set(x, y, z);
      m.rotation.set(this.r(-0.2, 0.2), deg * DEG + Math.PI / 2 + this.r(-0.4, 0.4), this.r(-0.6, 0.6));
      this.group.add(m);
    }
    // fence posts around the mere
    for (let i = 0; i < 90; i++) {
      const deg = (i / 90) * 360;
      if (Math.abs(((deg + 540) % 360) - 180) < 24) continue;
      if (this.rnd() < 0.25) continue;
      const [x, , z] = polar(17.6 + this.r(-0.1, 0.1), deg);
      const h = this.r(0.5, 1.0);
      this.add(M.bark, place(lumpyBox(0.12, h, 0.12, 0.02, i, 0.02, 2), x, -1.2 + h / 2, z, deg * DEG, this.r(-0.15, 0.15), this.r(-0.15, 0.15)), 0x7a6a62, { uv: 1.2 });
    }
  }

  private treeGeometry(seed: number) {
    const rnd = mulberry32(seed * 977);
    const parts: THREE.BufferGeometry[] = [];
    const branch = (start: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
      const end = start.clone().addScaledVector(dir, len);
      const mid = start
        .clone()
        .lerp(end, 0.5)
        .add(new THREE.Vector3((rnd() - 0.5) * len * 0.45, (rnd() - 0.5) * len * 0.2, (rnd() - 0.5) * len * 0.45));
      parts.push(taperTube([start, mid, end], rad, rad * 0.4, depth > 1 ? 7 : 4, depth > 1 ? 9 : 5, 0.5, rnd() * 30).toNonIndexed());
      if (depth <= 0) return;
      for (let i = 0; i < 3; i++) {
        const d2 = dir
          .clone()
          .add(new THREE.Vector3((rnd() - 0.5) * 2.4, rnd() * 0.4 - 0.1, (rnd() - 0.5) * 2.4))
          .normalize();
        branch(i === 0 ? end : mid.clone().lerp(end, rnd()), d2, len * (0.5 + rnd() * 0.25), rad * 0.42, depth - 1);
      }
    };
    branch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.1, 1, 0).normalize(), 3, 0.3, 3);
    const pos: number[] = [];
    const nor: number[] = [];
    for (const p of parts) {
      pos.push(...(p.attributes.position.array as Float32Array));
      nor.push(...(p.attributes.normal.array as Float32Array));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    const b = boxed(g, 0.8);
    return tint(b, 0x574a48, 0.2, 0.4, 1.5);
  }

  // ── candles ──────────────────────────────────────────────────────────
  private buildCandles() {
    const M = this.mat;
    const flames = new THREE.InstancedMesh(flameGeometry(), flameMaterial(), CANDLES.length);
    const phase = new Float32Array(CANDLES.length);
    const m = new THREE.Matrix4();
    CANDLES.forEach(([x, y, z, h], i) => {
      const r = 0.05 + h * 0.07;
      this.add(M.wax, place(lumpyCylinder(r, r * 1.15, h, 12, 0.008, i, 3), x, y + h / 2, z), 0xe8d8b4, { uv: 2, ao: 0.25, aoH: 0.15 });
      for (let k = 0; k < 4; k++) {
        const a = this.r(0, 6.3);
        const dh = this.r(0.05, h * 0.6);
        this.add(M.wax, place(new THREE.CapsuleGeometry(0.014, dh, 3, 6), x + Math.cos(a) * r, y + h - dh / 2 - 0.01, z + Math.sin(a) * r), 0xf0e2c0, { uv: 3, ao: 0 });
      }
      this.add(M.wax, place(new THREE.CylinderGeometry(r * 1.9, r * 2.1, 0.02, 14), x, y + 0.01, z), 0xd8c49c, { uv: 2, ao: 0 });
      this.add(M.dark, place(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 4), x, y + h + 0.02, z), 0x111111, { ao: 0, cast: false });
      m.compose(new THREE.Vector3(x, y + h + 0.03, z), new THREE.Quaternion(), new THREE.Vector3(0.1, 0.1, 0.1));
      flames.setMatrixAt(i, m);
      phase[i] = this.r(0, 20);
      this.lights.push({ pos: new THREE.Vector3(x, y + h + 0.2, z), color: kelvinColor(1850), intensity: 1.5 + h * 1.8, range: 7, seed: phase[i], active: true, priority: 1 });
    });
    flames.geometry.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
    flames.frustumCulled = false;
    this.group.add(flames);
  }

  private buildLamps() {
    const M = this.mat;
    for (const def of LAMPS) {
      const g = new THREE.Group();
      g.position.set(def.x, def.y, def.z);
      const post = this.mesh(taperTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, 0.7, 0), new THREE.Vector3(0, 1.25, 0)], 0.075, 0.045, 8, 10, 0.3, def.stage), M.iron, 0xffffff, 1);
      g.add(post);
      const foot = this.mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.14, 8), M.iron, 0xffffff, 1);
      foot.position.y = 0.07;
      g.add(foot);
      const base = this.mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.08, 6), M.brass, 0xc7a063, 1);
      base.position.y = 1.28;
      g.add(base);
      const cap = this.mesh(new THREE.ConeGeometry(0.34, 0.26, 6), M.brass, 0xc7a063, 1);
      cap.position.y = 1.9;
      g.add(cap);
      const knob = this.mesh(new THREE.SphereGeometry(0.06, 10, 8), M.brass, 0xe0ba78, 1);
      knob.position.y = 2.06;
      g.add(knob);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const bar = this.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 5), M.brass, 0xb08a50, 1);
        bar.position.set(Math.cos(a) * 0.22, 1.54, Math.sin(a) * 0.22);
        g.add(bar);
      }
      const glass = new THREE.MeshStandardMaterial({ color: 0x9fb4c8, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.18, depthWrite: false, emissive: kelvinColor(2200), emissiveIntensity: 0 });
      const pane = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.46, 6, 1, true), glass);
      pane.position.y = 1.54;
      g.add(pane);
      const candle = this.mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.18, 10), M.wax, 0xf0dfba, 1);
      candle.position.y = 1.42;
      g.add(candle);
      const flame = new THREE.Mesh(flameGeometry(), flameMaterial());
      flame.position.y = 1.53;
      flame.scale.setScalar(0.22);
      flame.visible = false;
      g.add(flame);
      this.group.add(g);
      const light: LightSource = { pos: new THREE.Vector3(def.x, def.y + 1.65, def.z), color: kelvinColor(2250), intensity: 9, range: 12, seed: def.stage * 3, active: false, priority: 5 };
      this.lights.push(light);
      this.lamps.push({ def, light, flame, glass, lit: false, ignite: 0 });
    }
  }

  private buildPickups() {
    const gold = glowMaterial(0xffc766, 2.4);
    const rim = glowMaterial(0xff9a3c, 1.4);
    BUTTONS.forEach((b, i) => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 10, 28), gold);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.035, 24), this.mat.brass);
      tint(disc.geometry, 0xe8c070, 0, 0);
      disc.rotation.x = Math.PI / 2;
      g.add(ring, disc);
      for (const [hx, hy] of [
        [-0.04, 0.04],
        [0.04, -0.04],
        [0.04, 0.04],
        [-0.04, -0.04],
      ]) {
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8), rim);
        h.position.set(hx, hy, 0);
        h.rotation.x = Math.PI / 2;
        g.add(h);
      }
      g.position.set(b.x, b.y, b.z);
      this.group.add(g);
      this.buttons.push({ pos: new THREE.Vector3(b.x, b.y, b.z), mesh: g, taken: false, index: i });
    });
    const waxGlow = glowMaterial(0xffe2b0, 1.5);
    TEARS.forEach((t, i) => {
      const g = new THREE.Group();
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), waxGlow);
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.098, 0.18, 16), waxGlow);
      c.position.y = 0.13;
      g.add(s, c);
      g.position.set(t.x, t.y, t.z);
      this.group.add(g);
      this.tears.push({ pos: new THREE.Vector3(t.x, t.y, t.z), mesh: g, taken: false, index: i });
    });
    const prof = [
      [0.001, 0],
      [0.14, 0.0],
      [0.22, 0.1],
      [0.25, 0.26],
      [0.18, 0.42],
      [0.09, 0.5],
      [0.13, 0.6],
      [0.11, 0.62],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    URNS.forEach((u, i) => {
      const g = new THREE.LatheGeometry(prof, 24);
      scaleUV(g, 2, 1);
      tint(g, i % 2 ? 0xd8c8d0 : 0xc4d0dc, 0.1, 0.3, 0.3);
      const mesh = new THREE.Mesh(g, this.mat.porcelain);
      mesh.position.set(u.x, u.y, u.z);
      mesh.castShadow = mesh.receiveShadow = true;
      const band = new THREE.Mesh(tint(new THREE.TorusGeometry(0.245, 0.018, 6, 30), 0x8a1c2c, 0, 0), this.mat.thread);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.27;
      mesh.add(band);
      this.group.add(mesh);
      this.urns.push({ pos: new THREE.Vector3(u.x, u.y + 0.3, u.z), mesh, broken: false });
    });
  }

  // ── animation ────────────────────────────────────────────────────────
  update(dt: number, t: number, stepped: number) {
    for (const { mover, mesh } of this.movers) {
      mesh.position.copy(mover.pos);
      mesh.quaternion.copy(mover.quat);
    }
    this.updateChains();
    this.waterNormal.offset.set((t * 0.006) % 1, (t * 0.004) % 1);
    for (const b of this.buttons) {
      if (b.taken) continue;
      b.mesh.rotation.y = stepped * 1.6 + b.index;
      b.mesh.position.y = b.pos.y + Math.sin(stepped * 2 + b.index) * 0.08;
    }
    for (const b of this.tears) {
      if (b.taken) continue;
      b.mesh.position.y = b.pos.y + Math.sin(stepped * 2.4 + b.index * 2) * 0.07;
      b.mesh.rotation.y = stepped;
    }
    for (const l of this.lamps) {
      if (!l.lit) continue;
      l.ignite = Math.min(1, l.ignite + dt * 1.4);
      l.flame.visible = true;
      l.flame.scale.setScalar(0.22 * (0.3 + 0.7 * l.ignite));
      l.glass.emissiveIntensity = 0.9 * l.ignite;
    }
    for (const p of this.planks) {
      p.mesh.visible = !p.state.broken;
      if (p.state.broken) p.appear = 0;
      else if (p.appear < 1) {
        p.appear = Math.min(1, p.appear + dt * 2.5);
        p.mesh.scale.setScalar(0.2 + 0.8 * p.appear);
      } else p.mesh.scale.setScalar(1);
      if (!p.state.broken && p.state.stand > 0) p.mesh.position.y = p.state.def.y - p.state.def.h / 2 - p.state.stand * 0.08 + Math.sin(t * 60) * 0.008;
      else p.mesh.position.y = p.state.def.y - p.state.def.h / 2;
    }
    // bell pendulum
    this.bellVel += (-this.bellAngle * 9 - this.bellVel * 0.35) * dt;
    this.bellAngle += this.bellVel * dt;
    this.bell.rotation.z = this.bellAngle;
  }

  reset() {
    for (const u of this.urns) {
      u.broken = false;
      u.mesh.visible = true;
    }
  }
}

function scaleUV(g: THREE.BufferGeometry, su: number, sv: number) {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

/** Box-project UVs for a standalone (non-batched) geometry. */
function boxed(g: THREE.BufferGeometry, scale: number) {
  const n = g.index ? g.toNonIndexed() : g;
  const p = n.attributes.position as THREE.BufferAttribute;
  const nor = n.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u = p.getX(i);
    let v = p.getY(i);
    if (ax >= ay && ax >= az) u = p.getZ(i);
    else if (ay >= az) v = p.getZ(i);
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  n.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return n;
}

export type { Vec3Tuple };
