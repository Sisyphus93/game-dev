/**
 * Photogrammetry intake.
 *
 * Each source plate is a flat scan. On the GPU it is de-lit (low frequency
 * shading divided out), made tileable by cross-fading against its own half
 * offset, and a height field is recovered from it. A second pass turns that
 * height into slope, roughness and cavity maps.
 */
import * as THREE from "three";
import turf from "../../assets/tex/turf.jpg";
import wood from "../../assets/tex/wood.jpg";
import straw from "../../assets/tex/straw.jpg";
import wallpaper from "../../assets/tex/wallpaper.jpg";
import wax from "../../assets/tex/wax.jpg";
import linen from "../../assets/tex/linen.jpg";
import stone from "../../assets/tex/stone.jpg";
import clay from "../../assets/tex/clay.jpg";
import skyUrl from "../../assets/tex/sky.jpg";

export type ScanName = "turf" | "wood" | "straw" | "wallpaper" | "wax" | "linen" | "stone" | "clay";

export interface Scan {
  alb: THREE.Texture;
  nrm: THREE.Texture;
  /** linear mean colour of the plate */
  mean: THREE.Vector3;
}

/** relief: luminance to height gain, blend: tileable cross-fade, delight: 0..1 */
const PLATES: Record<ScanName, { url: string; relief: number; blend: number; delight: number }> = {
  turf: { url: turf, relief: 1.5, blend: 1, delight: 0.5 },
  wood: { url: wood, relief: 1.7, blend: 1, delight: 0.3 },
  straw: { url: straw, relief: 1.5, blend: 1, delight: 0.4 },
  wallpaper: { url: wallpaper, relief: 0.35, blend: 0, delight: 0.1 },
  wax: { url: wax, relief: 1.6, blend: 1, delight: 0.4 },
  linen: { url: linen, relief: 1.7, blend: 1, delight: 0.6 },
  stone: { url: stone, relief: 0.9, blend: 1, delight: 0.3 },
  clay: { url: clay, relief: 3.2, blend: 1, delight: 0.85 },
};

export const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Blit {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mesh: THREE.Mesh;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.mesh = new THREE.Mesh(g);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.scene.matrixWorldAutoUpdate = false;
  }
  run(r: THREE.WebGLRenderer, m: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    this.mesh.material = m;
    r.setRenderTarget(target);
    r.render(this.scene, this.cam);
  }
}

const DELIGHT = /* glsl */ `
varying vec2 vUv; out vec4 o;
uniform sampler2D tSrc; uniform float uBlend, uRelief, uDelight;
vec3 tx(vec2 uv, float lod){
  float w = mix(1.0, smoothstep(0.015, 0.2, 0.5 - abs(uv.x - 0.5)), uBlend);
  return mix(textureLod(tSrc, fract(uv + vec2(0.5, 0.0)), lod).rgb, textureLod(tSrc, uv, lod).rgb, w);
}
vec3 tile(vec2 uv, float lod){
  float w = mix(1.0, smoothstep(0.015, 0.2, 0.5 - abs(uv.y - 0.5)), uBlend);
  return mix(tx(vec2(uv.x, fract(uv.y + 0.5)), lod), tx(uv, lod), w);
}
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 c = tile(vUv, 0.0);
  float l = lum(c), l3 = lum(tile(vUv, 3.0)), l6 = lum(tile(vUv, 6.0)), l9 = lum(textureLod(tSrc, vec2(0.5), 11.0).rgb);
  vec3 a = c * mix(1.0, l9 / max(l6, 0.04), uDelight);
  float h = 0.5 + (l - l3) * uRelief * 0.9 + (l3 - l6) * uRelief * 0.8;
  o = vec4(clamp(a, 0.0, 1.0), clamp(h, 0.0, 1.0));
}`;

const SLOPES = /* glsl */ `
varying vec2 vUv; out vec4 o;
uniform sampler2D tSrc; uniform float uPx;
float h(vec2 d, float lod){ return textureLod(tSrc, vUv + d, lod).a; }
vec2 slope(float e, float lod){ return vec2(h(vec2(e, 0.0), lod) - h(vec2(-e, 0.0), lod), h(vec2(0.0, e), lod) - h(vec2(0.0, -e), lod)); }
void main(){
  vec2 g = slope(uPx, 0.0) * 1.0 + slope(uPx * 3.0, 1.5) * 1.1 + slope(uPx * 10.0, 3.2) * 1.0;
  float hc = h(vec2(0.0), 0.0), hb = h(vec2(0.0), 4.0);
  float cav = clamp(1.0 - max(hb - hc, 0.0) * 2.2, 0.3, 1.0);
  float rough = clamp(0.55 + (hb - hc) * 1.6, 0.0, 1.0);
  o = vec4(clamp(-g * 0.9, -1.0, 1.0) * 0.5 + 0.5, rough, cav);
}`;

async function decode(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

function meanOf(img: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = c.height = 24;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, 24, 24);
  const d = x.getImageData(0, 0, 24, 24).data;
  const m = new THREE.Vector3();
  const lin = (v: number) => (v / 255) ** 2.2;
  for (let i = 0; i < d.length; i += 4) m.add(new THREE.Vector3(lin(d[i]), lin(d[i + 1]), lin(d[i + 2])));
  return m.multiplyScalar(4 / d.length);
}

export async function loadScans(renderer: THREE.WebGLRenderer, size: number, onStep: (f: number) => void) {
  const blit = new Blit();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mk = () => {
    const t = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: aniso,
      colorSpace: THREE.NoColorSpace,
    });
    return t;
  };
  const delight = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FS_VERT,
    fragmentShader: DELIGHT,
    uniforms: { tSrc: { value: null }, uBlend: { value: 1 }, uRelief: { value: 1 }, uDelight: { value: 0.5 } },
    depthTest: false,
    depthWrite: false,
  });
  const slopes = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FS_VERT,
    fragmentShader: SLOPES,
    uniforms: { tSrc: { value: null }, uPx: { value: 1 / size } },
    depthTest: false,
    depthWrite: false,
  });
  const names = Object.keys(PLATES) as ScanName[];
  const out = {} as Record<ScanName, Scan>;
  let done = 0;
  for (const n of names) {
    const pl = PLATES[n];
    const img = await decode(pl.url);
    const src = new THREE.Texture(img);
    src.colorSpace = THREE.NoColorSpace;
    src.wrapS = src.wrapT = THREE.RepeatWrapping;
    src.minFilter = THREE.LinearMipmapLinearFilter;
    src.generateMipmaps = true;
    src.needsUpdate = true;
    const A = mk(),
      B = mk();
    delight.uniforms.tSrc.value = src;
    delight.uniforms.uBlend.value = pl.blend;
    delight.uniforms.uRelief.value = pl.relief;
    delight.uniforms.uDelight.value = pl.delight;
    blit.run(renderer, delight, A);
    slopes.uniforms.tSrc.value = A.texture;
    blit.run(renderer, slopes, B);
    src.dispose();
    out[n] = { alb: A.texture, nrm: B.texture, mean: meanOf(img) };
    onStep(++done / (names.length + 1));
  }
  const skyImg = await decode(skyUrl);
  const sky = new THREE.Texture(skyImg);
  sky.colorSpace = THREE.NoColorSpace;
  sky.wrapS = THREE.MirroredRepeatWrapping;
  sky.wrapT = THREE.ClampToEdgeWrapping;
  sky.minFilter = THREE.LinearMipmapLinearFilter;
  sky.anisotropy = aniso;
  sky.needsUpdate = true;
  renderer.setRenderTarget(null);
  onStep(1);
  return { scans: out, sky };
}
