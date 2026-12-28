import {
  AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DynamicDrawUsage, FloatType, HalfFloatType, Mesh, NearestFilter,
  OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, RGBAFormat, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget,
  DataUtils, type IUniform, type WebGLRenderer,
} from 'three';
import { rng } from '../core/math';
import { shared } from './materials';
import { blit, FSV } from './textures';
import type { Cinema } from './post';

/** Sprites are drawn after the lens pass, so each one carries its own circle of confusion. */
const FX_COMMON = /* glsl */ `
#include <packing>
uniform highp sampler3D uGI0, uGI1, uGI2; uniform vec3 uGIMin, uGIInv; uniform sampler2D uKeyMap; uniform mat4 uKeyMat;
uniform vec3 uKP, uKD, uKC, uLP, uLC; uniform vec2 uKA; uniform float uFocus, uCoc, uMaxC, uProj;
vec3 lightAt(vec3 p){
  vec3 q = (p - uGIMin) * uGIInv, e = vec3(texture(uGI0, q).x, texture(uGI1, q).x, texture(uGI2, q).x) * .35;
  vec3 v = p - uKP; float d2 = dot(v, v), c = dot(v, uKD) / sqrt(d2);
  if (c > uKA.x) { vec4 s = uKeyMat * vec4(p, 1.); s.xyz /= s.w;
    if (s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1.) e += uKC * smoothstep(uKA.x, uKA.y, c) / d2 * step(s.z - .0008, unpackRGBAToDepth(texture2D(uKeyMap, s.xy))) * .5; }
  vec3 l = p - uLP; e += uLC / (1. + dot(l, l)) * .3;
  return e;
}
float cocPx(float z){ return min(uMaxC, abs(uCoc * (z - uFocus) / z)); }
`;

const FX_FRAG = /* glsl */ `
uniform sampler2D tD; uniform vec2 uRes; varying vec4 vCol; varying float vSoft; varying float vZ;
void main(){
  if (gl_FragCoord.z > texture2D(tD, gl_FragCoord.xy / uRes).r) discard;
  float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard;
  float a = 1. - smoothstep(1. - vSoft, 1., r);
  gl_FragColor = vCol * a;
}`;

const SIM = /* glsl */ `
varying vec2 vUv; uniform sampler2D tP, tV; uniform vec3 uC, uPl, uPv, uHalf, uGust, uShift; uniform float uDt, uT; uniform int uMode;
float dH(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float nz(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(dH(i),dH(i+vec3(1,0,0)),f.x),mix(dH(i+vec3(0,1,0)),dH(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(dH(i+vec3(0,0,1)),dH(i+vec3(1,0,1)),f.x),mix(dH(i+vec3(0,1,1)),dH(i+vec3(1,1,1)),f.x),f.y),f.z); }
vec3 pot(vec3 p){ return vec3(nz(p), nz(p + 31.4), nz(p + 57.9)); }
vec3 curl(vec3 p){ const float e = .35; vec3 x1 = pot(p + vec3(e,0,0)), x0 = pot(p - vec3(e,0,0)), y1 = pot(p + vec3(0,e,0)), y0 = pot(p - vec3(0,e,0)), z1 = pot(p + vec3(0,0,e)), z0 = pot(p - vec3(0,0,e));
  return vec3((y1.z - y0.z) - (z1.y - z0.y), (z1.x - z0.x) - (x1.z - x0.z), (x1.y - x0.y) - (y1.x - y0.x)) / (2. * e); }
void main(){
  vec4 P = texture2D(tP, vUv), V = texture2D(tV, vUv);
  vec3 w = P.xyz + uC;
  if (uMode == 0) {
    vec3 f = curl(w * .16 + vec3(0., uT * .02, uT * .013)) * .55 + vec3(0., -.05 - .05 * P.w, 0.) + uGust;
    vec3 d = w - uPl; float r2 = dot(d, d);
    f += (uPv * .85 + d * length(uPv) * .22) * exp(-r2 * .55);
    gl_FragColor = vec4(mix(V.xyz, f, 1. - exp(-uDt * 2.2)), 0.);
  } else {
    // integrate, then re-express relative to where the camera is now
    vec3 q = P.xyz + V.xyz * uDt - uShift;
    q = mod(q + uHalf, uHalf * 2.) - uHalf;
    gl_FragColor = vec4(q, P.w);
  }
}`;

