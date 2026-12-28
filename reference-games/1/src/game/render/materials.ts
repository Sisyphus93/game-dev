import { Color, DoubleSide, FrontSide, Matrix4, MeshStandardMaterial, Vector3, type IUniform, type Texture } from 'three';
import { Surf } from '../physics/world';
import { pixel, type Atlas, type ScanName, type Scans } from './textures';

/** Uniforms shared by every surface in the set. Updated once per frame. */
export const shared: Record<string, IUniform> = {
  uGI0: { value: null }, uGI1: { value: null }, uGI2: { value: null },
  uGIMin: { value: new Vector3() }, uGIInv: { value: new Vector3(1, 1, 1) },
  uGIK: { value: new Vector3(1, 1, 1) }, uEnvOcc: { value: 1.6 },
  uFrame: { value: 0 },
  uKeyMap: { value: null }, uKeyMat: { value: new Matrix4() }, uKeyPos: { value: new Vector3() },
  uAtlas: { value: null }, uXray: { value: null },
  uPlayer: { value: new Vector3() },
};

interface Spec {
  scan?: ScanName;
  tint?: number;
  gain?: number;
  sat?: number;
  scale?: number;
  rough?: number;
  roughVar?: number;
  metal?: number;
  bump?: number;
  dust?: number;
  dirt?: number;
  dirtCol?: number;
  wear?: number;
  wearCol?: number;
  sss?: { col: number; amt: number; wrap: number };
  boil?: number;
  grain?: 0 | 1 | 2;
  mode?: 'atlas' | 'film' | 'glass' | 'tooth' | 'goo' | 'light' | 'cloth' | 'mirror';
  env?: number;
  double?: boolean;
  emissive?: number;
}

