/**
 * Position-based Verlet cloth. Solved at a fixed 60 Hz, but the mesh is only
 * re-photographed when the stop-motion clock ticks, so drapery holds like
 * wired fabric between exposures.
 */
import * as THREE from "three";
import { noise3 } from "../core/math";

export interface ClothSpec {
  cols: number;
  rows: number;
  /** wrap columns into a tube */
  closed?: boolean;
  /** rest position of a particle, world space */
  at: (c: number, r: number, out: THREE.Vector3) => void;
  pinned?: (c: number, r: number) => boolean;
  gravity?: number;
  damping?: number;
  stiffness?: number;
  wind?: number;
  iterations?: number;
  bend?: number;
  tint?: [number, number, number];
}

export class Cloth {
  readonly n: number;
  pos: Float32Array;
  private prev: Float32Array;
  private inv: Float32Array;
  private cons: Uint16Array;
  private rest: Float32Array;
  private stiff: Float32Array;
  geo = new THREE.BufferGeometry();
  mesh: THREE.Mesh;
  /** push a particle out of whatever it is touching */
  collide: ((p: THREE.Vector3, i: number) => void) | null = null;
  private g: number;
  private d: number;
  private wind: number;
  private it: number;
  private tmp = new THREE.Vector3();
  private out: Float32Array;
  t = 0;

  constructor(
    private s: ClothSpec,
    mat: THREE.Material,
  ) {
    const { cols: C, rows: R, closed = false } = s;
    this.n = C * R;
    this.g = s.gravity ?? 9;
    this.d = s.damping ?? 0.985;
    this.wind = s.wind ?? 0;
    this.it = s.iterations ?? 4;
    this.pos = new Float32Array(this.n * 3);
    this.prev = new Float32Array(this.n * 3);
    this.inv = new Float32Array(this.n);
    this.out = new Float32Array(this.n * 3);
    const con: number[] = [],
      rest: number[] = [],
      st: number[] = [];
    const id = (c: number, r: number) => (closed ? (c + C) % C : c) + r * C;
    this.reset();
    const k = s.stiffness ?? 1,
      b = s.bend ?? 0.25;
    const link = (a: number, q: number, w: number) => {
      con.push(a, q);
      rest.push(Math.hypot(this.pos[a * 3] - this.pos[q * 3], this.pos[a * 3 + 1] - this.pos[q * 3 + 1], this.pos[a * 3 + 2] - this.pos[q * 3 + 2]));
      st.push(w);
    };
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        this.inv[id(c, r)] = s.pinned?.(c, r) ? 0 : 1;
        const cr = closed || c < C - 1;
        if (cr) link(id(c, r), id(c + 1, r), k);
        if (r < R - 1) link(id(c, r), id(c, r + 1), k);
        if (cr && r < R - 1) {
          link(id(c, r), id(c + 1, r + 1), k * 0.6);
          link(id(c + 1, r), id(c, r + 1), k * 0.6);
        }
        if (closed || c < C - 2) link(id(c, r), id(c + 2, r), b);
        if (r < R - 2) link(id(c, r), id(c, r + 2), b);
      }
    this.cons = Uint16Array.from(con);
    this.rest = Float32Array.from(rest);
    this.stiff = Float32Array.from(st);

    const I: number[] = [],
      restP = new Float32Array(this.pos),
      col = new Float32Array(this.n * 4);
    const tint = s.tint ?? [1, 1, 1];
    for (let i = 0; i < this.n; i++) col.set([...tint, 0], i * 4);
    for (let r = 0; r < R - 1; r++)
      for (let c = 0; c < (closed ? C : C - 1); c++) I.push(id(c, r), id(c, r + 1), id(c + 1, r), id(c + 1, r), id(c, r + 1), id(c + 1, r + 1));
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.out, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aRest", new THREE.BufferAttribute(restP, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(col, 4));
    this.geo.setIndex(I);
    this.expose();
    this.geo.setAttribute("aRestN", new THREE.BufferAttribute(new Float32Array(this.geo.getAttribute("normal").array), 3));
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  reset() {
    const { cols: C, rows: R } = this.s;
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        this.s.at(c, r, this.tmp);
        this.tmp.toArray(this.pos, (c + r * C) * 3);
      }
    this.prev.set(this.pos);
  }

  /** carry the whole cloth with its wearer; keeps drag believable at running speed */
  shift(dx: number, dy: number, dz: number) {
    const p = this.pos,
      q = this.prev;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      p[k] += dx;
      p[k + 1] += dy;
      p[k + 2] += dz;
      q[k] += dx;
      q[k + 1] += dy;
      q[k + 2] += dz;
    }
  }

  step(dt: number) {
    this.t += dt;
    const p = this.pos,
      q = this.prev,
      n = this.n,
      g = this.g * dt * dt,
      C = this.s.cols;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (this.inv[i] === 0) {
        this.s.at(i % C, Math.floor(i / C), this.tmp);
        q[k] = p[k] = this.tmp.x;
        q[k + 1] = p[k + 1] = this.tmp.y;
        q[k + 2] = p[k + 2] = this.tmp.z;
        continue;
      }
      const w = this.wind ? noise3(p[k] * 0.6 + this.t * 0.8, p[k + 1] * 0.6, p[k + 2] * 0.6 + this.t * 0.5) * this.wind * dt * dt : 0;
      for (let a = 0; a < 3; a++) {
        const v = (p[k + a] - q[k + a]) * this.d;
        q[k + a] = p[k + a];
        p[k + a] += v + (a === 1 ? -g : w);
      }
    }
    const cs = this.cons,
      rs = this.rest,
      sf = this.stiff,
      iv = this.inv;
    for (let it = 0; it < this.it; it++) {
      for (let c = 0; c < rs.length; c++) {
        const a = cs[c * 2],
          b = cs[c * 2 + 1],
          wa = iv[a],
          wb = iv[b],
          w = wa + wb;
        if (w === 0) continue;
        const i = a * 3,
          j = b * 3;
        const dx = p[j] - p[i],
          dy = p[j + 1] - p[i + 1],
          dz = p[j + 2] - p[i + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const f = (((l - rs[c]) / l) * sf[c]) / w;
        p[i] += dx * f * wa;
        p[i + 1] += dy * f * wa;
        p[i + 2] += dz * f * wa;
        p[j] -= dx * f * wb;
        p[j + 1] -= dy * f * wb;
        p[j + 2] -= dz * f * wb;
      }
      if (this.collide)
        for (let i = 0; i < n; i++) {
          if (iv[i] === 0) continue;
          this.tmp.fromArray(p, i * 3);
          this.collide(this.tmp, i);
          this.tmp.toArray(p, i * 3);
        }
    }
  }

  /** photograph the current shape */
  expose() {
    this.out.set(this.pos);
    this.geo.getAttribute("position").needsUpdate = true;
    this.geo.computeVertexNormals();
  }
  dispose() {
    this.geo.dispose();
  }
}

/** push p out of a capsule a-b */
const _ab = new THREE.Vector3(),
  _ap = new THREE.Vector3();
export function outOfCapsule(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  _ab.subVectors(b, a);
  _ap.subVectors(p, a);
  const t = Math.max(0, Math.min(1, _ap.dot(_ab) / Math.max(1e-6, _ab.lengthSq())));
  _ap.copy(a).addScaledVector(_ab, t);
  const d = p.distanceTo(_ap);
  if (d < r && d > 1e-6) p.sub(_ap).multiplyScalar(r / d).add(_ap);
}