/** GPGPU plaster dust: curl-noise advection, stirred by whatever moves through it. */
class Dust {
  points: Points;
  private a: WebGLRenderTarget;
  private b: WebGLRenderTarget;
  private v0: WebGLRenderTarget;
  private v1: WebGLRenderTarget;
  private sim: ShaderMaterial;
  private origin = new Vector3();
  readonly half = new Vector3(17, 11, 17);
  constructor(r: WebGLRenderer, size: number, u: Record<string, IUniform>) {
    const float = r.extensions.has('EXT_color_buffer_float');
    const type = float ? FloatType : HalfFloatType;
    const mk = () => new WebGLRenderTarget(size, size, { type, format: RGBAFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
    this.a = mk(); this.b = mk(); this.v0 = mk(); this.v1 = mk();
    const n = size * size, q = rng(5), seed = float ? new Float32Array(n * 4) : new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) [(q() * 2 - 1) * this.half.x, (q() * 2 - 1) * this.half.y, (q() * 2 - 1) * this.half.z, q()].forEach((v, k) => (seed[i * 4 + k] = float ? v : DataUtils.toHalfFloat(v)));
    const t = new DataTexture(seed as never, size, size, RGBAFormat, type);
    t.needsUpdate = true;
    const copy = new ShaderMaterial({ vertexShader: FSV, fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, vUv); }', uniforms: { t: { value: t } }, depthTest: false });
    blit(r, copy, this.a);
    copy.dispose(); t.dispose();
    this.sim = new ShaderMaterial({
      vertexShader: FSV, fragmentShader: SIM, depthTest: false, depthWrite: false,
      uniforms: { tP: { value: null }, tV: { value: null }, uC: { value: new Vector3() }, uShift: { value: new Vector3() }, uPl: { value: new Vector3() }, uPv: { value: new Vector3() }, uHalf: { value: this.half }, uGust: { value: new Vector3() }, uDt: { value: 0 }, uT: { value: 0 }, uMode: { value: 0 } },
    });
    const g = new BufferGeometry(), id = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { id[i * 3] = ((i % size) + 0.5) / size; id[i * 3 + 1] = (Math.floor(i / size) + 0.5) / size; }
    g.setAttribute('position', new BufferAttribute(id, 3));
    const m = new ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { ...u, tP: { value: null }, uC: { value: this.origin }, uHalf: { value: this.half } },
      vertexShader: FX_COMMON + /* glsl */ `
uniform sampler2D tP; uniform vec3 uC, uHalf; varying vec4 vCol; varying float vSoft; varying float vZ;
void main(){
  vec4 P = texture2D(tP, position.xy); vec3 w = P.xyz + uC; vec4 mv = viewMatrix * vec4(w, 1.);
  gl_Position = projectionMatrix * mv; float z = -mv.z; vZ = z;
  float base = (.0055 + .013 * P.w * P.w * P.w) * uProj / max(z, .15), c = cocPx(z), s = max(1.3, base + c);
  vec3 e = abs(P.xyz) / uHalf; float edge = smoothstep(1., .75, max(e.x, max(e.y, e.z)));
  float k = min(1., base * base / (s * s) * 2.2 + .005 * step(3., c));
  vCol = vec4(lightAt(w) * vec3(1., .94, .82) * k * edge * smoothstep(.25, .9, z) * .5, 0.);
  vSoft = c > 2.5 ? .16 : .7;
  gl_PointSize = z < .2 ? 0. : s;
}`,
      fragmentShader: FX_FRAG,
    });
    this.points = new Points(g, m);
    this.points.frustumCulled = false;
  }
  step(r: WebGLRenderer, dt: number, t: number, cam: Vector3, pl: Vector3, pv: Vector3, gust: Vector3) {
    const u = this.sim.uniforms;
    u.uC.value.copy(this.origin);
    u.uShift.value.subVectors(cam, this.origin);
    u.uGust.value.copy(gust); u.uPl.value.copy(pl); u.uPv.value.copy(pv);
    u.uT.value = t; u.uDt.value = dt;
    u.tP.value = this.a.texture; u.tV.value = this.v0.texture; u.uMode.value = 0;
    blit(r, this.sim, this.v1);
    u.tV.value = this.v1.texture; u.uMode.value = 1;
    blit(r, this.sim, this.b);
    [this.a, this.b] = [this.b, this.a]; [this.v0, this.v1] = [this.v1, this.v0];
    this.origin.copy(cam);
    (this.points.material as ShaderMaterial).uniforms.tP.value = this.a.texture;
  }
}