const SPECS = {
  // buff dental stone and its cousins
  plaster: { scan: 'plaster', tint: 0xfbf6ee, gain: 1.0, sat: 0.5, scale: 0.155, rough: 0.9, roughVar: 0.25, bump: 1.5, dirt: 0.85, dirtCol: 0x6b4a2a, wear: 0.34, wearCol: 0xe8dcc0, dust: 0.25, env: 0.25 },
  plasterWhite: { scan: 'plaster', tint: 0xf2efe8, gain: 1.35, sat: 0.18, scale: 0.17, rough: 0.92, roughVar: 0.2, bump: 1.4, dirt: 0.8, dirtCol: 0x77654d, wear: 0.2, wearCol: 0xf0ebe0, env: 0.25 },
  plasterRose: { scan: 'plaster', tint: 0xe9a08c, gain: 1.05, sat: 0.35, scale: 0.16, rough: 0.9, roughVar: 0.2, bump: 1.4, dirt: 0.85, dirtCol: 0x643329, wear: 0.3, wearCol: 0xecccc0, env: 0.25 },
  wax: { scan: 'wax', tint: 0xf07a80, gain: 0.92, sat: 1.0, scale: 0.14, rough: 0.42, roughVar: 0.35, bump: 1.3, dirt: 0.5, dirtCol: 0x8c2a30, wear: 0.2, wearCol: 0xf3b0ac, sss: { col: 0xff4a35, amt: 0.9, wrap: 0.5 }, boil: 0.02, env: 0.6 },
  gum: { scan: 'wax', tint: 0xb8443f, gain: 0.8, sat: 1.0, scale: 0.32, rough: 0.3, roughVar: 0.4, bump: 1.6, dirt: 0.8, dirtCol: 0x3a0a0c, wear: 0.15, wearCol: 0xdc8078, sss: { col: 0xff2a1c, amt: 0.9, wrap: 0.45 }, boil: 0.03, env: 0.8 },
  // furniture
  enamel: { scan: 'enamel', gain: 0.92, sat: 1.05, scale: 0.075, rough: 0.34, roughVar: 0.55, bump: 0.9, dirt: 0.8, dirtCol: 0x3d2c1c, wear: 0.75, wearCol: 0x4a3626, dust: 0.45, env: 0.8 },
  woodX: { scan: 'wood', gain: 1.25, sat: 1.35, scale: 0.095, rough: 0.62, roughVar: 0.4, bump: 1.2, wear: 0.4, wearCol: 0x8a6440, dust: 0.55, env: 0.45 },
  woodY: { scan: 'wood', gain: 1.25, sat: 1.35, scale: 0.095, rough: 0.62, roughVar: 0.4, bump: 1.2, wear: 0.4, wearCol: 0x8a6440, dust: 0.55, env: 0.45, grain: 1 },
  woodZ: { scan: 'wood', gain: 1.25, sat: 1.35, scale: 0.095, rough: 0.62, roughVar: 0.4, bump: 1.2, wear: 0.4, wearCol: 0x8a6440, dust: 0.55, env: 0.45, grain: 2 },
  brass: { scan: 'brass', gain: 1.25, sat: 1.0, scale: 0.2, rough: 0.36, roughVar: 0.65, metal: 0.95, bump: 0.7, wear: 0.5, wearCol: 0xe0b45c, dust: 0.3, env: 1.5 },
  steel: { scan: 'brass', tint: 0xd8dcdc, gain: 1.5, sat: 0.06, scale: 0.26, rough: 0.27, roughVar: 0.5, metal: 1, bump: 0.45, wear: 0.4, wearCol: 0xe8ecec, dust: 0.2, env: 1.7 },
  iron: { scan: 'brass', tint: 0x55605a, gain: 0.6, sat: 0.2, scale: 0.2, rough: 0.55, roughVar: 0.4, metal: 0.4, bump: 0.8, dust: 0.5, env: 0.6 },
  rubber: { scan: 'plaster', tint: 0x7c2f27, gain: 0.55, sat: 0.3, scale: 0.2, rough: 0.6, roughVar: 0.2, bump: 0.7, dust: 0.45, sss: { col: 0xff3010, amt: 0.1, wrap: 0.3 }, env: 0.4 },
  thread: { scan: 'wax', tint: 0xb3141a, gain: 0.95, sat: 0.4, scale: 1.7, rough: 0.82, roughVar: 0.1, bump: 2.4, sss: { col: 0xff1c14, amt: 0.35, wrap: 0.6 }, env: 0.15 },
  tooth: { scan: 'plaster', tint: 0xefe6d0, gain: 1.35, sat: 0.12, scale: 0.7, rough: 0.27, roughVar: 0.3, bump: 0.35, dirt: 0.9, dirtCol: 0x7a5228, wear: 0.0, sss: { col: 0xffbf94, amt: 0.4, wrap: 0.45 }, env: 1 },
  hero: { scan: 'plaster', tint: 0xf4efe2, gain: 1.3, sat: 0.1, scale: 0.6, rough: 0.24, roughVar: 0.3, bump: 0.4, dirt: 0.9, dirtCol: 0x80562a, wear: 0, sss: { col: 0xffbd92, amt: 0.36, wrap: 0.5 }, boil: 0.007, mode: 'tooth', env: 1.1 },
  paper: { mode: 'atlas', rough: 0.86, dust: 0.1, env: 0.2, double: true },
  film: { mode: 'film', rough: 0.22, env: 1, double: true },
  xray: { mode: 'light', rough: 0.4, env: 0.5 },
  glass: { mode: 'glass', tint: 0x5a2106, rough: 0.09, env: 2.0 },
  gauze: { mode: 'cloth', tint: 0xcfc3a8, rough: 0.95, double: true, env: 0.1, sss: { col: 0xffe2b8, amt: 0.6, wrap: 0.7 } },
  goo: { mode: 'goo', tint: 0x6d9280, rough: 0.16, env: 1.0, sss: { col: 0xa8ffd0, amt: 0.12, wrap: 0.5 } },
  melt: { mode: 'goo', tint: 0xb8434a, rough: 0.16, env: 1.3, sss: { col: 0xff5038, amt: 0.6, wrap: 0.5 } },
  spit: { mode: 'goo', tint: 0x3a0e10, rough: 0.07, env: 1.9, sss: { col: 0xff3a24, amt: 0.25, wrap: 0.4 } },
  mirror: { mode: 'mirror', tint: 0xf4f6f4, rough: 0.045, metal: 1, env: 3.2, double: true },
  black: { tint: 0x0a0806, rough: 1, env: 0 },
} satisfies Record<string, Spec>;

