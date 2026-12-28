// Film pipeline: HDR scene → SSAO → volumetric raymarch → thin-lens bokeh DOF → bloom →
// ACES + custom 3D film LUT, optical vignette, grain.
import * as THREE from "three";
import { GOBO_GLSL, shared } from "./materials";

export interface Quality {
  name: "high" | "medium" | "low";
  pixelRatio: number;
  samples: number;
  ssao: boolean;
  fogSteps: number;
  dofRadStep: number;
  shadowSize: number;
  lanternShadow: boolean;
}

export const QUALITY: Record<Quality["name"], Quality> = {
  high: { name: "high", pixelRatio: 1.35, samples: 4, ssao: true, fogSteps: 36, dofRadStep: 0.55, shadowSize: 2048, lanternShadow: true },
  medium: { name: "medium", pixelRatio: 1, samples: 2, ssao: true, fogSteps: 24, dofRadStep: 0.8, shadowSize: 1536, lanternShadow: false },
  low: { name: "low", pixelRatio: 0.75, samples: 0, ssao: false, fogSteps: 14, dofRadStep: 1.2, shadowSize: 1024, lanternShadow: false },
};

export interface PostParams {
  time: number;
  focus: number;
  focalLength: number;
  fNumber: number;
  sensorHeight: number;
  exposure: number;
  dread: number;
  hurt: number;
  fade: number;
  bloom: number;
  fogColor: THREE.Color;
  fogDensity: number;
  moonColor: THREE.Color;
  lightPos: THREE.Vector3[];
  lightColor: THREE.Color[];
  spotPos: THREE.Vector3;
  spotDir: THREE.Vector3;
  spotColor: THREE.Color;
  spotCos: number;
  moon: THREE.DirectionalLight;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH_GLSL = /* glsl */ `
uniform mat4 uProjInv;
uniform float uNear;
uniform float uFar;
float linDepth(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
vec3 viewPos(vec2 uv, float d) { vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

const SSAO_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uProjScale;
uniform float uAspect;
varying vec2 vUv;
${DEPTH_GLSL}
vec3 at(vec2 uv) { return viewPos(uv, texture2D(tDepth, uv).x); }
void main() {
  float d = texture2D(tDepth, vUv).x;
  if (d >= 0.999999) { gl_FragColor = vec4(1.0, uFar, 0.0, 1.0); return; }
  vec3 p = viewPos(vUv, d);
  vec3 r = at(vUv + vec2(uTexel.x, 0.0)) - p; vec3 l = p - at(vUv - vec2(uTexel.x, 0.0));
  vec3 u = at(vUv + vec2(0.0, uTexel.y)) - p; vec3 b = p - at(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(r.z) < abs(l.z) ? r : l;
  vec3 dy = abs(u.z) < abs(b.z) ? u : b;
  vec3 n = normalize(cross(dx, dy));
  float radius = 0.42;
  float rUv = min(0.09, radius * uProjScale / -p.z);
  float a0 = ign(gl_FragCoord.xy) * 6.2831;
  float occ = 0.0;
  for (int i = 0; i < 11; i++) {
    float fi = float(i) + 0.5;
    float a = a0 + fi * 2.399963;
    vec2 uv2 = vUv + vec2(cos(a) / uAspect, sin(a)) * sqrt(fi / 11.0) * rUv;
    vec3 v = at(uv2) - p;
    float vv = dot(v, v);
    float vn = dot(v, n) - 0.01 - 0.0015 * (-p.z);
    float f = max(radius * radius - vv, 0.0) / (radius * radius);
    occ += f * f * f * max(vn / (vv + 0.012), 0.0);
  }
  gl_FragColor = vec4(clamp(1.0 - occ * 0.2, 0.0, 1.0), -p.z, 0.0, 1.0);
}`;

const FOG_FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tDepth;
uniform sampler2D tShadow;
uniform float uShadowOn;
uniform mat4 uShadowMatrix;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
uniform vec3 uMoonColor;
uniform vec3 uLightPos[6];
uniform vec3 uLightColor[6];
uniform vec3 uSpotPos;
uniform vec3 uSpotDir;
uniform vec3 uSpotColor;
uniform float uSpotCos;
uniform float uDensity;
uniform float uTime;
varying vec2 vUv;
${DEPTH_GLSL}
${GOBO_GLSL}
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float shadowAt(vec3 p) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(p, 1.0);
  sc.xyz /= sc.w;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  return step(sc.z - 0.002, unpackRGBAToDepth(texture2D(tShadow, sc.xy)));
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
void main() {
  float d = texture2D(tDepth, vUv).x;
  vec3 wp = (uCamWorld * vec4(viewPos(vUv, d), 1.0)).xyz;
  vec3 rd = wp - uCamPos;
  float len = length(rd);
  rd /= len;
  float tmax = min(len, 46.0);
  float stepL = tmax / float(STEPS);
  float t = stepL * ign(gl_FragCoord.xy);
  vec3 S = vec3(0.0);
  float T = 1.0;
  float phaseM = hg(dot(rd, uMoonDir), 0.5) * 4.0 + 0.12;
  vec3 drift = vec3(uTime * 0.12, -uTime * 0.025, uTime * 0.07);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = uCamPos + rd * t;
    float n = vnoise(p * 0.3 + drift);
    float n2 = vnoise(p * 1.05 - drift * 1.7);
    float low = exp(-max(p.y + 0.95, 0.0) * 1.9);
    float height = exp(-max(p.y, 0.0) * 0.09);
    float dens = uDensity * ((0.35 + 0.65 * height) * (0.35 + n * 1.3) + low * 2.6 * smoothstep(0.32, 0.72, n * 0.6 + n2 * 0.4));
    vec3 L = uFogColor * (0.7 + 0.6 * n);
    L += uMoonColor * phaseM * shadowAt(p) * windowGobo(p);
    for (int j = 0; j < 6; j++) {
      vec3 l = uLightPos[j] - p;
      L += uLightColor[j] / (1.0 + dot(l, l) * 2.2);
    }
    vec3 s = p - uSpotPos;
    float sd = length(s);
    float ca = dot(s / max(sd, 0.001), uSpotDir);
    float cone = smoothstep(uSpotCos - 0.01, uSpotCos + 0.035, ca);
    L += uSpotColor * cone / (1.0 + sd * sd * 0.025) * (0.6 + n2 * 0.8) * (1.0 + cone * 1.5 / max(dens * 14.0, 0.25));
    float tr = exp(-dens * stepL);
    S += T * (1.0 - tr) * L;
    T *= tr;
    t += stepL;
  }
  gl_FragColor = vec4(S, T);
}`;

const COMPOSE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform sampler2D tFog;
uniform vec2 uHalfRes;
uniform float uUseAO;
uniform float uFocus;
uniform float uFocal;
uniform float uFNumber;
uniform float uSensorH;
uniform float uHeight;
uniform float uMaxCoc;
varying vec2 vUv;
${DEPTH_GLSL}
void main() {
  vec3 col = texture2D(tScene, vUv).rgb;
  float d = texture2D(tDepth, vUv).x;
  float z = linDepth(d);
  vec2 hp = vUv * uHalfRes - 0.5;
  vec2 base = floor(hp);
  vec2 f = hp - base;
  float aoSum = 0.0; float wSum = 0.0; vec4 fog = vec4(0.0);
  for (int j = 0; j < 2; j++) {
    for (int i = 0; i < 2; i++) {
      vec2 uv = (base + vec2(float(i), float(j)) + 0.5) / uHalfRes;
      vec2 a = texture2D(tAO, uv).xy;
      float bw = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
      float w = bw / (0.08 + abs(a.y - z) * uUseAO) + 1e-5;
      aoSum += a.x * w;
      fog += texture2D(tFog, uv) * w;
      wSum += w;
    }
  }
  float ao = mix(1.0, aoSum / wSum, uUseAO);
  fog /= wSum;
  col *= ao;
  col = col * fog.a + fog.rgb;
  // thin-lens circle of confusion on a large-format sensor (1 world unit = 100 mm diorama scale)
  float S = uFocus * 100.0;
  float D = z * 100.0;
  float A = uFocal / uFNumber;
  float cocMM = A * uFocal * (D - S) / (D * max(S - uFocal, 1.0));
  float coc = cocMM / uSensorH * uHeight * 0.3;
  coc = clamp(coc, -uMaxCoc, uMaxCoc);
  if (coc > 0.0) coc *= smoothstep(0.1, 0.95, (D - S) / S);
  else coc *= smoothstep(0.06, 0.45, (S - D) / S);
  if (z < 0.6) coc *= 0.1;
  gl_FragColor = vec4(col, coc / uMaxCoc);
}`;

