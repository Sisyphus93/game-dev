import {
  DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, RGBAFormat, ShaderMaterial, UnsignedByteType, UnsignedIntType,
  Vector2, Vector3, WebGLRenderTarget, type Camera, type IUniform, type PerspectiveCamera, type Scene, type SpotLight, type WebGLRenderer,
} from 'three';
import { shared } from './materials';
import { blit, FSV, makeFilmLUT, pixel } from './textures';

export const NP = 5;
export type Tier = 0 | 1 | 2;

/** Everything the lens and the air need to know for one frame. */
export interface Shot {
  focus: number;
  /** Circle of confusion scale: diameter at infinity as a fraction of frame width. */
  coc: number;
  exposure: number;
  time: number;
  frame24: number;
  frame12: number;
  fog: { density: number; base: number; fall: number; albedo: Vector3; g: number; ambient: number };
  points: { pos: Vector3; power: Vector3 }[];
  key: SpotLight;
  beam: SpotLight;
  /** 0 clean … 1 enamel gone. */
  hurt: number;
  /** Fade to black. */
  fade: number;
  vignette: number;
  grain: number;
}

const HEAD = /* glsl */ `
precision highp float; varying vec2 vUv;
uniform sampler2D tD; uniform mat4 uIP, uIV; uniform vec2 uNF, uPx; uniform vec3 uCam;
float lin(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
vec3 vpos(vec2 u, float d){ vec4 p = uIP * vec4(u * 2. - 1., d * 2. - 1., 1.); return p.xyz / p.w; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`;

const AO = HEAD + /* glsl */ `
uniform float uR, uF;
void main(){
  float d = texture2D(tD, vUv).r;
  if (d >= 1.) { gl_FragColor = vec4(1., 1e4, 0., 1.); return; }
  vec3 P = vpos(vUv, d);
  vec2 e = uPx;
  vec3 r1 = vpos(vUv + vec2(e.x, 0.), texture2D(tD, vUv + vec2(e.x, 0.)).r) - P, l1 = P - vpos(vUv - vec2(e.x, 0.), texture2D(tD, vUv - vec2(e.x, 0.)).r);
  vec3 u1 = vpos(vUv + vec2(0., e.y), texture2D(tD, vUv + vec2(0., e.y)).r) - P, b1 = P - vpos(vUv - vec2(0., e.y), texture2D(tD, vUv - vec2(0., e.y)).r);
  vec3 N = normalize(cross(abs(r1.z) < abs(l1.z) ? r1 : l1, abs(u1.z) < abs(b1.z) ? u1 : b1));
  float rad = min(.16, uR / -P.z * .55), a0 = ign(gl_FragCoord.xy + uF * 5.3) * 6.2832, occ = 0.;
  float asp = uPx.y / uPx.x;
  for (int i = 0; i < 9; i++) {
    float k = (float(i) + .6) / 9., a = a0 + float(i) * 2.39996;
    vec2 q = vUv + vec2(cos(a), sin(a) * asp) * rad * k * k;
    vec3 v = vpos(q, texture2D(tD, q).r) - P; float l = length(v);
    occ += max(0., dot(N, v) / l - .13) * smoothstep(uR * 1.2, uR * .2, l);
  }
  gl_FragColor = vec4(clamp(1. - occ / 9. * 2.3, 0., 1.), -P.z, 0., 1.);
}`;

