// PBR material library with shader injection: raytraced GI volume, window-pane moon gobo,
// subsurface scattering, rim light, stop-motion "thumbprint" boil, two-tone cloth lining.
import * as THREE from "three";
import { kelvin } from "../math";
import type { PBRSet, TextureLib } from "./textures";

function blank3D() {
  const t = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.needsUpdate = true;
  return t;
}

export const MOON_DIR = new THREE.Vector3(-0.44, 0.56, -0.7).normalize();
export const WINDOW_CENTER = MOON_DIR.clone().multiplyScalar(74);
export const WINDOW_RIGHT = new THREE.Vector3(0, 1, 0).cross(MOON_DIR.clone().negate()).normalize();
export const WINDOW_UP = MOON_DIR.clone().negate().cross(WINDOW_RIGHT).normalize();
export const WINDOW_HALF = new THREE.Vector2(19, 25);

// Give point lights a physical emitter size so lanterns do not blow out the hands holding them.
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(
  "float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );",
  "float distanceFalloff = 1.0 / ( max( pow( lightDistance, decayExponent ), 0.01 ) + 0.42 );",
);

export const shared = {
  uTime: { value: 0 },
  uBoil: { value: 0 },
  uGIVolume: { value: blank3D() },
  uGIMin: { value: new THREE.Vector3() },
  uGIInvSize: { value: new THREE.Vector3(1, 1, 1) },
  uGIIntensity: { value: 0 },
  uMoonDir: { value: MOON_DIR },
  uWinCenter: { value: WINDOW_CENTER },
  uWinRight: { value: WINDOW_RIGHT },
  uWinUp: { value: WINDOW_UP },
  uWinHalf: { value: WINDOW_HALF },
};

export const GOBO_GLSL = /* glsl */ `
uniform vec3 uMoonDir;
uniform vec3 uWinCenter;
uniform vec3 uWinRight;
uniform vec3 uWinUp;
uniform vec2 uWinHalf;
float windowGobo(vec3 p) {
  float t = dot(uWinCenter - p, uMoonDir);
  vec3 q = p + uMoonDir * t - uWinCenter;
  vec2 uv = vec2(dot(q, uWinRight), dot(q, uWinUp)) / uWinHalf;
  float inside = 1.0 - smoothstep(0.92, 1.25, max(abs(uv.x), abs(uv.y)));
  vec2 g = fract((uv * 0.5 + 0.5) * vec2(3.0, 4.0));
  vec2 e = min(g, 1.0 - g);
  float pane = smoothstep(0.012, 0.06, e.x) * smoothstep(0.012, 0.06, e.y);
  return mix(0.34, 1.0, inside * mix(0.3, 1.0, pane));
}
`;

export interface EnhanceOpts {
  sss?: number;
  sssColor?: THREE.ColorRepresentation;
  boil?: number;
  rim?: number;
  gi?: number;
  lining?: THREE.ColorRepresentation;
}

