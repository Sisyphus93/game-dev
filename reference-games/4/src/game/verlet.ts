import * as THREE from "three";
import { noise3 } from "./math";

export interface Sphere {
  c: THREE.Vector3;
  r: number;
}

const _a = new THREE.Vector3();

/** Position-based Verlet cloth with structural, shear and bend constraints. */
export class Cloth {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private prev: Float32Array;
  private links: [number, number, number][] = [];
  private cols: number;
  private rows: number;
  private length: number;
  private anchor: (col: number, out: THREE.Vector3) => void;
  private needsReset = true;
  gravity = -9;

  constructor(
    cols: number,
    rows: number,
    width: number,
    length: number,
    material: THREE.Material,
    anchor: (col: number, out: THREE.Vector3) => void,
    taper = 0,
    tatter = 0,
  ) {
    this.cols = cols;
    this.rows = rows;
    this.length = length;
    this.anchor = anchor;
    this.pos = new Float32Array(cols * rows * 3);
    this.prev = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx: number[] = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        uv[(y * cols + x) * 2] = x / (cols - 1);
        uv[(y * cols + x) * 2 + 1] = 1 - y / (rows - 1);
        if (x < cols - 1 && y < rows - 1) {
          const a = y * cols + x;
          // ragged hem: drop a few quads near the bottom
          if (tatter > 0 && y > rows * 0.65 && Math.abs(noise3(x * 1.9, y * 2.3, 4.2)) > 1 - tatter) continue;
          idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;

    const sx = width / (cols - 1);
    const sy = length / (rows - 1);
    const add = (x: number, y: number, dx: number, dy: number) => {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) return;
      const narrow = 1 - taper * ((y + ny) / 2 / (rows - 1));
      this.links.push([y * cols + x, ny * cols + nx, Math.hypot(dx * sx * narrow, dy * sy)]);
    };
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        add(x, y, 1, 0);
        add(x, y, 0, 1);
        add(x, y, 1, 1);
        add(x, y, -1, 1);
        add(x, y, 0, 2);
      }
    }
  }

  reset() {
    this.needsReset = true;
  }

  private doReset() {
    const sy = this.length / (this.rows - 1);
    for (let x = 0; x < this.cols; x++) {
      this.anchor(x, _a);
      for (let y = 0; y < this.rows; y++) {
        const i = (y * this.cols + x) * 3;
        this.pos[i] = this.prev[i] = _a.x;
        this.pos[i + 1] = this.prev[i + 1] = _a.y - y * sy;
        this.pos[i + 2] = this.prev[i + 2] = _a.z + y * 0.002;
      }
    }
    this.needsReset = false;
  }

  update(dt: number, wind: THREE.Vector3, time: number, spheres: Sphere[] = [], floorY = -1e9) {
    if (this.needsReset) this.doReset();
    const { pos, prev, cols, rows } = this;
    // detect teleport of anchors
    this.anchor(0, _a);
    if (Math.abs(_a.x - pos[0]) + Math.abs(_a.y - pos[1]) + Math.abs(_a.z - pos[2]) > 2.5) this.doReset();
    const h = Math.min(dt, 1 / 40);
    const h2 = h * h;
    for (let i = cols; i < cols * rows; i++) {
      const j = i * 3;
      const x = pos[j];
      const y = pos[j + 1];
      const z = pos[j + 2];
      const gust = noise3(x * 1.3 + time * 1.7, y * 1.3, z * 1.3 - time);
      const vx = (x - prev[j]) * 0.975;
      const vy = (y - prev[j + 1]) * 0.975;
      const vz = (z - prev[j + 2]) * 0.975;
      prev[j] = x;
      prev[j + 1] = y;
      prev[j + 2] = z;
      pos[j] = x + vx + (wind.x * (1 + gust * 2)) * h2;
      pos[j + 1] = y + vy + (this.gravity + wind.y + gust * 1.5) * h2;
      pos[j + 2] = z + vz + (wind.z * (1 + gust * 2) + gust * 1.2) * h2;
    }
    for (let x = 0; x < cols; x++) {
      this.anchor(x, _a);
      const j = x * 3;
      pos[j] = prev[j] = _a.x;
      pos[j + 1] = prev[j + 1] = _a.y;
      pos[j + 2] = prev[j + 2] = _a.z;
    }
    for (let it = 0; it < 4; it++) {
      for (const [a, b, rest] of this.links) {
        const ia = a * 3;
        const ib = b * 3;
        const dx = pos[ib] - pos[ia];
        const dy = pos[ib + 1] - pos[ia + 1];
        const dz = pos[ib + 2] - pos[ia + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const pa = a < cols ? 0 : 1;
        const pb = b < cols ? 0 : 1;
        if (pa + pb === 0) continue;
        const k = (d - rest) / d / (pa + pb);
        pos[ia] += dx * k * pa;
        pos[ia + 1] += dy * k * pa;
        pos[ia + 2] += dz * k * pa;
        pos[ib] -= dx * k * pb;
        pos[ib + 1] -= dy * k * pb;
        pos[ib + 2] -= dz * k * pb;
      }
      for (const s of spheres) {
        const r2 = s.r * s.r;
        for (let i = cols; i < cols * rows; i++) {
          const j = i * 3;
          const dx = pos[j] - s.c.x;
          const dy = pos[j + 1] - s.c.y;
          const dz = pos[j + 2] - s.c.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < r2 && d2 > 1e-8) {
            const k = s.r / Math.sqrt(d2);
            pos[j] = s.c.x + dx * k;
            pos[j + 1] = s.c.y + dy * k;
            pos[j + 2] = s.c.z + dz * k;
          }
        }
      }
    }
    if (floorY > -1e8) {
      for (let i = cols; i < cols * rows; i++) if (pos[i * 3 + 1] < floorY + 0.01) pos[i * 3 + 1] = floorY + 0.01;
    }
    const g = this.mesh.geometry;
    g.getAttribute("position").needsUpdate = true;
    g.computeVertexNormals();
  }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