const FOG = HEAD + /* glsl */ `
#include <packing>
#define NP ${NP}
uniform highp sampler3D uGI0, uGI1, uGI2; uniform vec3 uGIMin, uGIInv;
uniform sampler2D tK, tB; uniform mat4 uKM, uBM;
uniform vec3 uKP, uKD, uKC, uBP, uBD, uBC, uAlbedo; uniform vec2 uKA, uBA;
uniform vec3 uPP[NP], uPC[NP];
uniform float uDen, uBase, uFall, uG, uAmb, uT, uF, uFar;
float dH(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float nz(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(dH(i),dH(i+vec3(1,0,0)),f.x),mix(dH(i+vec3(0,1,0)),dH(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(dH(i+vec3(0,0,1)),dH(i+vec3(1,0,1)),f.x),mix(dH(i+vec3(0,1,1)),dH(i+vec3(1,1,1)),f.x),f.y),f.z); }
float hg(float c, float g){ return (1. - g*g) / (12.566 * pow(max(1e-3, 1. + g*g - 2.*g*c), 1.5)); }
float vis(sampler2D m, mat4 M, vec3 p){ vec4 c = M * vec4(p, 1.); c.xyz /= c.w; if (c.w < 0. || c.x < 0. || c.y < 0. || c.x > 1. || c.y > 1.) return 0.; return step(c.z - .0008, unpackRGBAToDepth(texture2D(m, c.xy))); }
vec3 spot(vec3 p, vec3 rd, vec3 lp, vec3 ld, vec3 lc, vec2 ca, sampler2D m, mat4 M){
  if (lc.r + lc.g + lc.b < 1e-3) return vec3(0.);
  vec3 v = p - lp; float d2 = dot(v, v), c = dot(v, ld) / sqrt(d2);
  if (c < ca.x) return vec3(0.);
  return lc * smoothstep(ca.x, ca.y, c) / max(d2, 1.) * vis(m, M, p) * (hg(-dot(rd, v) / sqrt(d2), uG) + .02);
}
void main(){
  float d = texture2D(tD, vUv).r; vec3 V = vpos(vUv, min(d, .99999));
  vec3 W = (uIV * vec4(V, 0.)).xyz; float L = min(length(W), uFar); vec3 rd = normalize(W);
  float j = ign(gl_FragCoord.xy + 5.588 * uF), T = 1., t0 = 0.; vec3 S = vec3(0.), amb = vec3(0.);
  for (int i = 0; i < STEPS; i++) {
    float t1 = L * pow((float(i) + 1.) / float(STEPS), 1.4), t = mix(t0, t1, j), dt = t1 - t0; t0 = t1;
    vec3 p = uCam + rd * t;
    float den = uDen * exp(-max(0., p.y - uBase) * uFall) * (.45 + 1.1 * nz(p * .22 + vec3(uT * .05, -uT * .02, uT * .03)));
    #if STEPS > 16
    if (i % 2 == 0)
    #else
    if (i % 4 == 0)
    #endif
    { vec3 q = (p - uGIMin) * uGIInv; amb = vec3(texture(uGI0, q).x, texture(uGI1, q).x, texture(uGI2, q).x) * uAmb; }
    vec3 Li = amb * .0796 * 3.1416 + spot(p, rd, uKP, uKD, uKC, uKA, tK, uKM) + spot(p, rd, uBP, uBD, uBC, uBA, tB, uBM);
    float a = exp(-den * dt);
    S += T * Li * uAlbedo * (1. - a);
    T *= a;
  }
  // practicals: closed-form airlight along the ray
  for (int i = 0; i < NP; i++) {
    vec3 q = uCam - uPP[i]; float b = dot(rd, q), c = dot(q, q), s = 1. / sqrt(max(.05, c - b*b));
    float den = uDen * exp(-max(0., uPP[i].y - uBase) * uFall);
    S += uPC[i] * uAlbedo * den * .0796 * s * (atan((L + b) * s) - atan(b * s));
  }
  gl_FragColor = vec4(S, T);
}`;

