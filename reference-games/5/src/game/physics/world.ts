import { Matrix4, Quaternion, Vector3 } from 'three';
import { BVH, CP, segTri } from './bvh';
import type { Body } from './xpbd';

const HITS = new Int32Array(4096);
const S3 = new Vector3(1, 1, 1);

export class Contact {
  nx = 0; ny = 1; nz = 0; depth = 0;
  px = 0; py = 0; pz = 0;
  col: DynCollider | null = null;
  mat = 0;
}

export interface RayHit {
  t: number;
  point: Vector3;
  normal: Vector3;
  mat: number;
  col: DynCollider | null;
}

/** A rigid piece of set that moves. The BVH lives in local space; queries are carried into it. */
export class DynCollider {
  readonly bvh: BVH;
  readonly m = new Matrix4();
  readonly prev = new Matrix4();
  readonly inv = new Matrix4();
  readonly prevInv = new Matrix4();
  readonly center = new Vector3();
  readonly local = new Vector3();
  radius = 0;
  on = true;
  mat: number;
  body: Body | null = null;
  tag = '';
  /** set for the step in which the player stood here */
  stood = false;
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly p2 = new Vector3();
  private readonly q2 = new Quaternion();

  constructor(pos: ArrayLike<number>, idx: ArrayLike<number>, mat: number) {
    this.bvh = new BVH(pos, idx);
    this.mat = mat;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]);
      y0 = Math.min(y0, pos[i + 1]); y1 = Math.max(y1, pos[i + 1]);
      z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]);
    }
    this.local.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
  }
  place(p: Vector3, q: Quaternion, teleport = false) {
    if (teleport) this.m.compose(p, q, S3);
    this.prev.copy(this.m);
    this.prevInv.copy(this.inv);
    this.m.compose(p, q, S3);
    this.inv.copy(this.m).invert();
    if (teleport) { this.prev.copy(this.m); this.prevInv.copy(this.inv); }
    this.center.copy(this.local).applyMatrix4(this.m);
  }
  /** Interpolated transform for drawing between fixed steps. */
  sample(alpha: number, outP: Vector3, outQ: Quaternion) {
    this.prev.decompose(this.p, this.q, this.p2);
    this.m.decompose(outP, outQ, this.p2);
    this.q2.copy(outQ);
    outP.lerpVectors(this.p, outP, alpha);
    outQ.slerpQuaternions(this.q, this.q2, alpha);
  }
}

export interface Updraft { x: number; z: number; r: number; y0: number; y1: number; v: number; on: boolean }

const V = new Vector3(), W = new Vector3(), N = new Vector3();

export class PhysWorld {
  bvh: BVH;
  /** scan layer per source triangle, doubles as surface type */
  triMat: Uint8Array;
  /** triangles rays pass through for light (stage walls that hide the lamp) */
  triSkip: Uint8Array;
  dyn: DynCollider[] = [];
  updrafts: Updraft[] = [];
  private readonly rh: RayHit = { t: 0, point: new Vector3(), normal: new Vector3(), mat: 0, col: null };

  constructor(pos: Float32Array, idx: Uint32Array, triMat: Uint8Array, triSkip: Uint8Array) {
    this.bvh = new BVH(pos, idx);
    this.triMat = triMat;
    this.triSkip = triSkip;
  }