export type Puff = 'dust' | 'wax' | 'spark' | 'thread' | 'goo' | 'bone' | 'ember';
const KINDS: Puff[] = ['dust', 'wax', 'spark', 'thread', 'goo', 'bone', 'ember'];

/** Fire-and-forget particles evaluated entirely in the vertex shader. */
class Bursts {
  points: Points;
  private n = 1600;
  private at = 0;
  private A: BufferAttribute;
  private B: BufferAttribute;
  private C: BufferAttribute;
  constructor(u: Record<string, IUniform>, private time: IUniform<number>) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.n * 3), 3));
    const mk = (n: string) => { const a = new BufferAttribute(new Float32Array(this.n * 4).fill(-99), 4).setUsage(DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.A = mk('aO'); this.B = mk('aV'); this.C = mk('aK');
    const m = new ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { ...u, uT: time },
      vertexShader: FX_COMMON + /* glsl */ `
attribute vec4 aO, aV, aK; uniform float uT; varying vec4 vCol; varying float vSoft; varying float vZ;
void main(){
  float age = uT - aO.w, k = age / aV.w; int kind = int(aK.y + .5);
  if (k < 0. || k > 1.) { gl_Position = vec4(2.); gl_PointSize = 0.; vCol = vec4(0.); vSoft = 1.; vZ = 0.; return; }
  bool puff = kind == 0 && aK.x > .09; float drag = puff ? 3.6 : 1.1, g = puff ? -.25 : kind == 6 ? 1.6 : -13.;
  vec3 w = aO.xyz + aV.xyz * (1. - exp(-drag * age)) / drag + vec3(0., .5 * g * age * age, 0.);
  if (kind == 6) w += vec3(sin(age * 9. + aK.w * 40.), 0., cos(age * 8. + aK.w * 30.)) * .09;
  vec4 mv = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * mv; float z = max(.05, -mv.z); vZ = z;
  float grow = puff ? 1. + 2.6 * sqrt(k) : 1. - .4 * k, base = aK.x * grow * uProj / z, c = cocPx(z), s = max(1.5, base + c * .8);
  float fade = puff ? pow(1. - k, 1.6) * smoothstep(0., .04, k) : smoothstep(1., .7, k); float cov = min(1., base * base / (s * s) * 1.3);
  vec3 L = lightAt(aO.xyz + vec3(0., .3, 0.)); vec3 alb = kind == 0 ? vec3(.78, .68, .5) : kind == 1 ? vec3(.8, .25, .25) : kind == 3 ? vec3(.55, .03, .04) : kind == 4 ? vec3(.55, .72, .6) : vec3(.86, .8, .66);
  if (kind == 2) { float h = 1. - k; vCol = vec4(vec3(1., .45 + .4 * h, .12 + .5 * h * h) * 9. * h * cov, 0.); }
  else if (kind == 6) { vCol = vec4(vec3(1., .34, .07) * 5. * (1. - k) * cov * (.4 + .6 * fract(aK.w * 7. + age * 3.)), 0.); }
  else { float a = fade * cov * (puff ? .3 : 1.) * aK.z; vCol = vec4(alb * L * .32 * a, a); }
  vSoft = puff ? 1. : .35; gl_PointSize = s;
}`,
      fragmentShader: FX_FRAG,
    });
    this.points = new Points(g, m);
    this.points.frustumCulled = false;
  }
  emit(kind: Puff, p: Vector3, count: number, o: { speed?: number; up?: number; spread?: number; size?: number; life?: number; dir?: Vector3; alpha?: number } = {}) {
    const sp = o.speed ?? 2, sz = o.size ?? 0.05, li = o.life ?? 0.7, spr = o.spread ?? 0.15, k = KINDS.indexOf(kind);
    for (let i = 0; i < count; i++) {
      const j = this.at; this.at = (this.at + 1) % this.n;
      const a = Math.random() * Math.PI * 2, y = Math.random() * 2 - 1, r = Math.sqrt(1 - y * y), q = sp * (0.35 + Math.random() * 0.8);
      this.A.setXYZW(j, p.x + (Math.random() - 0.5) * spr, p.y + (Math.random() - 0.5) * spr * 0.5, p.z + (Math.random() - 0.5) * spr, this.time.value + Math.random() * 0.03);
      this.B.setXYZW(j, Math.cos(a) * r * q + (o.dir?.x ?? 0), Math.abs(y) * q * 0.7 + (o.up ?? 0) + (o.dir?.y ?? 0), Math.sin(a) * r * q + (o.dir?.z ?? 0), li * (0.6 + Math.random() * 0.7));
      this.C.setXYZW(j, sz * (0.5 + Math.random()), k, o.alpha ?? 1, Math.random());
    }
    this.A.needsUpdate = this.B.needsUpdate = this.C.needsUpdate = true;
  }
}