const LIT = HEAD + /* glsl */ `
uniform sampler2D tC, tA, tF; uniform vec2 uHP; uniform float uAO;
void main(){
  vec4 c = texture2D(tC, vUv); float z = lin(texture2D(tD, vUv).r);
  float ao = 0., wa = 0.; vec4 f = vec4(0.); float wf = 0.;
  for (int i = 0; i < 9; i += LSTEP) {
    vec2 o = vec2(float(i % 3) - 1., float(i / 3) - 1.) * uHP;
    vec4 a = texture2D(tA, vUv + o * 1.1);
    float w = 1. / (.02 + abs(a.g - z) / z); ao += a.r * w; wa += w;
    float zf = lin(texture2D(tD, vUv + o * 1.5).r), q = 1. / (.04 + abs(zf - z) / z);
    f += texture2D(tF, vUv + o * 1.5) * q; wf += q;
  }
  ao = mix(1., ao / wa, uAO); f /= wf;
  vec3 col = min(c.rgb, vec3(60.)) * mix(vec3(ao), vec3(1.), vec3(.12, .06, .03) * (1. - ao));
  gl_FragColor = vec4(col * f.a + f.rgb, 1.);
}`;

const PRE = HEAD + /* glsl */ `
uniform sampler2D tC; uniform float uFocus, uCoc, uMax;
float coc(float z){ return clamp(uCoc * (z - uFocus) / z, -uMax, uMax); }
void main(){
  vec3 c = vec3(0.); float w = 0., near = 0., far = 1e3;
  for (int i = 0; i < 4; i++) {
    vec2 u = vUv + (vec2(float(i & 1), float(i >> 1)) - .5) * uPx;
    vec3 s = texture2D(tC, u).rgb; float k = coc(lin(texture2D(tD, u).r));
    float q = 1. / (1. + max(s.r, max(s.g, s.b)) * .6);
    c += s * q; w += q; near = min(near, k); far = min(far, k);
  }
  gl_FragColor = vec4(c / w, near < -.5 ? near : far);
}`;

const TILE = HEAD + /* glsl */ `
uniform sampler2D tC; uniform vec2 uSP; uniform int uN;
void main(){ float m = 0.;
  if (uN == 0) for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) m = max(m, -texture2D(tC, vUv + (vec2(float(x), float(y)) - 3.5) * uSP).a);
  else for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) m = max(m, -texture2D(tC, vUv + vec2(float(x), float(y)) * uSP).a);
  gl_FragColor = vec4(-m); }`;

const DOF = HEAD + /* glsl */ `
uniform sampler2D tC, tN; uniform float uF;
void main(){
  vec4 c0 = texture2D(tC, vUv); float s0 = abs(c0.a), nm = -texture2D(tN, vUv).a, R = max(s0, nm);
  if (R < .6) { gl_FragColor = vec4(c0.rgb, 0.); return; }
  vec3 col = c0.rgb; float tot = 1., na = 0., a0 = ign(gl_FragCoord.xy + uF * 3.1) * 6.2832;
  // cat's-eye: the barrel clips the disc toward the frame edge
  vec2 ce = (vUv - .5) * vec2(1., uPx.x / uPx.y); float cl = length(ce); vec2 cd = cl > 1e-3 ? ce / cl : vec2(0.);
  for (int i = 0; i < TAPS; i++) {
    float r = sqrt((float(i) + .5) / float(TAPS)) , a = a0 + float(i) * 2.39996323;
    vec2 o = vec2(cos(a), sin(a));
    if (length(o * r + cd * cl * .75) > 1.02) continue;
    vec4 c = texture2D(tC, vUv + o * r * R * uPx);
    float s = abs(c.a);
    if (c.a > c0.a) s = min(s, s0 * 2.);
    float m = smoothstep(r * R - 1., r * R + 1., s);
    col += mix(col / tot, c.rgb, m); tot += 1.;
    if (c.a < -.5) na += m;
  }
  gl_FragColor = vec4(col / tot, clamp(na / tot * 2.2, 0., 1.));
}`;