export type MatKey = keyof typeof SPECS;

/** Average albedo per surface, for the path tracer. */
export const ALBEDO: Record<Surf, [number, number, number]> = {
  [Surf.Plaster]: [0.62, 0.49, 0.29], [Surf.Wax]: [0.62, 0.2, 0.2], [Surf.Enamel]: [0.36, 0.45, 0.36], [Surf.Wood]: [0.12, 0.075, 0.05],
  [Surf.Brass]: [0.45, 0.3, 0.12], [Surf.Steel]: [0.4, 0.4, 0.4], [Surf.Glass]: [0.12, 0.05, 0.02], [Surf.Rubber]: [0.12, 0.05, 0.04],
  [Surf.Bone]: [0.7, 0.62, 0.48], [Surf.Light]: [0.5, 0.55, 0.6], [Surf.Paper]: [0.6, 0.53, 0.38], [Surf.Cloth]: [0.5, 0.46, 0.36],
};

const VERT_PARS = /* glsl */ `
attribute vec4 bake;
uniform float uFrame, uBoil; uniform vec3 uPlayer;
varying vec3 vLP, vLN, vWP; varying vec4 vBk; varying mat3 vO2V;
#ifdef D_UV
varying vec2 vMUv;
#endif
float dH(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNz(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(dH(i),dH(i+vec3(1,0,0)),f.x),mix(dH(i+vec3(0,1,0)),dH(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(dH(i+vec3(0,0,1)),dH(i+vec3(1,0,1)),f.x),mix(dH(i+vec3(0,1,1)),dH(i+vec3(1,1,1)),f.x),f.y),f.z); }
float gooH(vec2 p, float f, vec3 pl){
  float t = floor(f) / 12.;
  float h = .16 * sin(p.x * .55 + t * .7) + .13 * sin(p.y * .48 - t * .55 + p.x * .22) + .22 * (dNz(vec3(p * .8, t * .35)) - .5);
  vec2 d = p - pl.xz; float r = length(d);
  return h + .16 * sin(r * 2.6 - t * 7.) * exp(-r * .55) * smoothstep(5., 1., pl.y);
}
`;