  private query(b: BVH, col: DynCollider | null, px: number, py: number, pz: number, qx: number, qy: number, qz: number, r: number, out: Contact): boolean {
    const n = b.overlap(Math.min(px, qx) - r, Math.min(py, qy) - r, Math.min(pz, qz) - r, Math.max(px, qx) + r, Math.max(py, qy) + r, Math.max(pz, qz) + r, HITS);
    let found = false;
    for (let k = 0; k < n; k++) {
      const i = HITS[k];
      segTri(px, py, pz, qx, qy, qz, b.tris, b.nrm, i);
      if (CP.d2 >= r * r) continue;
      let nx: number, ny: number, nz: number, depth: number;
      if (CP.cross || CP.d2 < 1e-10) {
        const m = i * 3, o = i * 9;
        nx = b.nrm[m]; ny = b.nrm[m + 1]; nz = b.nrm[m + 2];
        const mx = (px + qx) / 2 - b.tris[o], my = (py + qy) / 2 - b.tris[o + 1], mz = (pz + qz) / 2 - b.tris[o + 2];
        if (mx * nx + my * ny + mz * nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const h0 = (px - b.tris[o]) * nx + (py - b.tris[o + 1]) * ny + (pz - b.tris[o + 2]) * nz;
        const h1 = (qx - b.tris[o]) * nx + (qy - b.tris[o + 1]) * ny + (qz - b.tris[o + 2]) * nz;
        depth = r - Math.min(h0, h1);
      } else {
        const d = Math.sqrt(CP.d2);
        nx = (CP.sx - CP.tx) / d; ny = (CP.sy - CP.ty) / d; nz = (CP.sz - CP.tz) / d;
        depth = r - d;
      }
      if (depth > out.depth) {
        out.depth = depth; out.nx = nx; out.ny = ny; out.nz = nz;
        out.px = CP.tx; out.py = CP.ty; out.pz = CP.tz;
        out.col = col; out.mat = col ? col.mat : this.triMat[b.id[i]];
        found = true;
      }
    }
    return found;
  }

  /** Deepest contact for an upright capsule with its feet at x,y,z. */
  deepest(x: number, y: number, z: number, h: number, r: number, out: Contact): boolean {
    out.depth = 0;
    let found = this.query(this.bvh, null, x, y + r, z, x, y + h - r, z, r, out);
    for (const c of this.dyn) {
      if (!c.on) continue;
      const R = c.radius + h;
      if ((c.center.x - x) ** 2 + (c.center.y - y - h / 2) ** 2 + (c.center.z - z) ** 2 > R * R) continue;
      V.set(x, y + r, z).applyMatrix4(c.inv);
      W.set(x, y + h - r, z).applyMatrix4(c.inv);
      if (this.query(c.bvh, c, V.x, V.y, V.z, W.x, W.y, W.z, r, out)) {
        N.set(out.nx, out.ny, out.nz).transformDirection(c.m);
        out.nx = N.x; out.ny = N.y; out.nz = N.z;
        N.set(out.px, out.py, out.pz).applyMatrix4(c.m);
        out.px = N.x; out.py = N.y; out.pz = N.z;
        found = true;
      }
    }
    return found;
  }

  /** Nearest hit against static + moving set. The returned object is reused. */
  ray(o: Vector3, d: Vector3, max: number, dyn = true): RayHit | null {
    const h = this.rh;
    let best = max, ok = false;
    const t = this.bvh.raycast(o.x, o.y, o.z, d.x, d.y, d.z, max);
    if (t >= 0) {
      best = t; ok = true;
      const i = this.bvh.hit;
      h.normal.fromArray(this.bvh.nrm, i * 3);
      h.mat = this.triMat[this.bvh.id[i]];
      h.col = null;
    }
    if (dyn) {
      for (const c of this.dyn) {
        if (!c.on) continue;
        V.subVectors(c.center, o);
        const b = V.dot(d);
        if (b < -c.radius || b > best + c.radius || V.lengthSq() - b * b > c.radius * c.radius) continue;
        V.copy(o).applyMatrix4(c.inv);
        W.copy(d).transformDirection(c.inv);
        const s = c.bvh.raycast(V.x, V.y, V.z, W.x, W.y, W.z, best);
        if (s >= 0) {
          best = s; ok = true;
          h.normal.fromArray(c.bvh.nrm, c.bvh.hit * 3).transformDirection(c.m);
          h.mat = c.mat; h.col = c;
        }
      }
    }
    if (!ok) return null;
    h.t = best;
    h.point.copy(d).multiplyScalar(best).add(o);
    if (h.normal.dot(d) > 0) h.normal.negate();
    return h;
  }

  /** Clear distance from a to b, 1 = unobstructed. */
  clear(a: Vector3, b: Vector3, dyn = true): boolean {
    W.subVectors(b, a);
    const l = W.length();
    if (l < 1e-4) return true;
    const d = N.copy(W).multiplyScalar(1 / l).clone();
    return this.ray(a, d, l - 0.02, dyn) === null;
  }
}