const MIX = HEAD + /* glsl */ `
uniform sampler2D tC, tB; uniform float uFocus, uCoc, uMax; uniform vec2 uHP;
void main(){
  vec3 s = texture2D(tC, vUv).rgb; float z = lin(texture2D(tD, vUv).r);
  float k = abs(clamp(uCoc * (z - uFocus) / z, -uMax, uMax));
  vec4 b = (texture2D(tB, vUv + uHP * vec2(.6, .25)) + texture2D(tB, vUv + uHP * vec2(-.25, .6)) + texture2D(tB, vUv + uHP * vec2(-.6, -.25)) + texture2D(tB, vUv + uHP * vec2(.25, -.6))) * .25;
  gl_FragColor = vec4(mix(s, b.rgb, max(smoothstep(.35, 1.3, k), b.a)), 1.);
}`;

const DOWN = /* glsl */ `varying vec2 vUv; uniform sampler2D tC; uniform vec2 uPx; uniform float uK;
void main(){ vec3 c = texture2D(tC, vUv).rgb * 4.;
  c += texture2D(tC, vUv + uPx).rgb + texture2D(tC, vUv - uPx).rgb + texture2D(tC, vUv + uPx * vec2(1., -1.)).rgb + texture2D(tC, vUv + uPx * vec2(-1., 1.)).rgb;
  c /= 8.; if (uK > 0.) c = min(c, vec3(24.)) * smoothstep(.25, 1.6, max(c.r, max(c.g, c.b))); gl_FragColor = vec4(c, 1.); }`;
const UP = /* glsl */ `varying vec2 vUv; uniform sampler2D tC, tL; uniform vec2 uPx; uniform float uK;
void main(){ vec3 c = vec3(0.);
  for (int i = 0; i < 8; i++) { float a = float(i) * .7854; c += texture2D(tL, vUv + vec2(cos(a), sin(a)) * uPx * 1.4).rgb; }
  gl_FragColor = vec4(texture2D(tC, vUv).rgb + c * .125 * uK, 1.); }`;

const FINAL = HEAD + /* glsl */ `
uniform sampler2D tC, tB0, tB1; uniform highp sampler3D tL;
uniform float uExp, uT, uF24, uF12, uHurt, uFade, uVig, uGrain; uniform vec2 uRes;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float grain(vec2 p, float s){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h(i + s), h(i + vec2(1,0) + s), f.x), mix(h(i + vec2(0,1) + s), h(i + vec2(1,1) + s), f.x), f.y) - .5; }
void main(){
  float asp = uRes.x / uRes.y;
  // gate weave, then the lens
  vec2 u = vUv + (vec2(h(vec2(uF24, 1.)), h(vec2(uF24, 2.))) - .5) * .0011;
  vec2 c = u - .5; float r2 = dot(c * vec2(asp, 1.), c * vec2(asp, 1.));
  c *= 1. + r2 * .014 - .004; u = c + .5;
  vec2 ca = c * r2 * .0065;
  vec3 col = vec3(texture2D(tC, u + ca).r, texture2D(tC, u).g, texture2D(tC, u - ca).b);
  vec3 bl = texture2D(tB0, u).rgb, wide = texture2D(tB1, u).rgb;
  col += bl * .05 + wide * vec3(.075, .03, .018);
  // halation: light through the base, back into the red layer
  col += max(0., bl.r - col.r * .35) * vec3(.085, .017, .004);
  float ev = uExp * (1. + (h(vec2(uF12, 7.)) - .5) * .03);
  col *= ev * pow(1. / (1. + r2 * uVig), 2.);
  col = mix(col, col * vec3(1.15, .42, .36) + vec3(.02, 0., 0.) * r2, uHurt * smoothstep(.05, .6, r2));
  vec3 lg = clamp((log2(max(col, 1e-5) / .18) + 8.5) / 14., 0., 1.);
  col = texture(tL, lg * (31. / 32.) + .5 / 32.).rgb;
  // grain sits in the density, strongest in the mids
  float l = dot(col, vec3(.3, .59, .11)), s = uF24 * 17.13; vec2 gp = vUv * uRes / max(1., uRes.y / 900.);
  vec3 g = vec3(grain(gp / 1.25, s), grain(gp / 1.25 + 31., s), grain(gp / 1.4 + 67., s));
  col += (dot(g, vec3(.33)) * .7 + g * .3) * uGrain * (.35 + 1.3 * sqrt(max(l, 0.)) * (1. - l));
  // the odd hair in the gate
  vec2 sp = vec2(h(vec2(floor(uF24 / 2.), 3.)), h(vec2(floor(uF24 / 2.), 4.)));
  float sk = length((vUv - sp) * vec2(asp, 1.) * vec2(1., 1. + 2. * sp.x)) ;
  col = mix(col, vec3(.86, .83, .75), smoothstep(.0021, .0012, sk) * step(.93, h(vec2(floor(uF24 / 2.), 9.))) * .5);
  gl_FragColor = vec4(max(col, 0.) * (1. - uFade), 1.);
}`;

