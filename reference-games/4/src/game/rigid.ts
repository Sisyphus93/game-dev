import * as CANNON from "cannon-es";
import * as THREE from "three";

interface Synced {
  body: CANNON.Body;
  obj: THREE.Object3D;
}

interface Debris extends Synced {
  age: number;
  life: number;
  parent: THREE.Object3D;
}

const GROUP_STATIC = 1;
const GROUP_DEBRIS = 2;
const GROUP_PENDULUM = 4;

export const v3 = (v: THREE.Vector3) => new CANNON.Vec3(v.x, v.y, v.z);

export class RigidWorld {
  readonly world = new CANNON.World({ gravity: new CANNON.Vec3(0, -16, 0) });
  private synced: Synced[] = [];
  private debris: Debris[] = [];

  constructor() {
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    this.world.defaultContactMaterial.friction = 0.45;
    this.world.defaultContactMaterial.restitution = 0.22;
  }

  addStaticBox(center: THREE.Vector3, half: THREE.Vector3, rotY = 0) {
    const b = new CANNON.Body({ type: CANNON.Body.STATIC, collisionFilterGroup: GROUP_STATIC });
    b.addShape(new CANNON.Box(v3(half)));
    b.position.copy(v3(center));
    b.quaternion.setFromEuler(0, rotY, 0);
    this.world.addBody(b);
    return b;
  }

  spawnDebris(
    obj: THREE.Object3D,
    parent: THREE.Object3D,
    half: THREE.Vector3,
    velocity: THREE.Vector3,
    spin: THREE.Vector3,
    life = 4,
  ) {
    const body = new CANNON.Body({
      mass: Math.max(0.2, half.x * half.y * half.z * 40),
      collisionFilterGroup: GROUP_DEBRIS,
      collisionFilterMask: GROUP_STATIC,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(half.x * 0.8, half.y * 0.8, half.z * 0.8)));
    body.position.copy(v3(obj.position));
    body.quaternion.set(obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w);
    body.velocity.copy(v3(velocity));
    body.angularVelocity.copy(v3(spin));
    body.linearDamping = 0.05;
    this.world.addBody(body);
    parent.add(obj);
    this.debris.push({ body, obj, age: 0, life, parent });
  }

  /** Rigid body hung from a fixed point by a point-to-point constraint. */
  addPendulum(obj: THREE.Object3D, anchor: THREE.Vector3, length: number, mass: number, half: THREE.Vector3) {
    const pivot = new CANNON.Body({ type: CANNON.Body.STATIC, collisionFilterGroup: GROUP_PENDULUM, collisionFilterMask: 0 });
    pivot.position.copy(v3(anchor));
    this.world.addBody(pivot);
    const body = new CANNON.Body({ mass, collisionFilterGroup: GROUP_PENDULUM, collisionFilterMask: 0 });
    body.addShape(new CANNON.Box(v3(half)));
    body.position.set(anchor.x, anchor.y - length, anchor.z);
    body.linearDamping = 0.12;
    body.angularDamping = 0.25;
    body.allowSleep = false;
    this.world.addBody(body);
    const c = new CANNON.PointToPointConstraint(pivot, new CANNON.Vec3(), body, new CANNON.Vec3(0, length, 0));
    this.world.addConstraint(c);
    this.synced.push({ body, obj });
    obj.position.set(anchor.x, anchor.y - length, anchor.z);
    return body;
  }

  impulse(body: CANNON.Body, impulse: THREE.Vector3, worldPoint: THREE.Vector3) {
    body.wakeUp();
    const rel = v3(worldPoint).vsub(body.position);
    body.applyImpulse(v3(impulse), rel);
  }

  step(dt: number) {
    this.world.step(1 / 60, dt, 4);
    for (const s of this.synced) {
      s.obj.position.set(s.body.position.x, s.body.position.y, s.body.position.z);
      s.obj.quaternion.set(s.body.quaternion.x, s.body.quaternion.y, s.body.quaternion.z, s.body.quaternion.w);
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      d.obj.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.obj.quaternion.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
      const fade = Math.min(1, (d.life - d.age) / 0.6);
      d.obj.scale.setScalar(Math.max(0.001, fade));
      if (d.age > d.life || d.body.position.y < -8) this.removeDebris(i);
    }
  }

  private removeDebris(i: number) {
    const d = this.debris[i];
    this.world.removeBody(d.body);
    d.parent.remove(d.obj);
    this.debris.splice(i, 1);
  }

  clearDebris() {
    for (let i = this.debris.length - 1; i >= 0; i--) this.removeDebris(i);
  }
}
