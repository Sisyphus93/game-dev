/**
 * The bees. Positions and velocities live in a pair of float textures and are
 * integrated on the GPU at 24 fps (they are shot on ones: nothing else in the
 * film moves that smoothly). The CPU only writes where each bee would like to be.
 */
import * as THREE from "three";
import { rng, TAU } from "../core/math";
import { Blit, FS_VERT } from "../render/textures";
import { GI_GLSL, shared } from "../render/materials";
import { merge, paint, sphere } from "../world/geo";

const SIM = /* glsl */ `
layout(location = 0) out vec4 oP; layout(location = 1) out vec4 oV;
varying vec2 vUv; uniform sampler2D tP, tV, tT; uniform float uDt, uT; uniform vec4 uBlast;
vec3 h33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
void main(){
  vec4 p = texture(tP, vUv), v = texture(tV, vUv), g = texture(tT, vUv);
  float id = fract(sin(dot(vUv, vec2(127.1, 311.7))) * 43758.5453), R = abs(g.w);
  float seg = floor(uT * (1.1 + id * 1.4) + id * 9.0);
  vec3 r = h33(vec3(vUv * 971.0, seg)) * 2.0 - 1.0;
  r = normalize(r + 1e-4) * pow(fract(id * 37.0 + seg * 0.377), 0.45);
  vec3 d = g.xyz + r * R - p.xyz; float D = length(d);
  vec3 a = d * (D > 3.0 ? 34.0 / D : 15.0);
  a += (h33(vec3(vUv * 531.0, floor(uT * 24.0))) - 0.5) * (14.0 + 22.0 * min(R, 1.0));
  vec3 b = p.xyz - uBlast.xyz; a += normalize(b + 1e-4) * uBlast.w * exp(-dot(b, b) * 0.35);
  v.xyz = (v.xyz + a * uDt) * exp(-uDt * 3.4);
  float s = length(v.xyz), mx = D > 5.0 ? 15.0 : 5.5; if (s > mx) v.xyz *= mx / s;
  p.xyz += v.xyz * uDt; p.w = mix(p.w, g.w < 0.0 ? 0.0 : 1.0, 0.16);
  oP = p; oV = v;
}`;

export interface BeeGroup {
  start: number;
  n: number;
}

export class Swarm {
  readonly side: number;
  readonly count: number;
  private rt: THREE.WebGLRenderTarget[];
  private flip = 0;
  private tgt: Float32Array<ArrayBuffer>;
  private tex: THREE.DataTexture;
  private sim: THREE.ShaderMaterial;
  private blit = new Blit();
  private used = 0;
  private mat: THREE.ShaderMaterial;
  mesh: THREE.Mesh;
  private rnd = rng(66);
  blast = new THREE.Vector4();

