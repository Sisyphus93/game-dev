import * as THREE from "three";
import type { PBRSet, TextureLib } from "./textures";

/** Layer map: 0 world · 1 player head/torso · 2 flame-shadow filter · 3 static world · 4 post-fog FX */
export const LAYER_HEAD = 1;
export const LAYER_STATIC = 3;
export const LAYER_FX = 4;

export const fxUniforms = {
  uSceneDepth: { value: null as THREE.Texture | null },
  uResolution: { value: new THREE.Vector2(1, 1) },
  uNear: { value: 0.05 },
  uFar: { value: 400 },
  uTime: { value: 0 },
  uStopTime: { value: 0 },
};

export const NOISE_GLSL = /* glsl */ `
float h31(vec3 p){ p = fract(p*0.3183099 + vec3(0.1,0.17,0.13)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z);
}
`;

export const FX_DEPTH_GLSL = /* glsl */ `
uniform sampler2D uSceneDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
float fxVisibility(float viewDist, float soft){
  float d = texture2D(uSceneDepth, gl_FragCoord.xy / uResolution).r;
  float s = (uNear * uFar) / (uFar - d * (uFar - uNear));
  return clamp((s - viewDist) / soft + 1.0, 0.0, 1.0);
}
`;

export interface TriOptions {
  scale?: number;
  color?: number;
  roughness?: number;
  metalness?: number;
  normalStrength?: number;
  moss?: number;
  wetY?: number;
  objectSpace?: boolean;
  env?: number;
  side?: THREE.Side;
  gain?: number;
}

/** MeshStandardMaterial patched for seamless triplanar PBR, moss on up-faces and waterline wetness. */
export function triMat(set: PBRSet, o: TriOptions = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: o.color ?? 0xffffff,
    roughness: o.roughness ?? 1,
    metalness: o.metalness ?? 0,
    vertexColors: true,
    side: o.side ?? THREE.FrontSide,
  });
  mat.envMapIntensity = o.env ?? 1;
  if (o.gain) mat.color.multiplyScalar(o.gain);
  const uniforms = {
    uTriMap: { value: set.map },
    uTriNormal: { value: set.normalMap },
    uTriRough: { value: set.roughnessMap },
    uTriScale: { value: o.scale ?? 0.5 },
    uNormalStrength: { value: o.normalStrength ?? 1 },
    uMoss: { value: o.moss ?? 0 },
    uWetY: { value: o.wetY ?? -100 },
  };
  if (o.objectSpace) mat.defines = { ...mat.defines, TRI_OBJECT: "" };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vTriPos; varying vec3 vTriNormal;
        varying vec3 vAxisX; varying vec3 vAxisY; varying vec3 vAxisZ;`,
      )
      .replace(
        "#include <fog_vertex>",
        `#include <fog_vertex>
        {
          vec4 tp = vec4(transformed, 1.0);
          vec3 tn = objectNormal;
          #ifdef USE_INSTANCING
            tp = instanceMatrix * tp;
            tn = mat3(instanceMatrix) * tn;
          #endif
          #ifdef TRI_OBJECT
            vTriPos = tp.xyz;
            vTriNormal = normalize(tn);
            vAxisX = normalize(normalMatrix * vec3(1.0,0.0,0.0));
            vAxisY = normalize(normalMatrix * vec3(0.0,1.0,0.0));
            vAxisZ = normalize(normalMatrix * vec3(0.0,0.0,1.0));
          #else
            vTriPos = (modelMatrix * tp).xyz;
            vTriNormal = normalize(mat3(modelMatrix) * tn);
            vAxisX = normalize(mat3(viewMatrix) * vec3(1.0,0.0,0.0));
            vAxisY = normalize(mat3(viewMatrix) * vec3(0.0,1.0,0.0));
            vAxisZ = normalize(mat3(viewMatrix) * vec3(0.0,0.0,1.0));
          #endif
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vTriPos; varying vec3 vTriNormal;
        varying vec3 vAxisX; varying vec3 vAxisY; varying vec3 vAxisZ;
        uniform sampler2D uTriMap; uniform sampler2D uTriNormal; uniform sampler2D uTriRough;
        uniform float uTriScale; uniform float uNormalStrength; uniform float uMoss; uniform float uWetY;
        ${NOISE_GLSL}`,
      )
      .replace(
        "#include <map_fragment>",
        `vec3 triN = normalize(vTriNormal);
        vec3 triW = pow(abs(triN), vec3(5.0));
        triW /= dot(triW, vec3(1.0));
        vec3 triP = vTriPos * uTriScale;
        vec3 cX = texture2D(uTriMap, triP.zy).rgb;
        vec3 cY = texture2D(uTriMap, triP.xz).rgb;
        vec3 cZ = texture2D(uTriMap, triP.xy).rgb;
        vec3 triAlb = cX*triW.x + cY*triW.y + cZ*triW.z;
        float macroN = vnoise(vTriPos*0.37)*0.65 + vnoise(vTriPos*1.3)*0.35;
        triAlb *= 0.6 + 0.8*macroN;
        float mossMask = uMoss * smoothstep(0.45, 0.92, triN.y) * smoothstep(0.45, 0.68, vnoise(vTriPos*1.6)*0.7 + vnoise(vTriPos*7.0)*0.3);
        triAlb = mix(triAlb, vec3(0.045,0.078,0.026) * (0.5 + 2.2*cY.g), mossMask);
        float wetMask = 1.0 - smoothstep(uWetY - 0.15, uWetY + 0.45, vTriPos.y);
        triAlb *= mix(1.0, 0.4, wetMask);
        diffuseColor.rgb *= triAlb;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = roughness;
        roughnessFactor *= texture2D(uTriRough, triP.zy).g*triW.x + texture2D(uTriRough, triP.xz).g*triW.y + texture2D(uTriRough, triP.xy).g*triW.z;
        roughnessFactor = mix(roughnessFactor, 0.12, wetMask);
        roughnessFactor = mix(roughnessFactor, 0.95, mossMask);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `{
          vec3 nx = texture2D(uTriNormal, triP.zy).xyz*2.0-1.0;
          vec3 ny = texture2D(uTriNormal, triP.xz).xyz*2.0-1.0;
          vec3 nz = texture2D(uTriNormal, triP.xy).xyz*2.0-1.0;
          nx.xy *= uNormalStrength; ny.xy *= uNormalStrength; nz.xy *= uNormalStrength;
          nx = vec3(nx.xy + triN.zy, abs(nx.z)*triN.x);
          ny = vec3(ny.xy + triN.xz, abs(ny.z)*triN.y);
          nz = vec3(nz.xy + triN.xy, abs(nz.z)*triN.z);
          vec3 tnW = normalize(nx.zyx*triW.x + ny.xzy*triW.y + nz.xyz*triW.z);
          normal = normalize(vAxisX*tnW.x + vAxisY*tnW.y + vAxisZ*tnW.z);
          #ifdef DOUBLE_SIDED
            normal *= faceDirection;
          #endif
        }`,
      );
  };
  mat.customProgramCacheKey = () => (o.objectSpace ? "tri-obj" : "tri-world");
  return mat;
}

