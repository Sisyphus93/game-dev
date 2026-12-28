import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './core';
import { SENSOR_W } from './camera';
import type { ParticleUniforms } from './particles';
import type { Viewmodel } from './player';

export interface Quality {
  msaa: number;
  aoSamples: number;
  volSteps: number;
  dofStep: number;
}

export const MAX_FOG_LIGHTS = 8;

export interface FrameParams {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  particles: THREE.Scene;
  viewmodel: Viewmodel | null;
  focus: number;
  focal: number;
  fstop: number;
  cocScale: number;
  time: number;
  frame: number;
  moon: THREE.DirectionalLight;
  lights: Array<{ pos: THREE.Vector3; color: THREE.Color; range: number }>;
  spot: THREE.SpotLight;
  fogColor: THREE.Color;
  fogDensity: number;
  moonScatter: THREE.Color;
  exposure: number;
  fade: number;
  flash: number;
  dash: number;
  dread: number;
}

const FS_VERT = `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const pass = (fragment: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, number | string> = {}) =>
  new THREE.ShaderMaterial({
    vertexShader: FS_VERT,
    fragmentShader: fragment,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });

const AO_FRAG = /* glsl */ `
uniform sampler2D tColor, tDepth; uniform mat4 uProj, uInvProj; uniform vec2 uTexel; uniform float uRadius, uSeed;
varying vec2 vUv;
vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  if (texture2D(tDepth, vUv).x >= 0.99999) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 P = viewPos(vUv);
  vec3 dx1 = viewPos(vUv + vec2(uTexel.x, 0.0)) - P, dx2 = P - viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 dy1 = viewPos(vUv + vec2(0.0, uTexel.y)) - P, dy2 = P - viewPos(vUv - vec2(0.0, uTexel.y));
  vec3 N = normalize(cross(abs(dx1.z) < abs(dx2.z) ? dx1 : dx2, abs(dy1.z) < abs(dy2.z) ? dy1 : dy2));
  float rnd = ign(gl_FragCoord.xy + uSeed);
  float ang = rnd * 6.2831853;
  vec3 R = vec3(cos(ang), sin(ang), 0.0);
  vec3 T = normalize(R - N * dot(R, N)); vec3 B = cross(N, T);
  float occ = 0.0; vec3 gi = vec3(0.0);
  for (int i = 0; i < SAMPLES; i++) {
    float fi = (float(i) + rnd) / float(SAMPLES);
    float a = float(i) * 2.39996323;
    float h = sqrt(1.0 - fi * 0.9);
    float s = sqrt(max(0.0, 1.0 - h * h));
    vec3 S = P + (T * cos(a) * s + B * sin(a) * s + N * h) * uRadius * (0.12 + 0.88 * fi * fi);
    vec4 c = uProj * vec4(S, 1.0); vec2 suv = c.xy / c.w * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
    vec3 Q = viewPos(suv);
    float range = smoothstep(0.0, 1.0, uRadius / max(abs(P.z - Q.z), 1e-3));
    if (Q.z > S.z + 0.025) {
      occ += range;
      vec3 v = Q - P; float l2 = dot(v, v);
      float ndl = max(dot(N, v * inversesqrt(l2 + 1e-5)), 0.0);
      gi += min(texture2D(tColor, suv).rgb, vec3(3.0)) * ndl * range / (1.0 + l2);
    }
  }
  float ao = clamp(1.0 - occ / float(SAMPLES), 0.0, 1.0);
  gl_FragColor = vec4(gi / float(SAMPLES), pow(ao, 1.5));
}`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tInput, tDepth; uniform vec2 uDir; uniform float uNear, uFar; varying vec2 vUv;
float lin(vec2 uv){ float d = texture2D(tDepth, uv).x; return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
void main(){
  float z = lin(vUv);
  vec4 sum = texture2D(tInput, vUv); float w = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 uv = vUv + uDir * float(i);
    float g = exp(-float(i * i) / 8.0) * exp(-abs(lin(uv) - z) * 14.0 / max(z, 1.0));
    sum += texture2D(tInput, uv) * g; w += g;
  }
  gl_FragColor = sum / w;
}`;