const FLAME_V = /* glsl */ `
uniform vec3 uCamR; varying vec2 vP; varying float vZ, vSz; uniform float uFocus, uCoc, uMaxC, uProj; attribute vec4 iPos; attribute float iSeed; varying float vSeed;
void main(){ vP = position.xy * 2.; float s = iPos.w; vSeed = iSeed;
  vec3 w = iPos.xyz + uCamR * position.x * s * 1.7 + vec3(0., (position.y + .42) * s * 3.4, 0.);
  vec4 mv = viewMatrix * vec4(w, 1.); vZ = -mv.z; vSz = uProj * s / vZ; gl_Position = projectionMatrix * mv; }`;
const FLAME_F = /* glsl */ `
uniform sampler2D tD; uniform vec2 uRes; uniform float uT, uFocus, uCoc, uMaxC; varying vec2 vP; varying float vZ, vSz, vSeed;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  if (gl_FragCoord.z > texture2D(tD, gl_FragCoord.xy / uRes).r) discard;
  float t = floor(uT * 12.) / 12. + vSeed * 9., y = vP.y * .5 + .5; vec2 p = vP;
  p.x += (n(vec2(y * 2.6 - t * 3.1, t)) - .5) * .75 * y + (n(vec2(y * 6. - t * 5., 3.)) - .5) * .25 * y;
  float soft = clamp(min(uMaxC, abs(uCoc * (vZ - uFocus) / vZ)) / max(vSz, 1.) * .9, .06, .8);
  float w = .34 * pow(max(0., 1. - y), .62) * smoothstep(-.02, .16, y), d = abs(p.x) - w;
  float body = smoothstep(soft, -soft * .4, d) * smoothstep(1., .72, y);
  float core = smoothstep(soft, -soft, abs(p.x) - w * .45) * smoothstep(.62, .2, y) * smoothstep(.02, .14, y);
  vec3 c = mix(vec3(1., .36, .07), vec3(1., .74, .32), core) * (body * 3.4 + core * 7.);
  c += vec3(.08, .22, 1.) * smoothstep(soft * 1.4, 0., abs(p.x) - .17) * smoothstep(.26, .06, y) * smoothstep(.0, .08, y) * 2.2;
  gl_FragColor = vec4(c * (1. - soft * .5), body * .25);
}`;

