// GPU particle systems: analytic bursts (ring buffer), wrapping dust motes and candle embers.
import * as THREE from "three";
import { mulberry32 } from "../math";

export interface BurstOpts {
  count: number;
  color: THREE.ColorRepresentation;
  speed?: number;
  spread?: number;
  life?: number;
  size?: number;
  gravity?: number;
  drag?: number;
  up?: number;
  intensity?: number;
  dir?: THREE.Vector3;
}

const BURST_VERT = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aVel;
attribute vec4 aData;
attribute vec4 aColor;
uniform float uTime;
uniform float uScale;
varying vec4 vColor;
void main() {
  float age = uTime - aData.x;
  if (age < 0.0 || age > aData.y || aData.y <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float drag = max(0.01, aColor.a);
  float k = (1.0 - exp(-drag * age)) / drag;
  vec3 p = aStart + aVel * k + vec3(0.0, -aData.w, 0.0) * age * age * 0.5;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float t = age / aData.y;
  gl_PointSize = min(64.0, aData.z * uScale / max(0.1, -mv.z) * (1.0 - t * 0.5));
  vColor = vec4(aColor.rgb, smoothstep(0.0, 0.06, t) * (1.0 - t));
}`;

const BURST_FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * smoothstep(0.25, 0.0, d));
}`;

class Pool {
  readonly points: THREE.Points;
  private cursor = 0;
  private attrs: THREE.BufferAttribute[];

  constructor(
    private size: number,
    additive: boolean,
    uniforms: { uTime: { value: number }; uScale: { value: number } },
  ) {
    const g = new THREE.BufferGeometry();
    const mk = (name: string, n: number) => {
      const a = new THREE.BufferAttribute(new Float32Array(size * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(size * 3), 3));
    this.attrs = [mk("aStart", 3), mk("aVel", 3), mk("aData", 4), mk("aColor", 4)];
    const m = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: BURST_VERT,
      fragmentShader: BURST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, time: number, life: number, size: number, gravity: number, color: THREE.Color, drag: number) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.size;
    const [s, vel, data, col] = this.attrs;
    s.setXYZ(i, p.x, p.y, p.z);
    vel.setXYZ(i, v.x, v.y, v.z);
    data.setXYZW(i, time, life, size, gravity);
    col.setXYZW(i, color.r, color.g, color.b, drag);
    for (const a of this.attrs) a.needsUpdate = true;
  }
}

export class Particles {
  readonly group = new THREE.Group();
  private uniforms = { uTime: { value: 0 }, uScale: { value: 800 } };
  private glow: Pool;
  private dust: Pool;
  private rnd = mulberry32(3);
  private motes: THREE.Points;
  private moteUniforms: Record<string, THREE.IUniform>;

  constructor(emberSources: THREE.Vector3[]) {
    this.glow = new Pool(2500, true, this.uniforms);
    this.dust = new Pool(2000, false, this.uniforms);
    this.group.add(this.glow.points, this.dust.points);

    // ambient motes drifting around the camera, catching lantern light
    const N = 1600;
    const seeds = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) seeds[i] = this.rnd();
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
    this.moteUniforms = {
      uTime: this.uniforms.uTime,
      uScale: this.uniforms.uScale,
      uCenter: { value: new THREE.Vector3() },
      uLantern: { value: new THREE.Vector3() },
      uLanternColor: { value: new THREE.Color(1, 0.55, 0.2) },
    };
    this.motes = new THREE.Points(
      mg,
      new THREE.ShaderMaterial({
        uniforms: this.moteUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uTime; uniform float uScale; uniform vec3 uCenter; uniform vec3 uLantern; uniform vec3 uLanternColor;
          varying vec3 vC;
          void main() {
            vec3 box = vec3(16.0, 10.0, 16.0);
            vec3 p = position * box + vec3(sin(uTime * 0.21 + position.y * 9.0) * 0.6, -uTime * 0.07 + sin(uTime * 0.6 + position.x * 20.0) * 0.15, cos(uTime * 0.17 + position.z * 11.0) * 0.6);
            p = mod(p - uCenter + box * 0.5, box) - box * 0.5 + uCenter;
            vec4 mv = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            float d = distance(p, uLantern);
            vC = vec3(0.05, 0.065, 0.11) + uLanternColor * 0.9 / (1.0 + d * d * 1.4);
            gl_PointSize = min(14.0, (0.012 + position.x * 0.016) * uScale / max(0.3, -mv.z));
            vC *= smoothstep(0.5, 1.8, -mv.z);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            gl_FragColor = vec4(vC * smoothstep(0.5, 0.1, d), 1.0);
          }`,
      }),
    );
    this.motes.frustumCulled = false;
    this.group.add(this.motes);

    // rising embers above every candle
    const per = 5;
    const ember = new Float32Array(emberSources.length * per * 3);
    const eseed = new Float32Array(emberSources.length * per);
    emberSources.forEach((s, i) => {
      for (let k = 0; k < per; k++) {
        ember.set([s.x, s.y, s.z], (i * per + k) * 3);
        eseed[i * per + k] = this.rnd() * 10;
      }
    });
    const eg = new THREE.BufferGeometry();
    eg.setAttribute("position", new THREE.BufferAttribute(ember, 3));
    eg.setAttribute("aSeed", new THREE.BufferAttribute(eseed, 1));
    const embers = new THREE.Points(
      eg,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute float aSeed; uniform float uTime; uniform float uScale; varying float vA;
          void main() {
            float t = fract(uTime * (0.22 + fract(aSeed) * 0.2) + aSeed);
            vec3 p = position + vec3(sin(uTime * 2.1 + aSeed * 5.0) * 0.12 * t, t * 1.3 - 0.05, cos(uTime * 1.7 + aSeed * 3.0) * 0.12 * t);
            vec4 mv = viewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = min(8.0, 0.022 * uScale / max(0.2, -mv.z) * (1.0 - t));
            vA = (1.0 - t) * smoothstep(0.0, 0.15, t) * step(0.55, fract(aSeed * 7.3));
          }`,
        fragmentShader: /* glsl */ `
          varying float vA;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            gl_FragColor = vec4(vec3(4.0, 1.4, 0.3) * vA * smoothstep(0.5, 0.0, d), 1.0);
          }`,
      }),
    );
    embers.frustumCulled = false;
    this.group.add(embers);
  }

  burst(at: THREE.Vector3, o: BurstOpts, additive = true) {
    const color = new THREE.Color(o.color).multiplyScalar(o.intensity ?? (additive ? 3 : 1));
    const pool = additive ? this.glow : this.dust;
    const p = new THREE.Vector3();
    const v = new THREE.Vector3();
    const speed = o.speed ?? 2;
    for (let i = 0; i < o.count; i++) {
      const u = this.rnd() * 2 - 1;
      const a = this.rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      v.set(Math.cos(a) * r, u, Math.sin(a) * r).multiplyScalar(speed * (0.35 + this.rnd() * 0.65));
      v.y += o.up ?? 0;
      if (o.dir) v.addScaledVector(o.dir, speed);
      const s = o.spread ?? 0.15;
      p.set(at.x + (this.rnd() - 0.5) * s, at.y + (this.rnd() - 0.5) * s * 0.5, at.z + (this.rnd() - 0.5) * s);
      pool.emit(p, v, this.uniforms.uTime.value, (o.life ?? 1) * (0.6 + this.rnd() * 0.6), (o.size ?? 0.05) * (0.6 + this.rnd() * 0.8), o.gravity ?? 3, color, o.drag ?? 2);
    }
  }

  update(time: number, camera: THREE.PerspectiveCamera, viewportHeight: number, lantern: THREE.Vector3, lanternPower: number) {
    this.uniforms.uTime.value = time;
    this.uniforms.uScale.value = viewportHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    (this.moteUniforms.uCenter.value as THREE.Vector3).copy(camera.position);
    (this.moteUniforms.uLantern.value as THREE.Vector3).copy(lantern);
    (this.moteUniforms.uLanternColor.value as THREE.Color).setRGB(1, 0.55, 0.2).multiplyScalar(lanternPower);
  }
}
