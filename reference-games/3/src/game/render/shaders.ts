import { GI_GLSL } from "./materials";
import { LOG_MAX, LOG_MIN, LUT_N } from "./lut";

const HEAD = /* glsl */ `
#define PI 3.14159265
varying vec2 vUv; out vec4 o;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

/** scalable ambient obscurance on a spiral of depth taps */
export const AO = /* glsl */ `${HEAD}
uniform sampler2D tDepth; uniform mat4 uProj, uPI; uniform vec2 uRes; uniform int uTaps; uniform float uRad, uGain, uSeed;
vec3 vp(vec2 uv){ vec4 p = uPI * vec4(vec3(uv, texture(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main(){
  float d = texture(tDepth, vUv).r;
  if (d >= 0.99999) { o = vec4(1.0, 1.0, 1.0, 1.0); return; }
  vec3 P = vp(vUv); vec2 px = 1.0 / uRes;
  vec3 r = vp(vUv + vec2(px.x, 0.0)) - P, l = P - vp(vUv - vec2(px.x, 0.0));
  vec3 u = vp(vUv + vec2(0.0, px.y)) - P, b = P - vp(vUv - vec2(0.0, px.y));
  vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float pr = min(uProj[1][1] * 0.5 * uRes.y * uRad / -P.z, uRes.y * 0.16);
  float a0 = ign(gl_FragCoord.xy + uSeed * 5.588) * 6.2832, s = 0.0, R2 = uRad * uRad;
  for (int i = 0; i < uTaps; i++) {
    float t = (float(i) + 0.5) / float(uTaps), a = a0 + t * 6.2832 * 4.0;
    vec3 v = vp(vUv + vec2(cos(a), sin(a)) * t * pr * px) - P;
    float vv = dot(v, v), vn = dot(v, N) - 0.004 * -P.z;
    float f = max(R2 - vv, 0.0);
    s += f * f * f * max(vn / (vv + 0.003), 0.0);
  }
  float ao = max(0.0, 1.0 - s * uGain * 5.0 / (R2 * R2 * R2 * float(uTaps)));
  o = vec4(ao, ao, ao, 1.0);
}`;

export const AO_BLUR = /* glsl */ `${HEAD}
uniform sampler2D tSrc, tDepth; uniform vec2 uPx; uniform vec2 uNF;
float lz(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
void main(){
  float z = lz(texture(tDepth, vUv).r), s = 0.0, w = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    if (abs(x) + abs(y) > 3) continue;
    vec2 u = vUv + vec2(float(x), float(y)) * uPx;
    float k = exp(-abs(lz(texture(tDepth, u).r) - z) / (0.04 * z + 0.02));
    s += texture(tSrc, u).r * k; w += k;
  }
  o = vec4(vec3(s / max(w, 1e-4)), 1.0);
}`;

/** single-scattering march: sun through its own shadow map, probes, flames and smoke columns */
export const FOG = /* glsl */ `
#include <packing>
${HEAD}
${GI_GLSL}
uniform sampler2D tDepth, tShadow; uniform highp sampler3D tNoise;
uniform mat4 uPI, uVI, uShM; uniform vec3 uCam, uSunDir, uSunCol, uFogC;
uniform vec4 uFogA; uniform vec4 uFogB; uniform float uAmb, uT, uSeed; uniform int uSteps;
uniform vec4 uLamp[6]; uniform vec3 uLampC[6]; uniform vec4 uCol[4]; uniform vec4 uColB[4];
float vis(vec3 p){
  vec4 c = uShM * vec4(p, 1.0); vec3 s = c.xyz / c.w;
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  return step(s.z - 0.0015, unpackRGBAToDepth(texture(tShadow, s.xy)));
}
float warp(float f){ return f * (0.35 + 0.65 * f); }
void main(){
  float d = texture(tDepth, vUv).r; bool sky = d >= 0.99999;
  vec4 v = uPI * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0); v.xyz /= v.w;
  float L = sky ? uFogB.z : min(length(v.xyz), uFogB.z);
  vec3 rd = normalize((uVI * vec4(normalize(v.xyz), 0.0)).xyz);
  float g = uFogB.y, ct = dot(rd, uSunDir);
  float ph = mix((1.0 - g * g) / (4.0 * PI * pow(max(1.0 + g * g - 2.0 * g * ct, 1e-3), 1.5)), 0.0796, 0.3);
  float j = ign(gl_FragCoord.xy + uSeed * 5.588238);
  bool sunOn = uSunCol.r + uSunCol.g > 0.001;
  vec3 acc = vec3(0.0); float T = 1.0, N = float(uSteps);
  for (int i = 0; i < uSteps; i++) {
    float s0 = L * warp(float(i) / N), s1 = L * warp(float(i + 1) / N), ds = s1 - s0;
    vec3 p = uCam + rd * mix(s0, s1, j);
    float n = texture(tNoise, p * vec3(0.045, 0.075, 0.045) + vec3(uT * 0.011, -uT * 0.006, uT * 0.007)).r * 0.65
            + texture(tNoise, p * vec3(0.16, 0.21, 0.16) + vec3(-uT * 0.017, uT * 0.009, uT * 0.02)).r * 0.35;
    float dn = uFogA.x + uFogA.y * exp(-max((p.y - uFogA.z) * uFogA.w, -1.1));
    dn *= max(0.0, 1.0 + (n - 0.5) * 3.2 * uFogB.x);
    for (int k = 0; k < 4; k++) {
      if (uCol[k].w <= 0.0) continue;
      vec3 q = p - uCol[k].xyz; float h = q.y / uColB[k].x;
      if (h <= 0.0 || h >= 1.0) continue;
      float a = h * 5.0 - uT * 1.4;
      q.xz += vec2(cos(a), sin(a * 1.3)) * 0.22 * h * uCol[k].w;
      float r = uCol[k].w * (0.5 + 0.55 * h);
      float sm = texture(tNoise, vec3(p.xz * 0.34, p.y * 0.2 - uT * 0.42)).r;
      dn += smoothstep(1.0, 0.15, length(q.xz) / r) * smoothstep(0.32, 0.72, sm + 0.12) * smoothstep(0.0, 0.05, h) * smoothstep(1.0, 0.6, h) * uColB[k].y;
    }
    giFetch(p);
    vec3 src = vec3(giR_.w, giG_.w, giB_.w) * uGiGain * 0.31831 * uAmb;
    if (sunOn) src += uSunCol * vis(p) * ph;
    for (int k = 0; k < 6; k++) {
      if (uLamp[k].w <= 0.0) continue;
      vec3 l = uLamp[k].xyz - p; float d2 = dot(l, l);
      src += uLampC[k] * 0.0796 / (d2 + 0.12) * smoothstep(uLamp[k].w * uLamp[k].w, 0.0, d2);
    }
    float tr = exp(-dn * ds);
    acc += T * (1.0 - tr) * src * uFogC; T *= tr;
  }
  if (sky) { acc *= uFogB.w; T = mix(1.0, T, uFogB.w); }
  o = vec4(acc, T);
}`;

/** occlusion + fog + thin-lens circle of confusion (signed, px radius) */
export const COMP = /* glsl */ `${HEAD}
uniform sampler2D tCol, tDepth, tAO, tFog; uniform vec2 uFogPx, uNF; uniform float uAoAmt, uFocus, uCocK, uMaxN, uMaxF;
float lz(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
void main(){
  vec3 c = texture(tCol, vUv).rgb; float d = texture(tDepth, vUv).r, z = lz(d);
  if (!(c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0)) c = vec3(0.0);
  c = min(c, vec3(60.0));
  if (uAoAmt > 0.0 && d < 0.99999) c *= mix(1.0, texture(tAO, vUv).r, uAoAmt);
  vec2 b = vUv / uFogPx - 0.5, f = fract(b), b0 = (floor(b) + 0.5) * uFogPx;
  vec4 fg = vec4(0.0); float w = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 k = vec2(float(i & 1), float(i >> 1)), u = b0 + k * uFogPx;
    vec2 m = mix(1.0 - f, f, k);
    float ww = m.x * m.y / (abs(lz(texture(tDepth, u).r) - z) / z * 6.0 + 0.02) + 1e-4;
    fg += texture(tFog, u) * ww; w += ww;
  }
  fg /= w;
  c = c * fg.a + fg.rgb;
  o = vec4(c, clamp(uCocK * (z - uFocus) / z, -uMaxN, uMaxF));
}`;

export const DOF_HALF = /* glsl */ `${HEAD}
uniform sampler2D tC; uniform vec2 uPx;
void main(){
  vec4 a = texture(tC, vUv + vec2(-0.5, -0.5) * uPx), b = texture(tC, vUv + vec2(0.5, -0.5) * uPx);
  vec4 c = texture(tC, vUv + vec2(-0.5, 0.5) * uPx), d = texture(tC, vUv + vec2(0.5, 0.5) * uPx);
  float mn = min(min(a.a, b.a), min(c.a, d.a)), av = (a.a + b.a + c.a + d.a) * 0.25;
  o = vec4((a.rgb + b.rgb + c.rgb + d.rgb) * 0.25, (mn < -1.0 ? mn : av) * 0.5);
}`;

/** scatter-as-gather bokeh in two layers, with the cat's-eye squeeze of a fast large-format lens */
export const DOF = /* glsl */ `${HEAD}
uniform sampler2D tH; uniform vec2 uPx; uniform int uTaps; uniform float uR, uAspect, uSeed;
void main(){
  vec4 c0 = texture(tH, vUv); float cs = abs(c0.a);
  vec2 e = (vUv - 0.5) * vec2(uAspect, 1.0); float el = length(e); vec2 en = el > 1e-3 ? e / el : vec2(1.0, 0.0);
  float rot = ign(gl_FragCoord.xy + uSeed * 5.588) * 6.2832, N = float(uTaps);
  float w0 = 1.0 / max(cs * cs, 1.0);
  vec3 bg = c0.rgb * w0 * (c0.a < -0.75 ? 0.02 : 1.0), nr = vec3(0.0); float bw = w0 * (c0.a < -0.75 ? 0.02 : 1.0), nw = 0.0;
  for (int i = 0; i < uTaps; i++) {
    float r = sqrt((float(i) + 0.7) / N) * uR, a = float(i) * 2.3999632 + rot;
    vec2 q = vec2(cos(a), sin(a)); q -= en * dot(q, en) * min(el * 0.55, 0.42);
    vec4 s = texture(tH, vUv + q * r * uPx);
    float ss = abs(s.a);
    if (s.a < -0.75) {
      float m = smoothstep(r - 1.0, r + 1.0, ss) / max(ss * ss, 1.0);
      nr += s.rgb * m; nw += m;
    } else {
      if (s.a > c0.a) ss = min(ss, cs * 2.0);
      float m = smoothstep(r - 1.0, r + 1.0, ss) / max(ss * ss, 1.0) * (1.0 + 0.6 * min(lum(s.rgb), 6.0));
      bg += s.rgb * m; bw += m;
    }
  }
  bg /= max(bw, 1e-5);
  float cov = clamp(nw * uR * uR / N * 1.15, 0.0, 1.0);
  if (nw > 0.0) nr /= nw;
  o = vec4(mix(bg, nr, cov), max(cov, smoothstep(0.35, 0.95, cs)));
}`;

export const DOWN = /* glsl */ `${HEAD}
uniform sampler2D tSrc; uniform vec2 uPx;
void main(){
  vec3 c = texture(tSrc, vUv).rgb * 4.0;
  c += texture(tSrc, vUv + uPx * vec2(-1.0, -1.0)).rgb + texture(tSrc, vUv + uPx * vec2(1.0, -1.0)).rgb;
  c += texture(tSrc, vUv + uPx * vec2(-1.0, 1.0)).rgb + texture(tSrc, vUv + uPx * vec2(1.0, 1.0)).rgb;
  o = vec4(min(c / 8.0, vec3(24.0)), 1.0);
}`;
export const UP = /* glsl */ `${HEAD}
uniform sampler2D tSrc, tAdd; uniform vec2 uPx; uniform float uMix;
void main(){
  vec3 c = vec3(0.0); vec2 p = uPx;
  c += texture(tSrc, vUv + vec2(-2.0, 0.0) * p).rgb + texture(tSrc, vUv + vec2(2.0, 0.0) * p).rgb + texture(tSrc, vUv + vec2(0.0, -2.0) * p).rgb + texture(tSrc, vUv + vec2(0.0, 2.0) * p).rgb;
  c += (texture(tSrc, vUv + vec2(-1.0, 1.0) * p).rgb + texture(tSrc, vUv + vec2(1.0, 1.0) * p).rgb + texture(tSrc, vUv + vec2(1.0, -1.0) * p).rgb + texture(tSrc, vUv + vec2(-1.0, -1.0) * p).rgb) * 2.0;
  o = vec4(mix(texture(tAdd, vUv).rgb, c / 12.0, uMix), 1.0);
}`;

/** lens + negative + print */
export const FILM = /* glsl */ `${HEAD}
uniform sampler2D tC, tDof, tBloom, tHal; uniform highp sampler3D tLut;
uniform vec2 uHalfPx; uniform float uExp, uBloom, uHal, uVig, uTan, uAspect; uniform vec3 uFlash;
void main(){
  vec4 s = texture(tC, vUv);
  vec4 d = (texture(tDof, vUv + uHalfPx * vec2(-0.5, -0.5)) + texture(tDof, vUv + uHalfPx * vec2(0.5, -0.5)) + texture(tDof, vUv + uHalfPx * vec2(-0.5, 0.5)) + texture(tDof, vUv + uHalfPx * vec2(0.5, 0.5))) * 0.25;
  vec3 c = mix(s.rgb, d.rgb, clamp(max(smoothstep(0.7, 1.9, abs(s.a)), d.a), 0.0, 1.0));
  c = mix(c, texture(tBloom, vUv).rgb, uBloom);
  vec3 h = max(texture(tHal, vUv).rgb - 0.8, 0.0);
  c += vec3(1.0, 0.23, 0.055) * (h.r * 0.6 + h.g * 0.4) * uHal;
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0 * uTan; float cs = 1.0 / (1.0 + dot(p, p));
  c = c * uExp * mix(1.0, cs * cs, uVig) + uFlash;
  vec3 x = clamp((log2(max(c, vec3(1e-6))) - (${LOG_MIN.toFixed(2)})) / ${(LOG_MAX - LOG_MIN).toFixed(2)}, 0.0, 1.0);
  c = texture(tLut, x * ${((LUT_N - 1) / LUT_N).toFixed(6)} + ${(0.5 / LUT_N).toFixed(6)}).rgb;
  o = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}`;

/**
 * Projection: FXAA, lateral colour, gate weave, grain, dust, then the gate
 * itself. The gate is a mourning card: a black border whose width is the
 * measure of grief, and whose inner edge vibrates with the hum.
 */
export const GATE = /* glsl */ `${HEAD}
uniform sampler2D tF; uniform vec2 uPx, uCss; uniform vec4 uInset; uniform float uRound, uHum, uGrain, uTick, uTick8, uTime, uCA, uDpr;
uniform vec3 uPaper;
float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), f.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 fxaa(vec2 uv){
  vec4 m = texture(tF, uv);
  float nw = texture(tF, uv + vec2(-1.0, -1.0) * uPx).a, ne = texture(tF, uv + vec2(1.0, -1.0) * uPx).a;
  float sw = texture(tF, uv + vec2(-1.0, 1.0) * uPx).a, se = texture(tF, uv + vec2(1.0, 1.0) * uPx).a;
  float mn = min(m.a, min(min(nw, ne), min(sw, se))), mx = max(m.a, max(max(nw, ne), max(sw, se)));
  if (mx - mn < max(0.035, mx * 0.11)) return m.rgb;
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float rd = max((nw + ne + sw + se) * 0.03125, 0.0078125), rc = 1.0 / (min(abs(dir.x), abs(dir.y)) + rd);
  dir = clamp(dir * rc, -8.0, 8.0) * uPx;
  vec3 a = 0.5 * (texture(tF, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(tF, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec4 b4 = 0.25 * (texture(tF, uv + dir * -0.5) + texture(tF, uv + dir * 0.5)); vec3 b = a * 0.5 + b4.rgb;
  float lb = dot(b, vec3(0.299, 0.587, 0.114));
  return (lb < mn || lb > mx) ? a : b;
}
void main(){
  vec2 weave = (vec2(h12(vec2(uTick, 1.7)), h12(vec2(uTick, 9.1))) - 0.5) * 0.9 / uCss;
  vec2 uv = vUv + weave, r = uv - 0.5;
  vec3 c = fxaa(uv);
  vec2 ca = r * dot(r, r) * uCA;
  c.r = mix(c.r, texture(tF, uv + ca).r, 0.85); c.b = mix(c.b, texture(tF, uv - ca).b, 0.85);
  vec2 px = gl_FragCoord.xy / max(uDpr, 0.75);
  float l = lum(c);
  vec3 g = vec3(h12(px + uTick * 17.3), h12(px * 1.03 + 41.0 + uTick * 11.1), h12(px * 0.97 + 83.0 + uTick * 7.7)) - 0.5;
  float g2 = vn(px * 0.55 + uTick * 31.0) - 0.5;
  c += (mix(vec3(g.x), g, 0.3) * 0.75 + g2 * 0.8) * uGrain * (0.35 + 1.5 * l * (1.0 - l) * 2.0 * (1.0 - 0.45 * l));
  vec2 cell = floor(px / 190.0); float sp = h12(cell + uTick8 * 3.1);
  if (sp > 0.986) { vec2 q = fract(px / 190.0) - vec2(h12(cell + 5.0 + uTick8), h12(cell + 9.0 + uTick8)); float s = smoothstep(0.012, 0.004, length(q * vec2(1.0, 1.0 + 3.0 * h12(cell + uTick8 + 2.0)))); c = mix(c, vec3(h12(cell + 1.0) > 0.4 ? 0.86 : 0.05), s * 0.5); }

  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uCss;
  vec2 lo = vec2(uInset.w, uInset.x), hi = uCss - vec2(uInset.y, uInset.z), ce = (lo + hi) * 0.5, hf = max((hi - lo) * 0.5, vec2(0.0));
  float rr = min(uRound, min(hf.x, hf.y));
  vec2 q = abs(p - ce) - hf + rr; float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rr;
  float s = q.y > q.x ? p.x : p.y * 1.13 + 400.0;
  float wob = (vn(p * 0.045 + uTick8 * 7.0) - 0.5) * 2.2 + (vn(p * 0.4 + uTick8 * 3.0) - 0.5) * 1.3;
  float hum = (sin(s * 0.115 + uTime * 41.0) * sin(s * 0.021 - uTime * 5.3) + 0.5 * sin(s * 0.31 - uTime * 63.0) * sin(s * 0.013 + uTime * 3.1)) * uHum;
  float ink = smoothstep(-0.8, 0.8, sd + wob + hum);
  float fibre = vn(p * vec2(0.9, 0.12)) * 0.5 + vn(p * 0.7 + 40.0) * 0.5;
  vec3 black = vec3(0.034, 0.031, 0.032) + (fibre - 0.5) * 0.014;
  c = mix(c, black, ink);
  o = vec4(c, 1.0);
}`;
