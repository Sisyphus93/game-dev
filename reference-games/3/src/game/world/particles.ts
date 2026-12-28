import * as THREE from "three";
import { rng, TAU } from "../core/math";
import { GI_GLSL, shared } from "../render/materials";

const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

/** Chaff, dust, pollen, ash: an endless field wrapped around the camera. Writes depth so it bokehs. */
export class Motes {
  mesh: THREE.Mesh;
  private m: THREE.ShaderMaterial;
  constructor(o: { count: number; box: THREE.Vector3; drift: THREE.Vector3; size: number; albedo: THREE.Color; sun: number }) {
    const g = quad(),
      r = rng(55),
      s = new Float32Array(o.count * 4);
    for (let i = 0; i < s.length; i++) s[i] = r();
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(s, 4));
    g.instanceCount = o.count;
    this.m = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uCam: { value: new THREE.Vector3() },
        uT: { value: 0 },
        uBox: { value: o.box },
        uDrift: { value: o.drift },
        uSize: { value: o.size },
        uAlb: { value: o.albedo },
        uSun: { value: new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3() },
        uSunK: { value: o.sun },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; uniform vec3 uCam, uBox, uDrift, uSun, uSunDir, uAlb; uniform float uT, uSize, uSunK; varying vec2 vQ; varying vec3 vC;
        ${GI_GLSL}
        void main(){
          vec3 p = aSeed.xyz * uBox + uDrift * uT * (0.5 + aSeed.w) + 0.35 * vec3(sin(uT * 0.7 + aSeed.y * 40.0), sin(uT * 0.9 + aSeed.z * 40.0), cos(uT * 0.6 + aSeed.x * 40.0));
          p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float s = uSize * (0.4 + 1.2 * aSeed.w * aSeed.w) * smoothstep(0.35, 1.1, -mv.z);
          float a = aSeed.x * 6.28 + uT * (aSeed.y - 0.5) * 3.0; float k = 0.45 + 0.55 * abs(sin(uT * 1.7 + aSeed.z * 20.0));
          vec2 q = position.xy * vec2(1.0, k); q = vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
          mv.xy += q * s; gl_Position = projectionMatrix * mv; vQ = position.xy;
          giFetch(p);
          float ct = max(dot(normalize(p - uCam), uSunDir), 0.0);
          vC = uAlb * (vec3(giR_.w, giG_.w, giB_.w) * uGiGain * 0.31831 + uSun * uSunK * (0.05 + 0.5 * pow(ct, 6.0)));
        }`,
      fragmentShader: /* glsl */ `varying vec2 vQ; varying vec3 vC; void main(){ if (dot(vQ, vQ) > 1.0) discard; gl_FragColor = vec4(vC, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(g, this.m);
    this.mesh.frustumCulled = false;
  }
  update(cam: THREE.Vector3, t: number, sun: THREE.DirectionalLight) {
    const u = this.m.uniforms;
    u.uCam.value.copy(cam);
    u.uT.value = t;
    u.uSun.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity);
    u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.m.dispose();
  }
}

export interface PuffOpts {
  p: THREE.Vector3;
  n?: number;
  spread?: number;
  up?: number;
  out?: number;
  life?: number;
  size?: number;
  color?: [number, number, number];
  dir?: THREE.Vector3;
  alpha?: number;
}

