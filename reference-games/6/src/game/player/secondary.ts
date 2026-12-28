// Secondary motion: Verlet cloth, Verlet chain, and spring-bone strands.
import * as THREE from "three";

export interface Sphere {
  c: THREE.Vector3;
  r: number;
}

const _d = new THREE.Vector3();
const _v = new THREE.Vector3();

function pushOut(p: THREE.Vector3, spheres: Sphere[]) {
  for (const s of spheres) {
    _d.subVectors(p, s.c);
    const d = _d.length();
    if (d < s.r && d > 1e-6) p.addScaledVector(_d, (s.r - d) / d);
  }
}

export class Cloth {
  readonly points: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];
  private links: [number, number, number, number][] = [];
  readonly geometry: THREE.BufferGeometry;
  private snapshot = new THREE.Vector3();

  constructor(
    readonly cols: number,
    readonly rows: number,
    rest: (u: number, v: number) => THREE.Vector3,
    uvScale = 3,
  ) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p = rest(i / (cols - 1), j / (rows - 1));
        this.points.push(p.clone());
        this.prev.push(p.clone());
      }
    }
    const at = (i: number, j: number) => j * cols + i;
    const link = (a: number, b: number, k: number) => this.links.push([a, b, this.points[a].distanceTo(this.points[b]), k]);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (i + 1 < cols) link(at(i, j), at(i + 1, j), 1);
        if (j + 1 < rows) link(at(i, j), at(i, j + 1), 1);
        if (i + 1 < cols && j + 1 < rows) {
          link(at(i, j), at(i + 1, j + 1), 0.6);
          link(at(i + 1, j), at(i, j + 1), 0.6);
        }
        if (i + 2 < cols) link(at(i, j), at(i + 2, j), 0.25);
        if (j + 2 < rows) link(at(i, j), at(i, j + 2), 0.25);
      }
    }
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const col = new Float32Array(cols * rows * 3);
    const idx: number[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        uv[at(i, j) * 2] = (i / cols) * uvScale;
        uv[at(i, j) * 2 + 1] = (j / rows) * uvScale;
        const hem = j === rows - 1 || (j === rows - 2 && i % 2 === 0);
        col.set(hem ? [0.55, 0.55, 0.6] : [1, 1, 1], at(i, j) * 3);
        if (i + 1 < cols && j + 1 < rows) {
          // tattered hem: drop a few cells at the bottom
          if (j === rows - 2 && (i === 2 || i === cols - 3)) continue;
          idx.push(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
        }
      }
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.geometry = g;
  }

  reset(offset: THREE.Vector3) {
    for (let i = 0; i < this.points.length; i++) {
      this.points[i].add(offset);
      this.prev[i].copy(this.points[i]);
    }
  }

  step(dt: number, pins: THREE.Vector3[], spheres: Sphere[], floor: number, wind: THREE.Vector3) {
    const h2 = dt * dt;
    for (let i = this.cols; i < this.points.length; i++) {
      const p = this.points[i];
      const q = this.prev[i];
      _v.subVectors(p, q).multiplyScalar(0.965);
      const maxV = 0.12;
      if (_v.lengthSq() > maxV * maxV) _v.setLength(maxV);
      q.copy(p);
      p.add(_v);
      const flutter = Math.sin(i * 1.7 + performance.now() * 0.006) * 0.6 + 0.4;
      p.x += wind.x * h2 * flutter;
      p.y += (-7 + wind.y * flutter) * h2;
      p.z += wind.z * h2 * flutter;
    }
    for (let i = 0; i < this.cols; i++) {
      this.prev[i].copy(this.points[i]);
      this.points[i].copy(pins[i]);
    }
    for (let it = 0; it < 6; it++) {
      for (const [a, b, len, k] of this.links) {
        const pa = this.points[a];
        const pb = this.points[b];
        _d.subVectors(pb, pa);
        const d = _d.length() || 1e-6;
        const diff = ((d - len) / d) * k;
        const fa = a < this.cols ? 0 : b < this.cols ? 1 : 0.5;
        const fb = b < this.cols ? 0 : a < this.cols ? 1 : 0.5;
        pa.addScaledVector(_d, diff * fa);
        pb.addScaledVector(_d, -diff * fb);
      }
    }
    for (let i = this.cols; i < this.points.length; i++) {
      const p = this.points[i];
      pushOut(p, spheres);
      if (p.y < floor) p.y = floor;
    }
  }

  /** Write positions relative to origin (call on stop-motion ticks). */
  writeGeometry(origin: THREE.Vector3) {
    this.snapshot.copy(origin);
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      pos.setXYZ(i, p.x - origin.x, p.y - origin.y, p.z - origin.z);
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

export class Chain {
  readonly points: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];

  constructor(
    count: number,
    readonly segment: number,
    private heavyEnd = true,
  ) {
    for (let i = 0; i < count; i++) {
      this.points.push(new THREE.Vector3(0, -i * segment, 0));
      this.prev.push(new THREE.Vector3(0, -i * segment, 0));
    }
  }

  reset(anchor: THREE.Vector3) {
    this.points.forEach((p, i) => {
      p.copy(anchor);
      p.y -= i * this.segment;
      this.prev[i].copy(p);
    });
  }

  step(dt: number, anchor: THREE.Vector3, spheres: Sphere[] = []) {
    const n = this.points.length;
    if (this.points[0].distanceToSquared(anchor) > 4) this.reset(anchor);
    for (let i = 1; i < n; i++) {
      const p = this.points[i];
      _v.subVectors(p, this.prev[i]).multiplyScalar(0.96);
      this.prev[i].copy(p);
      p.add(_v);
      p.y -= 14 * dt * dt;
    }
    this.points[0].copy(anchor);
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < n - 1; i++) {
        const a = this.points[i];
        const b = this.points[i + 1];
        _d.subVectors(b, a);
        const d = _d.length() || 1e-6;
        const diff = (d - this.segment) / d;
        const wa = i === 0 ? 0 : this.heavyEnd && i + 1 === n - 1 ? 0.8 : 0.5;
        const wb = i === 0 ? 1 : 1 - wa;
        a.addScaledVector(_d, diff * wa);
        b.addScaledVector(_d, -diff * wb);
      }
    }
    for (let i = 1; i < n; i++) pushOut(this.points[i], spheres);
  }
}

