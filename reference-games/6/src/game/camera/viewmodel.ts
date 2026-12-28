// First-person diegetic viewmodel: Wisp's stitched mitten holding the swaying lantern.
import * as THREE from "three";
import { clamp } from "../math";
import { tint } from "../level/geo";
import { enhance, flameGeometry, flameMaterial } from "../render/materials";
import type { TextureLib } from "../render/textures";

export class Viewmodel {
  readonly group = new THREE.Group();
  private hand = new THREE.Group();
  private pivot = new THREE.Group();
  private flame: THREE.Mesh;
  private swingX = 0;
  private swingZ = 0;
  private velX = 0;
  private velZ = 0;
  private offset = new THREE.Vector2();
  private dip = 0;
  private dipVel = 0;
  private lastVel = new THREE.Vector3();
  private bobT = 0;

  constructor(tex: TextureLib) {
    const std = (p: THREE.MeshStandardMaterialParameters, o: Parameters<typeof enhance>[1] = {}) =>
      enhance(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, ...p }), o);
    const skin = std({ map: tex.burlap.map, normalMap: tex.burlap.normalMap, color: 0x8e7866 }, { sss: 0.1, sssColor: 0xff9a70 });
    const sleeve = std({ map: tex.felt.map, normalMap: tex.felt.normalMap, color: 0x6c665c });
    const brass = std({ map: tex.metal.map, roughnessMap: tex.metal.roughnessMap, color: 0x9a7a48, metalness: 0.85 });
    const stitch = std({ color: 0x3a1a1c });
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      if (!g.attributes.color) tint(g, 0xffffff, 0.1, 0);
      const me = new THREE.Mesh(g, m);
      me.position.set(x, y, z);
      me.castShadow = false;
      me.receiveShadow = false;
      me.frustumCulled = false;
      parent.add(me);
      return me;
    };
    // mitten + thumb + sleeve
    const palm = mesh(new THREE.SphereGeometry(0.026, 20, 14), skin, this.hand, 0.004, 0.004, 0.004);
    palm.scale.set(1.0, 0.78, 1.3);
    const thumb = mesh(new THREE.CapsuleGeometry(0.0085, 0.022, 4, 10), skin, this.hand, -0.02, 0.01, -0.006);
    thumb.rotation.set(1.2, 0, -0.5);
    const fingers = mesh(new THREE.CapsuleGeometry(0.012, 0.02, 4, 10), skin, this.hand, -0.004, -0.004, -0.028);
    fingers.rotation.set(0, 0, Math.PI / 2);
    mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.16, 14, 4), skin, this.hand, 0.04, -0.034, 0.078).rotation.set(1.05, 0, 0.6);
    const cuff = mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.14, 16, 2, true), sleeve, this.hand, 0.078, -0.07, 0.14);
    cuff.rotation.set(1.05, 0, 0.6);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const st = mesh(new THREE.BoxGeometry(0.0016, 0.008, 0.0016), stitch, this.hand, 0.044 + Math.cos(a) * 0.024, -0.038 + Math.sin(a) * 0.019, 0.086 + Math.sin(a) * 0.009);
      st.rotation.set(1.05, 0, 0.6 + a * 0.2);
    }
    // lantern hanging on two links
    mesh(new THREE.TorusGeometry(0.012, 0.0028, 6, 16), brass, this.pivot, 0, -0.008, 0).rotation.y = Math.PI / 2;
    mesh(new THREE.TorusGeometry(0.012, 0.0028, 6, 16), brass, this.pivot, 0, -0.026, 0);
    const body = new THREE.Group();
    body.position.y = -0.036;
    this.pivot.add(body);
    mesh(new THREE.ConeGeometry(0.036, 0.024, 8), brass, body, 0, -0.012, 0);
    mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.01, 8), brass, body, 0, -0.092, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.066, 5), brass, body, Math.cos(a) * 0.029, -0.056, Math.sin(a) * 0.029);
    }
    const glass = new THREE.MeshStandardMaterial({ color: 0xffb45a, transparent: true, opacity: 0.13, depthWrite: false, roughness: 0.05, emissive: 0xff8a20, emissiveIntensity: 0.35 });
    mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.064, 18, 1, true), glass, body, 0, -0.056, 0);
    mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.022, 10), skin, body, 0, -0.078, 0);
    this.flame = new THREE.Mesh(flameGeometry(), flameMaterial());
    this.flame.position.set(0, -0.065, 0);
    this.flame.scale.setScalar(0.028);
    this.flame.frustumCulled = false;
    body.add(this.flame);
    this.pivot.position.set(-0.006, -0.006, -0.026);
    this.pivot.scale.setScalar(0.86);
    this.hand.add(this.pivot);
    this.group.add(this.hand);
    this.group.visible = false;
  }

  impulse(v: number) {
    this.dipVel -= v * 0.05;
    this.velX += v * 0.4;
  }

  update(dt: number, lookDX: number, lookDY: number, localVel: THREE.Vector3, grounded: boolean, power: number, aspect: number, stepped: boolean) {
    const accel = localVel.clone().sub(this.lastVel).divideScalar(Math.max(dt, 1e-3));
    this.lastVel.copy(localVel);
    // pendulum driven by camera turning and body acceleration
    const fx = clamp(-accel.x * 0.12 + lookDX * 38, -9, 9);
    const fz = clamp(accel.z * 0.12 - localVel.y * 0.2, -9, 9);
    this.velX += (-this.swingX * 46 - this.velX * 2.6 + fx) * dt;
    this.velZ += (-this.swingZ * 46 - this.velZ * 2.6 + fz + lookDY * 26) * dt;
    this.swingX = clamp(this.swingX + this.velX * dt, -0.8, 0.8);
    this.swingZ = clamp(this.swingZ + this.velZ * dt, -0.6, 0.6);
    this.offset.x += clamp(lookDX * 0.12, -0.02, 0.02) - this.offset.x * Math.min(1, dt * 9);
    this.offset.y += clamp(-lookDY * 0.1, -0.02, 0.02) - this.offset.y * Math.min(1, dt * 9);
    this.dipVel += (-this.dip * 120 - this.dipVel * 13) * dt;
    this.dip += this.dipVel * dt;
    const speed = Math.hypot(localVel.x, localVel.z);
    if (grounded) this.bobT += dt * speed * 2.35;
    const k = grounded ? Math.min(1, speed / 4.5) : 0;
    const t = performance.now() / 1000;
    const bx = Math.sin(this.bobT) * 0.01 * k + Math.sin(t * 1.1) * 0.0015;
    const by = -Math.abs(Math.cos(this.bobT)) * 0.012 * k + Math.sin(t * 1.7) * 0.002;
    const side = Math.min(0.168, 0.094 * aspect);
    this.hand.position.set(side + this.offset.x + bx, -0.038 + this.offset.y + by + this.dip - clamp(localVel.y * 0.0025, -0.02, 0.02), -0.29);
    this.pivot.rotation.set(this.swingZ, 0, this.swingX);
    this.flame.scale.setScalar(0.014 + 0.017 * power);
    (this.flame.material as THREE.ShaderMaterial).uniforms.uPower.value = 0.3 + 0.7 * power;
    if (stepped) this.hand.rotation.set((Math.random() - 0.5) * 0.012, 0, (Math.random() - 0.5) * 0.012);
  }

  lanternWorld(out: THREE.Vector3) {
    this.group.updateWorldMatrix(true, true);
    return this.flame.getWorldPosition(out);
  }
}