const VERT_OUT = /* glsl */ `
  vec4 dW = vec4(transformed, 1.); mat3 dM = mat3(1.); vec3 dOff = vec3(0.);
  #ifdef USE_SKINNING
    dM = mat3(skinMatrix);
  #endif
  #ifdef USE_INSTANCING
    dW = instanceMatrix * dW; dM = mat3(instanceMatrix) * dM; dOff = instanceMatrix[3].xyz * 1.37;
  #endif
  dW = modelMatrix * dW; vWP = dW.xyz;
  dM = mat3(viewMatrix) * mat3(modelMatrix) * dM;
  vO2V = dM / max(1e-4, length(dM[0]));
  vLP = position + dOff; vLN = normal; vBk = bake;
  #ifdef D_UV
    vMUv = uv;
  #endif
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vLP, vLN, vWP; varying vec4 vBk; varying mat3 vO2V;
#ifdef D_UV
varying vec2 vMUv;
#endif
uniform sampler2D uAlb, uNrh, uAtlas, uXray, uKeyMap;
uniform highp sampler3D uGI0, uGI1, uGI2;
uniform vec3 uGIMin, uGIInv, uTint, uDirtCol, uWearCol, uSSCol, uKeyPos, uEye, uGlowCol, uPlayer;
uniform mat4 uKeyMat;
uniform vec4 uCrop;
uniform vec3 uGIK; uniform float uEnvOcc, uFrame, uScale, uSat, uRoughVar, uBump, uDust, uDirt, uWear, uSSAmt, uSSWrap, uDamage, uGlow, uLit;

vec3 dGI(vec3 p, vec3 n){
  vec3 q = (p + n * .55 - uGIMin) * uGIInv;
  vec4 a = texture(uGI0, q), b = texture(uGI1, q), c = texture(uGI2, q), m = vec4(1., n);
  return max(vec3(dot(a, m), dot(b, m), dot(c, m)), vec3(a.x, b.x, c.x) * .14) * uGIK;
}
float dKeyLit(vec3 p){
  vec4 c = uKeyMat * vec4(p, 1.); c.xyz /= c.w;
  if (c.x < 0. || c.y < 0. || c.x > 1. || c.y > 1.) return 0.;
  return step(c.z - .0006, unpackRGBAToDepth(texture2D(uKeyMap, c.xy)));
}
float dH(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNz(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(dH(i),dH(i+vec3(1,0,0)),f.x),mix(dH(i+vec3(0,1,0)),dH(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(dH(i+vec3(0,0,1)),dH(i+vec3(1,0,1)),f.x),mix(dH(i+vec3(0,1,1)),dH(i+vec3(1,1,1)),f.x),f.y),f.z); }
#ifdef D_GOO
float gooH(vec2 p, float f, vec3 pl){
  float t = floor(f) / 12.;
  float h = .16 * sin(p.x * .55 + t * .7) + .13 * sin(p.y * .48 - t * .55 + p.x * .22) + .22 * (dNz(vec3(p * .8, t * .35)) - .5);
  vec2 d = p - pl.xz; float r = length(d);
  return h + .16 * sin(r * 2.6 - t * 7.) * exp(-r * .55) * smoothstep(5., 1., pl.y);
}
#endif
#ifdef D_TOOTH
// F1/F2 cell distances: crazing in the enamel
vec2 dCell(vec3 x){ vec3 i = floor(x), f = fract(x); vec2 d = vec2(9.);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    vec3 g = vec3(float(a), float(b), float(c)), o = vec3(dH(i+g), dH(i+g+7.1), dH(i+g+13.7));
    float l = length(g + o - f); if (l < d.x) d = vec2(l, d.x); else if (l < d.y) d.y = l; }
  return d; }
#endif
`;

