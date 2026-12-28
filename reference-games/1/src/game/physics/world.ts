import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Line3, Matrix4, Object3D, Ray, Vector3 } from 'three';
import { MeshBVH, type ExtendedTriangle } from 'three-mesh-bvh';

/** What a surface is made of: drives sound, dust colour and light transport. */
export enum Surf { Plaster, Wax, Enamel, Wood, Brass, Steel, Glass, Rubber, Bone, Light, Paper, Cloth }

export interface Hit { d: number; p: Vector3; n: Vector3; surf: Surf; mover: Mover | null }
export const newHit = (): Hit => ({ d: Infinity, p: new Vector3(), n: new Vector3(), surf: 0, mover: null });

export interface ColliderPart { geo: BufferGeometry; m?: Matrix4; surf: Surf }

/** Position/index soup with one surface id per vertex. */
export function mergeColliders(parts: ColliderPart[]) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.geo.getAttribute('position').count; ni += p.geo.index!.count; }
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni), surf = new Uint8Array(nv);
  const v = new Vector3();
  let ov = 0, oi = 0;
  for (const p of parts) {
    const a = p.geo.getAttribute('position'), ix = p.geo.index!;
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i);
      if (p.m) v.applyMatrix4(p.m);
      v.toArray(pos, (ov + i) * 3);
      surf[ov + i] = p.surf;
    }
    for (let i = 0; i < ix.count; i++) idx[oi + i] = ix.getX(i) + ov;
    ov += a.count; oi += ix.count;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  return { geo: g, surf };
}

export class Solid {
  bvh: MeshBVH;
  geo: BufferGeometry;
  surf: Uint8Array;
  constructor(parts: ColliderPart[]) {
    const m = mergeColliders(parts);
    this.geo = m.geo; this.surf = m.surf;
    this.bvh = new MeshBVH(m.geo, { maxLeafTris: 6 });
  }
  surfOf(face: number) { return this.surf[this.geo.index!.getX(face * 3)] as Surf; }
}

/** A solid that moves. Carries riders and is tested in its own local space. */
export class Mover {
  solid: Solid;
  m = new Matrix4();
  prev = new Matrix4();
  inv = new Matrix4();
  center = new Vector3();
  radius: number;
  enabled = true;
  /** Set while the player stands on it. */
  loaded = false;
  /** Never moves: skip the per-frame sync. */
  fixed = false;
  /** Surface velocity: conveyors. */
  belt: Vector3 | null = null;
  private c0: Vector3;
  constructor(public obj: Object3D, parts: ColliderPart[], public update?: (m: Mover, t: number, dt: number) => void) {
    this.solid = new Solid(parts);
    this.solid.geo.computeBoundingSphere();
    this.c0 = this.solid.geo.boundingSphere!.center.clone();
    this.radius = this.solid.geo.boundingSphere!.radius;
    obj.updateMatrixWorld(true);
    this.m.copy(obj.matrixWorld); this.prev.copy(this.m);
    this.sync();
  }
  sync() {
    this.prev.copy(this.m);
    this.obj.updateMatrixWorld(true);
    this.m.copy(this.obj.matrixWorld);
    this.inv.copy(this.m).invert();
    this.center.copy(this.c0).applyMatrix4(this.m);
  }
  /** Displacement of a world point rigidly attached to this mover over the last sync. */
  carry(p: Vector3, out: Vector3) {
    return out.copy(p).applyMatrix4(_im.copy(this.prev).invert()).applyMatrix4(this.m).sub(p);
  }
}

const _im = new Matrix4(), _ray = new Ray(), _lray = new Ray(), _box = new Box3(), _seg = new Line3();
const _tp = new Vector3(), _cp = new Vector3(), _d = new Vector3(), _n = new Vector3(), _w = new Vector3();

export type Contact = (n: Vector3, depth: number, surf: Surf, mover: Mover | null) => void;

export class PhysWorld {
  statics!: Solid;
  movers: Mover[] = [];

