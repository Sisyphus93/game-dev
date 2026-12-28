import * as THREE from 'three';
import { kelvin } from './core';
import type { PBRSet, SurfaceName } from './textures';
import { glowTexture, tatterTexture } from './textures';

export interface SharedUniforms {
  uTime: { value: number };
  uBoil: { value: number };
  uFlamePos: { value: THREE.Vector3 };
  uFlameStrength: { value: number };
  uDawn: { value: number };
}

export const createShared = (): SharedUniforms => ({
  uTime: { value: 0 },
  uBoil: { value: 0 },
  uFlamePos: { value: new THREE.Vector3() },
  uFlameStrength: { value: 1 },
  uDawn: { value: 0 },
});

interface Enhance {
  boil?: number;
  sss?: { color: THREE.Color; strength: number; falloff: number };
  rim?: { color: THREE.Color; strength: number };
}

const BOIL_GLSL = /* glsl */ `
float boilHash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float boilNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(boilHash(i), boilHash(i+vec3(1,0,0)), f.x), mix(boilHash(i+vec3(0,1,0)), boilHash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(boilHash(i+vec3(0,0,1)), boilHash(i+vec3(1,0,1)), f.x), mix(boilHash(i+vec3(0,1,1)), boilHash(i+vec3(1,1,1)), f.x), f.y), f.z); }
`;