const VOL_FRAG = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uInvProj, uCamWorld, uShadowMatrix; uniform vec3 uCamPos;
uniform highp sampler2DShadow tShadow; uniform float uHasShadow;
uniform vec3 uFogColor, uMoonDir, uMoonColor; uniform float uFogDensity, uTime, uSeed;
uniform vec3 uLightPos[LIGHTS]; uniform vec3 uLightColor[LIGHTS]; uniform float uLightRange[LIGHTS];
uniform vec3 uSpotPos, uSpotDir, uSpotColor; uniform float uSpotCos;
varying vec2 vUv;
float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  float d = texture2D(tDepth, vUv).x;
  vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vp /= vp.w;
  vec3 wp = (uCamWorld * vp).xyz;
  vec3 rd = wp - uCamPos; float dist = length(rd); rd /= dist;
  dist = min(dist, 70.0);
  float dt = dist / float(STEPS);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed, vec2(0.06711056, 0.00583715))));
  float trans = 1.0; vec3 acc = vec3(0.0);
  float mu = dot(rd, uMoonDir);
  float phase = 0.35 + 0.65 * pow(max(mu, 0.0), 6.0) * 2.0;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jitter) * dt;
    vec3 p = uCamPos + rd * t;
    float n = noise(p * 0.33 + vec3(uTime * 0.11, -uTime * 0.03, uTime * 0.07));
    float low = exp(-max(p.y + 0.2, 0.0) * 1.15);
    float dens = uFogDensity * (low * (0.25 + 2.4 * n * n) + 0.14 + 0.08 * n);
    vec3 L = uFogColor;
    float vis = 1.0;
    if (uHasShadow > 0.5) {
      vec4 sc = uShadowMatrix * vec4(p, 1.0); sc.xyz /= sc.w;
      if (sc.x > 0.001 && sc.x < 0.999 && sc.y > 0.001 && sc.y < 0.999 && sc.z < 1.0) vis = texture(tShadow, vec3(sc.xy, sc.z - 0.002));
    }
    L += uMoonColor * vis * phase;
    for (int j = 0; j < LIGHTS; j++) {
      vec3 dl = p - uLightPos[j]; float d2 = dot(dl, dl); float r = uLightRange[j];
      if (d2 < r * r) { float w = 1.0 - d2 / (r * r); L += uLightColor[j] * w * w / (0.6 + d2 * 1.4); }
    }
    vec3 sv = p - uSpotPos; float sd = length(sv);
    float cone = smoothstep(uSpotCos, uSpotCos + 0.05, dot(sv / max(sd, 1e-3), uSpotDir));
    float spotFall = cone / (1.0 + sd * sd * 0.035) * smoothstep(0.3, 1.2, sd);
    float a = exp(-dens * dt);
    acc += trans * ((1.0 - a) * L + uSpotColor * spotFall * dt * 0.06);
    trans *= a;
  }
  gl_FragColor = vec4(acc, trans);
}`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tColor, tAO, tVol, tDepth; uniform float uGi; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  vec4 ao = texture2D(tAO, vUv);
  float bright = dot(c, vec3(0.333));
  float aoF = mix(ao.a, 1.0, smoothstep(1.0, 3.0, bright));
  vec3 chroma = c / (bright + 0.05);
  c = c * aoF + ao.rgb * uGi * (0.12 + 0.55 * clamp(chroma, 0.0, 2.0) * min(bright * 4.0, 1.0));
  vec4 v = texture2D(tVol, vUv);
  gl_FragColor = vec4(c * v.a + v.rgb, 1.0);
}`;

const COC_GLSL = /* glsl */ `
uniform float uFocus, uCocK, uTol, uNear, uFar, uMaxNear, uMaxFar;
float linDist(float d){ return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
float cocAt(float depth){
  float dist = linDist(depth);
  float dd = dist - uFocus;
  dd = sign(dd) * max(abs(dd) - uTol, 0.0);
  float c = uCocK * dd / max(uFocus + dd, 0.1);
  return clamp(c, -uMaxNear, uMaxFar);
}`;