const DOWN_COC_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 a = texture2D(tInput, vUv + uTexel * vec2(-0.5, -0.5));
  vec4 b = texture2D(tInput, vUv + uTexel * vec2(0.5, -0.5));
  vec4 c = texture2D(tInput, vUv + uTexel * vec2(-0.5, 0.5));
  vec4 d = texture2D(tInput, vUv + uTexel * vec2(0.5, 0.5));
  float coc = min(min(a.a, b.a), min(c.a, d.a));
  if (coc > -0.03) coc = (a.a + b.a + c.a + d.a) * 0.25;
  gl_FragColor = vec4((a.rgb + b.rgb + c.rgb + d.rgb) * 0.25, coc);
}`;

const DOF_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uMax;
varying vec2 vUv;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 c = texture2D(tInput, vUv);
  float centerSize = abs(c.a) * uMax;
  vec3 color = c.rgb;
  float tot = 1.0;
  float radius = RAD_STEP;
  float ang = ign(gl_FragCoord.xy) * 6.2831;
  float cover = 0.0;
  for (int i = 0; i < 160; i++) {
    if (radius >= uMax) break;
    ang += 2.39996323;
    vec4 s = texture2D(tInput, vUv + vec2(cos(ang), sin(ang)) * uTexel * radius);
    float size = abs(s.a) * uMax;
    if (s.a > c.a) size = clamp(size, 0.0, centerSize * 2.0);
    float m = smoothstep(radius - 0.5, radius + 0.5, size);
    vec3 sc = s.rgb * (1.0 + max(0.0, max(s.r, max(s.g, s.b)) - 1.2) * 0.35 * m);
    color += mix(color / tot, sc, m);
    tot += 1.0;
    if (s.a < -0.04) cover = max(cover, m * size);
    radius += RAD_STEP / radius;
  }
  gl_FragColor = vec4(color / tot, max(centerSize, cover) / uMax);
}`;