/** Ballistic GPU particles in a ring buffer: chaff kicked up on landing, wax crumbs, knock dust. */
export class Puffs {
  mesh: THREE.Mesh;
  private readonly N = 384;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private c: THREE.InstancedBufferAttribute;
  private head = 0;
  private r = rng(8);
  private m: THREE.ShaderMaterial;
  t = 0;
  constructor() {
    const g = quad();
    const mk = () => new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.a = mk();
    this.b = mk();
    this.c = mk();
    for (let i = 0; i < this.N; i++) this.a.setW(i, -100);
    g.setAttribute("aP", this.a);
    g.setAttribute("aV", this.b);
    g.setAttribute("aC", this.c);
    g.instanceCount = this.N;
    this.m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...shared, uT: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aP, aV, aC; uniform float uT; varying vec2 vQ; varying vec4 vC; varying float vS;
        ${GI_GLSL}
        void main(){
          float life = max(aV.w, 0.01), age = (uT - aP.w) / life; vQ = position.xy; vS = fract(aP.x * 7.3 + aP.z * 3.1);
          if (age < 0.0 || age >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec4(0.0); return; }
          float t = uT - aP.w, k = 3.2; vec3 p = aP.xyz + aV.xyz * (1.0 - exp(-k * t)) / k + vec3(0.0, 0.12 * t, 0.0);
          float grit = step(aC.w, 0.0); float s = mix(aC.w * (0.5 + 1.7 * sqrt(age)), -aC.w, grit);
          p.y -= grit * 3.4 * t * t;
          vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * s; gl_Position = projectionMatrix * mv;
          giFetch(p); vC = vec4(aC.rgb * (vec3(giR_.w, giG_.w, giB_.w) * uGiGain * 0.31831 * 1.25 + 0.01), mix((1.0 - age) * (1.0 - age) * 0.5, 1.0, grit));
        }`,
      fragmentShader: /* glsl */ `varying vec2 vQ; varying vec4 vC; varying float vS;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
        void main(){ float d = length(vQ); float a = vC.a > 0.99 ? step(d, 0.8) : smoothstep(1.0, 0.1, d + (n(vQ * 2.6 + vS * 50.0) - 0.5) * 0.9) * vC.a; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, a); }`,
    });
    this.mesh = new THREE.Mesh(g, this.m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  /** negative size makes hard grit that falls, positive makes soft dust that hangs */
  emit(o: PuffOpts) {
    const r = this.r,
      col = o.color ?? [0.55, 0.45, 0.3];
    for (let i = 0; i < (o.n ?? 8); i++) {
      const k = this.head;
      this.head = (this.head + 1) % this.N;
      const a = r() * TAU,
        s = Math.sqrt(r()) * (o.spread ?? 0.3),
        v = (o.out ?? 1) * (0.4 + r());
      this.a.setXYZW(k, o.p.x + Math.cos(a) * s, o.p.y + r() * 0.08, o.p.z + Math.sin(a) * s, this.t);
      this.b.setXYZW(k, Math.cos(a) * v + (o.dir?.x ?? 0), (o.up ?? 0.6) * (0.3 + r()) + (o.dir?.y ?? 0), Math.sin(a) * v + (o.dir?.z ?? 0), (o.life ?? 0.9) * (0.6 + 0.7 * r()));
      const f = 0.75 + r() * 0.5;
      this.c.setXYZW(k, col[0] * f, col[1] * f, col[2] * f, (o.size ?? 0.22) * (0.6 + 0.8 * r()));
    }
    this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }
  update(t: number) {
    this.t = t;
    this.m.uniforms.uT.value = t;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.m.dispose();
  }
}

/** Rigging thread: thin cylinders re-aimed every frame between two live points. */
export class Strings {
  private list: { a: () => THREE.Vector3; b: () => THREE.Vector3 }[] = [];
  mesh: THREE.InstancedMesh | null = null;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private d = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private s = new THREE.Vector3();
  private mid = new THREE.Vector3();
  add(a: () => THREE.Vector3, b: () => THREE.Vector3) {
    this.list.push({ a, b });
  }
  build(mat: THREE.Material) {
    if (!this.list.length) return null;
    const g = new THREE.CylinderGeometry(0.014, 0.014, 1, 5, 1, true);
    g.deleteAttribute("uv");
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 4).fill(1), 4));
    this.mesh = new THREE.InstancedMesh(g, mat, this.list.length);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.update();
    return this.mesh;
  }
  update() {
    if (!this.mesh) return;
    this.list.forEach((l, i) => {
      const a = l.a(),
        b = l.b();
      this.d.subVectors(b, a);
      const len = this.d.length();
      this.q.setFromUnitVectors(this.up, this.d.divideScalar(len || 1));
      this.mid.addVectors(a, b).multiplyScalar(0.5);
      this.mesh!.setMatrixAt(i, this.m.compose(this.mid, this.q, this.s.set(1, len, 1)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
