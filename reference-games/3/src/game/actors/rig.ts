/** Ball-and-socket armature: skinned costume over bones whose rest direction is straight down. */
import * as THREE from "three";
import { v3 } from "../core/math";
import { shadowProxy, type MatFlags, type Materials, type MatKey } from "../render/materials";
import { ensure, type G, type P3 } from "../world/geo";

export type Weights = [string, number][];

export class Rig {
  root = new THREE.Group();
  bones: Record<string, THREE.Bone> = {};
  private list: THREE.Bone[] = [];
  private bind: Record<string, THREE.Vector3> = {};
  private parts = new Map<string, { key: MatKey; tag: string; items: { g: G; w: (x: number, y: number, z: number) => Weights }[] }>();
  meshes: { m: THREE.SkinnedMesh; tag: string; mat: THREE.Material }[] = [];

  bone(name: string, parent: string | null, at: P3) {
    const b = new THREE.Bone(),
      p = v3(...at);
    this.bind[name] = p;
    this.bones[name] = b;
    this.list.push(b);
    if (parent) {
      b.position.copy(p).sub(this.bind[parent]);
      this.bones[parent].add(b);
    } else {
      b.position.copy(p);
      this.root.add(b);
    }
    return b;
  }
  /** geometry is authored in bind space */
  skin(key: MatKey, tag: string, g: G, w: (x: number, y: number, z: number) => Weights) {
    const id = key + "|" + tag;
    if (!this.parts.has(id)) this.parts.set(id, { key, tag, items: [] });
    this.parts.get(id)!.items.push({ g: ensure(g), w });
  }
  rigid(key: MatKey, tag: string, g: G, bone: string) {
    this.skin(key, tag, g, () => [[bone, 1]]);
  }
  /** weights down a vertical chain, softened around each joint height */
  chain(joints: [string, number][], soft: number) {
    return (_x: number, y: number): Weights => {
      for (let i = 0; i < joints.length - 1; i++) {
        const j = joints[i + 1][1];
        if (y > j + soft) return [[joints[i][0], 1]];
        if (y > j - soft) {
          const t = (y - (j - soft)) / (2 * soft);
          return [
            [joints[i][0], t],
            [joints[i + 1][0], 1 - t],
          ];
        }
      }
      return [[joints[joints.length - 1][0], 1]];
    };
  }

  build(mats: Materials, flags: MatFlags) {
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(this.list);
    for (const { key, tag, items } of this.parts.values()) {
      let nv = 0,
        ni = 0;
      items.forEach(({ g }) => {
        nv += g.getAttribute("position").count;
        ni += g.index!.count;
      });
      const P = new Float32Array(nv * 3),
        N = new Float32Array(nv * 3),
        C = new Float32Array(nv * 4),
        SI = new Uint16Array(nv * 4),
        SW = new Float32Array(nv * 4),
        I = new Uint32Array(ni);
      let v = 0,
        k = 0;
      for (const { g, w } of items) {
        const p = g.getAttribute("position");
        P.set(p.array as Float32Array, v * 3);
        N.set(g.getAttribute("normal").array as Float32Array, v * 3);
        C.set(g.getAttribute("color").array as Float32Array, v * 4);
        for (let i = 0; i < p.count; i++)
          w(p.getX(i), p.getY(i), p.getZ(i)).forEach(([b, wt], s) => {
            SI[(v + i) * 4 + s] = this.list.indexOf(this.bones[b]);
            SW[(v + i) * 4 + s] = wt;
          });
        const idx = g.index!.array;
        for (let i = 0; i < idx.length; i++) I[k + i] = idx[i] + v;
        v += p.count;
        k += idx.length;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(N, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(C, 4));
      geo.setAttribute("skinIndex", new THREE.BufferAttribute(SI, 4));
      geo.setAttribute("skinWeight", new THREE.BufferAttribute(SW, 4));
      geo.setIndex(new THREE.BufferAttribute(I, 1));
      const mat = mats.get(key, "rest", flags);
      const m = new THREE.SkinnedMesh(geo, mat);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.root.add(m);
      m.bind(skel);
      this.meshes.push({ m, tag, mat });
    }
  }
  /** swap tagged parts for proxies that only the light can see */
  proxy(tags: string[], on: boolean) {
    for (const x of this.meshes) if (tags.includes(x.tag)) x.m.material = on ? shadowProxy : x.mat;
  }
  world(name: string, out: THREE.Vector3) {
    return out.setFromMatrixPosition(this.bones[name].matrixWorld);
  }
  dispose() {
    this.meshes.forEach((x) => x.m.geometry.dispose());
  }
}

const _q = new THREE.Quaternion(),
  _m = new THREE.Matrix4(),
  _x = v3(),
  _y = v3(),
  _z = v3();
/** point a bone's -Y along dir with its front towards `front` (world space) */
export function aim(b: THREE.Object3D, dir: THREE.Vector3, front: THREE.Vector3) {
  _y.copy(dir).negate().normalize();
  _z.copy(front).addScaledVector(_y, -front.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z);
  b.quaternion.setFromRotationMatrix(_m);
  b.parent!.getWorldQuaternion(_q);
  b.quaternion.premultiply(_q.invert());
  b.updateWorldMatrix(false, true);
}

const _a = v3(),
  _d = v3(),
  _p = v3(),
  _k = v3(),
  _t = v3();
/** Analytic two-bone solve by the law of cosines. `pole` is where the joint should point. */
export function ik2(top: THREE.Object3D, mid: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number) {
  _a.setFromMatrixPosition(top.matrixWorld);
  _d.subVectors(target, _a);
  const D = Math.min(Math.max(_d.length(), Math.abs(l1 - l2) + 0.01), (l1 + l2) * 0.998);
  _d.normalize();
  const c = Math.min(1, Math.max(-1, (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D))),
    s = Math.sqrt(1 - c * c);
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-6) _p.set(0, 0, 1);
  _p.normalize();
  _k.copy(_a)
    .addScaledVector(_d, l1 * c)
    .addScaledVector(_p, l1 * s);
  _t.copy(_a).addScaledVector(_d, D);
  aim(top, _k.clone().sub(_a), pole);
  aim(mid, _t.clone().sub(_k), pole);
}