const DOF_PRE_FRAG = /* glsl */ `
uniform sampler2D tColor, tDepth; uniform vec2 uTexel; varying vec2 vUv;
${COC_GLSL}
void main(){
  vec2 o = uTexel * 0.5;
  vec3 col = (texture2D(tColor, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tColor, vUv + vec2(o.x, -o.y)).rgb
            + texture2D(tColor, vUv + vec2(-o.x, o.y)).rgb + texture2D(tColor, vUv + vec2(o.x, o.y)).rgb) * 0.25;
  float d = min(min(texture2D(tDepth, vUv + vec2(-o.x, -o.y)).x, texture2D(tDepth, vUv + vec2(o.x, -o.y)).x),
                min(texture2D(tDepth, vUv + vec2(-o.x, o.y)).x, texture2D(tDepth, vUv + vec2(o.x, o.y)).x));
  gl_FragColor = vec4(col, cocAt(d) * 0.5);
}`;

const DOF_GATHER_FRAG = /* glsl */ `
uniform sampler2D tInput; uniform vec2 uTexel; uniform float uMaxRadius; varying vec2 vUv;
void main(){
  vec4 c0 = texture2D(tInput, vUv);
  float centerSize = abs(c0.a);
  vec3 color = c0.rgb; float tot = 1.0;
  float nearCov = c0.a < 0.0 ? centerSize : 0.0;
  float radius = float(STEP_SCALE);
  float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.28;
  for (int i = 0; i < 96; i++) {
    if (radius >= uMaxRadius) break;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * uTexel * radius;
    vec4 s = texture2D(tInput, tc);
    float size = abs(s.a);
    if (s.a > c0.a) size = clamp(size, 0.0, centerSize * 2.0);
    float m = smoothstep(radius - 0.6, radius + 0.6, size);
    float boost = 1.0 + max(dot(s.rgb, vec3(0.3)) - 0.9, 0.0) * 0.6 * m;
    color += mix(color / tot, s.rgb * boost, m);
    if (s.a < 0.0) nearCov = max(nearCov, m * size);
    tot += 1.0;
    radius += float(STEP_SCALE) / radius;
    ang += 2.39996323;
  }
  gl_FragColor = vec4(color / tot, nearCov);
}`;

const DOF_COMP_FRAG = /* glsl */ `
uniform sampler2D tSharp, tBlur, tDepth; varying vec2 vUv;
${COC_GLSL}
void main(){
  vec3 sharp = texture2D(tSharp, vUv).rgb;
  vec4 blur = texture2D(tBlur, vUv);
  float c = abs(cocAt(texture2D(tDepth, vUv).x));
  float m = max(smoothstep(1.0, 3.5, c), smoothstep(0.6, 2.5, blur.a));
  gl_FragColor = vec4(mix(sharp, blur.rgb, m), 1.0);
}`;

