// Voronoi fracture of boxes into convex shards, simulated as XPBD rigid bodies.
import * as THREE from "three";
import { mulberry32 } from "../math";
import { boxUV } from "../level/geo";
import { RigidBody, type RigidWorld } from "../sim/rigid";

interface Face {
  v: THREE.Vector3[];
  outer: boolean;
}

const EPS = 1e-5;

function boxFaces(h: THREE.Vector3): Face[] {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x * h.x, y * h.y, z * h.z);
  return [
    [v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1)],
    [v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1), v(-1, -1, -1)],
    [v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1)],
    [v(-1, -1, 1), v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1)],
    [v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)],
    [v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1)],
  ].map((f) => ({ v: f, outer: true }));
}

/** Keep the half-space n·p <= d, capping the cut. */
function clip(faces: Face[], n: THREE.Vector3, d: number): Face[] {
  const out: Face[] = [];
  const cap: THREE.Vector3[] = [];
  const addCap = (p: THREE.Vector3) => {
    if (!cap.some((c) => c.distanceToSquared(p) < 1e-8)) cap.push(p.clone());
  };
  for (const f of faces) {
    const poly: THREE.Vector3[] = [];
    for (let i = 0; i < f.v.length; i++) {
      const a = f.v[i];
      const b = f.v[(i + 1) % f.v.length];
      const sa = n.dot(a) - d;
      const sb = n.dot(b) - d;
      if (sa <= EPS) {
        poly.push(a);
        if (Math.abs(sa) <= EPS) addCap(a);
      }
      if ((sa < -EPS && sb > EPS) || (sa > EPS && sb < -EPS)) {
        const p = a.clone().lerp(b, sa / (sa - sb));
        poly.push(p);
        addCap(p);
      }
    }
    if (poly.length >= 3) out.push({ v: poly, outer: f.outer });
  }
  if (cap.length >= 3 && faces.some((f) => f.v.some((p) => n.dot(p) - d > EPS))) {
    const c = cap.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(cap.length);
    const u = new THREE.Vector3(1, 0, 0);
    if (Math.abs(n.x) > 0.9) u.set(0, 1, 0);
    u.addScaledVector(n, -u.dot(n)).normalize();
    const w = new THREE.Vector3().crossVectors(n, u);
    const angle = (p: THREE.Vector3) => Math.atan2(p.clone().sub(c).dot(w), p.clone().sub(c).dot(u));
    cap.sort((a, b) => angle(a) - angle(b));
    out.push({ v: cap, outer: false });
  }
  return out;
}

export function voronoiCells(half: THREE.Vector3, seeds: THREE.Vector3[]) {
  const cells: { faces: Face[]; center: THREE.Vector3 }[] = [];
  seeds.forEach((s, i) => {
    let faces = boxFaces(half);
    for (let j = 0; j < seeds.length && faces.length; j++) {
      if (i === j) continue;
      const n = seeds[j].clone().sub(s);
      if (n.lengthSq() < 1e-8) continue;
      n.normalize();
      const mid = seeds[j].clone().add(s).multiplyScalar(0.5);
      faces = clip(faces, n, n.dot(mid));
    }
    if (faces.length < 4) return;
    const center = new THREE.Vector3();
    let count = 0;
    for (const f of faces)
      for (const p of f.v) {
        center.add(p);
        count++;
      }
    center.divideScalar(count);
    cells.push({ faces, center });
  });
  return cells;
}

function cellGeometry(cell: { faces: Face[]; center: THREE.Vector3 }, outer: THREE.ColorRepresentation, inner: THREE.ColorRepresentation) {
  const pos: number[] = [];
  const col: number[] = [];
  const co = new THREE.Color(outer);
  const ci = new THREE.Color(inner);
  for (const f of cell.faces) {
    const c = f.outer ? co : ci;
    for (let i = 1; i + 1 < f.v.length; i++) {
      for (const p of [f.v[0], f.v[i], f.v[i + 1]]) {
        pos.push(p.x - cell.center.x, p.y - cell.center.y, p.z - cell.center.z);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g = boxUV(g, 1.2);
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

interface Shard {
  body: RigidBody;
  mesh: THREE.Mesh;
}

export interface ShatterOpts {
  center: THREE.Vector3;
  quat: THREE.Quaternion;
  half: THREE.Vector3;
  count: number;
  impact: THREE.Vector3;
  force: number;
  outer: THREE.ColorRepresentation;
  inner: THREE.ColorRepresentation;
  material: THREE.Material;
  life?: number;
  gravity?: number;
}

export class Debris {
  readonly group = new THREE.Group();
  private shards: Shard[] = [];
  private rnd = mulberry32(21);

  constructor(private rigid: RigidWorld) {}

  shatter(o: ShatterOpts) {
    const h = o.half;
    const local = o.impact.clone().sub(o.center).applyQuaternion(o.quat.clone().invert());
    local.clamp(h.clone().negate(), h);
    const seeds: THREE.Vector3[] = [];
    for (let i = 0; i < o.count; i++) {
      const p = new THREE.Vector3((this.rnd() * 2 - 1) * h.x, (this.rnd() * 2 - 1) * h.y, (this.rnd() * 2 - 1) * h.z);
      if (i < o.count * 0.45) p.lerp(local, 0.65);
      seeds.push(p);
    }
    for (const cell of voronoiCells(h, seeds)) {
      const geo = cellGeometry(cell, o.outer, o.inner);
      geo.computeBoundingBox();
      const size = geo.boundingBox!.getSize(new THREE.Vector3());
      const vol = Math.max(0.0005, size.x * size.y * size.z * 0.4);
      const body = new RigidBody(vol * 8, Math.max(0.05, size.x), Math.max(0.05, size.y), Math.max(0.05, size.z));
      body.collide = true;
      body.angularDrag = 0.4;
      body.life = (o.life ?? 4.5) + this.rnd();
      body.gravity = o.gravity ?? 9.8;
      const uniq: THREE.Vector3[] = [];
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i);
        if (!uniq.some((u) => u.distanceToSquared(v) < 0.001)) uniq.push(v);
      }
      body.points = uniq.length > 8 ? uniq.filter((_, i) => i % Math.ceil(uniq.length / 8) === 0) : uniq;
      body.quat.copy(o.quat);
      body.pos.copy(cell.center).applyQuaternion(o.quat).add(o.center);
      const away = body.pos.clone().sub(o.impact);
      away.y = Math.abs(away.y) * 0.4;
      away.normalize();
      body.vel.copy(away).multiplyScalar(o.force * (0.4 + this.rnd() * 0.8));
      body.vel.y += o.force * 0.3 * this.rnd();
      body.angVel.set(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).multiplyScalar(9);
      const mesh = new THREE.Mesh(geo, o.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.copy(body.pos);
      mesh.quaternion.copy(body.quat);
      this.group.add(mesh);
      this.rigid.add(body);
      this.shards.push({ body, mesh });
    }
    while (this.shards.length > 90) this.removeAt(0);
  }

  private removeAt(i: number) {
    const s = this.shards[i];
    this.group.remove(s.mesh);
    s.mesh.geometry.dispose();
    this.rigid.remove(s.body);
    this.shards.splice(i, 1);
  }

  clear() {
    while (this.shards.length) this.removeAt(0);
  }

  update() {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      const left = s.body.life - s.body.age;
      if (left <= 0 || s.body.pos.y < -6) {
        this.removeAt(i);
        continue;
      }
      s.mesh.position.copy(s.body.pos);
      s.mesh.quaternion.copy(s.body.quat);
      s.mesh.scale.setScalar(Math.min(1, left / 0.8));
    }
  }
}
