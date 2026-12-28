// GPGPU moth swarm: position/velocity simulated in half-float textures, wings animated in the vertex shader.
import * as THREE from "three";
import { mulberry32 } from "../math";

const W = 24;
const H = 16;

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Moths {
  readonly mesh: THREE.Mesh;
  private pos: THREE.WebGLRenderTarget[];
  private vel: THREE.WebGLRenderTarget[];
  private idx = 0;
  private initialized = false;
  private initPos: THREE.DataTexture;
  private quad: THREE.Mesh;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private velMat: THREE.ShaderMaterial;
  private posMat: THREE.ShaderMaterial;
  private drawUniforms: Record<string, THREE.IUniform>;

  constructor() {
    const rnd = mulberry32(77);
    const data = new Float32Array(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 4.5 + rnd() * 10;
      data.set([Math.sin(a) * r, rnd() * 16, Math.cos(a) * r, rnd()], i * 4);
    }
    this.initPos = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
    this.initPos.needsUpdate = true;
    const rt = () =>
      new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthBuffer: false });
    this.pos = [rt(), rt()];
    this.vel = [rt(), rt()];
    const common = {
      tPos: { value: null },
      tVel: { value: null },
      uDt: { value: 0 },
      uTime: { value: 0 },
      uA: { value: new THREE.Vector3() },
      uB: { value: new THREE.Vector3() },
      uR: { value: new THREE.Vector3(0, -99, 0) },
    };
    this.velMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(common),
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPos; uniform sampler2D tVel; uniform float uDt; uniform float uTime;
        uniform vec3 uA; uniform vec3 uB; uniform vec3 uR;
        varying vec2 vUv;
        void main() {
          vec4 P = texture2D(tPos, vUv);
          vec3 p = P.xyz; float s = P.w;
          vec3 v = texture2D(tVel, vUv).xyz;
          vec3 target = fract(s * 7.13) < 0.3 ? uA : uB;
          float orbit = 0.45 + fract(s * 3.7) * 1.1;
          target += orbit * vec3(sin(uTime * 1.3 + s * 40.0), sin(uTime * 1.9 + s * 23.0) * 0.55, cos(uTime * 1.1 + s * 31.0));
          vec3 to = target - p;
          float d = length(to);
          v += to / (d + 0.6) * uDt * 5.5;
          v += vec3(sin(p.y * 3.1 + uTime * 4.0 + s * 10.0), sin(p.z * 2.7 + uTime * 5.3 + s * 4.0), sin(p.x * 3.3 + uTime * 3.7 + s * 7.0)) * uDt * 6.0;
          vec3 r = p - uR; float rd = length(r);
          if (rd < 1.3) v += r / max(rd, 0.05) * uDt * 18.0;
          v *= exp(-uDt * 1.7);
          float sp = length(v);
          if (sp > 2.8) v *= 2.8 / sp;
          gl_FragColor = vec4(v, 1.0);
        }`,
    });
    this.posMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(common),
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPos; uniform sampler2D tVel; uniform float uDt;
        varying vec2 vUv;
        void main() {
          vec4 P = texture2D(tPos, vUv);
          vec3 v = texture2D(tVel, vUv).xyz;
          gl_FragColor = vec4(P.xyz + v * uDt, P.w);
        }`,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(tri, this.velMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    // two wings + body
    const wing = new Float32Array([0, 0, 0.025, 0.07, 0, 0.035, 0.055, 0, -0.035, 0, 0, -0.02, 0, 0, 0.025, 0.055, 0, -0.035, 0, 0, 0.025, -0.055, 0, -0.035, -0.07, 0, 0.035, 0, 0, -0.02, -0.055, 0, -0.035, 0, 0, 0.025]);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(wing, 3));
    const ref = new Float32Array(W * H * 2);
    for (let i = 0; i < W * H; i++) ref.set([i % W, Math.floor(i / W)], i * 2);
    g.setAttribute("aRef", new THREE.InstancedBufferAttribute(ref, 2));
    g.instanceCount = W * H;
    this.drawUniforms = {
      tPos: { value: this.initPos },
      tVel: { value: null },
      uTime: { value: 0 },
      uLantern: { value: new THREE.Vector3() },
      uLanternPower: { value: 1 },
    };
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.drawUniforms,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec2 aRef;
          uniform sampler2D tPos; uniform sampler2D tVel; uniform float uTime; uniform vec3 uLantern; uniform float uLanternPower;
          varying vec3 vC;
          void main() {
            vec4 P = texelFetch(tPos, ivec2(aRef), 0);
            vec3 v = texelFetch(tVel, ivec2(aRef), 0).xyz;
            vec3 f = normalize(v + vec3(0.001, 0.0, 0.002));
            vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
            vec3 u = cross(f, r);
            float flap = sin(floor(uTime * 24.0) * 1.9 + P.w * 60.0) * 1.1;
            vec3 l = position;
            float ax = abs(l.x);
            vec3 q = r * (sign(l.x) * ax * cos(flap)) + u * (ax * sin(flap)) + f * l.z;
            float scale = 0.7 + fract(P.w * 11.0) * 0.7;
            vec3 wp = P.xyz + q * scale;
            float d = distance(wp, uLantern);
            vC = vec3(0.035, 0.045, 0.08) + vec3(1.0, 0.55, 0.22) * uLanternPower * 0.9 / (1.0 + d * d * 2.0);
            vC *= 0.6 + 0.6 * fract(P.w * 5.0);
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC;
          void main() { gl_FragColor = vec4(vC, 1.0); }`,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  update(renderer: THREE.WebGLRenderer, dt: number, time: number, lantern: THREE.Vector3, gather: THREE.Vector3, repel: THREE.Vector3, power: number) {
    const src = this.idx;
    const dst = 1 - src;
    const prevTarget = renderer.getRenderTarget();
    const posTex = this.initialized ? this.pos[src].texture : this.initPos;
    for (const m of [this.velMat, this.posMat]) {
      m.uniforms.uDt.value = Math.min(dt, 0.033);
      m.uniforms.uTime.value = time;
      (m.uniforms.uA.value as THREE.Vector3).copy(lantern);
      (m.uniforms.uB.value as THREE.Vector3).copy(gather);
      (m.uniforms.uR.value as THREE.Vector3).copy(repel);
    }
    this.velMat.uniforms.tPos.value = posTex;
    this.velMat.uniforms.tVel.value = this.vel[src].texture;
    this.quad.material = this.velMat;
    renderer.setRenderTarget(this.vel[dst]);
    renderer.render(this.scene, this.cam);
    this.posMat.uniforms.tPos.value = posTex;
    this.posMat.uniforms.tVel.value = this.vel[dst].texture;
    this.quad.material = this.posMat;
    renderer.setRenderTarget(this.pos[dst]);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prevTarget);
    this.idx = dst;
    this.initialized = true;
    this.drawUniforms.tPos.value = this.pos[dst].texture;
    this.drawUniforms.tVel.value = this.vel[dst].texture;
    this.drawUniforms.uTime.value = time;
    (this.drawUniforms.uLantern.value as THREE.Vector3).copy(lantern);
    this.drawUniforms.uLanternPower.value = power;
  }

  dispose() {
    for (const t of [...this.pos, ...this.vel]) t.dispose();
  }
}