const DOWN_FRAG = /* glsl */ `
uniform sampler2D tInput; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
vec3 S(vec2 o){ return texture2D(tInput, vUv + o * uTexel).rgb; }
void main(){
  vec3 a = S(vec2(-2,-2)), b = S(vec2(0,-2)), c = S(vec2(2,-2)), d = S(vec2(-2,0)), e = S(vec2(0,0)), f = S(vec2(2,0));
  vec3 g = S(vec2(-2,2)), h = S(vec2(0,2)), i = S(vec2(2,2)), j = S(vec2(-1,-1)), k = S(vec2(1,-1)), l = S(vec2(-1,1)), m = S(vec2(1,1));
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  if (uThreshold > 0.0) {
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - uThreshold + 0.45, 0.0, 0.9);
    soft = soft * soft / 1.8;
    col *= max(soft, br - uThreshold) / max(br, 1e-4);
    col = min(col, vec3(12.0));
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const UP_FRAG = /* glsl */ `
uniform sampler2D tInput, tBase; uniform vec2 uTexel; varying vec2 vUv;
vec3 S(vec2 o){ return texture2D(tInput, vUv + o * uTexel).rgb; }
void main(){
  vec3 col = S(vec2(0)) * 4.0 + (S(vec2(-1,0)) + S(vec2(1,0)) + S(vec2(0,-1)) + S(vec2(0,1))) * 2.0
    + S(vec2(-1,-1)) + S(vec2(1,-1)) + S(vec2(-1,1)) + S(vec2(1,1));
  gl_FragColor = vec4(col / 16.0 + texture2D(tBase, vUv).rgb, 1.0);
}`;

const FINAL_FRAG = /* glsl */ `
precision highp sampler3D;
uniform sampler2D tColor, tBloom; uniform sampler3D tLut;
uniform float uExposure, uBloom, uSeed, uFade, uFlash, uDash, uAspect, uDread;
uniform vec2 uRes;
varying vec2 vUv;
const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
vec3 fit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  vec2 cd = vUv - 0.5;
  float r2 = dot(cd, cd);
  vec2 ca = cd * r2 * (0.008 + uDread * 0.012);
  vec3 col = vec3(texture2D(tColor, vUv - ca).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv + ca).b);
  if (uDash > 0.01) {
    vec3 acc = col;
    for (int i = 1; i <= 6; i++) acc += texture2D(tColor, vUv - cd * float(i) * 0.018 * uDash * smoothstep(0.02, 0.2, r2)).rgb;
    col = acc / 7.0;
  }
  col += texture2D(tBloom, vUv).rgb * uBloom;
  col *= uExposure;
  col = clamp(ACESOut * fit(ACESIn * (col / 0.6)), 0.0, 1.0);
  col = toSRGB(col);
  col = texture(tLut, col * (31.0 / 32.0) + 0.5 / 32.0).rgb;
  // Optical (cos^4) vignette.
  vec2 p = cd * vec2(uAspect, 1.0);
  float c2 = 1.0 / (1.0 + dot(p, p) * (0.34 + uDread * 0.25));
  col *= mix(1.0, c2 * c2, 0.82);
  // Film grain, re-seeded on every stop-motion exposure.
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec2 gp = floor(vUv * uRes / 1.4);
  float g = hash(gp + uSeed) + hash(gp * 1.37 + uSeed * 2.1) - 1.0;
  col += g * 0.045 * (1.0 - smoothstep(0.25, 0.9, luma) * 0.65);
  col = mix(col, vec3(0.28, 0.02, 0.03), uFlash * (0.35 + r2 * 1.5));
  col *= 1.0 - uFade;
  gl_FragColor = vec4(col, 1.0);
}`;

/** A custom film-emulation grade baked into a 32³ LUT (teal shadows, tallow highlights). */
function buildLut() {
  const N = 32;
  const data = new Uint8Array(N * N * N * 4);
  let i = 0;
  for (let bz = 0; bz < N; bz++)
    for (let gy = 0; gy < N; gy++)
      for (let rx = 0; rx < N; rx++) {
        let r = rx / (N - 1), g = gy / (N - 1), b = bz / (N - 1);
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const sh = 1 - smoothstep(0.02, 0.45, l);
        const hi = smoothstep(0.45, 1, l);
        r += -0.012 * sh + 0.028 * hi;
        g += 0.008 * sh + 0.006 * hi;
        b += 0.026 * sh - 0.04 * hi;
        const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const warm = clamp((r - b) * 2, 0, 1);
        const sat = lerp(0.88, 1.08, warm);
        r = l2 + (r - l2) * sat;
        g = l2 + (g - l2) * sat;
        b = l2 + (b - l2) * sat;
        const curve = (x: number) => {
          x = clamp(x, 0, 1);
          const s = x * x * (3 - 2 * x);
          return 0.012 + lerp(x, s, 0.24) * 0.975;
        };
        data[i++] = Math.round(curve(r) * 255);
        data[i++] = Math.round(curve(g) * 255);
        data[i++] = Math.round(curve(b) * 255);
        data[i++] = 255;
      }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export class PostFX {
  private renderer: THREE.WebGLRenderer;
  private quality: Quality;
  private tri: THREE.Mesh;
  private triScene = new THREE.Scene();
  private triCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private sceneRT!: THREE.WebGLRenderTarget;
  private aoRT!: THREE.WebGLRenderTarget;
  private aoTmpRT!: THREE.WebGLRenderTarget;
  private volRT!: THREE.WebGLRenderTarget;
  private litRT!: THREE.WebGLRenderTarget;
  private dofA!: THREE.WebGLRenderTarget;
  private dofB!: THREE.WebGLRenderTarget;
  private outRT!: THREE.WebGLRenderTarget;
  private downs: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private lut = buildLut();
  private ao: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private vol: THREE.ShaderMaterial;
  private comp: THREE.ShaderMaterial;
  private dofPre: THREE.ShaderMaterial;
  private dofGather: THREE.ShaderMaterial;
  private dofComp: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private final: THREE.ShaderMaterial;
  private width = 1;
  private height = 1;
  private particleUniforms: ParticleUniforms;

  constructor(renderer: THREE.WebGLRenderer, quality: Quality, particleUniforms: ParticleUniforms) {
    this.renderer = renderer;
    this.quality = quality;
    this.particleUniforms = particleUniforms;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.tri = new THREE.Mesh(tri);
    this.tri.frustumCulled = false;
    this.triScene.add(this.tri);
    const u = (v: unknown) => ({ value: v });
    const coc = () => ({ uFocus: u(6), uCocK: u(10), uTol: u(0.7), uNear: u(0.06), uFar: u(220), uMaxNear: u(20), uMaxFar: u(14) });

    this.ao = pass(AO_FRAG, { tColor: u(null), tDepth: u(null), uProj: u(new THREE.Matrix4()), uInvProj: u(new THREE.Matrix4()), uTexel: u(new THREE.Vector2()), uRadius: u(0.9), uSeed: u(0) }, { SAMPLES: quality.aoSamples });
    this.blur = pass(BLUR_FRAG, { tInput: u(null), tDepth: u(null), uDir: u(new THREE.Vector2()), uNear: u(0.06), uFar: u(220) });
    this.vol = pass(
      VOL_FRAG,
      {
        tDepth: u(null), uInvProj: u(new THREE.Matrix4()), uCamWorld: u(new THREE.Matrix4()), uShadowMatrix: u(new THREE.Matrix4()), uCamPos: u(new THREE.Vector3()),
        tShadow: u(null), uHasShadow: u(0), uFogColor: u(new THREE.Color()), uMoonDir: u(new THREE.Vector3()), uMoonColor: u(new THREE.Color()),
        uFogDensity: u(0.03), uTime: u(0), uSeed: u(0),
        uLightPos: u(Array.from({ length: MAX_FOG_LIGHTS }, () => new THREE.Vector3())),
        uLightColor: u(Array.from({ length: MAX_FOG_LIGHTS }, () => new THREE.Color(0, 0, 0))),
        uLightRange: u(new Array(MAX_FOG_LIGHTS).fill(0.001)),
        uSpotPos: u(new THREE.Vector3()), uSpotDir: u(new THREE.Vector3(0, -1, 0)), uSpotColor: u(new THREE.Color(0, 0, 0)), uSpotCos: u(0.9),
      },
      { STEPS: quality.volSteps, LIGHTS: MAX_FOG_LIGHTS },
    );
    this.comp = pass(COMPOSITE_FRAG, { tColor: u(null), tAO: u(null), tVol: u(null), tDepth: u(null), uGi: u(1.6) });
    this.dofPre = pass(DOF_PRE_FRAG, { tColor: u(null), tDepth: u(null), uTexel: u(new THREE.Vector2()), ...coc() });
    this.dofGather = pass(DOF_GATHER_FRAG, { tInput: u(null), uTexel: u(new THREE.Vector2()), uMaxRadius: u(10) }, { STEP_SCALE: quality.dofStep.toFixed(2) });
    this.dofComp = pass(DOF_COMP_FRAG, { tSharp: u(null), tBlur: u(null), tDepth: u(null), ...coc() });
    this.down = pass(DOWN_FRAG, { tInput: u(null), uTexel: u(new THREE.Vector2()), uThreshold: u(0) });
    this.up = pass(UP_FRAG, { tInput: u(null), tBase: u(null), uTexel: u(new THREE.Vector2()) });
    this.final = pass(FINAL_FRAG, {
      tColor: u(null), tBloom: u(null), tLut: u(this.lut), uExposure: u(1), uBloom: u(0.14), uSeed: u(0), uFade: u(0), uFlash: u(0),
      uDash: u(0), uAspect: u(1), uRes: u(new THREE.Vector2()), uDread: u(0),
    });
  }

  setSize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.disposeTargets();
    const make = (tw: number, th: number, opts: THREE.RenderTargetOptions = {}) =>
      new THREE.WebGLRenderTarget(Math.max(1, Math.floor(tw)), Math.max(1, Math.floor(th)), {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        ...opts,
      });
    this.sceneRT = make(w, h, { depthBuffer: true, samples: this.quality.msaa });
    this.sceneRT.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    const hw = w / 2, hh = h / 2;
    this.aoRT = make(hw, hh);
    this.aoTmpRT = make(hw, hh);
    this.volRT = make(hw, hh);
    this.litRT = make(w, h);
    this.dofA = make(hw, hh);
    this.dofB = make(hw, hh);
    this.outRT = make(w, h, { depthBuffer: true });
    let dw = hw, dh = hh;
    for (let i = 0; i < 5; i++) {
      this.downs.push(make(dw, dh));
      this.ups.push(make(dw, dh));
      dw /= 2;
      dh /= 2;
    }
  }

  private disposeTargets() {
    for (const t of [this.sceneRT, this.aoRT, this.aoTmpRT, this.volRT, this.litRT, this.dofA, this.dofB, this.outRT, ...this.downs, ...this.ups]) {
      if (!t) continue;
      t.depthTexture?.dispose();
      t.dispose();
    }
    this.downs = [];
    this.ups = [];
  }

  private draw(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.tri.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.triScene, this.triCam);
  }

  render(p: FrameParams) {
    const r = this.renderer;
    const cam = p.camera;
    const depth = this.sceneRT.depthTexture!;

    // 1. Scene (with shadow maps).
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(p.scene, cam);

    // 2. Screen-space ray-marched ambient occlusion + one-bounce GI.
    const a = this.ao.uniforms;
    a.tColor.value = this.sceneRT.texture;
    a.tDepth.value = depth;
    a.uProj.value.copy(cam.projectionMatrix);
    a.uInvProj.value.copy(cam.projectionMatrixInverse);
    a.uTexel.value.set(1 / this.width, 1 / this.height);
    a.uSeed.value = (p.frame % 8) * 5.588;
    this.draw(this.ao, this.aoRT);
    const b = this.blur.uniforms;
    b.tDepth.value = depth;
    b.uNear.value = cam.near;
    b.uFar.value = cam.far;
    b.tInput.value = this.aoRT.texture;
    b.uDir.value.set(2.2 / this.width, 0);
    this.draw(this.blur, this.aoTmpRT);
    b.tInput.value = this.aoTmpRT.texture;
    b.uDir.value.set(0, 2.2 / this.height);
    this.draw(this.blur, this.aoRT);

    // 3. Volumetric raymarching.
    const v = this.vol.uniforms;
    v.tDepth.value = depth;
    v.uInvProj.value.copy(cam.projectionMatrixInverse);
    v.uCamWorld.value.copy(cam.matrixWorld);
    v.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
    const shadowMap = p.moon.shadow.map?.depthTexture;
    v.tShadow.value = shadowMap ?? null;
    v.uHasShadow.value = shadowMap && shadowMap.compareFunction !== null ? 1 : 0;
    v.uShadowMatrix.value.copy(p.moon.shadow.matrix);
    v.uMoonDir.value.copy(p.moon.position).sub(p.moon.target.position).normalize();
    v.uMoonColor.value.copy(p.moonScatter);
    v.uFogColor.value.copy(p.fogColor);
    v.uFogDensity.value = p.fogDensity;
    v.uTime.value = p.time;
    v.uSeed.value = (p.frame % 16) * 3.17;
    for (let i = 0; i < MAX_FOG_LIGHTS; i++) {
      const l = p.lights[i];
      if (l) {
        v.uLightPos.value[i].copy(l.pos);
        v.uLightColor.value[i].copy(l.color);
        v.uLightRange.value[i] = l.range;
      } else {
        v.uLightColor.value[i].setRGB(0, 0, 0);
        v.uLightRange.value[i] = 0.001;
      }
    }
    v.uSpotPos.value.setFromMatrixPosition(p.spot.matrixWorld);
    v.uSpotDir.value.setFromMatrixPosition(p.spot.target.matrixWorld).sub(v.uSpotPos.value).normalize();
    v.uSpotColor.value.copy(p.spot.color).multiplyScalar(p.spot.intensity * 0.02);
    v.uSpotCos.value = Math.cos(p.spot.angle);
    this.draw(this.vol, this.volRT);

    // 4. Composite lighting + fog.
    const c = this.comp.uniforms;
    c.tColor.value = this.sceneRT.texture;
    c.tAO.value = this.aoRT.texture;
    c.tVol.value = this.volRT.texture;
    c.tDepth.value = depth;
    this.draw(this.comp, this.litRT);

    // 5. Physically based circle of confusion (large-format gate, miniature scale).
    const fl = p.focal;
    const aperture = fl / p.fstop;
    const unit = 100; // millimetres per world unit for the diorama
    const s = p.focus * unit;
    const cocK = ((aperture * fl) / Math.max(s - fl, 1) / SENSOR_W) * this.width * p.cocScale;
    const tol = 0.05 * p.focus + 0.55;
    for (const m of [this.dofPre, this.dofComp]) {
      m.uniforms.uFocus.value = p.focus;
      m.uniforms.uCocK.value = cocK;
      m.uniforms.uTol.value = tol;
      m.uniforms.uNear.value = cam.near;
      m.uniforms.uFar.value = cam.far;
      m.uniforms.uMaxNear.value = this.height * 0.024;
      m.uniforms.uMaxFar.value = this.height * 0.015;
    }
    this.dofPre.uniforms.tColor.value = this.litRT.texture;
    this.dofPre.uniforms.tDepth.value = depth;
    this.dofPre.uniforms.uTexel.value.set(1 / this.width, 1 / this.height);
    this.draw(this.dofPre, this.dofA);
    this.dofGather.uniforms.tInput.value = this.dofA.texture;
    this.dofGather.uniforms.uTexel.value.set(2 / this.width, 2 / this.height);
    this.dofGather.uniforms.uMaxRadius.value = Math.max(3, this.height * 0.012);
    this.draw(this.dofGather, this.dofB);
    this.dofComp.uniforms.tSharp.value = this.litRT.texture;
    this.dofComp.uniforms.tBlur.value = this.dofB.texture;
    this.dofComp.uniforms.tDepth.value = depth;
    this.draw(this.dofComp, this.outRT);

    // 6. GPU particles (own bokeh) and the sharp diegetic viewmodel.
    const pu = this.particleUniforms;
    pu.uDepth.value = depth;
    pu.uRes.value.set(this.width, this.height);
    pu.uNear.value = cam.near;
    pu.uFar.value = cam.far;
    pu.uFocus.value = p.focus;
    pu.uCocK.value = cocK;
    pu.uTol.value = tol;
    pu.uMaxCoc.value = this.height * 0.03;
    pu.uScale.value = (this.height / 2) * cam.projectionMatrix.elements[5];
    r.autoClear = false;
    r.setRenderTarget(this.outRT);
    r.render(p.particles, cam);
    if (p.viewmodel) {
      r.clearDepth();
      r.render(p.viewmodel.scene, p.viewmodel.camera);
    }
    r.autoClear = true;

    // 7. Bloom.
    let src = this.outRT.texture;
    let sw = this.width, sh = this.height;
    for (let i = 0; i < this.downs.length; i++) {
      this.down.uniforms.tInput.value = src;
      this.down.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      this.down.uniforms.uThreshold.value = i === 0 ? 0.85 : 0;
      this.draw(this.down, this.downs[i]);
      src = this.downs[i].texture;
      sw = this.downs[i].width;
      sh = this.downs[i].height;
    }
    let acc = this.downs[this.downs.length - 1].texture;
    for (let i = this.downs.length - 2; i >= 0; i--) {
      this.up.uniforms.tInput.value = acc;
      this.up.uniforms.tBase.value = this.downs[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.downs[i + 1].width, 1 / this.downs[i + 1].height);
      this.draw(this.up, this.ups[i]);
      acc = this.ups[i].texture;
    }

    // 8. Film emulation to screen.
    const f = this.final.uniforms;
    f.tColor.value = this.outRT.texture;
    f.tBloom.value = acc;
    f.uExposure.value = p.exposure;
    f.uSeed.value = (p.frame % 97) * 13.7;
    f.uFade.value = p.fade;
    f.uFlash.value = p.flash;
    f.uDash.value = p.dash;
    f.uDread.value = p.dread;
    f.uAspect.value = this.width / this.height;
    f.uRes.value.set(this.width, this.height);
    this.draw(this.final, null);
  }

  dispose() {
    this.disposeTargets();
    this.lut.dispose();
    this.tri.geometry.dispose();
    for (const m of [this.ao, this.blur, this.vol, this.comp, this.dofPre, this.dofGather, this.dofComp, this.down, this.up, this.final]) m.dispose();
  }
}