export function enhance<T extends THREE.MeshStandardMaterial>(mat: T, o: EnhanceOpts = {}): T {
  if (o.lining !== undefined) {
    const m = mat as THREE.Material & { defines?: Record<string, unknown> };
    m.defines = { ...m.defines, USE_LINING: "" };
  }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      uSSS: { value: o.sss ?? 0 },
      uSSSColor: { value: new THREE.Color(o.sssColor ?? 0xffb27a) },
      uRim: { value: o.rim ?? 0 },
      uBoilAmp: { value: o.boil ?? 0 },
      uGIScale: { value: o.gi ?? 1 },
      uLining: { value: new THREE.Color(o.lining ?? 0) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nuniform float uBoil;\nuniform float uBoilAmp;")
      .replace(
        "#include <skinning_vertex>",
        `#include <skinning_vertex>
        if (uBoilAmp > 0.0) transformed += objectNormal * sin(dot(position, vec3(37.1, 53.7, 41.3)) + uBoil * 17.31) * uBoilAmp;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 wp4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp4 = instanceMatrix * wp4;
          #endif
          vWPos = (modelMatrix * wp4).xyz;
        }`,
      );
    const lightsBegin = THREE.ShaderChunk.lights_fragment_begin.replace(
      "getDirectionalLightInfo( directionalLight, directLight );",
      "getDirectionalLightInfo( directionalLight, directLight );\n\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\tdirectLight.color *= windowGobo( vWPos );\n\t\t#endif",
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWPos;
        uniform highp sampler3D uGIVolume;
        uniform vec3 uGIMin;
        uniform vec3 uGIInvSize;
        uniform float uGIIntensity;
        uniform float uGIScale;
        uniform float uSSS;
        uniform vec3 uSSSColor;
        uniform float uRim;
        uniform vec3 uLining;
        ${GOBO_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        #ifdef USE_LINING
          if (!gl_FrontFacing) diffuseColor.rgb = uLining * (dot(diffuseColor.rgb, vec3(0.33)) * 2.6 + 0.25);
        #endif`,
      )
      .replace("#include <lights_fragment_begin>", lightsBegin)
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
        {
          vec3 wN = inverseTransformDirection(normal, viewMatrix);
          vec4 gi = texture(uGIVolume, (vWPos + wN * 0.8 - uGIMin) * uGIInvSize);
          irradiance += gi.rgb * uGIIntensity * uGIScale * (0.78 + 0.22 * wN.y);
        }`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        #if NUM_POINT_LIGHTS > 0
        if (uSSS > 0.0) {
          vec3 sssSum = vec3(0.0);
          for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
            vec3 L = pointLights[i].position - geometryPosition;
            float d = length(L);
            L /= max(d, 0.001);
            float att = getDistanceAttenuation(d, pointLights[i].distance, pointLights[i].decay);
            float back = pow(saturate(dot(geometryViewDir, -normalize(L + geometryNormal * 0.35))), 4.0);
            float wrap = saturate((dot(geometryNormal, L) + 0.7) / 1.7);
            sssSum += pointLights[i].color * att * (back * 1.5 + wrap * 0.28);
          }
          reflectedLight.directDiffuse += sssSum * uSSSColor * uSSS * diffuseColor.rgb * RECIPROCAL_PI;
        }
        #endif
        if (uRim > 0.0) {
          float fres = pow(1.0 - saturate(dot(geometryViewDir, geometryNormal)), 3.0);
          reflectedLight.indirectDiffuse += vec3(0.42, 0.55, 0.9) * fres * uRim * (0.35 + diffuseColor.rgb);
        }`,
      );
  };
  return mat;
}