export interface FlameLink {
  pos: { value: THREE.Vector3 };
  color: { value: THREE.Color };
  power: { value: number };
}

/** Wax with fast subsurface scattering driven by the character's own flame. */
export function waxMaterial(color: number, flame: FlameLink, glow = 1) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.36, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlameView = flame.pos;
    shader.uniforms.uFlameCol = flame.color;
    shader.uniforms.uFlamePow = flame.power;
    shader.uniforms.uGlow = { value: glow };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWaxObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWaxObj = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uFlameView; uniform vec3 uFlameCol; uniform float uFlamePow; uniform float uGlow;
        varying vec3 vWaxObj;
        ${NOISE_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float waxMottle = vnoise(vWaxObj*14.0)*0.6 + vnoise(vWaxObj*41.0)*0.4;
        diffuseColor.rgb *= 0.86 + 0.28*waxMottle;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = roughness * (0.7 + 0.6*vnoise(vWaxObj*23.0));`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// highlight shoulder: the wick sits centimetres above this wax
        outgoingLight = outgoingLight / (1.0 + max(outgoingLight - 0.35, vec3(0.0)) * 0.85);
        #include <opaque_fragment>`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        {
          vec3 toF = uFlameView - geometryPosition;
          float d = length(toF);
          vec3 Lf = toF / max(d, 1e-4);
          vec3 Hs = normalize(Lf + geometryNormal * 0.35);
          float transl = pow(saturate(dot(geometryViewDir, -Hs)), 2.0) * 1.3;
          float wrap = saturate((dot(geometryNormal, Lf) + 0.6) / 1.6);
          float att = uFlamePow / (1.0 + d*d*9.0);
          vec3 sssTint = vec3(1.0, 0.42, 0.17);
          reflectedLight.directDiffuse += diffuseColor.rgb * sssTint * uFlameCol * (transl + wrap*0.4) * att * uGlow;
          float coreGlow = exp(-d*d*16.0);
          float rim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.5);
          totalEmissiveRadiance += sssTint * uFlameCol * uFlamePow * uGlow * (coreGlow*0.7 + rim*att*0.5) * diffuseColor.rgb;
        }`,
      );
  };
  mat.customProgramCacheKey = () => "wax";
  return mat;
}

const flameVert = /* glsl */ `
uniform vec2 uSize; uniform vec3 uBend;
varying vec2 vUv; varying float vDist;
void main(){
  vUv = uv;
  vec3 center = (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
  float sc = length(modelMatrix[0].xyz);
  vec3 camRight = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
  vec3 wp = center + camRight * position.x * uSize.x * sc + vec3(0.0, (uv.y - 0.08) * uSize.y * sc, 0.0) + uBend * uv.y * uv.y * sc;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export function flameMaterial(width: number, height: number, intensity: number, phase = 0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSceneDepth: fxUniforms.uSceneDepth,
      uResolution: fxUniforms.uResolution,
      uNear: fxUniforms.uNear,
      uFar: fxUniforms.uFar,
      uStopTime: fxUniforms.uStopTime,
      uSize: { value: new THREE.Vector2(width, height) },
      uIntensity: { value: intensity },
      uBend: { value: new THREE.Vector3() },
      uPhase: { value: phase },
    },
    vertexShader: flameVert,
    fragmentShader: /* glsl */ `
      uniform float uStopTime; uniform float uIntensity; uniform float uPhase;
      varying vec2 vUv; varying float vDist;
      ${FX_DEPTH_GLSL}
      ${NOISE_GLSL}
      void main(){
        float y = vUv.y;
        float t = uStopTime + uPhase;
        float n = vnoise(vec3(vUv.x*5.0, y*3.0 - t*6.0, uPhase)) - 0.5;
        float n2 = vnoise(vec3(vUv.x*11.0, y*7.0 - t*11.0, uPhase+3.0)) - 0.5;
        float x = (vUv.x - 0.5) + (n*0.2 + n2*0.09) * y;
        float w = 0.62 * sqrt(max(y*(1.0-y), 0.0)) * (1.0 - y*0.6);
        float d = abs(x) / max(w, 0.001);
        float body = (1.0 - smoothstep(0.4, 1.05, d)) * smoothstep(0.0, 0.06, y) * (1.0 - smoothstep(0.7, 0.98, y + n*0.22));
        vec3 col = mix(vec3(1.0,0.86,0.58), vec3(1.0,0.42,0.05), smoothstep(0.1, 0.85, d));
        col = mix(col, vec3(0.7,0.13,0.01), smoothstep(0.45, 0.95, y));
        col = mix(vec3(0.1,0.2,0.85), col, smoothstep(0.05, 0.22, y));
        float core = (1.0 - smoothstep(0.0, 0.55, d)) * smoothstep(0.1,0.24,y) * (1.0 - smoothstep(0.32,0.62,y));
        col += vec3(0.7,0.62,0.42) * core;
        gl_FragColor = vec4(col * uIntensity, body * fxVisibility(vDist, 0.1));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Writes only depth in the main pass so depth-of-field keeps flames crisp. */
export function flameDepthMaterial(width: number, height: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: new THREE.Vector2(width * 0.6, height * 0.75) }, uBend: { value: new THREE.Vector3() } },
    vertexShader: flameVert,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying float vDist;
      void main(){
        float y = vUv.y;
        float w = 0.62 * sqrt(max(y*(1.0-y), 0.0)) * (1.0 - y*0.6);
        if (abs(vUv.x - 0.5) > w || y < 0.08) discard;
        gl_FragColor = vec4(0.0);
      }
    `,
    colorWrite: false,
  });
}