/** VRM-style spring bone strand rooted on a parent transform. */
export class SpringStrand {
  readonly joints: THREE.Vector3[] = [];
  private prev: THREE.Vector3[] = [];
  private restDirs: THREE.Vector3[] = [];

  constructor(
    readonly root: THREE.Vector3,
    dirs: THREE.Vector3[],
    readonly segment: number,
  ) {
    this.restDirs = dirs.map((d) => d.clone().normalize());
    for (let i = 0; i <= dirs.length; i++) {
      this.joints.push(new THREE.Vector3());
      this.prev.push(new THREE.Vector3());
    }
  }

  reset(parent: THREE.Matrix4) {
    const q = new THREE.Quaternion().setFromRotationMatrix(parent);
    this.joints[0].copy(this.root).applyMatrix4(parent);
    for (let i = 1; i < this.joints.length; i++) {
      this.joints[i].copy(this.joints[i - 1]).addScaledVector(_d.copy(this.restDirs[i - 1]).applyQuaternion(q), this.segment);
    }
    this.joints.forEach((j, i) => this.prev[i].copy(j));
  }

  step(dt: number, parent: THREE.Matrix4, parentQ: THREE.Quaternion, spheres: Sphere[]) {
    this.joints[0].copy(this.root).applyMatrix4(parent);
    if (this.joints[0].distanceToSquared(this.prev[0]) > 2) this.reset(parent);
    this.prev[0].copy(this.joints[0]);
    for (let i = 1; i < this.joints.length; i++) {
      const p = this.joints[i];
      _v.subVectors(p, this.prev[i]).multiplyScalar(0.86);
      this.prev[i].copy(p);
      p.add(_v);
      p.addScaledVector(_d.copy(this.restDirs[i - 1]).applyQuaternion(parentQ), 1.6 * dt);
      p.y -= 2.4 * dt * dt * 4;
      pushOut(p, spheres);
      _d.subVectors(p, this.joints[i - 1]);
      _d.setLength(this.segment);
      p.copy(this.joints[i - 1]).add(_d);
    }
  }
}
