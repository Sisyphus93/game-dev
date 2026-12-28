import * as THREE from 'three';
import { worldUV } from './geo';

/* ------------------------------------- Verlet / XPBD ------------------------------------- */

export class Verlet {
  pos: THREE.Vector3[] = [];
  prev: THREE.Vector3[] = [];
  inv: number[] = [];
  private links: Array<{ a: number; b: number; rest: number; k: number }> = [];
  private tmp = new THREE.Vector3();

  add(p: THREE.Vector3, invMass = 1) {
    this.pos.push(p.clone());
    this.prev.push(p.clone());
    this.inv.push(invMass);
    return this.pos.length - 1;
  }
  link(a: number, b: number, k = 1, rest?: number) {
    this.links.push({ a, b, k, rest: rest ?? this.pos[a].distanceTo(this.pos[b]) });
  }
  step(dt: number, accel: THREE.Vector3, damping: number, iterations: number, collide?: (p: THREE.Vector3, i: number) => void) {
    const dt2 = dt * dt;
    for (let i = 0; i < this.pos.length; i++) {
      if (this.inv[i] === 0) continue;
      const p = this.pos[i], q = this.prev[i];
      const vx = (p.x - q.x) * damping, vy = (p.y - q.y) * damping, vz = (p.z - q.z) * damping;
      q.copy(p);
      p.x += vx + accel.x * dt2;
      p.y += vy + accel.y * dt2;
      p.z += vz + accel.z * dt2;
    }
    for (let it = 0; it < iterations; it++) {
      for (const l of this.links) {
        const a = this.pos[l.a], b = this.pos[l.b];
        const wa = this.inv[l.a], wb = this.inv[l.b];
        const w = wa + wb;
        if (w === 0) continue;
        const d = this.tmp.subVectors(b, a);
        const len = d.length() || 1e-6;
        const c = ((len - l.rest) / len / w) * l.k;
        a.addScaledVector(d, c * wa);
        b.addScaledVector(d, -c * wb);
      }
      if (collide) for (let i = 0; i < this.pos.length; i++) if (this.inv[i] > 0) collide(this.pos[i], i);
    }
  }
  teleport(offset: THREE.Vector3) {
    for (let i = 0; i < this.pos.length; i++) {
      this.pos[i].add(offset);
      this.prev[i].add(offset);
    }
  }
}

/* ------------------------------------ Voronoi fracture ------------------------------------ */

export function voronoiCells(w: number, d: number, count: number, rand: () => number) {
  const cols = Math.ceil(Math.sqrt((count * w) / d));
  const rows = Math.ceil(count / cols);
  const seeds: THREE.Vector2[] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++)
      seeds.push(new THREE.Vector2(((i + 0.15 + rand() * 0.7) / cols - 0.5) * w, ((j + 0.15 + rand() * 0.7) / rows - 0.5) * d));

  const cells: THREE.Vector2[][] = [];
  for (let i = 0; i < seeds.length; i++) {
    let poly = [
      new THREE.Vector2(-w / 2, -d / 2),
      new THREE.Vector2(w / 2, -d / 2),
      new THREE.Vector2(w / 2, d / 2),
      new THREE.Vector2(-w / 2, d / 2),
    ];
    for (let j = 0; j < seeds.length && poly.length > 2; j++) {
      if (i === j) continue;
      const si = seeds[i], sj = seeds[j];
      const mx = (si.x + sj.x) / 2, my = (si.y + sj.y) / 2;
      const nx = sj.x - si.x, ny = sj.y - si.y;
      const side = (p: THREE.Vector2) => (p.x - mx) * nx + (p.y - my) * ny;
      const next: THREE.Vector2[] = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length];
        const sa = side(a), sb = side(b);
        if (sa <= 0) next.push(a);
        if (sa * sb < 0) next.push(a.clone().lerp(b, sa / (sa - sb)));
      }
      poly = next;
    }
    if (poly.length > 2) cells.push(poly);
  }
  return cells;
}