const TIERS = [
  { steps: 12, taps: 24, msaa: 0, half: 3 },
  { steps: 20, taps: 44, msaa: 4, half: 2 },
  { steps: 30, taps: 72, msaa: 4, half: 2 },
];

/** Large-format camera: scene, air, lens, stock. */
export class Cinema {
  scene!: WebGLRenderTarget;
  depth!: DepthTexture;
  w = 0;
  h = 0;
  private rt: Record<string, WebGLRenderTarget> = {};
  private mips: WebGLRenderTarget[] = [];
  private ups: WebGLRenderTarget[] = [];
  private m: Record<string, ShaderMaterial> = {};
  private u: Record<string, IUniform>;
  private white = pixel();
  private tp = new Vector3();

  constructor(private r: WebGLRenderer, public tier: Tier) {
    this.u = {
      tD: { value: null }, uIP: { value: new Matrix4() }, uIV: { value: new Matrix4() }, uNF: { value: new Vector2() },
      uPx: { value: new Vector2() }, uHP: { value: new Vector2() }, uCam: { value: new Vector3() },
      tC: { value: null }, tA: { value: null }, tF: { value: null }, tN: { value: null }, tB: { value: null },
      uF: { value: 0 }, uR: { value: 1.5 }, uAO: { value: 0.85 },
      uFocus: { value: 6 }, uCoc: { value: 10 }, uMax: { value: 18 },
      uGI0: shared.uGI0, uGI1: shared.uGI1, uGI2: shared.uGI2, uGIMin: shared.uGIMin, uGIInv: shared.uGIInv,
      tK: { value: this.white }, uKM: { value: new Matrix4() }, uBM: { value: new Matrix4() },
      uKP: { value: new Vector3() }, uKD: { value: new Vector3() }, uKC: { value: new Vector3() }, uKA: { value: new Vector2() },
      uBP: { value: new Vector3() }, uBD: { value: new Vector3() }, uBC: { value: new Vector3() }, uBA: { value: new Vector2() },
      uPP: { value: Array.from({ length: NP }, () => new Vector3()) }, uPC: { value: Array.from({ length: NP }, () => new Vector3()) },
      uDen: { value: 0.02 }, uBase: { value: 0 }, uFall: { value: 0.1 }, uG: { value: 0.4 }, uAmb: { value: 1 }, uAlbedo: { value: new Vector3(1, 1, 1) },
      uT: { value: 0 }, uFar: { value: 90 },
    };
    this.build();
  }

  private make(fs: string, extra: Record<string, IUniform> = {}, defines: Record<string, number> = {}) {
    return new ShaderMaterial({ vertexShader: FSV, fragmentShader: fs, uniforms: { ...this.u, ...extra }, defines, depthTest: false, depthWrite: false });
  }