const FRAG_ALBEDO = /* glsl */ `
  vec3 dN0 = normalize(vLN), dQ = vLP, dQN = dN0;
  #if D_GRAIN == 1
    dQ = dQ.yxz; dQN = dQN.yxz;
  #elif D_GRAIN == 2
    dQ = dQ.zyx; dQN = dQN.zyx;
  #endif
  vec3 dWt = pow(abs(dQN), vec3(6.)); dWt /= dot(dWt, vec3(1.));
  vec3 dAlb = vec3(1.), dGrad = vec3(0.); vec4 dNrh = vec4(.5); float dMacro = .5, dAlpha = 1.;
  #ifdef D_SCAN
    vec2 ux = dQ.zy * uScale + .37, uy = dQ.xz * uScale, uz = dQ.xy * uScale + .71;
    dAlb = texture2D(uAlb, ux).rgb * dWt.x + texture2D(uAlb, uy).rgb * dWt.y + texture2D(uAlb, uz).rgb * dWt.z;
    vec4 nx = texture2D(uNrh, ux), ny = texture2D(uNrh, uy), nz = texture2D(uNrh, uz);
    dNrh = nx * dWt.x + ny * dWt.y + nz * dWt.z;
    dGrad = vec3(0., nx.g - .5, nx.r - .5) * dWt.x + vec3(ny.r - .5, 0., ny.g - .5) * dWt.y + vec3(nz.r - .5, nz.g - .5, 0.) * dWt.z;
    #if D_GRAIN == 1
      dGrad = dGrad.yxz;
    #elif D_GRAIN == 2
      dGrad = dGrad.zyx;
    #endif
    dMacro = texture2D(uNrh, (dQ.xz + dQ.yy * .7) * uScale * .17 + .2).a;
    float dLum = dot(dAlb, vec3(.3, .59, .11));
    dAlb = mix(vec3(dLum), dAlb, uSat);
  #endif
  dAlb *= uTint * (.74 + .52 * dMacro);
  #ifdef D_ATLAS
    dAlb = texture2D(uAtlas, vMUv).rgb * (.8 + .3 * dMacro);
  #endif
  #ifdef D_FILM
    vec3 dFilm = texture2D(uXray, uCrop.xy + vMUv * uCrop.zw).rgb;
    vec2 dE = min(vMUv, 1. - vMUv); float dEd = step(min(dE.x, dE.y), .045);
    dFilm = mix(dFilm, vec3(.02), dEd);
    dAlb = mix(vec3(.012, .016, .02), vec3(.09, .12, .15), dFilm.r);
  #endif
  #ifdef D_CLOTH
    vec2 dWv = abs(fract(vMUv * vec2(64., 58.)) - .5);
    float dYarn = smoothstep(.2, .34, max(dWv.x, dWv.y)) * (.72 + .5 * dNz(vec3(vMUv * 90., 1.)));
    float dHole = dNz(vec3(vMUv * 7., 3.)) + dNz(vec3(vMUv * 21., 5.)) * .4 + smoothstep(.3, .0, vMUv.y) * .35;
    dAlpha = dYarn * step(dHole, 1.02);
    if (dAlpha < .32) discard;
    dAlb = uTint * (.55 + .5 * dNz(vec3(vMUv * 13., 2.)));
  #endif
  #ifdef D_TOOTH
    vec3 dEnam = mix(vec3(.80, .70, .52), vec3(.86, .85, .80), smoothstep(.62, 1.02, vLP.y));
    dAlb = mix(vec3(.62, .46, .25), dEnam, smoothstep(.36, .6, vLP.y)) * (.82 + .36 * dNrh.a);
    float dEyeD = distance(vLP, uEye);
    dAlb = mix(dAlb, vec3(.10, .035, .012), smoothstep(.17, .10, dEyeD));
    dAlb = mix(dAlb, dAlb * vec3(.72, .5, .3), smoothstep(.24, .13, dEyeD) * .7);
    float dBlood = 0.;
    if (uDamage > .01) {
      vec2 dC = dCell(vLP * 4.6 + 2.);
      float dCr = 1. - smoothstep(.0, .05 + .06 * uDamage, dC.y - dC.x);
      float dChip = step(1. - .3 * uDamage, dH(floor(vLP * 4.6 + 2.) + 3.)) * smoothstep(.5, .62, vLP.y);
      dAlb = mix(dAlb, vec3(.60, .40, .17), dChip * .85);
      dAlb = mix(dAlb, vec3(.07, .02, .01), dCr * min(1., uDamage));
      dBlood = dCr * smoothstep(1.1, 2., uDamage);
    }
  #endif
  float dCav = smoothstep(.9, .15, vBk.x);
  dAlb = mix(dAlb, dAlb * uDirtCol * 1.6, dCav * uDirt);
  float dEdge = smoothstep(.56, .84, vBk.z) * (.4 + 1.1 * dNrh.a);
  dAlb = mix(dAlb, uWearCol, clamp(dEdge * uWear, 0., 1.));
  #ifdef D_FRESH
    // freshly broken plaster is pale and clean inside
    dAlb = mix(vec3(.80, .74, .62) * (.8 + .4 * dNrh.a), dAlb, vBk.w);
  #endif
  diffuseColor.rgb = dAlb;
`;

const FRAG_NORMAL = /* glsl */ `
  #ifdef D_GOO
    vec2 dE1 = vec2(.12, 0.);
    float dg0 = gooH(vWP.xz, uFrame, uPlayer);
    vec3 dGN = normalize(vec3(dg0 - gooH(vWP.xz + dE1.xy, uFrame, uPlayer), .12, dg0 - gooH(vWP.xz + dE1.yx, uFrame, uPlayer)));
    normal = normalize((viewMatrix * vec4(dGN, 0.)).xyz);
    diffuseColor.rgb *= .75 + .7 * dNz(vec3(vWP.xz * .35, 4.));
  #endif
  normal = normalize(normal + vO2V * (dGrad * uBump) * faceDirection);
  vec3 dWN = inverseTransformDirection(normal, viewMatrix);
  float dDst = smoothstep(.3, .95, dWN.y) * uDust * smoothstep(.2, .8, dNrh.a * .5 + dMacro * .7);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.56, .5, .4), dDst);
  roughnessFactor = mix(roughnessFactor, .96, dDst); metalnessFactor *= 1. - dDst;
`;