export function glowMaterial(color: THREE.Color, intensity: number, size: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSceneDepth: fxUniforms.uSceneDepth,
      uResolution: fxUniforms.uResolution,
      uNear: fxUniforms.uNear,
      uFar: fxUniforms.uFar,
      uColor: { value: color.clone() },
      uIntensity: { value: intensity },
      uSize: { value: size },
    },
    vertexShader: /* glsl */ `
      uniform float uSize;
      varying vec2 vUv; varying float vDist;
      void main(){
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(0.0,0.0,0.0,1.0);
        float sc = length(modelMatrix[0].xyz);
        vDist = -mv.z - 0.25;
        mv.xy += position.xy * uSize * sc;
        mv.z += min(uSize * sc * 0.3, max(0.0, -mv.z - 0.2));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uIntensity;
      varying vec2 vUv; varying float vDist;
      ${FX_DEPTH_GLSL}
      void main(){
        float r = length(vUv - 0.5) * 2.0;
        float a = max(exp(-r*r*4.5) - exp(-4.5), 0.0);
        gl_FragColor = vec4(uColor * uIntensity, a * fxVisibility(vDist, 0.6));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Black ink flood with stop-motion (clay-sheet) ripples. */
export function waterMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x020405, roughness: 0.08, metalness: 0.1 });
  mat.envMapIntensity = 2.2;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStopTime = fxUniforms.uStopTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos; uniform float uStopTime;\n${NOISE_GLSL}`)
      .replace(
        "#include <normal_fragment_maps>",
        `{
          float t = uStopTime;
          vec2 g = vec2(cos(vWPos.x*2.1 + t*1.3 + vWPos.z*0.7), cos(vWPos.z*1.7 - t*1.1 + vWPos.x*0.3)) * 0.03;
          g += (vec2(vnoise(vec3(vWPos.xz*2.6, t*0.7)), vnoise(vec3(vWPos.zx*2.6, t*0.7+4.0))) - 0.5) * 0.14;
          vec3 wn = normalize(vec3(g.x, 1.0, g.y));
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }`,
      );
  };
  mat.customProgramCacheKey = () => "ink";
  return mat;
}