  private build() {
    for (const k in this.m) this.m[k].dispose();
    const t = TIERS[this.tier];
    const own = (extra: Record<string, IUniform>) => extra;
    this.m = {
      ao: this.make(AO), fog: this.make(FOG, own({ tB: { value: this.white } }), { STEPS: t.steps }), lit: this.make(LIT, {}, { LSTEP: this.tier === 2 ? 1 : 2 }), pre: this.make(PRE),
      tile: this.make(TILE, own({ uSP: { value: new Vector2() }, uN: { value: 0 } })),
      dof: this.make(DOF, own({ uPx: { value: new Vector2() } }), { TAPS: t.taps }), mix: this.make(MIX),
      down: new ShaderMaterial({ vertexShader: FSV, fragmentShader: DOWN, depthTest: false, depthWrite: false, uniforms: { tC: { value: null }, uPx: { value: new Vector2() }, uK: { value: 0 } } }),
      up: new ShaderMaterial({ vertexShader: FSV, fragmentShader: UP, depthTest: false, depthWrite: false, uniforms: { tC: { value: null }, tL: { value: null }, uPx: { value: new Vector2() }, uK: { value: 1 } } }),
      final: this.make(FINAL, own({
        tB0: { value: null }, tB1: { value: null }, tL: { value: makeFilmLUT() }, uExp: { value: 1 }, uF24: { value: 0 }, uF12: { value: 0 },
        uHurt: { value: 0 }, uFade: { value: 0 }, uVig: { value: 0.6 }, uGrain: { value: 0.07 }, uRes: { value: new Vector2() },
      })),
    };
  }

  setTier(t: Tier) {
    if (t === this.tier) return;
    this.tier = t;
    this.build();
    const { w, h } = this;
    this.w = 0;
    this.setSize(w, h);
  }

