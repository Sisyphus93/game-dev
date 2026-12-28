import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Surface = "stone" | "wood" | "earth" | "metal";

export interface Collider {
  bvh: MeshBVH;
  matrix: THREE.Matrix4;
  inverse: THREE.Matrix4;
  prevMatrix: THREE.Matrix4;
  object: THREE.Object3D | null;
  enabled: boolean;
  surface: Surface;
  bounds: THREE.Sphere;
  onStand?: (point: THREE.Vector3, impact: number) => void;
}

export interface Contact {
  normal: THREE.Vector3;
  collider: Collider;
  point: THREE.Vector3;
}

export interface Hit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  collider: Collider;
}

function positionOnly(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const pos = src.getAttribute("position");
  const arr = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (matrix) v.applyMatrix4(matrix);
    arr[i * 3] = v.x;
    arr[i * 3 + 1] = v.y;
    arr[i * 3 + 2] = v.z;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  return g;
}

const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _ray = new THREE.Ray();
const _sphere = new THREE.Sphere();

export class CollisionWorld {
  private parts: Record<Surface, THREE.BufferGeometry[]> = { stone: [], wood: [], earth: [], metal: [] };
  statics: Collider[] = [];
  dynamics: Collider[] = [];

  addStatic(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4, surface: Surface = "stone") {
    this.parts[surface].push(positionOnly(geo, matrix));
  }

  build() {
    for (const surface of Object.keys(this.parts) as Surface[]) {
      const list = this.parts[surface];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false)!;
      this.statics.push(this.makeCollider(merged, null, surface));
    }
  }

  private makeCollider(geo: THREE.BufferGeometry, object: THREE.Object3D | null, surface: Surface): Collider {
    const bvh = new MeshBVH(geo);
    geo.computeBoundingSphere();
    const c: Collider = {
      bvh,
      matrix: new THREE.Matrix4(),
      inverse: new THREE.Matrix4(),
      prevMatrix: new THREE.Matrix4(),
      object,
      enabled: true,
      surface,
      bounds: geo.boundingSphere!.clone(),
    };
    if (object) {
      object.updateWorldMatrix(true, false);
      c.matrix.copy(object.matrixWorld);
      c.prevMatrix.copy(c.matrix);
      c.inverse.copy(c.matrix).invert();
    }
    return c;
  }

  /** Moving/rotating/breakable geometry. Object must not be scaled. */
  addDynamic(geo: THREE.BufferGeometry, object: THREE.Object3D, surface: Surface = "stone") {
    const c = this.makeCollider(positionOnly(geo), object, surface);
    this.dynamics.push(c);
    return c;
  }

  syncDynamics() {
    for (const c of this.dynamics) {
      c.prevMatrix.copy(c.matrix);
      if (c.object) {
        c.object.updateWorldMatrix(true, false);
        c.matrix.copy(c.object.matrixWorld);
        c.inverse.copy(c.matrix).invert();
      }
    }
  }

  private near(c: Collider, p: THREE.Vector3, r: number) {
    if (!c.object) return true;
    _sphere.copy(c.bounds).applyMatrix4(c.matrix);
    return _sphere.center.distanceTo(p) < _sphere.radius + r;
  }

  /** Pushes a capsule (segment + radius) out of all geometry, recording contact normals. */
  resolveCapsule(start: THREE.Vector3, end: THREE.Vector3, radius: number, contacts: Contact[]) {
    const all = [...this.statics, ...this.dynamics];
    for (const c of all) {
      if (!c.enabled || !this.near(c, start, radius + 1.5)) continue;
      _seg.start.copy(start);
      _seg.end.copy(end);
      if (c.object) {
        _seg.start.applyMatrix4(c.inverse);
        _seg.end.applyMatrix4(c.inverse);
      }
      _box.makeEmpty();
      _box.expandByPoint(_seg.start);
      _box.expandByPoint(_seg.end);
      _box.expandByScalar(radius);
      let touched = false;
      c.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri) => {
          const d = tri.closestPointToSegment(_seg, _triPoint, _capPoint);
          if (d >= radius) return false;
          const depth = radius - d;
          if (d > 1e-6) _dir.copy(_capPoint).sub(_triPoint).divideScalar(d);
          else tri.getNormal(_dir);
          _seg.start.addScaledVector(_dir, depth);
          _seg.end.addScaledVector(_dir, depth);
          touched = true;
          const normal = _dir.clone();
          const point = _triPoint.clone();
          if (c.object) {
            normal.transformDirection(c.matrix);
            point.applyMatrix4(c.matrix);
          }
          contacts.push({ normal, collider: c, point });
          return false;
        },
      });
      if (touched) {
        if (c.object) {
          _seg.start.applyMatrix4(c.matrix);
          _seg.end.applyMatrix4(c.matrix);
        }
        start.copy(_seg.start);
        end.copy(_seg.end);
      }
    }
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): Hit | null {
    let best: Hit | null = null;
    const all = [...this.statics, ...this.dynamics];
    for (const c of all) {
      if (!c.enabled) continue;
      _ray.origin.copy(origin);
      _ray.direction.copy(dir);
      if (c.object) {
        _sphere.copy(c.bounds).applyMatrix4(c.matrix);
        if (!_ray.intersectsSphere(_sphere)) continue;
        _ray.applyMatrix4(c.inverse);
      }
      const hit = c.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, best ? best.distance : far);
      if (hit && (!best || hit.distance < best.distance) && hit.distance <= far) {
        const point = hit.point.clone();
        const normal = hit.face!.normal.clone();
        if (c.object) {
          point.applyMatrix4(c.matrix);
          normal.transformDirection(c.matrix);
        }
        if (normal.dot(dir) > 0) normal.negate();
        best = { distance: hit.distance, point, normal, collider: c };
      }
    }
    return best;
  }
}