  constructor(
    private r: THREE.WebGLRenderer,
    side: number,
  ) {
    this.side = side;
    this.count = side * side;
    const type = r.extensions.has("EXT_color_buffer_float") ? THREE.FloatType : THREE.HalfFloatType;
    this.rt = [0, 1].map(() => new THREE.WebGLRenderTarget(side, side, { count: 2, type, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));
    this.tgt = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) this.tgt[i * 4 + 3] = -0.1;
    this.tex = new THREE.DataTexture(this.tgt, side, side, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    this.sim = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FS_VERT,
      fragmentShader: SIM,
      uniforms: { tP: { value: null }, tV: { value: null }, tT: { value: this.tex }, uDt: { value: 1 / 24 }, uT: { value: 0 }, uBlast: { value: this.blast } },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    // a felt body and two acetate wings, about 1.3 cm at table scale
    const body = sphere(1, 7, 5);
    body.scale(0.036, 0.032, 0.068);
    paint(body, (_x, _y, z) => (z > 0.034 ? [0.05, 0.035, 0.02] : Math.sin(z * 175) > 0.1 ? [0.62, 0.33, 0.05] : [0.03, 0.022, 0.016]));
    const wing = (s: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.026, 0.02, s * 0.085, 0.034, -0.005, s * 0.07, 0.03, -0.06, s * 0.015, 0.026, -0.03], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      return paint(g, [0.5, 0.48, 0.42]);
    };
    const geo = merge([body, wing(1), wing(-1)]);
    const ig = new THREE.InstancedBufferGeometry();
    ig.setAttribute("position", geo.getAttribute("position"));
    ig.setAttribute("normal", geo.getAttribute("normal"));
    ig.setAttribute("color", geo.getAttribute("color"));
    ig.setIndex(geo.index);
    const wingFlag = new Float32Array(geo.getAttribute("position").count);
    for (let i = wingFlag.length - 8; i < wingFlag.length; i++) wingFlag[i] = i < wingFlag.length - 4 ? 1 : -1;
    ig.setAttribute("aWing", new THREE.BufferAttribute(wingFlag, 1));
    const ref = new Float32Array(this.count * 2);
    for (let i = 0; i < this.count; i++) {
      ref[i * 2] = i % side;
      ref[i * 2 + 1] = Math.floor(i / side);
    }
    ig.setAttribute("aRef", new THREE.InstancedBufferAttribute(ref, 2));
    ig.instanceCount = this.count;
    this.mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, tP: { value: null }, tV: { value: null }, uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
        attribute vec4 color; attribute float aWing; attribute vec2 aRef; uniform sampler2D tP, tV; uniform float uT; uniform vec3 uSun, uSunDir; varying vec3 vC; varying float vW;
        ${GI_GLSL}
        void main(){
          vec4 p = texelFetch(tP, ivec2(aRef), 0); vec3 v = texelFetch(tV, ivec2(aRef), 0).xyz;
          float h = fract(sin(dot(aRef, vec2(12.9898, 78.233))) * 43758.5453);
          if (p.w < 0.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec3(0.0); vW = 0.0; return; }
          vec3 f = normalize(v + vec3(0.02, 0.0, 0.01)); f.y *= 0.5; f = normalize(f);
          vec3 s = normalize(cross(vec3(0.0, 1.0, 0.0), f)), u = cross(f, s);
          vec3 q = position;
          float flap = (fract(h * 17.0 + uT * 24.0 * 0.4142) - 0.35) * 1.9;
          q.y += abs(q.x) * flap * abs(aWing);
          q *= p.w * (0.85 + 0.35 * h);
          vec3 w = p.xyz + s * q.x + u * q.y + f * q.z, n = s * normal.x + u * normal.y + f * normal.z;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
          giFetch(w); vC = color.rgb * (giIrr(n) + uSun * max(dot(n, uSunDir), 0.0) * 0.45) * 0.31831 * 1.3; vW = abs(aWing);
        }`,
      fragmentShader: /* glsl */ `varying vec3 vC; varying float vW;
        void main(){ if (vW > 0.5 && fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25))) < 0.5) discard; gl_FragColor = vec4(vC, 1.0); }`,
    });
    this.mesh = new THREE.Mesh(ig, this.mat);
    this.mesh.frustumCulled = false;
    this.seed();
  }

  /** start every bee somewhere sane instead of the origin */
  private seed() {
    const clearA = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FS_VERT,
      fragmentShader: `layout(location = 0) out vec4 a; layout(location = 1) out vec4 b; varying vec2 vUv; uniform sampler2D tT; void main(){ vec4 t = texture(tT, vUv); a = vec4(t.xyz + (vec3(fract(vUv.x * 91.7), fract(vUv.y * 47.3), fract(vUv.x * 13.1 + vUv.y * 77.0)) - 0.5) * 2.0 * abs(t.w), 0.0); b = vec4(0.0); }`,
      uniforms: { tT: { value: this.tex } },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this.blit.run(this.r, clearA, this.rt[0]);
    this.blit.run(this.r, clearA, this.rt[1]);
    this.r.setRenderTarget(null);
    clearA.dispose();
  }

  release() {
    this.used = 0;
    for (let i = 0; i < this.count; i++) this.tgt[i * 4 + 3] = -0.1;
    this.tex.needsUpdate = true;
  }
  /** settle freshly assigned groups in place, used on stage load */
  snap() {
    this.tex.needsUpdate = true;
    this.seed();
  }

  /** share: fraction of the hive's population this group may claim */
  group(share: number): BeeGroup {
    const n = Math.min(this.count - this.used, Math.max(4, Math.round(this.count * share)));
    const g = { start: this.used, n };
    this.used += n;
    return g;
  }
  /** everyone hovers inside one ball; negative radius shrinks them out of sight */
  ball(g: BeeGroup, p: THREE.Vector3, r: number) {
    for (let i = g.start; i < g.start + g.n; i++) {
      const o = i * 4;
      this.tgt[o] = p.x;
      this.tgt[o + 1] = p.y;
      this.tgt[o + 2] = p.z;
      this.tgt[o + 3] = r;
    }
    this.tex.needsUpdate = true;
  }
  /** individual perches */
  each(g: BeeGroup, f: (i: number, out: THREE.Vector4) => void) {
    const v = new THREE.Vector4();
    for (let i = 0; i < g.n; i++) {
      const o = (g.start + i) * 4;
      f(i, v);
      this.tgt[o] = v.x;
      this.tgt[o + 1] = v.y;
      this.tgt[o + 2] = v.z;
      this.tgt[o + 3] = v.w;
    }
    this.tex.needsUpdate = true;
  }
  disc(rMax: number) {
    const a = this.rnd() * TAU,
      r = Math.sqrt(this.rnd()) * rMax;
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  }

  tick(t: number, sun: THREE.DirectionalLight) {
    const a = this.rt[this.flip],
      b = this.rt[1 - this.flip];
    this.sim.uniforms.tP.value = a.textures[0];
    this.sim.uniforms.tV.value = a.textures[1];
    this.sim.uniforms.uT.value = t;
    this.blit.run(this.r, this.sim, b);
    this.r.setRenderTarget(null);
    this.flip = 1 - this.flip;
    this.blast.w *= 0.72;
    const u = this.mat.uniforms;
    u.tP.value = b.textures[0];
    u.tV.value = b.textures[1];
    u.uT.value = t;
    u.uSun.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity);
    u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
  }
  dispose() {
    this.rt.forEach((x) => x.dispose());
    this.tex.dispose();
    this.sim.dispose();
    this.mat.dispose();
    this.mesh.geometry.dispose();
  }
}
