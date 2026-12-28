/**
 * Scan materials: MeshStandardMaterial with triplanar photogrammetry maps,
 * a raytraced irradiance volume for indirect light, thin-surface scattering
 * for wax and straw, and per-exposure "boil" on anything a hand has touched.
 */
import * as THREE from "three";
import type { Scan, ScanName } from "./textures";

function blank3D() {
  const t = new THREE.Data3DTexture(new Uint16Array([0, 0, 0, THREE.DataUtils.toHalfFloat(0.6)]), 1, 1, 1);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** one object per uniform, shared by every material so a single write updates the world */
export const shared = {
  tGiR: { value: blank3D() },
  tGiG: { value: blank3D() },
  tGiB: { value: blank3D() },
  uGiMin: { value: new THREE.Vector3(-1, -1, -1) },
  uGiInv: { value: new THREE.Vector3(1, 1, 1) },
  uGiGain: { value: 1 },
  uBoilV: { value: new THREE.Vector3() },
  uWindT: { value: 0 },
  uWindA: { value: new THREE.Vector2(0.2, 0.1) },
};

export const GI_GLSL = /* glsl */ `
uniform highp sampler3D tGiR; uniform highp sampler3D tGiG; uniform highp sampler3D tGiB;
uniform vec3 uGiMin; uniform vec3 uGiInv; uniform float uGiGain;
vec4 giR_, giG_, giB_;
void giFetch(vec3 wp){
  vec3 u = clamp((wp - uGiMin) * uGiInv, vec3(0.002), vec3(0.998));
  giR_ = texture(tGiR, u); giG_ = texture(tGiG, u); giB_ = texture(tGiB, u);
}
vec3 giIrr(vec3 n){ vec4 k = vec4(n, 1.0); return max(vec3(dot(giR_, k), dot(giG_, k), dot(giB_, k)), 0.0) * uGiGain; }
vec3 giRad(vec3 d){ return max(vec3(giR_.w + 1.5 * dot(giR_.xyz, d), giG_.w + 1.5 * dot(giG_.xyz, d), giB_.w + 1.5 * dot(giB_.xyz, d)), 0.0) * uGiGain * 0.31831; }
`;

export interface ScanParams {
  tex?: ScanName;
  /** tiles per world unit */
  sc?: number;
  /** target mean albedo (linear). With keep, multiplies the scan's own colour instead. */
  al: [number, number, number];
  keep?: boolean;
  /** roughness range */
  rg?: [number, number];
  /** relief strength */
  nm?: number;
  metal?: number;
  /** rgb tint + strength of light carried through the body */
  sss?: [number, number, number, number];
  macro?: number;
  double?: boolean;
  glow?: [number, number, number];
}

export type MatKey = keyof typeof LIB;
export type Space = "world" | "rest" | "cloth";
export interface MatFlags {
  boil?: number;
  wind?: boolean;
  fade?: boolean;
  dissolve?: boolean;
  /** extra indirect gain so the puppet always reads against its set */
  hero?: number;
}

export const LIB = {
  turf: { tex: "turf", sc: 0.36, al: [1.25, 1.08, 0.82], keep: true, rg: [0.82, 1], nm: 1.5, macro: 0.7 },
  loam: { tex: "turf", sc: 0.5, al: [0.95, 0.78, 0.62], keep: true, rg: [0.85, 1], nm: 1.8, macro: 0.8 },
  bark: { tex: "wood", sc: 0.62, al: [0.72, 0.63, 0.53], keep: true, rg: [0.8, 1], nm: 2.4, macro: 0.8 },
  wood: { tex: "wood", sc: 0.5, al: [1.1, 0.98, 0.84], keep: true, rg: [0.7, 0.98], nm: 1.5, macro: 0.5 },
  darkwood: { tex: "wood", sc: 0.62, al: [0.115, 0.058, 0.034], rg: [0.32, 0.72], nm: 0.9, macro: 0.5 },
  straw: { tex: "straw", sc: 1.15, al: [1.05, 0.98, 0.86], keep: true, rg: [0.62, 0.95], nm: 1.5, macro: 0.5, sss: [1, 0.72, 0.36, 0.22] },
  wallpaper: { tex: "wallpaper", sc: 0.34, al: [0.62, 0.74, 0.6], keep: true, rg: [0.72, 0.95], nm: 0.8, macro: 0.75 },
  wax: { tex: "wax", sc: 0.42, al: [0.92, 0.86, 0.8], keep: true, rg: [0.26, 0.62], nm: 1.2, macro: 0.5, sss: [1, 0.56, 0.16, 0.62] },
  comb: { tex: "wax", sc: 0.6, al: [0.6, 0.42, 0.26], keep: true, rg: [0.3, 0.7], nm: 1.1, macro: 0.7, sss: [1, 0.5, 0.12, 0.5], double: true },
  honey: { tex: "wax", sc: 0.3, al: [0.5, 0.2, 0.02], rg: [0.04, 0.12], nm: 0.25, macro: 0.3, sss: [1, 0.44, 0.05, 1.1] },
  combglow: { tex: "wax", sc: 0.7, al: [0.5, 0.26, 0.06], rg: [0.4, 0.8], nm: 0.8, macro: 1.2, glow: [1.5, 0.52, 0.09] },
  linen: { tex: "linen", sc: 1.5, al: [0.52, 0.47, 0.375], rg: [0.86, 1], nm: 1.1, macro: 0.3, sss: [1, 0.85, 0.65, 0.12] },
  sheet: { tex: "linen", sc: 1.1, al: [0.6, 0.57, 0.5], rg: [0.86, 1], nm: 0.9, macro: 0.4, sss: [1, 0.92, 0.8, 0.2], double: true },
  crepe: { tex: "linen", sc: 1.9, al: [0.017, 0.016, 0.018], rg: [0.7, 1], nm: 1.8, macro: 0.3, double: true },
  wool: { tex: "linen", sc: 1.1, al: [0.014, 0.0135, 0.016], rg: [0.74, 1], nm: 1.3, macro: 0.5 },
  stone: { tex: "stone", sc: 0.42, al: [0.95, 0.92, 0.86], keep: true, rg: [0.72, 1], nm: 1.8, macro: 0.5 },
  brick: { tex: "stone", sc: 0.6, al: [0.2, 0.082, 0.05], rg: [0.76, 1], nm: 1.8, macro: 0.8 },
  plaster: { tex: "stone", sc: 0.3, al: [0.36, 0.33, 0.28], rg: [0.85, 1], nm: 0.7, macro: 0.7 },
  clay: { tex: "clay", sc: 2.6, al: [0.3, 0.17, 0.12], rg: [0.42, 0.72], nm: 1.3, macro: 0.2 },
  boot: { tex: "clay", sc: 2.4, al: [0.035, 0.026, 0.022], rg: [0.3, 0.6], nm: 1.2, macro: 0.3 },
  glove: { tex: "linen", sc: 1.2, al: [0.72, 0.7, 0.66], rg: [0.86, 1], nm: 0.8, macro: 0.2, sss: [1, 0.9, 0.8, 0.12] },
  iron: { tex: "clay", sc: 3.4, al: [0.16, 0.135, 0.12], rg: [0.3, 0.62], nm: 0.9, macro: 0.6, metal: 0.86 },
  brass: { tex: "clay", sc: 2.4, al: [0.52, 0.33, 0.11], rg: [0.22, 0.5], nm: 0.7, macro: 0.5, metal: 0.9 },
  plate: { tex: "clay", sc: 0.8, al: [0.66, 0.65, 0.6], rg: [0.08, 0.2], nm: 0.3, macro: 0.12, sss: [1, 0.97, 0.9, 0.08] },
  paper: { tex: "linen", sc: 0.7, al: [0.86, 0.855, 0.84], rg: [0.92, 1], nm: 0.35, macro: 0.08, sss: [1, 1, 1, 0.1] },
  ink: { tex: "linen", sc: 0.9, al: [0.008, 0.008, 0.009], rg: [0.55, 0.9], nm: 0.6, macro: 0.3 },
  petal: { tex: "linen", sc: 0.8, al: [0.82, 0.82, 0.78], rg: [0.7, 0.95], nm: 0.4, macro: 0.1, sss: [1, 1, 0.92, 0.4], double: true },
  leaf: { tex: "linen", sc: 0.9, al: [0.05, 0.075, 0.035], rg: [0.6, 0.9], nm: 0.6, macro: 0.4, sss: [0.6, 1, 0.3, 0.3], double: true },
  stalk: { al: [0.62, 0.44, 0.19], rg: [0.8, 0.95], sss: [1, 0.68, 0.26, 0.5], double: true },
  flame: { al: [0, 0, 0], rg: [1, 1], glow: [30, 13, 3.4] },
  ember: { tex: "stone", sc: 1.2, al: [0.02, 0.015, 0.012], rg: [1, 1], nm: 1, macro: 1, glow: [1.6, 0.32, 0.04] },
  hole: { al: [0.002, 0.0015, 0.001], rg: [1, 1] },
} satisfies Record<string, ScanParams>;

const V_PARS = /* glsl */ `
varying vec3 vSP; varying vec3 vSN; varying vec3 vWP;
#ifdef SCAN_REST
varying mat3 vRV;
#endif
#ifdef SCAN_CLOTH
attribute vec3 aRest; attribute vec3 aRestN;
#endif
#ifdef SCAN_WIND
uniform float uWindT; uniform vec2 uWindA;
#endif
`;
/** stems lean with a field-wide gust; time arrives already quantised to threes */
const WIND = /* glsl */ `
#ifdef SCAN_WIND
{
  vec3 wr = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float hh = max(position.y, 0.0) * length(instanceMatrix[1].xyz);
  float gust = sin(uWindT * 1.35 - wr.x * 0.21 - wr.z * 0.13) * 0.6 + sin(uWindT * 2.9 + wr.x * 0.63 + wr.z * 0.4) * 0.28 + 0.35;
  float own = sin(uWindT * 5.1 + dot(wr.xz, vec2(12.9, 7.7)));
  vec2 lean = uWindA * (gust + own * 0.18) * hh * hh * 0.55;
  wp4.xz += lean; wp4.y -= dot(lean, lean) * 0.4;
}
#endif
`;
const V_PROJECT = /* glsl */ `
#ifdef SCAN_CLOTH
vSP = aRest; vSN = aRestN;
#else
vSP = position; vSN = normal;
#endif
#ifdef SCAN_REST
  #ifdef USE_INSTANCING
    vRV = normalMatrix * mat3(instanceMatrix);
    vSP += fract(instanceMatrix[3].xyz * 0.37) * 3.0;
  #elif defined(USE_SKINNING)
    vRV = normalMatrix * mat3(skinMatrix);
  #else
    vRV = normalMatrix;
  #endif
#endif
vec4 wp4 = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
wp4 = instanceMatrix * wp4;
#endif
wp4 = modelMatrix * wp4;
${WIND}
vWP = wp4.xyz;
vec4 mvPosition = viewMatrix * wp4;
gl_Position = projectionMatrix * mvPosition;
`;

const F_PARS = /* glsl */ `
varying vec3 vSP; varying vec3 vSN; varying vec3 vWP;
#ifdef SCAN_REST
varying mat3 vRV;
#endif
uniform sampler2D tAlb; uniform sampler2D tNrm;
uniform float uSc; uniform float uNm; uniform vec2 uRg; uniform vec3 uAl; uniform float uMacro;
uniform vec3 uBoilV; uniform float uBoil; uniform vec4 uSss; uniform float uDis; uniform float uHero;
${GI_GLSL}
float scIgn(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 scBump(vec3 sp, vec3 n, vec2 dh, float fd){
  vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp));
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * fd;
  return normalize(abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2));
}
`;

const F_MAP = /* glsl */ `
#ifdef SCAN_FADE
if (smoothstep(0.35, 1.5, vViewPosition.z) < scIgn(gl_FragCoord.xy)) discard;
#endif
vec4 scN = vec4(0.5, 0.5, 0.5, 1.0); vec3 scG = vec3(0.0); float scH = 0.5; vec3 sn = normalize(vSN);
#ifdef SCAN_TEX
{
  vec3 sp = vSP * uSc + uBoilV * uBoil;
  vec3 sw = sn * sn; sw = sw * sw * sw; sw /= (sw.x + sw.y + sw.z);
  float gax = 0.0;
  #ifdef USE_COLOR_ALPHA
  gax = vColor.a;
  #endif
  bool gx = gax > 0.25 && gax < 0.75; bool gz = gax >= 0.75;
  vec2 uX = gz ? sp.yz : sp.zy; vec2 uY = gx ? sp.zx : sp.xz; vec2 uZ = gx ? sp.yx : sp.xy;
  vec4 scA = texture2D(tAlb, uX) * sw.x + texture2D(tAlb, uY) * sw.y + texture2D(tAlb, uZ) * sw.z;
  vec4 nX = texture2D(tNrm, uX); vec4 nY = texture2D(tNrm, uY); vec4 nZ = texture2D(tNrm, uZ);
  scN = nX * sw.x + nY * sw.y + nZ * sw.z;
  vec2 dX = nX.xy * 2.0 - 1.0; vec2 dY = nY.xy * 2.0 - 1.0; vec2 dZ = nZ.xy * 2.0 - 1.0;
  scG = sw.x * (gz ? vec3(0.0, dX.x, dX.y) : vec3(0.0, dX.y, dX.x))
      + sw.y * (gx ? vec3(dY.y, 0.0, dY.x) : vec3(dY.x, 0.0, dY.y))
      + sw.z * (gx ? vec3(dZ.y, dZ.x, 0.0) : vec3(dZ.x, dZ.y, 0.0));
  scH = scA.a;
  float mac = texture2D(tAlb, (vSP.xz + vSP.y * 0.7) * uSc * 0.17).a;
  diffuseColor.rgb *= pow(max(scA.rgb, vec3(0.0)), vec3(2.2)) * uAl * (1.0 + (mac - 0.5) * 2.0 * uMacro);
}
#else
diffuseColor.rgb *= uAl;
#endif
#ifdef SCAN_DISSOLVE
if (scH * 0.5 + 0.5 * fract(sin(dot(floor(vSP * 7.0), vec3(12.9, 78.2, 37.7))) * 43758.5) < uDis) discard;
#endif
`;

const F_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
#ifdef SCAN_TEX
  #ifdef SCAN_CLOTH
  normal = scBump(-vViewPosition, normal, vec2(dFdx(scH), dFdy(scH)) * uNm * 0.35, faceDirection);
  #else
  vec3 scD = (scG - sn * dot(scG, sn)) * uNm;
    #ifdef SCAN_REST
    normal = normalize(normal + vRV * scD);
    #else
    normal = normalize(normal + (viewMatrix * vec4(scD, 0.0)).xyz);
    #endif
  #endif
#endif
`;

const F_GI = /* glsl */ `
#include <lights_fragment_maps>
vec3 wN = inverseTransformDirection(normal, viewMatrix);
giFetch(vWP + wN * 0.22);
irradiance += giIrr(wN) * uHero;
#if defined( RE_IndirectSpecular )
radiance += giRad(inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix)) * scN.a * mix(0.6, 1.0, roughnessFactor);
#endif
`;

const F_SSS = /* glsl */ `
reflectedLight.indirectDiffuse *= scN.a;
reflectedLight.indirectSpecular *= scN.a;
#ifdef SCAN_SSS
{
  vec3 tr = giIrr(-wN) * RECIPROCAL_PI;
  #if NUM_DIR_LIGHTS > 0
  vec3 sl = directionalLights[0].direction;
  float sb = pow(saturate(dot(geometryViewDir, -normalize(sl + normal * 0.5))), 4.0);
  tr += directionalLights[0].color * (sb * 0.3 + 0.035);
  #endif
  #if NUM_POINT_LIGHTS > 0
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    vec3 lv = pointLights[i].position - geometryPosition; float ld = max(length(lv), 0.001); lv /= ld;
    float at = getDistanceAttenuation(ld, pointLights[i].distance, pointLights[i].decay);
    float wr = saturate((dot(normal, lv) + 0.7) / 1.7);
    float bk = pow(saturate(dot(geometryViewDir, -normalize(lv + normal * 0.4))), 3.0);
    tr += pointLights[i].color * at * (wr * wr * 0.2 + bk * 0.5);
  }
  #endif
  reflectedLight.directDiffuse += tr * uSss.rgb * uSss.a * mix(0.6, 1.2, scH);
}
#endif
`;

export class Materials {
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  constructor(private scans: Record<ScanName, Scan>) {}

  /** average albedo, for the light baker */
  albedo(key: MatKey): THREE.Color {
    const p = LIB[key] as ScanParams;
    const m = p.tex && p.keep ? this.scans[p.tex].mean : new THREE.Vector3(1, 1, 1);
    return new THREE.Color(Math.min(0.9, p.al[0] * m.x), Math.min(0.9, p.al[1] * m.y), Math.min(0.9, p.al[2] * m.z));
  }

  get(key: MatKey, space: Space = "world", fl: MatFlags = {}): THREE.MeshStandardMaterial {
    const id = `${key}|${space}|${fl.boil ?? 0}|${fl.wind ? 1 : 0}${fl.fade ? 1 : 0}${fl.dissolve ? 1 : 0}|${fl.hero ?? 1}`;
    const hit = this.cache.get(id);
    if (hit) return hit;
    const m = this.make(LIB[key] as ScanParams, space, fl);
    m.name = id;
    this.cache.set(id, m);
    return m;
  }

  private make(p: ScanParams, space: Space, fl: MatFlags) {
    const m = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: p.metal ?? 0,
      vertexColors: true,
      side: p.double || space === "cloth" ? THREE.DoubleSide : THREE.FrontSide,
    });
    if (p.glow) {
      m.emissive.setRGB(1, 1, 1);
    }
    const scan = p.tex ? this.scans[p.tex] : null;
    const al = new THREE.Vector3(...p.al);
    if (scan && !p.keep) al.set(al.x / scan.mean.x, al.y / scan.mean.y, al.z / scan.mean.z);
    const u: Record<string, { value: unknown }> = {
      tAlb: { value: scan?.alb ?? null },
      tNrm: { value: scan?.nrm ?? null },
      uSc: { value: p.sc ?? 1 },
      uNm: { value: p.nm ?? 1 },
      uRg: { value: new THREE.Vector2(...(p.rg ?? [0.7, 1])) },
      uAl: { value: al },
      uMacro: { value: (p.macro ?? 0.4) * 0.5 },
      uBoil: { value: fl.boil ?? 0 },
      uSss: { value: new THREE.Vector4(...(p.sss ?? [0, 0, 0, 0])) },
      uDis: { value: 0 },
      uHero: { value: fl.hero ?? 1 },
      uGlow: { value: new THREE.Vector3(...(p.glow ?? [0, 0, 0])) },
    };
    m.userData.u = u;
    const d: Record<string, string> = { STANDARD: "" };
    if (scan) d.SCAN_TEX = "";
    if (space === "rest") d.SCAN_REST = "";
    if (space === "cloth") d.SCAN_CLOTH = "";
    if (p.sss) d.SCAN_SSS = "";
    if (fl.wind) d.SCAN_WIND = "";
    if (fl.fade) d.SCAN_FADE = "";
    if (fl.dissolve) d.SCAN_DISSOLVE = "";
    if (p.glow) d.SCAN_GLOW = "";
    m.defines = d;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared, u);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + V_PARS).replace("#include <project_vertex>", V_PROJECT);
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uGlow;\n" + F_PARS)
        .replace("#include <map_fragment>", "")
        .replace("#include <color_fragment>", "#include <color_fragment>\n" + F_MAP)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(uRg.x, uRg.y, scN.b);")
        .replace("#include <normal_fragment_maps>", F_NORMAL)
        .replace(
          "#include <emissivemap_fragment>",
          "#ifdef SCAN_GLOW\ntotalEmissiveRadiance = uGlow * vColor.rgb * mix(0.35, 1.5, scH * scH * 1.6);\n#else\ntotalEmissiveRadiance = vec3(0.0);\n#endif",
        )
        .replace("#include <lights_fragment_maps>", F_GI)
        .replace("#include <aomap_fragment>", F_SSS);
    };
    m.customProgramCacheKey = () => "scan";
    return m;
  }

  /** shadow caster that follows the wind shader */
  windDepth() {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    m.defines = { SCAN_WIND: "" };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uWindT; uniform vec2 uWindA;").replace(
        "#include <project_vertex>",
        `vec4 wp4 = modelMatrix * instanceMatrix * vec4(transformed, 1.0);\n${WIND}\nvec4 mvPosition = viewMatrix * wp4;\ngl_Position = projectionMatrix * mvPosition;`,
      );
    };
    m.customProgramCacheKey = () => "scan-wind-depth";
    return m;
  }

  /** ink, chalk and stains laid over the set; lit by the same probes */
  decal(map: THREE.Texture, tint: [number, number, number]) {
    const m = new THREE.MeshStandardMaterial({
      map,
      color: new THREE.Color(...tint),
      transparent: true,
      depthWrite: false,
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWP;\n" + GI_GLSL)
        .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\nvec3 wN = inverseTransformDirection(normal, viewMatrix); giFetch(vWP + wN * 0.22); irradiance += giIrr(wN);");
    };
    m.customProgramCacheKey = () => "decal";
    return m;
  }

  dispose() {
    this.cache.forEach((m) => m.dispose());
    this.cache.clear();
  }
}

/** invisible to the lens, solid to the light */
export const shadowProxy = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