const FRAG_MAPS = /* glsl */ `
  vec3 dIrr = dGI(vWP, dWN);
  iblIrradiance += dIrr;
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
    // reflections are only as bright as the room they stand in
    float dOcc = clamp(dot(dIrr, vec3(.33)) * uEnvOcc, .05, 1.2);
    radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * dOcc;
  #endif
`;

const FRAG_AO = /* glsl */ `
  reflectedLight.indirectDiffuse *= vBk.x;
  reflectedLight.indirectSpecular *= mix(vBk.x, 1., .25);
  reflectedLight.directDiffuse *= mix(1., vBk.x, .4);
  #ifdef D_SSS
  {
    vec3 dAcc = vec3(0.); float dThin = 1. - vBk.y;
    #if NUM_SPOT_LIGHTS > 0
    {
      getSpotLightInfo(spotLights[0], geometryPosition, directLight);
      float sh = dKeyLit(vWP + normalize(uKeyPos - vWP) * .8);
      float w = saturate((dot(normal, directLight.direction) + uSSWrap) / (1. + uSSWrap)); w *= w;
      float bk = pow(saturate(dot(geometryViewDir, -normalize(directLight.direction + normal * .3))), 3.);
      dAcc += directLight.color * sh * (w * .3 + (bk * 1.5 + .22) * dThin);
    }
    #endif
    #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      getPointLightInfo(pointLights[i], geometryPosition, directLight);
      float w = saturate((dot(normal, directLight.direction) + uSSWrap) / (1. + uSSWrap)); w *= w;
      float bk = pow(saturate(dot(geometryViewDir, -normalize(directLight.direction + normal * .3))), 3.);
      dAcc += directLight.color * (w * .25 + (bk * 1.4 + .3) * dThin);
    }
    #endif
    dAcc += dGI(vWP, -dWN) * dThin * .6;
    reflectedLight.directDiffuse += dAcc * uSSCol * uSSAmt * RECIPROCAL_PI * mix(diffuseColor.rgb, vec3(1.), .3);
  }
  #endif
  #ifdef D_TOOTH
    float dG = smoothstep(.17, .02, distance(vLP, uEye - vec3(0., .01, .15)));
    totalEmissiveRadiance += uGlowCol * (dG * uGlow + dBlood * 1.4);
  #endif
  #ifdef D_FILM
    totalEmissiveRadiance += dFilm * vec3(.55, .78, 1.) * (dGI(vWP, -dWN) * .5 + dot(dIrr, vec3(.1)) + uLit);
  #endif
  #ifdef D_LIGHT
    vec3 dX = texture2D(uXray, uCrop.xy + vMUv * uCrop.zw).rgb;
    totalEmissiveRadiance += (vec3(.05, .075, .09) + pow(dX, vec3(1.25)) * vec3(.62, .84, 1.) * 1.5) * uLit * (.96 + .04 * dH(vec3(floor(uFrame * .5))));
  #endif
  #ifdef D_GLASS
    float dFr = pow(1. - saturate(dot(normal, geometryViewDir)), 3.);
    totalEmissiveRadiance += dGI(vWP - inverseTransformDirection(geometryViewDir, viewMatrix) * 1.6, -inverseTransformDirection(geometryViewDir, viewMatrix)) * vec3(.55, .17, .03) * .42 * (1. - dFr);
    dAlpha = mix(.74, .98, dFr);
  #endif
  #ifdef D_MIRROR
    totalEmissiveRadiance += vec3(1., .93, .8) * uLit * smoothstep(.2, 1., dot(normal, geometryViewDir));
  #endif
  diffuseColor.a *= dAlpha;
`;

export interface Overrides { crop?: [number, number, number, number]; lit?: number; fresh?: boolean; /** Self-lit fraction of the tint, for things that must read in the dark. */ glow?: number; own?: string }