export class Effects {
  scene = new Scene();
  bursts: Bursts;
  private dust: Dust;
  private u: Record<string, IUniform>;
  private time: IUniform<number> = { value: 0 };
  private flames?: Mesh;
  private flameMat: ShaderMaterial;
  constructor(private r: WebGLRenderer, size: number) {
    this.u = {
      uGI0: shared.uGI0, uGI1: shared.uGI1, uGI2: shared.uGI2, uGIMin: shared.uGIMin, uGIInv: shared.uGIInv, uKeyMap: shared.uKeyMap, uKeyMat: shared.uKeyMat,
      uKP: { value: new Vector3() }, uKD: { value: new Vector3() }, uKC: { value: new Vector3() }, uKA: { value: new Vector2() }, uLP: { value: new Vector3() }, uLC: { value: new Vector3() },
      uFocus: { value: 5 }, uCoc: { value: 10 }, uMaxC: { value: 40 }, uProj: { value: 500 }, tD: { value: null }, uRes: { value: new Vector2(1, 1) },
    };
    this.dust = new Dust(r, size, this.u);
    this.bursts = new Bursts(this.u, this.time);
    this.flameMat = new ShaderMaterial({
      vertexShader: FLAME_V, fragmentShader: FLAME_F, depthTest: false, depthWrite: false, transparent: true,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { ...this.u, uT: this.time, uCamR: { value: new Vector3() } },
    });
    this.scene.add(this.dust.points, this.bursts.points);
  }
  setFlames(list: { p: Vector3; s: number }[]) {
    if (this.flames) { this.scene.remove(this.flames); this.flames.geometry.dispose(); this.flames = undefined; }
    if (!list.length) return;
    const q = new PlaneGeometry(1, 1), n = list.length, pos: number[] = [], ip: number[] = [], is: number[] = [], idx: number[] = [];
    const P = q.getAttribute('position');
    list.forEach((f, i) => {
      for (let k = 0; k < 4; k++) { pos.push(P.getX(k), P.getY(k), 0); ip.push(f.p.x, f.p.y, f.p.z, f.s); is.push((i * 0.618) % 1); }
      idx.push(...[0, 2, 1, 2, 3, 1].map((v) => v + i * 4));
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('iPos', new BufferAttribute(new Float32Array(ip), 4));
    g.setAttribute('iSeed', new BufferAttribute(new Float32Array(is), 1));
    g.setIndex(idx);
    this.flames = new Mesh(g, this.flameMat);
    this.flames.frustumCulled = false; this.flames.renderOrder = n;
    this.scene.add(this.flames);
  }
  update(dt: number, t24: number, cam: { pos: Vector3; right: Vector3; proj: number }, pl: Vector3, pv: Vector3, gust: Vector3) {
    this.time.value = t24;
    this.dust.step(this.r, Math.min(dt, 1 / 20), t24, cam.pos, pl, pv, gust);
    (this.flameMat.uniforms.uCamR.value as Vector3).copy(cam.right);
    this.u.uProj.value = cam.proj;
  }
  /** Bind the frame's lens and light so sprites match the plate they are composited over. */
  bind(c: Cinema, key: { p: Vector3; d: Vector3; c: Vector3; a: Vector2 }, lamp: { p: Vector3; c: Vector3 }) {
    const L = c.lens;
    this.u.uFocus.value = L.focus; this.u.uCoc.value = L.coc * 2; this.u.uMaxC.value = L.max * 2.2;
    this.u.tD.value = c.depth; this.u.uRes.value.set(c.w, c.h);
    this.u.uKP.value.copy(key.p); this.u.uKD.value.copy(key.d); this.u.uKC.value.copy(key.c); this.u.uKA.value.copy(key.a);
    this.u.uLP.value.copy(lamp.p); this.u.uLC.value.copy(lamp.c);
  }
}