/** Hanging iron chain: Verlet rope rendered as interlocking instanced links. */
export class Chain {
  readonly mesh: THREE.InstancedMesh;
  points: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];
  private seg: number;
  readonly anchor: THREE.Vector3;
  endAnchor: THREE.Vector3 | null = null;

  constructor(anchor: THREE.Vector3, segments: number, segLen: number, material: THREE.Material, linkGeo: THREE.BufferGeometry) {
    this.anchor = anchor.clone();
    this.seg = segLen;
    for (let i = 0; i <= segments; i++) {
      const p = anchor.clone().add(new THREE.Vector3(0, -i * segLen, 0));
      this.points.push(p);
      this.prev.push(p.clone());
    }
    this.mesh = new THREE.InstancedMesh(linkGeo, material, segments);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.update(0, new THREE.Vector3(), []);
  }

  update(dt: number, wind: THREE.Vector3, pushers: Sphere[]) {
    const h2 = Math.min(dt, 1 / 40) ** 2;
    const pts = this.points;
    if (dt > 0) {
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i];
        _d.copy(p).sub(this.prev[i]).multiplyScalar(0.985);
        this.prev[i].copy(p);
        p.add(_d);
        p.x += wind.x * h2 * 0.3;
        p.y -= 14 * h2;
        p.z += wind.z * h2 * 0.3;
      }
      for (let it = 0; it < 8; it++) {
        pts[0].copy(this.anchor);
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          _d.copy(b).sub(a);
          const len = _d.length() || 1e-6;
          const k = (len - this.seg) / len;
          if (i === 0) b.addScaledVector(_d, -k);
          else {
            a.addScaledVector(_d, k * 0.5);
            b.addScaledVector(_d, -k * 0.5);
          }
        }
        if (this.endAnchor) pts[pts.length - 1].copy(this.endAnchor);
      }
      for (const s of pushers) {
        for (let i = 1; i < pts.length; i++) {
          _d.copy(pts[i]).sub(s.c);
          const l = _d.length();
          if (l < s.r && l > 1e-5) pts[i].copy(s.c).addScaledVector(_d, s.r / l);
        }
      }
    }
    for (let i = 0; i < pts.length - 1; i++) {
      _mid.copy(pts[i]).add(pts[i + 1]).multiplyScalar(0.5);
      _d.copy(pts[i + 1]).sub(pts[i]).normalize();
      _q.setFromUnitVectors(_up, _d);
      _q2.setFromAxisAngle(_up, i % 2 ? Math.PI / 2 : 0);
      _q.multiply(_q2);
      _m.compose(_mid, _q, _one);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function chainLinkGeometry(segLen: number) {
  const g = new THREE.TorusGeometry(segLen * 0.42, segLen * 0.12, 6, 12);
  g.scale(0.7, 1.2, 1);
  const n = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return g;
}