/** Injects clay "boil", wax subsurface scattering and rim light into a standard material. */
export function enhance<T extends THREE.MeshStandardMaterial>(mat: T, shared: SharedUniforms, opts: Enhance): T {
  const sss = opts.sss;
  const rim = opts.rim;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uBoil: shared.uBoil,
      uBoilAmp: { value: opts.boil ?? 0 },
      uFlamePos: shared.uFlamePos,
      uFlameStrength: shared.uFlameStrength,
      uSssColor: { value: sss?.color ?? new THREE.Color() },
      uSssStrength: { value: sss?.strength ?? 0 },
      uSssFalloff: { value: sss?.falloff ?? 1 },
      uRimColor: { value: rim?.color ?? new THREE.Color() },
      uRimStrength: { value: rim?.strength ?? 0 },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uBoil; uniform float uBoilAmp; varying vec3 vGlWorld;\n${BOIL_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${opts.boil ? `transformed += objectNormal * (boilNoise(position * 13.0 + vec3(mod(uBoil, 5.0) * 7.31)) - 0.5) * uBoilAmp;` : ''}`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vec4 glW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          glW = instanceMatrix * glW;
        #endif
        vGlWorld = (modelMatrix * glW).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uFlamePos, uSssColor, uRimColor; uniform float uSssStrength, uSssFalloff, uRimStrength, uFlameStrength;
        varying vec3 vGlWorld;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 glV = normalize(vViewPosition);
          float ndv = clamp(dot(normal, glV), 0.0, 1.0);
          ${
            sss
              ? `float fd = distance(vGlWorld, uFlamePos);
          float thin = 1.0 - ndv;
          outgoingLight += uSssColor * uSssStrength * uFlameStrength * exp(-fd * fd * uSssFalloff) * (0.3 + thin * 1.1);
          vec3 toFlame = normalize((viewMatrix * vec4(uFlamePos, 1.0)).xyz + vViewPosition);
          outgoingLight += uSssColor * uSssStrength * uFlameStrength * pow(clamp(dot(glV, -toFlame), 0.0, 1.0), 4.0) * exp(-fd * 1.5);`
              : ''
          }
          ${rim ? 'outgoingLight += uRimColor * uRimStrength * pow(1.0 - ndv, 3.5);' : ''}
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `gl-${opts.boil ? 'b' : ''}${sss ? 's' : ''}${rim ? 'r' : ''}`;
  return mat;
}

export type Materials = ReturnType<typeof createMaterials>;

export function createMaterials(surf: Record<SurfaceName, PBRSet>, shared: SharedUniforms) {
  const pbr = (set: PBRSet, params: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({
      map: set.map,
      normalMap: set.normalMap,
      roughnessMap: set.roughnessMap,
      roughness: 1,
      metalness: 0,
      ...params,
    });
  const c = (hex: string) => new THREE.Color(hex);
  const warm = kelvin(1900);
  const moonRim = kelvin(9000);
  const tatter = tatterTexture(3);

  return {
    stone: pbr(surf.stone),
    stoneDark: pbr(surf.stone, { color: c('#8b8c93') }),
    tomb: pbr(surf.stone, { color: c('#c3c9cf'), vertexColors: true }),
    brick: pbr(surf.brick, { vertexColors: true }),
    towerBrick: pbr(surf.brick, { color: c('#a39a92') }),
    ground: pbr(surf.cobble, { vertexColors: true }),
    wood: pbr(surf.wood),
    woodDark: pbr(surf.wood, { color: c('#8d7a6c') }),
    slate: pbr(surf.slate, { color: c('#c9cbe0') }),
    wax: enhance(pbr(surf.wax, { color: c('#d9c6a0') }), shared, { sss: { color: kelvin(2100), strength: 0.14, falloff: 0.22 } }),
    waxStair: enhance(pbr(surf.wax, { color: c('#cbb289') }), shared, { sss: { color: kelvin(2000), strength: 0.2, falloff: 0.16 } }),
    waxPale: enhance(pbr(surf.wax, { color: c('#e8e0cd') }), shared, { sss: { color: kelvin(2000), strength: 0.25, falloff: 0.3 } }),
    hero: enhance(pbr(surf.wax, { color: c('#f1dfbc'), normalScale: new THREE.Vector2(0.7, 0.7) }), shared, {
      boil: 0.011,
      sss: { color: kelvin(1850), strength: 0.55, falloff: 1.5 },
      rim: { color: moonRim, strength: 0.32 },
    }),
    scarf: enhance(pbr(surf.cloth, { color: c('#a3161c'), side: THREE.DoubleSide }), shared, {
      sss: { color: c('#ff3a1a'), strength: 0.14, falloff: 1.4 },
      rim: { color: moonRim, strength: 0.18 },
    }),
    rag: pbr(surf.cloth, { color: c('#4a3b4e'), side: THREE.DoubleSide, alphaMap: tatter, alphaTest: 0.5 }),
    ragRed: pbr(surf.cloth, { color: c('#6d1d22'), side: THREE.DoubleSide, alphaMap: tatter, alphaTest: 0.5 }),
    brass: pbr(surf.brass, { metalness: 0.85, envMapIntensity: 1.6 }),
    bronze: pbr(surf.brass, { metalness: 0.9, color: c('#b7894f'), envMapIntensity: 1.6 }),
    porcelain: pbr(surf.porcelain, { envMapIntensity: 1.2 }),
    bark: pbr(surf.bark),
    tar: enhance(pbr(surf.wax, { color: c('#2a2127'), roughness: 0.85 }), shared, { boil: 0.02, rim: { color: kelvin(12000), strength: 0.6 } }),
    shroud: enhance(pbr(surf.cloth, { color: c('#6a6272'), side: THREE.DoubleSide, alphaMap: tatter, alphaTest: 0.5 }), shared, {
      rim: { color: kelvin(11000), strength: 0.55 },
    }),
    mask: enhance(pbr(surf.porcelain, { color: c('#d7d9dc') }), shared, { boil: 0.006, rim: { color: kelvin(11000), strength: 0.5 } }),
    black: new THREE.MeshStandardMaterial({ color: c('#040303'), roughness: 0.35 }),
    iron: pbr(surf.stone, { color: c('#2b2a2d'), metalness: 0.7, envMapIntensity: 1.1 }),
    ember: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: warm, emissiveIntensity: 3 }),
    pupil: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: kelvin(2300), emissiveIntensity: 2.2 }),
    coldGlow: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: kelvin(14000), emissiveIntensity: 4 }),
    windowGlow: new THREE.MeshStandardMaterial({ color: c('#120a04'), emissive: kelvin(2000), emissiveIntensity: 0.55 }),
    windowDark: new THREE.MeshStandardMaterial({ color: c('#0a0d14'), roughness: 0.08, metalness: 0.4 }),
    villager: pbr(surf.wax, { color: c('#a99d8d'), vertexColors: true }),
    foliage: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    water: new THREE.MeshStandardMaterial({
      color: c('#04070a'),
      roughness: 0.07,
      metalness: 0.15,
      normalMap: surf.wax.normalMap.clone() as THREE.DataTexture,
      normalScale: new THREE.Vector2(0.25, 0.25),
      envMapIntensity: 1.8,
    }),
  };
}

/* ---------------------------------------- Flames ---------------------------------------- */

export function flameGeometry(scale = 1) {
  const profile = [
    [0.001, 0], [0.045, 0.012], [0.072, 0.05], [0.075, 0.095], [0.06, 0.15], [0.04, 0.2], [0.018, 0.26], [0.001, 0.31],
  ].map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
  const g = new THREE.LatheGeometry(profile, 14);
  g.userData.height = 0.31 * scale;
  return g;
}

export function createFlameMaterial(shared: SharedUniforms, seed: number, height: number, intensity = 3.2) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBoil: shared.uBoil,
      uTime: shared.uTime,
      uSeed: { value: seed },
      uHeight: { value: height },
      uSway: { value: new THREE.Vector3() },
      uIntensity: { value: intensity },
      uCold: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uBoil, uTime, uSeed, uHeight; uniform vec3 uSway;
      varying float vH; varying vec3 vN; varying vec3 vV;
      ${BOIL_GLSL}
      void main(){
        float h = position.y / uHeight;
        vec3 p = position;
        float s = uSeed * 3.7 + mod(uBoil, 23.0);
        float w = uHeight * 0.25;
        p.x += (boilNoise(vec3(position.xz * 26.0 / uHeight * 0.3, s * 1.7)) - 0.5) * w * h + uSway.x * h * h * uHeight;
        p.z += (boilNoise(vec3(position.zx * 26.0 / uHeight * 0.3 + 4.0, s * 1.3)) - 0.5) * w * h + uSway.z * h * h * uHeight;
        p.y *= 1.0 + (boilNoise(vec3(s * 2.1, uSeed, 0.5)) - 0.5) * 0.35 * h + uSway.y * 0.3;
        p.y += sin(uTime * 17.0 + uSeed) * 0.004 * h;
        vH = h;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalMatrix * normal;
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uIntensity, uCold;
      varying float vH; varying vec3 vN; varying vec3 vV;
      void main(){
        float fres = abs(dot(normalize(vN), normalize(vV)));
        vec3 base = vec3(0.12, 0.25, 1.0);
        vec3 core = mix(vec3(1.0, 0.82, 0.45), vec3(0.55, 0.75, 1.0), uCold);
        vec3 outer = mix(vec3(1.0, 0.28, 0.02), vec3(0.1, 0.25, 0.9), uCold);
        vec3 col = mix(base, core, smoothstep(0.03, 0.22, vH));
        col = mix(col, outer, smoothstep(0.42, 0.95, vH));
        col += vec3(1.0, 0.9, 0.75) * pow(fres, 4.0) * (1.0 - smoothstep(0.1, 0.6, vH)) * 0.8;
        float a = smoothstep(0.0, 0.7, fres) * (1.0 - smoothstep(0.72, 1.0, vH));
        if (a < 0.1) discard;
        gl_FragColor = vec4(col * uIntensity, a);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: true,
  });
}

let glowTex: THREE.Texture | null = null;
export function glowSprite(color: THREE.Color, size: number, opacity = 0.6) {
  glowTex ??= glowTexture();
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity,
    }),
  );
  s.scale.setScalar(size);
  return s;
}