export function createMaterials(tex: TextureLib) {
  const linenMap = tex.linen.map.clone();
  linenMap.repeat.set(1.4, 3);
  linenMap.needsUpdate = true;
  const linenNrm = tex.linen.normalMap.clone();
  linenNrm.repeat.set(1.4, 3);
  linenNrm.needsUpdate = true;
  return {
    stone: triMat(tex.stone, { scale: 0.55, moss: 0.75, color: 0xdfe2ec, gain: 1.35 }),
    stoneDry: triMat(tex.stone, { scale: 0.45, color: 0xc4c6d2, gain: 1.2, moss: 0.25 }),
    stoneDyn: triMat(tex.stone, { scale: 0.8, color: 0xe6e3e0, gain: 1.25, objectSpace: true }),
    ground: triMat(tex.ground, { scale: 0.32, moss: 0.45, color: 0xd9dbe0, gain: 1.9, wetY: -1.0 }),
    masonry: triMat(tex.masonry, { scale: 0.36, color: 0xd6d6da, gain: 1.45, moss: 0.3 }),
    masonryWet: triMat(tex.masonry, { scale: 0.36, color: 0xc2c8cc, gain: 1.4, moss: 0.55, wetY: -1.2 }),
    masonryDyn: triMat(tex.masonry, { scale: 0.6, color: 0xe0d8ce, gain: 1.4, objectSpace: true }),
    wood: triMat(tex.wood, { scale: 0.7, color: 0xe0ccb8, gain: 1.35 }),
    woodDyn: triMat(tex.wood, { scale: 0.8, color: 0xe8d6c2, gain: 1.5, objectSpace: true }),
    bench: triMat(tex.wood, { scale: 0.07, color: 0x6e5a4a, normalStrength: 0.8 }),
    brass: triMat(tex.brass, { scale: 1.3, metalness: 0.85, color: 0xd1b27a }),
    brassDyn: triMat(tex.brass, { scale: 1.0, metalness: 0.85, color: 0xc9a86c, objectSpace: true }),
    iron: new THREE.MeshStandardMaterial({ color: 0x1a1714, metalness: 0.75, roughness: 0.48, vertexColors: true }),
    bark: triMat(tex.wood, { scale: 1.1, color: 0x57463a, normalStrength: 1.6, moss: 0.4 }),
    bone: triMat(tex.stone, { scale: 1.6, color: 0xe9dcc0, normalStrength: 0.5 }),
    tallow: new THREE.MeshStandardMaterial({
      color: 0xd9c9a3,
      roughness: 0.4,
      emissive: 0x2a1606,
      vertexColors: true,
    }),
    grass: new THREE.MeshStandardMaterial({ color: 0x3d3a24, roughness: 0.95, side: THREE.DoubleSide, vertexColors: true }),
    cloth: new THREE.MeshStandardMaterial({
      map: linenMap,
      normalMap: linenNrm,
      roughness: 0.92,
      side: THREE.DoubleSide,
      color: 0xc9bca2,
    }),
    banner: new THREE.MeshStandardMaterial({
      map: linenMap,
      normalMap: linenNrm,
      roughness: 0.95,
      side: THREE.DoubleSide,
      color: 0x5e1620,
    }),
    robe: new THREE.MeshStandardMaterial({
      map: linenMap,
      normalMap: linenNrm,
      roughness: 0.96,
      side: THREE.DoubleSide,
      color: 0x1b1820,
    }),
    water: waterMaterial(),
    glass: new THREE.MeshStandardMaterial({
      map: tex.rose,
      emissive: 0xffffff,
      emissiveMap: tex.rose,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      normalMap: tex.roseNormal,
      side: THREE.DoubleSide,
    }),
    porcelain: new THREE.MeshStandardMaterial({
      map: tex.mask,
      normalMap: tex.maskNormal,
      roughness: 0.22,
      color: 0xcfc8bd,
    }),
    portrait: new THREE.MeshStandardMaterial({ map: tex.portrait, roughness: 0.42, emissive: 0x111111, emissiveMap: tex.portrait }),
    void: new THREE.MeshBasicMaterial({ color: 0x000000 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
