import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

export { RAPIER };

/** collision layers */
export const L = { STATIC: 1, PLAYER: 2, PLATFORM: 4, DEBRIS: 8 } as const;
export const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0;

const G_STATIC = groups(L.STATIC, 0xffff);
const G_PLATFORM = groups(L.PLATFORM, 0xffff);
const G_DEBRIS = groups(L.DEBRIS, L.STATIC | L.DEBRIS);
export const Q_WALK = groups(L.PLAYER, L.STATIC | L.PLATFORM);
export const Q_STATIC = groups(0xffff, L.STATIC);

export interface RayHit {
  dist: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  collider: RAPIER.Collider;
}

/** A body the puppet can ride. Keeps last step's transform so riders can be carried. */
export interface Carrier {
  body: RAPIER.RigidBody;
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  p1: THREE.Vector3;
  q1: THREE.Quaternion;
  onStep?: (point: THREE.Vector3) => void;
}

let ready: Promise<void> | null = null;
export const loadPhysics = () => (ready ??= RAPIER.init());

const _inv = new THREE.Quaternion();

export class Physics {
  world: RAPIER.World;
  /** mean diffuse albedo per collider, read by the GI raytracer */
  albedo = new Map<number, THREE.Color>();
  glow = new Map<number, THREE.Color>();
  carriers = new Map<number, Carrier>();
  private ray_ = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -18, z: 0 });
    this.world.timestep = 1 / 60;
    this.world.numSolverIterations = 8;
  }

  private tag(c: RAPIER.Collider, albedo?: THREE.Color, glow?: THREE.Color) {
    if (albedo) this.albedo.set(c.handle, albedo);
    if (glow) this.glow.set(c.handle, glow);
    return c;
  }

  /** static triangle soup: turf cores, spline boughs, ribbon roads */
  mesh(geo: THREE.BufferGeometry, albedo?: THREE.Color, glow?: THREE.Color) {
    const pos = geo.getAttribute("position");
    const verts = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      verts[i * 3] = pos.getX(i);
      verts[i * 3 + 1] = pos.getY(i);
      verts[i * 3 + 2] = pos.getZ(i);
    }
    const idx = geo.index ? Uint32Array.from(geo.index.array as ArrayLike<number>) : Uint32Array.from({ length: pos.count }, (_, i) => i);
    const d = RAPIER.ColliderDesc.trimesh(verts, idx).setCollisionGroups(G_STATIC).setFriction(0.9);
    return this.tag(this.world.createCollider(d), albedo, glow);
  }

  box(p: THREE.Vector3, h: THREE.Vector3, q = new THREE.Quaternion(), albedo?: THREE.Color) {
    const d = RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(p.x, p.y, p.z).setRotation(q).setCollisionGroups(G_STATIC).setFriction(0.9);
    return this.tag(this.world.createCollider(d), albedo);
  }

  hull(points: Float32Array, albedo?: THREE.Color) {
    const d = RAPIER.ColliderDesc.convexHull(points);
    if (!d) return null;
    d.setCollisionGroups(G_STATIC).setFriction(0.9);
    return this.tag(this.world.createCollider(d), albedo);
  }

  /** kinematic mover or free rigid body that can be stood on */
  platform(kind: "kinematic" | "dynamic", p: THREE.Vector3, q: THREE.Quaternion, shapes: RAPIER.ColliderDesc[], opts: { linDamp?: number; angDamp?: number; density?: number } = {}) {
    const bd = (kind === "kinematic" ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic())
      .setTranslation(p.x, p.y, p.z)
      .setRotation(q)
      .setLinearDamping(opts.linDamp ?? 0.6)
      .setAngularDamping(opts.angDamp ?? 1.6);
    const body = this.world.createRigidBody(bd);
    const c: Carrier = { body, p0: p.clone(), q0: q.clone(), p1: p.clone(), q1: q.clone() };
    for (const s of shapes) {
      // solver groups exclude the player: the controller applies its own weight
      s.setCollisionGroups(G_PLATFORM)
        .setSolverGroups(groups(L.PLATFORM, L.STATIC | L.DEBRIS))
        .setFriction(0.9)
        .setDensity(opts.density ?? 1);
      const col = this.world.createCollider(s, body);
      this.carriers.set(col.handle, c);
    }
    return c;
  }

  debris(p: THREE.Vector3, q: THREE.Quaternion, points: Float32Array) {
    const d = RAPIER.ColliderDesc.convexHull(points) ?? RAPIER.ColliderDesc.ball(0.1);
    d.setCollisionGroups(G_DEBRIS).setFriction(0.7).setRestitution(0.12).setDensity(1.4);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setAngularDamping(0.5).setEnabled(false));
    this.world.createCollider(d, body);
    return body;
  }

  step() {
    this.world.step();
    for (const c of new Set(this.carriers.values())) {
      c.p0.copy(c.p1);
      c.q0.copy(c.q1);
      const t = c.body.translation(),
        r = c.body.rotation();
      c.p1.set(t.x, t.y, t.z);
      c.q1.set(r.x, r.y, r.z, r.w);
    }
  }

  /** displacement of a point riding this carrier over the last step */
  carry(c: Carrier, p: THREE.Vector3, out: THREE.Vector3) {
    out.copy(p).sub(c.p0).applyQuaternion(_inv.copy(c.q0).invert()).applyQuaternion(c.q1).add(c.p1).sub(p);
    return out;
  }

  ray(o: THREE.Vector3, d: THREE.Vector3, max: number, g = Q_WALK): RayHit | null {
    const r = this.ray_;
    r.origin.x = o.x;
    r.origin.y = o.y;
    r.origin.z = o.z;
    r.dir.x = d.x;
    r.dir.y = d.y;
    r.dir.z = d.z;
    const h = this.world.castRayAndGetNormal(r, max, true, undefined, g);
    if (!h) return null;
    return {
      dist: h.timeOfImpact,
      point: new THREE.Vector3(o.x + d.x * h.timeOfImpact, o.y + d.y * h.timeOfImpact, o.z + d.z * h.timeOfImpact),
      normal: new THREE.Vector3(h.normal.x, h.normal.y, h.normal.z),
      collider: h.collider,
    };
  }

  /** allocation-light variants for the light baker */
  bakeRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) {
    const r = this.ray_;
    r.origin.x = ox;
    r.origin.y = oy;
    r.origin.z = oz;
    r.dir.x = dx;
    r.dir.y = dy;
    r.dir.z = dz;
    return this.world.castRayAndGetNormal(r, max, true, undefined, Q_STATIC);
  }
  occluded(ox: number, oy: number, oz: number, d: THREE.Vector3, max: number) {
    const r = this.ray_;
    r.origin.x = ox;
    r.origin.y = oy;
    r.origin.z = oz;
    r.dir.x = d.x;
    r.dir.y = d.y;
    r.dir.z = d.z;
    return this.world.castRay(r, max, true, undefined, Q_STATIC) !== null;
  }

  private ball_ = new RAPIER.Ball(0.2);
  sphereCast(o: THREE.Vector3, d: THREE.Vector3, max: number, radius: number, g = Q_STATIC): { dist: number; collider: RAPIER.Collider; normal: THREE.Vector3 } | null {
    this.ball_.radius = radius;
    const h = this.world.castShape(o, { x: 0, y: 0, z: 0, w: 1 }, d, this.ball_, 0, max, true, undefined, g);
    if (!h) return null;
    const n = h.normal2 ?? { x: 0, y: 1, z: 0 };
    return { dist: h.time_of_impact, collider: h.collider, normal: new THREE.Vector3(-n.x, -n.y, -n.z) };
  }

  dispose() {
    this.carriers.clear();
    this.albedo.clear();
    this.glow.clear();
    this.world.free();
  }
}