  raycast(o: Vector3, d: Vector3, far: number, hit: Hit, movers = true) {
    hit.d = far; hit.mover = null;
    let ok = false;
    _ray.origin.copy(o); _ray.direction.copy(d);
    const h = this.statics.bvh.raycastFirst(_ray, DoubleSide, 0, far);
    if (h) {
      ok = true;
      hit.d = h.distance; hit.p.copy(h.point); hit.n.copy(h.face!.normal);
      hit.surf = this.statics.surfOf(h.faceIndex!);
      if (hit.n.dot(d) > 0) hit.n.negate();
    }
    if (movers) for (const m of this.movers) {
      if (!m.enabled) continue;
      _w.subVectors(m.center, o);
      const t = _w.dot(d);
      if (t < -m.radius || t > hit.d + m.radius || _w.lengthSq() - t * t > m.radius * m.radius) continue;
      _lray.copy(_ray).applyMatrix4(m.inv);
      const q = m.solid.bvh.raycastFirst(_lray, DoubleSide, 0, hit.d);
      if (q && q.distance < hit.d) {
        ok = true;
        hit.d = q.distance; hit.p.copy(q.point).applyMatrix4(m.m);
        hit.n.copy(q.face!.normal).transformDirection(m.m);
        if (hit.n.dot(d) > 0) hit.n.negate();
        hit.surf = m.solid.surfOf(q.faceIndex!); hit.mover = m;
      }
    }
    return ok;
  }

  /** True when nothing solid lies between two points. */
  clear(a: Vector3, b: Vector3, hit: Hit, movers = true) {
    _d.subVectors(b, a);
    const l = _d.length();
    if (l < 1e-4) return true;
    return !this.raycast(a, _d.clone().divideScalar(l), l - 0.02, hit, movers);
  }

  /** Report capsule contacts; the callback may move `seg` through the returned correction. */
  capsule(seg: Line3, r: number, cb: Contact) {
    this.test(this.statics, seg, r, null, cb);
    const cy = (seg.start.y + seg.end.y) / 2, reach = r + Math.abs(seg.end.y - seg.start.y) / 2 + 0.2;
    for (const m of this.movers) {
      if (!m.enabled) continue;
      const dx = m.center.x - seg.start.x, dy = m.center.y - cy, dz = m.center.z - seg.start.z;
      if (dx * dx + dy * dy + dz * dz > (m.radius + reach) ** 2) continue;
      _seg.copy(seg).applyMatrix4(m.inv);
      this.test(m.solid, _seg, r, m, cb);
    }
  }

  private test(s: Solid, seg: Line3, r: number, m: Mover | null, cb: Contact) {
    _box.makeEmpty();
    _box.expandByPoint(seg.start); _box.expandByPoint(seg.end);
    _box.min.addScalar(-r); _box.max.addScalar(r);
    s.bvh.shapecast({
      intersectsBounds: (b) => b.intersectsBox(_box),
      intersectsTriangle: (tri: ExtendedTriangle, face: number) => {
        const dist = tri.closestPointToSegment(seg, _tp, _cp);
        if (dist >= r) return false;
        tri.getNormal(_n);
        if (dist > 1e-5) _d.subVectors(_cp, _tp).divideScalar(dist); else _d.copy(_n);
        const depth = r - dist;
        // keep the local segment in step so later triangles see the resolved position
        const up = m ? _w.copy(_d).transformDirection(m.m) : _w.copy(_d);
        cb(up, depth, s.surfOf(face), m);
        if (up.y > 0.5) { const k = depth / up.y; if (m) { _im.copy(m.inv); _d.set(0, 1, 0).transformDirection(_im); } else _d.set(0, 1, 0); seg.start.addScaledVector(_d, k); seg.end.addScaledVector(_d, k); }
        else { seg.start.addScaledVector(_d, depth); seg.end.addScaledVector(_d, depth); }
        return false;
      },
    });
  }
}