export class Materials {
  private cache = new Map<string, MeshStandardMaterial>();
  private white: Texture = pixel();
  constructor(private scans: Scans, atlas: Atlas) {
    shared.uAtlas.value = atlas.tex;
    shared.uXray.value = scans.xray;
    shared.uKeyMap.value = this.white;
  }

  get(key: MatKey, o: Overrides = {}): MeshStandardMaterial {
    const id = key + JSON.stringify(o);
    const hit = this.cache.get(id);
    if (hit) return hit;
    const s: Spec = SPECS[key];
    const m = new MeshStandardMaterial({ roughness: s.rough ?? 0.7, metalness: s.metal ?? 0 });
    m.envMapIntensity = s.env ?? 1;
    m.side = s.double ? DoubleSide : FrontSide;
    if (s.mode === 'glass') { m.transparent = true; }
    const def: Record<string, string | number> = { ...m.defines, D_GRAIN: s.grain ?? 0 };
    const set = s.scan ? this.scans.sets[s.scan] : null;
    if (set) def.D_SCAN = 1;
    if (s.sss) def.D_SSS = 1;
    if (s.boil) def.D_BOIL = 1;
    if (o.fresh) def.D_FRESH = 1;
    if (s.mode) def['D_' + s.mode.toUpperCase()] = 1;
    if (s.mode === 'atlas' || s.mode === 'film' || s.mode === 'light' || s.mode === 'cloth') def.D_UV = 1;
    m.defines = def;
    const tint = new Color(s.tint ?? 0xffffff).multiplyScalar(s.gain ?? 1);
    const own: Record<string, IUniform> = {
      uAlb: { value: set?.alb ?? this.white }, uNrh: { value: set?.nrh ?? this.white },
      uTint: { value: tint }, uSat: { value: s.sat ?? 1 }, uScale: { value: s.scale ?? 0.2 },
      uRoughVar: { value: s.roughVar ?? 0 }, uBump: { value: s.bump ?? 0 }, uDust: { value: s.dust ?? 0 },
      uDirt: { value: s.dirt ?? 0 }, uDirtCol: { value: new Color(s.dirtCol ?? 0x5a4028) },
      uWear: { value: s.wear ?? 0 }, uWearCol: { value: new Color(s.wearCol ?? 0xffffff) },
      uSSCol: { value: new Color(s.sss?.col ?? 0) }, uSSAmt: { value: s.sss?.amt ?? 0 }, uSSWrap: { value: s.sss?.wrap ?? 0 },
      uBoil: { value: s.boil ?? 0 }, uCrop: { value: o.crop ?? [0, 0, 1, 1] }, uLit: { value: o.lit ?? 0 },
      uDamage: { value: 0 }, uGlow: { value: 1 }, uGlowCol: { value: new Color(1, 0.16, 0.05) }, uEye: { value: new Vector3() },
    };
    m.userData.u = own;
    if (o.glow) m.emissive.copy(tint).multiplyScalar(o.glow);
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared, own);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_PARS)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef D_BOIL
    transformed += objectNormal * (dNz(position * 9. + mod(floor(uFrame), 61.) * vec3(7.3, 3.1, 5.7)) - .5) * uBoil;
  #endif
  #ifdef D_GOO
    transformed.y += gooH((modelMatrix * vec4(position, 1.)).xz, uFrame, uPlayer);
  #endif`)
        .replace('#include <worldpos_vertex>', VERT_OUT + '\n#include <worldpos_vertex>');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + FRAG_PARS)
        .replace('#include <map_fragment>', FRAG_ALBEDO)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + (dNrh.b - .5) * uRoughVar, .04, 1.);')
        .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
        .replace('#include <lights_fragment_maps>', FRAG_MAPS)
        .replace('#include <aomap_fragment>', FRAG_AO);
    };
    m.customProgramCacheKey = () => JSON.stringify(def);
    this.cache.set(id, m);
    return m;
  }

  uniforms(m: MeshStandardMaterial) { return m.userData.u as Record<string, IUniform>; }
}