/** Extrudes a CCW (x,z) polygon into a convex shard centred on its centroid. */
export function prismGeometry(poly: THREE.Vector2[], thickness: number) {
  const c = poly.reduce((a, p) => a.add(p), new THREE.Vector2()).divideScalar(poly.length);
  const t = thickness / 2;
  const pts = poly.map((p) => p.clone().sub(c).multiplyScalar(0.985));
  const v: number[] = [];
  const tri = (a: number[], b: number[], cc: number[]) => v.push(...a, ...b, ...cc);
  const top = (i: number) => [pts[i].x, t, pts[i].y];
  const bot = (i: number) => [pts[i].x, -t, pts[i].y];
  for (let i = 1; i < pts.length - 1; i++) {
    tri(top(0), top(i + 1), top(i));
    tri(bot(0), bot(i), bot(i + 1));
  }
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    tri(top(i), top(j), bot(j));
    tri(top(i), bot(j), bot(i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  worldUV(g, 0.6);
  const contacts: THREE.Vector3[] = [];
  for (const p of pts) contacts.push(new THREE.Vector3(p.x, -t, p.y), new THREE.Vector3(p.x, t, p.y));
  return { geo: g, centroid: c, contacts };
}

/* ------------------------------------ Impulse rigid body ---------------------------------- */

const N = new THREE.Vector3(0, 1, 0);
const r = new THREE.Vector3();
const vc = new THREE.Vector3();
const rn = new THREE.Vector3();
const tang = new THREE.Vector3();
const imp = new THREE.Vector3();
const dq = new THREE.Quaternion();
const axis = new THREE.Vector3();

export class RigidBody {
  velocity = new THREE.Vector3();
  angular = new THREE.Vector3();
  invMass: number;
  invI: number;
  restitution = 0.22;
  friction = 0.55;
  readonly mesh: THREE.Object3D;
  private contacts: THREE.Vector3[];

  constructor(mesh: THREE.Object3D, contacts: THREE.Vector3[], mass: number, radius: number) {
    this.mesh = mesh;
    this.contacts = contacts;
    this.invMass = 1 / mass;
    this.invI = 1 / (0.4 * mass * radius * radius + 1e-4);
  }

  step(dt: number, ground: (x: number, z: number, maxY: number) => number) {
    const m = this.mesh;
    this.velocity.y -= 20 * dt;
    m.position.addScaledVector(this.velocity, dt);
    const w = this.angular.length();
    if (w > 1e-5) {
      dq.setFromAxisAngle(axis.copy(this.angular).divideScalar(w), w * dt);
      m.quaternion.premultiply(dq);
    }
    this.angular.multiplyScalar(1 - 0.4 * dt);
    let pen = 0;
    for (const c of this.contacts) {
      r.copy(c).applyQuaternion(m.quaternion);
      const px = m.position.x + r.x, py = m.position.y + r.y, pz = m.position.z + r.z;
      const g = ground(px, pz, py + 0.3);
      if (py >= g) continue;
      pen = Math.max(pen, g - py);
      vc.copy(this.angular).cross(r).add(this.velocity);
      if (vc.y >= 0) continue;
      rn.copy(r).cross(N);
      const j = (-(1 + this.restitution) * vc.y) / (this.invMass + rn.lengthSq() * this.invI);
      imp.set(0, j, 0);
      this.apply(imp, r);
      vc.copy(this.angular).cross(r).add(this.velocity);
      const speed = Math.hypot(vc.x, vc.z);
      if (speed > 1e-4) {
        tang.set(-vc.x / speed, 0, -vc.z / speed);
        rn.copy(r).cross(tang);
        const jt = Math.min(speed / (this.invMass + rn.lengthSq() * this.invI), this.friction * j);
        imp.copy(tang).multiplyScalar(jt);
        this.apply(imp, r);
      }
    }
    if (pen > 0) m.position.y += Math.min(pen, 0.2);
  }

  apply(impulse: THREE.Vector3, rel: THREE.Vector3) {
    this.velocity.addScaledVector(impulse, this.invMass);
    this.angular.addScaledVector(rn.copy(rel).cross(impulse), this.invI);
  }
}