  setSize(w: number, h: number) {
    w = Math.max(64, Math.round(w)); h = Math.max(64, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.scene?.dispose(); this.depth?.dispose();
    for (const k in this.rt) this.rt[k].dispose();
    [...this.mips, ...this.ups].forEach((t) => t.dispose());
    const t = TIERS[this.tier];
    this.depth = new DepthTexture(w, h, UnsignedIntType);
    this.depth.minFilter = this.depth.magFilter = NearestFilter;
    this.scene = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: t.msaa, depthTexture: this.depth });
    const mk = (a: number, b: number, type: typeof HalfFloatType | typeof UnsignedByteType = HalfFloatType) =>
      new WebGLRenderTarget(Math.max(1, Math.round(a)), Math.max(1, Math.round(b)), { type, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.rt = {
      ao: mk(w / 2, h / 2), fog: mk(w / t.half, h / t.half), lit: mk(w, h), pre: mk(w / 2, h / 2),
      t0: mk(w / 16, h / 16), t1: mk(w / 16, h / 16), dof: mk(w / 2, h / 2), mix: mk(w, h),
    };
    this.mips = []; this.ups = [];
    let a = w / 2, b = h / 2;
    for (let i = 0; i < 6; i++) { this.mips.push(mk(a, b)); if (i < 5) this.ups.push(mk(a, b)); a /= 2; b /= 2; }
  }

  render(scene: Scene, cam: PerspectiveCamera, fx: { scene: Scene; camera: Camera } | null, s: Shot) {
    const { r, u, m, rt } = this;
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(scene, cam);

    (u.uIP.value as Matrix4).copy(cam.projectionMatrixInverse);
    (u.uIV.value as Matrix4).copy(cam.matrixWorld);
    u.uNF.value.set(cam.near, cam.far); u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    u.uPx.value.set(1 / this.w, 1 / this.h); u.uHP.value.set(2 / this.w, 2 / this.h);
    u.tD.value = this.depth; u.uF.value = s.frame24 % 64; u.uT.value = s.time;

    blit(r, m.ao, rt.ao);

    const spot = (l: SpotLight, P: string, D: string, C: string, A: string, M: string) => {
      l.getWorldPosition(u[P].value); l.target.getWorldPosition(this.tp);
      (u[D].value as Vector3).copy(this.tp).sub(u[P].value).normalize();
      (u[C].value as Vector3).set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.visible ? l.intensity : 0);
      (u[A].value as Vector2).set(Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)));
      if (l.shadow.map) (u[M].value as Matrix4).copy(l.shadow.matrix);
      return l.shadow.map?.texture ?? this.white;
    };
    u.tK.value = spot(s.key, 'uKP', 'uKD', 'uKC', 'uKA', 'uKM');
    m.fog.uniforms.tB.value = spot(s.beam, 'uBP', 'uBD', 'uBC', 'uBA', 'uBM');
    shared.uKeyMap.value = u.tK.value; (shared.uKeyMat.value as Matrix4).copy(u.uKM.value); (shared.uKeyPos.value as Vector3).copy(u.uKP.value);
    for (let i = 0; i < NP; i++) {
      const p = s.points[i];
      if (p) { u.uPP.value[i].copy(p.pos); u.uPC.value[i].copy(p.power); } else u.uPC.value[i].set(0, 0, 0);
    }
    u.uDen.value = s.fog.density; u.uBase.value = s.fog.base; u.uFall.value = s.fog.fall; u.uG.value = s.fog.g; u.uAmb.value = s.fog.ambient;
    u.uAlbedo.value.copy(s.fog.albedo);
    blit(r, m.fog, rt.fog);

    u.tC.value = this.scene.texture; u.tA.value = rt.ao.texture; u.tF.value = rt.fog.texture;
    blit(r, m.lit, rt.lit);

    // circle of confusion in half-resolution pixels (radius)
    u.uFocus.value = s.focus; u.uCoc.value = (s.coc * this.w) / 4; u.uMax.value = Math.max(6, this.h / 46);
    u.tC.value = rt.lit.texture;
    blit(r, m.pre, rt.pre);
    m.tile.uniforms.uN.value = 0; m.tile.uniforms.uSP.value.set(2 / this.w, 2 / this.h);
    u.tC.value = rt.pre.texture; blit(r, m.tile, rt.t0);
    m.tile.uniforms.uN.value = 1; m.tile.uniforms.uSP.value.set(16 / this.w, 16 / this.h);
    u.tC.value = rt.t0.texture; blit(r, m.tile, rt.t1);
    u.tC.value = rt.pre.texture; u.tN.value = rt.t1.texture; m.dof.uniforms.uPx.value.set(2 / this.w, 2 / this.h);
    blit(r, m.dof, rt.dof);
    u.tC.value = rt.lit.texture; u.tB.value = rt.dof.texture;
    blit(r, m.mix, rt.mix);

    if (fx) {
      r.setRenderTarget(rt.mix);
      const ac = r.autoClear;
      r.autoClear = false;
      r.render(fx.scene, fx.camera);
      r.autoClear = ac;
    }

    const D = m.down.uniforms, U = m.up.uniforms;
    let src = rt.mix;
    this.mips.forEach((t, i) => {
      D.tC.value = src.texture; D.uPx.value.set(1 / src.width, 1 / src.height); D.uK.value = i === 0 ? 1 : 0;
      blit(r, m.down, t); src = t;
    });
    let low = this.mips[5];
    for (let i = 4; i >= 0; i--) {
      U.tC.value = this.mips[i].texture; U.tL.value = low.texture; U.uPx.value.set(1 / low.width, 1 / low.height); U.uK.value = 0.9;
      blit(r, m.up, this.ups[i]); low = this.ups[i];
    }

    const F = m.final.uniforms;
    F.tC.value = rt.mix.texture; F.tB0.value = this.ups[0].texture; F.tB1.value = this.ups[3].texture;
    F.uExp.value = s.exposure; F.uF24.value = s.frame24 % 1024; F.uF12.value = s.frame12 % 1024;
    F.uHurt.value = s.hurt; F.uFade.value = s.fade; F.uVig.value = s.vignette; F.uGrain.value = s.grain; F.uRes.value.set(this.w, this.h);
    blit(r, m.final, null);
  }

  /** Values FX sprites need to defocus themselves. */
  get lens() { return { focus: this.u.uFocus.value as number, coc: (this.u.uCoc.value as number) * 2, max: (this.u.uMax.value as number) * 2, h: this.h }; }
}