const BLOOM_DOWN_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 s(vec2 o) { return max(texture2D(tInput, vUv + uTexel * o).rgb, 0.0); }
void main() {
  vec3 c = s(vec2(0.0)) * 0.125;
  c += (s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) * 0.125;
  c += (s(vec2(-2.0, -2.0)) + s(vec2(2.0, -2.0)) + s(vec2(-2.0, 2.0)) + s(vec2(2.0, 2.0))) * 0.03125;
  c += (s(vec2(0.0, -2.0)) + s(vec2(-2.0, 0.0)) + s(vec2(2.0, 0.0)) + s(vec2(0.0, 2.0))) * 0.0625;
  if (uThreshold > 0.0) {
    float br = max(c.r, max(c.g, c.b));
    float knee = uThreshold * 0.6;
    float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    c *= max(soft, br - uThreshold) / max(br, 1e-4);
    c = min(c, vec3(12.0));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const BLOOM_UP_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tPrev;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 s(vec2 o) { return texture2D(tPrev, vUv + uTexel * o).rgb; }
void main() {
  vec3 up = s(vec2(0.0)) * 4.0 + (s(vec2(-1.0, 0.0)) + s(vec2(1.0, 0.0)) + s(vec2(0.0, -1.0)) + s(vec2(0.0, 1.0))) * 2.0
    + s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0));
  gl_FragColor = vec4(texture2D(tInput, vUv).rgb + up / 16.0, 1.0);
}`;

const FINAL_FRAG = /* glsl */ `
precision highp sampler3D;
uniform sampler2D tComp;
uniform sampler2D tDof;
uniform sampler2D tBloom;
uniform sampler2D tBloomSharp;
uniform sampler3D tLUT;
uniform float uMaxCoc;
uniform float uBloom;
uniform float uExposure;
uniform float uTime;
uniform float uDread;
uniform float uHurt;
uniform float uFade;
uniform float uAspect;
varying vec2 vUv;
const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
vec3 aces(vec3 v) {
  v = ACESIn * v;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(ACESOut * (a / b), 0.0, 1.0);
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 q = vUv - 0.5;
  float r2 = dot(q * vec2(uAspect, 1.0), q * vec2(uAspect, 1.0));
  vec4 sharp = texture2D(tComp, vUv);
  vec4 blur = texture2D(tDof, vUv);
  float amt = max(abs(sharp.a), blur.a) * uMaxCoc;
  float k = smoothstep(0.7, 2.4, amt);
  vec2 ca = q * r2 * (0.0032 + uDread * 0.006);
  vec3 sc = vec3(texture2D(tComp, vUv + ca).r, sharp.g, texture2D(tComp, vUv - ca).b);
  vec3 col = mix(sc, blur.rgb, k);
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  col += bloom * uBloom;
  col += texture2D(tBloomSharp, vUv).rgb * vec3(0.09, 0.025, 0.008); // halation
  col *= uExposure;
  col = aces(col);
  col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  col = texture(tLUT, col * (31.0 / 32.0) + 0.5 / 32.0).rgb;
  // optical (cos^4) + mechanical vignette
  float cos4 = 1.0 / (1.0 + r2 * 0.42);
  col *= cos4 * cos4;
  float edge = smoothstep(0.12, 0.75, r2);
  float beat = 0.5 + 0.5 * sin(uTime * (4.0 + uDread * 5.0));
  col = mix(col, col * vec3(0.55, 0.25, 0.3), edge * uDread * (0.55 + 0.35 * beat));
  col = mix(col, vec3(0.3, 0.0, 0.02), clamp(edge * 1.4, 0.0, 1.0) * uHurt * 0.75);
  float frame = floor(uTime * 24.0);
  float g = hash12(gl_FragCoord.xy + vec2(frame * 37.0, frame * 17.0)) + hash12(gl_FragCoord.yx * 1.3 + frame * 11.0) - 1.0;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col += g * (0.03 + uDread * 0.035) * (1.0 - luma * 0.75);
  col *= 1.0 - uFade;
  gl_FragColor = vec4(col, 1.0);
}`;

/** Custom film-emulation LUT: teal shadows, amber highlights, lifted blacks, restrained greens. */
function filmLUT() {
  const N = 32;
  const data = new Uint8Array(N * N * N * 4);
  const s = (x: number) => x * x * (3 - 2 * x);
  for (let b = 0; b < N; b++) {
    for (let g = 0; g < N; g++) {
      for (let r = 0; r < N; r++) {
        let cr = r / (N - 1);
        let cg = g / (N - 1);
        let cb = b / (N - 1);
        const l0 = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
        // print-stock contrast
        cr = cr + (s(cr) - cr) * 0.22;
        cg = cg + (s(cg) - cg) * 0.2;
        cb = cb + (s(cb) - cb) * 0.14;
        // split tone
        const sh = Math.pow(1 - l0, 3);
        const hi = Math.pow(l0, 1.6);
        cr += -0.012 * sh + 0.035 * hi;
        cg += 0.01 * sh + 0.006 * hi;
        cb += 0.024 * sh - 0.045 * hi;
        // bleach-bypass desaturation, protecting reds (the thread)
        const l = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
        const redness = Math.max(0, cr - Math.max(cg, cb));
        const sat = 0.86 + Math.min(0.3, redness * 0.8);
        cr = l + (cr - l) * sat;
        cg = l + (cg - l) * (sat - 0.03);
        cb = l + (cb - l) * sat;
        // lifted, cool black point and soft shoulder
        cr = 0.012 + cr * 0.968;
        cg = 0.016 + cg * 0.964;
        cb = 0.026 + cb * 0.95;
        const i = (b * N * N + g * N + r) * 4;
        data[i] = Math.max(0, Math.min(1, cr)) * 255;
        data[i + 1] = Math.max(0, Math.min(1, cg)) * 255;
        data[i + 2] = Math.max(0, Math.min(1, cb)) * 255;
        data[i + 3] = 255;
      }
    }
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGBAFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export class PostFX {
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private quad: THREE.Mesh;
  private sceneRT!: THREE.WebGLRenderTarget;
  private aoRT!: THREE.WebGLRenderTarget;
  private fogRT!: THREE.WebGLRenderTarget;
  private compRT!: THREE.WebGLRenderTarget;
  private halfRT!: THREE.WebGLRenderTarget;
  private dofRT!: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private ssao: THREE.ShaderMaterial;
  private fog: THREE.ShaderMaterial;
  private compose: THREE.ShaderMaterial;
  private downCoc: THREE.ShaderMaterial;
  private dof: THREE.ShaderMaterial;
  private bloomDown: THREE.ShaderMaterial;
  private bloomUp: THREE.ShaderMaterial;
  private final: THREE.ShaderMaterial;
  private width = 1;
  private height = 1;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private quality: Quality,
  ) {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(tri);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, unknown> = {}) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
    const u = <T>(value: T) => ({ value });
    const depthU = () => ({ tDepth: u(null), uProjInv: u(new THREE.Matrix4()), uNear: u(0.05), uFar: u(250) });
    this.ssao = mat(SSAO_FRAG, { ...depthU(), uTexel: u(new THREE.Vector2()), uProjScale: u(1), uAspect: u(1) });
    this.fog = mat(
      FOG_FRAG,
      {
        ...depthU(),
        tShadow: u(null),
        uShadowOn: u(0),
        uShadowMatrix: u(new THREE.Matrix4()),
        uCamWorld: u(new THREE.Matrix4()),
        uCamPos: u(new THREE.Vector3()),
        uFogColor: u(new THREE.Color()),
        uMoonColor: u(new THREE.Color()),
        uMoonDir: shared.uMoonDir,
        uWinCenter: shared.uWinCenter,
        uWinRight: shared.uWinRight,
        uWinUp: shared.uWinUp,
        uWinHalf: shared.uWinHalf,
        uLightPos: u(Array.from({ length: 6 }, () => new THREE.Vector3())),
        uLightColor: u(Array.from({ length: 6 }, () => new THREE.Color(0, 0, 0))),
        uSpotPos: u(new THREE.Vector3()),
        uSpotDir: u(new THREE.Vector3(0, -1, 0)),
        uSpotColor: u(new THREE.Color(0, 0, 0)),
        uSpotCos: u(0.95),
        uDensity: u(0.012),
        uTime: u(0),
      },
      { STEPS: quality.fogSteps },
    );
    this.compose = mat(COMPOSE_FRAG, {
      ...depthU(),
      tScene: u(null),
      tAO: u(null),
      tFog: u(null),
      uHalfRes: u(new THREE.Vector2()),
      uUseAO: u(quality.ssao ? 1 : 0),
      uFocus: u(6),
      uFocal: u(35),
      uFNumber: u(1.8),
      uSensorH: u(25.6),
      uHeight: u(720),
      uMaxCoc: u(16),
    });
    this.downCoc = mat(DOWN_COC_FRAG, { tInput: u(null), uTexel: u(new THREE.Vector2()) });
    this.dof = mat(DOF_FRAG, { tInput: u(null), uTexel: u(new THREE.Vector2()), uMax: u(8) }, { RAD_STEP: quality.dofRadStep.toFixed(3) });
    this.bloomDown = mat(BLOOM_DOWN_FRAG, { tInput: u(null), uTexel: u(new THREE.Vector2()), uThreshold: u(1) });
    this.bloomUp = mat(BLOOM_UP_FRAG, { tInput: u(null), tPrev: u(null), uTexel: u(new THREE.Vector2()) });
    this.final = mat(FINAL_FRAG, {
      tComp: u(null),
      tDof: u(null),
      tBloom: u(null),
      tBloomSharp: u(null),
      tLUT: u(filmLUT()),
      uMaxCoc: u(16),
      uBloom: u(0.5),
      uExposure: u(1),
      uTime: u(0),
      uDread: u(0),
      uHurt: u(0),
      uFade: u(0),
      uAspect: u(1),
    });
  }

  setSize(w: number, h: number) {
    w = Math.max(4, Math.floor(w));
    h = Math.max(4, Math.floor(h));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.disposeTargets();
    const hw = Math.max(2, Math.floor(w / 2));
    const hh = Math.max(2, Math.floor(h / 2));
    const rt = (tw: number, th: number) => new THREE.WebGLRenderTarget(tw, th, { type: THREE.HalfFloatType, depthBuffer: false });
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
      samples: this.quality.samples,
    });
    this.aoRT = rt(hw, hh);
    this.fogRT = rt(hw, hh);
    this.compRT = rt(w, h);
    this.halfRT = rt(hw, hh);
    this.dofRT = rt(hw, hh);
    let bw = hw;
    let bh = hh;
    for (let i = 0; i < 5; i++) {
      this.down.push(rt(bw, bh));
      this.up.push(rt(bw, bh));
      bw = Math.max(1, Math.floor(bw / 2));
      bh = Math.max(1, Math.floor(bh / 2));
    }
  }

  private pass(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, p: PostParams) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    const depth = this.sceneRT.depthTexture!;
    const w = this.width;
    const h = this.height;
    const hw = this.aoRT.width;
    const hh = this.aoRT.height;
    for (const m of [this.ssao, this.fog, this.compose]) {
      m.uniforms.tDepth.value = depth;
      (m.uniforms.uProjInv.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      m.uniforms.uNear.value = camera.near;
      m.uniforms.uFar.value = camera.far;
    }
    if (this.quality.ssao) {
      (this.ssao.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
      this.ssao.uniforms.uProjScale.value = 0.5 * camera.projectionMatrix.elements[5];
      this.ssao.uniforms.uAspect.value = w / h;
      this.pass(this.ssao, this.aoRT);
    }
    const f = this.fog.uniforms;
    (f.uCamWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
    (f.uCamPos.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    (f.uFogColor.value as THREE.Color).copy(p.fogColor);
    (f.uMoonColor.value as THREE.Color).copy(p.moonColor);
    const sm = p.moon.shadow.map;
    f.uShadowOn.value = sm ? 1 : 0;
    f.tShadow.value = sm ? sm.texture : null;
    (f.uShadowMatrix.value as THREE.Matrix4).copy(p.moon.shadow.matrix);
    for (let i = 0; i < 6; i++) {
      (f.uLightPos.value as THREE.Vector3[])[i].copy(p.lightPos[i]);
      (f.uLightColor.value as THREE.Color[])[i].copy(p.lightColor[i]);
    }
    (f.uSpotPos.value as THREE.Vector3).copy(p.spotPos);
    (f.uSpotDir.value as THREE.Vector3).copy(p.spotDir);
    (f.uSpotColor.value as THREE.Color).copy(p.spotColor);
    f.uSpotCos.value = p.spotCos;
    f.uDensity.value = p.fogDensity;
    f.uTime.value = p.time;
    this.pass(this.fog, this.fogRT);

    const maxCoc = Math.max(6, h * 0.017);
    const c = this.compose.uniforms;
    c.tScene.value = this.sceneRT.texture;
    c.tAO.value = this.aoRT.texture;
    c.tFog.value = this.fogRT.texture;
    (c.uHalfRes.value as THREE.Vector2).set(hw, hh);
    c.uFocus.value = p.focus;
    c.uFocal.value = p.focalLength;
    c.uFNumber.value = p.fNumber;
    c.uSensorH.value = p.sensorHeight;
    c.uHeight.value = h;
    c.uMaxCoc.value = maxCoc;
    this.pass(this.compose, this.compRT);

    this.downCoc.uniforms.tInput.value = this.compRT.texture;
    (this.downCoc.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
    this.pass(this.downCoc, this.halfRT);
    this.dof.uniforms.tInput.value = this.halfRT.texture;
    (this.dof.uniforms.uTexel.value as THREE.Vector2).set(1 / hw, 1 / hh);
    this.dof.uniforms.uMax.value = maxCoc * 0.5;
    this.pass(this.dof, this.dofRT);

    // bloom chain
    const bd = this.bloomDown.uniforms;
    for (let i = 0; i < this.down.length; i++) {
      const src = i === 0 ? this.compRT : this.down[i - 1];
      bd.tInput.value = src.texture;
      (bd.uTexel.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
      bd.uThreshold.value = i === 0 ? 1.15 : 0;
      this.pass(this.bloomDown, this.down[i]);
    }
    let prev = this.down[this.down.length - 1];
    const bu = this.bloomUp.uniforms;
    for (let i = this.down.length - 2; i >= 0; i--) {
      bu.tInput.value = this.down[i].texture;
      bu.tPrev.value = prev.texture;
      (bu.uTexel.value as THREE.Vector2).set(1 / prev.width, 1 / prev.height);
      this.pass(this.bloomUp, this.up[i]);
      prev = this.up[i];
    }

    const fu = this.final.uniforms;
    fu.tComp.value = this.compRT.texture;
    fu.tDof.value = this.dofRT.texture;
    fu.tBloom.value = prev.texture;
    fu.tBloomSharp.value = this.down[1].texture;
    fu.uMaxCoc.value = maxCoc;
    fu.uBloom.value = p.bloom;
    fu.uExposure.value = p.exposure;
    fu.uTime.value = p.time;
    fu.uDread.value = p.dread;
    fu.uHurt.value = p.hurt;
    fu.uFade.value = p.fade;
    fu.uAspect.value = w / h;
    this.pass(this.final, null);
  }

  private disposeTargets() {
    for (const t of [this.sceneRT, this.aoRT, this.fogRT, this.compRT, this.halfRT, this.dofRT, ...this.down, ...this.up]) {
      t?.depthTexture?.dispose();
      t?.dispose();
    }
    this.down = [];
    this.up = [];
  }

  dispose() {
    this.disposeTargets();
  }
}