export function createMaterials(t: TextureLib) {
  const std = (set: PBRSet | null, params: THREE.MeshStandardMaterialParameters = {}, opts: EnhanceOpts = {}) =>
    enhance(
      new THREE.MeshStandardMaterial({
        map: set?.map ?? null,
        normalMap: set?.normalMap ?? null,
        roughnessMap: set?.roughnessMap ?? null,
        roughness: 1,
        metalness: 0,
        vertexColors: true,
        ...params,
      }),
      opts,
    );

  return {
    stone: std(t.stone, { normalScale: new THREE.Vector2(1.1, 1.1) }),
    towerBrick: std(t.stone, { vertexColors: false, normalScale: new THREE.Vector2(1.3, 1.3) }),
    earth: std(t.earth),
    wood: std(t.wood),
    tableWood: std(t.tableWood, { roughness: 0.9 }),
    slate: std(t.slate),
    shingle: std(t.slate, { vertexColors: false }),
    brick: std(t.brick),
    felt: std(t.felt, { side: THREE.DoubleSide }, { sss: 0.22, sssColor: 0xff9a66 }),
    burlap: std(t.burlap, {}, { sss: 0.12 }),
    porcelain: std(t.porcelain, {}, { sss: 0.45, sssColor: 0xffc4a8 }),
    brass: std(t.metal, { metalness: 0.82 }),
    iron: std(t.metal, { color: 0x45434d, metalness: 0.65 }),
    thimble: std(t.dimple, { color: 0xd9d3c8, metalness: 0.8 }),
    bark: std(t.bark),
    paper: std(t.paper),
    wax: std(t.wax, { emissive: new THREE.Color(0x2a1204) }, { sss: 1.4, sssColor: 0xff8a36 }),
    thread: std(t.thread, {}, { sss: 0.2 }),
    wallpaper: std(t.wallpaper, { side: THREE.BackSide }),
    quilt: std(t.quilt, {}, { sss: 0.15 }),
    dark: std(null, { color: 0x0b090d, roughness: 0.35 }),
    leaf: std(t.felt, { vertexColors: false, side: THREE.DoubleSide }, { sss: 0.5, sssColor: 0x80ff90 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
export type MatKey = keyof Materials;

/** Linear-space THREE colour for a given colour temperature. */
export function kelvinColor(k: number) {
  const [r, g, b] = kelvin(k);
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}

/** Emissive-only material (glows bloom through the HDR pipeline). */
export function glowMaterial(color: THREE.ColorRepresentation, intensity: number, params: THREE.MeshBasicMaterialParameters = {}) {
  const m = new THREE.MeshBasicMaterial({ toneMapped: false, ...params });
  m.color.set(color).multiplyScalar(intensity);
  return m;
}

/** Camera-facing animated candle flame. Works with InstancedMesh (instance attribute aPhase). */
export function flameMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uPower: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      #ifdef USE_INSTANCING
      attribute float aPhase;
      #else
      uniform float aPhaseU;
      #endif
      uniform float uTime;
      varying vec2 vUv;
      varying float vP;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          mat4 m = modelMatrix * instanceMatrix;
          vP = aPhase;
        #else
          mat4 m = modelMatrix;
          vP = 1.7;
        #endif
        vec3 c = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float s = length(m[0].xyz);
        vec3 toCam = cameraPosition - c;
        toCam.y = 0.0;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam + vec3(1e-4, 0.0, 0.0)));
        float flick = sin(uTime * 13.0 + vP * 7.0) * 0.5 + sin(uTime * 23.0 + vP * 3.1) * 0.3;
        float lean = sin(uTime * 2.7 + vP) * 0.6 + sin(uTime * 7.1 + vP * 2.0) * 0.25;
        vec3 p = c + right * position.x * s * (1.0 - 0.08 * flick)
          + vec3(0.0, 1.0, 0.0) * position.y * s * (1.0 + 0.14 * flick)
          + right * position.y * position.y * s * lean * 0.9;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPower;
      varying vec2 vUv;
      varying float vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 p = vUv - vec2(0.5, 0.34);
        float d = length(vec2(p.x * 1.8, p.y > 0.0 ? p.y * 0.92 : p.y * 1.9));
        d += (n(vec2(vUv.x * 7.0 + vP, vUv.y * 5.0 - uTime * 6.0)) - 0.5) * 0.22 * vUv.y;
        float core = smoothstep(0.17, 0.04, d);
        float body = smoothstep(0.34, 0.12, d);
        float halo = exp(-d * 8.0) * 0.22;
        vec3 col = vec3(5.0, 1.7, 0.35) * body + vec3(5.0, 4.0, 2.0) * core + vec3(2.2, 0.8, 0.2) * halo;
        col += vec3(0.1, 0.3, 1.8) * smoothstep(0.17, 0.0, length(vec2(p.x * 2.2, (vUv.y - 0.17) * 3.0))) * 0.6;
        float a = clamp(body + halo, 0.0, 1.0);
        gl_FragColor = vec4(col * a * uPower, a);
      }`,
  });
}

export function flameGeometry() {
  const g = new THREE.PlaneGeometry(1, 1.7, 1, 4);
  g.translate(0, 0.6, 0);
  return g;
}
