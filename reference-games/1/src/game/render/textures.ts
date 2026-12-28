import {
  CanvasTexture, ClampToEdgeWrapping, Data3DTexture, DataTexture, EquirectangularReflectionMapping, HalfFloatType, LinearFilter,
  LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, PMREMGenerator, RGBAFormat, RepeatWrapping, Scene,
  ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { clamp, lerp, smooth, TAU } from '../core/math';
import { LETTERS } from '../scan/teeth';
import plasterUrl from '../../assets/scan/plaster.jpg';
import waxUrl from '../../assets/scan/wax.jpg';
import enamelUrl from '../../assets/scan/enamel.jpg';
import woodUrl from '../../assets/scan/wood.jpg';
import brassUrl from '../../assets/scan/brass.jpg';
import labUrl from '../../assets/scan/lab.jpg';
import xrayUrl from '../../assets/scan/xray.jpg';

export type ScanName = 'plaster' | 'wax' | 'enamel' | 'wood' | 'brass';
export interface ScanSet { alb: Texture; nrh: Texture }

export interface Scans {
  sets: Record<ScanName, ScanSet>;
  lab: Texture;
  xray: Texture;
  env: Texture;
  /** Low-resolution HDR copy of the room for light transport. */
  sky: (d: Vector3, rot: number, out: Vector3) => Vector3;
}

const quadScene = new Scene();
const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new Mesh(new PlaneGeometry(2, 2));
quad.frustumCulled = false;
quadScene.add(quad);
export function blit(r: WebGLRenderer, m: ShaderMaterial, to: WebGLRenderTarget | null) {
  quad.material = m;
  r.setRenderTarget(to);
  r.render(quadScene, quadCam);
}
export const FSV = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/**
 * Recover the maps a photogrammetry export would ship with. Height is estimated
 * from multi-scale luminance; tangent gradients go to rg, a roughness hint to b
 * and height itself to a.
 */
const DERIVE = /* glsl */ `
uniform sampler2D tA; uniform float uPx, uStr; uniform int uKind; varying vec2 vUv;
float L(vec2 p, float l){ return sqrt(max(0., dot(textureLod(tA, p, l).rgb, vec3(.34,.5,.16)))); }
void main(){
  vec2 g = vec2(0.);
  for (int i = 0; i < 5; i++) {
    float l = float(i), d = uPx * exp2(l) * .75;
    vec2 q = vec2(L(vUv + vec2(d,0.), l) - L(vUv - vec2(d,0.), l), L(vUv + vec2(0.,d), l) - L(vUv - vec2(0.,d), l));
    g += q * (i == 0 ? .7 : 1.) ;
  }
  float mean = L(vUv, 9.), h = clamp((L(vUv, 1.) - mean) * 1.7 + .5, 0., 1.);
  vec3 c = textureLod(tA, vUv, 1.).rgb;
  float r = .5;
  if (uKind == 0) r = .55 + (.5 - h) * .6;
  else if (uKind == 1) r = .5 + (L(vUv, 3.) - mean) * 3. + (L(vUv, 0.) - L(vUv, 2.)) * 2.;
  else if (uKind == 2) r = .25 + smoothstep(.0, .14, c.r * 1.05 - c.g) * .75 + smoothstep(mean, mean * .4, L(vUv, 1.)) * .4;
  else if (uKind == 3) r = .5 + (.5 - h) * .7;
  else r = .5 + (mean - L(vUv, 2.)) * 2.4;
  gl_FragColor = vec4(clamp(-g * uStr, -.5, .5) + .5, clamp(r, 0., 1.), h);
}`;

export async function loadScans(renderer: WebGLRenderer): Promise<Scans> {
  const L = new TextureLoader();
  const load = async (u: string, srgb = true) => {
    const t = await L.loadAsync(u);
    if (srgb) t.colorSpace = SRGBColorSpace;
    return t;
  };
  const urls: Record<ScanName, string> = { plaster: plasterUrl, wax: waxUrl, enamel: enamelUrl, wood: woodUrl, brass: brassUrl };
  const strength: Record<ScanName, number> = { plaster: 0.95, wax: 1.5, enamel: 1.0, wood: 0.85, brass: 0.6 };
  const names = Object.keys(urls) as ScanName[];
  const maps = await Promise.all(names.map((n) => load(urls[n])));
  const [lab, xray] = await Promise.all([load(labUrl), load(xrayUrl)]);

  const mat = new ShaderMaterial({
    vertexShader: FSV, fragmentShader: DERIVE, depthTest: false, depthWrite: false,
    uniforms: { tA: { value: null }, uPx: { value: 0 }, uStr: { value: 1 }, uKind: { value: 0 } },
  });
  const sets = {} as Record<ScanName, ScanSet>;
  const an = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  names.forEach((n, i) => {
    const alb = maps[i];
    alb.wrapS = alb.wrapT = RepeatWrapping; alb.anisotropy = an;
    alb.minFilter = LinearMipmapLinearFilter; alb.generateMipmaps = true;
    const s = (alb.image as HTMLImageElement).width;
    const rt = new WebGLRenderTarget(s, s, {
      type: UnsignedByteType, format: RGBAFormat, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, depthBuffer: false, anisotropy: an,
    });
    mat.uniforms.tA.value = alb; mat.uniforms.uPx.value = 1 / s;
    mat.uniforms.uStr.value = strength[n]; mat.uniforms.uKind.value = i;
    blit(renderer, mat, rt);
    sets[n] = { alb, nrh: rt.texture };
  });
  mat.dispose();

  // The room itself: expand the photograph's highlights so its lamps behave like lamps.
  lab.mapping = EquirectangularReflectionMapping;
  lab.wrapS = RepeatWrapping; lab.wrapT = ClampToEdgeWrapping;
  const hdr = new WebGLRenderTarget(1024, 512, { type: HalfFloatType, depthBuffer: false, wrapS: RepeatWrapping });
  const boost = new ShaderMaterial({
    vertexShader: FSV, depthTest: false, uniforms: { t: { value: lab } },
    fragmentShader: /* glsl */ `uniform sampler2D t; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * (1. + 16. * smoothstep(.32, .95, l)), 1.); }`,
  });
  blit(renderer, boost, hdr);
  hdr.texture.mapping = EquirectangularReflectionMapping;
  const pm = new PMREMGenerator(renderer);
  const env = pm.fromEquirectangular(hdr.texture).texture;
  pm.dispose(); boost.dispose(); hdr.dispose();
  renderer.setRenderTarget(null);

  const W = 64, H = 32, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.drawImage(lab.image as HTMLImageElement, 0, 0, W, H);
  const px = cx.getImageData(0, 0, W, H).data;
  const rad = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const c = [0, 1, 2].map((k) => Math.pow(px[i * 4 + k] / 255, 2.2));
    const m = 1 + 16 * smooth(0.22, 0.8, Math.max(...c));
    for (let k = 0; k < 3; k++) rad[i * 3 + k] = c[k] * m;
  }
  const sky = (d: Vector3, rot: number, out: Vector3) => {
    let u = Math.atan2(d.z, d.x) / TAU + 0.5 + rot / TAU;
    u -= Math.floor(u);
    const v = Math.acos(clamp(d.y, -1, 1)) / Math.PI;
    const i = (Math.min(H - 1, Math.floor(v * H)) * W + Math.min(W - 1, Math.floor(u * W))) * 3;
    return out.set(rad[i], rad[i + 1], rad[i + 2]);
  };
  return { sets, lab, xray, env, sky };
}

/* ------------------------------------------------------------------ printed matter */

export type Rect = [number, number, number, number];
export interface Atlas { tex: Texture; rect: Record<string, Rect> }

const BOTTLES = ['Oil of Cloves', 'Eugenol', 'Zinc Oxide', 'Phenol', 'Mercury', 'Arsenic Paste', 'Gutta-Percha', 'Ether'];
const PATIENTS = ['Abbott, R.  aged 6', 'Birch, twins', 'Crane, E.  aged 7', 'Dunmore, P.', 'Eames, A.  aged 5', 'Fenn, J.', 'Goss, M.  aged 6', 'Hale, W.', 'Ives, C.  aged 7', 'Jory, T.  aged 6'];

export async function makeAtlas(): Promise<Atlas> {
  await Promise.all(['italic 60px "Old Standard"', '700 60px "Old Standard"', '60px "Old Standard"', '60px "Reenie Beanie"', '60px "Federo"'].map((f) => document.fonts.load(f).catch(() => [])));
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const rect: Record<string, Rect> = {};
  const cell = (name: string, x: number, y: number, w: number, h: number, draw: () => void) => {
    rect[name] = [(x + 3) / S, 1 - (y + h - 3) / S, (x + w - 3) / S, 1 - (y + 3) / S];
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(); g.restore();
  };
  const paper = (w: number, h: number, tone = '#d9ccab') => {
    g.fillStyle = tone; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(${90 + Math.random() * 40},${60 + Math.random() * 20},25,${Math.random() * 0.07})`;
      const r = Math.random() * 26;
      g.beginPath(); g.arc(Math.random() * w, Math.random() * h, r, 0, TAU); g.fill();
    }
    const e = g.createLinearGradient(0, 0, 0, h);
    e.addColorStop(0, 'rgba(70,45,20,.35)'); e.addColorStop(0.15, 'rgba(70,45,20,0)'); e.addColorStop(0.85, 'rgba(70,45,20,0)'); e.addColorStop(1, 'rgba(70,45,20,.4)');
    g.fillStyle = e; g.fillRect(0, 0, w, h);
  };
  g.fillStyle = '#c9bb98'; g.fillRect(0, 0, S, S);
  g.textAlign = 'center'; g.textBaseline = 'middle';

  // ligature tags A–S
  LETTERS.forEach((l, i) => cell('tag' + l, (i % 10) * 102, Math.floor(i / 10) * 102, 102, 102, () => {
    paper(102, 102, '#e0d4b4');
    g.strokeStyle = '#3b2a18'; g.lineWidth = 2; g.strokeRect(9, 9, 84, 84);
    g.fillStyle = '#231710'; g.font = '700 70px "Old Standard"'; g.fillText(l, 51, 56);
  }));
  // apothecary labels
  BOTTLES.forEach((t, i) => cell('bottle' + i, (i % 4) * 256, 210 + Math.floor(i / 4) * 170, 256, 170, () => {
    paper(256, 170);
    g.strokeStyle = '#4a1712'; g.lineWidth = 5; g.strokeRect(12, 12, 232, 146);
    g.lineWidth = 1.5; g.strokeRect(20, 20, 216, 130);
    g.fillStyle = '#2a1811'; g.font = '34px "Federo"';
    const words = t.split(' ');
    if (words.length > 1) { g.fillText(words.slice(0, -1).join(' '), 128, 58); g.fillText(words[words.length - 1], 128, 94); }
    else g.fillText(t, 128, 74);
    g.fillStyle = '#7a1d18'; g.font = 'italic 21px "Old Standard"';
    g.fillText(i % 2 ? 'Poison. Not to be taken.' : 'For the cavity only.', 128, 130);
  }));
  // drawer cards in a tired hand
  PATIENTS.forEach((t, i) => cell('name' + i, (i % 4) * 256, 556 + Math.floor(i / 4) * 92, 256, 92, () => {
    paper(256, 92, '#d6cba9');
    g.strokeStyle = 'rgba(60,80,95,.45)'; g.lineWidth = 1.5;
    for (const y of [34, 66]) { g.beginPath(); g.moveTo(10, y); g.lineTo(246, y); g.stroke(); }
    g.fillStyle = '#22283a'; g.font = '46px "Reenie Beanie"'; g.fillText(t, 128, 50);
  }));
  cell('twenty', 512, 740, 256, 92, () => { paper(256, 92, '#d6cba9'); g.fillStyle = '#8c1b17'; g.font = '58px "Reenie Beanie"'; g.fillText('No. 20', 128, 50); });
  // boxwood rule
  cell('rule', 0, 860, 1024, 100, () => {
    const w = g.createLinearGradient(0, 0, 0, 100); w.addColorStop(0, '#b98e4a'); w.addColorStop(0.5, '#cfa75f'); w.addColorStop(1, '#a87d3c');
    g.fillStyle = w; g.fillRect(0, 0, 1024, 100);
    g.fillStyle = 'rgba(60,35,10,.12)';
    for (let i = 0; i < 90; i++) g.fillRect(Math.random() * 1024, Math.random() * 100, 60 + Math.random() * 200, 1);
    g.fillStyle = '#24170c'; g.font = '30px "Old Standard"';
    for (let i = 0; i <= 100; i++) {
      const x = 8 + i * 10.08, h = i % 10 === 0 ? 44 : i % 5 === 0 ? 32 : 20;
      g.fillRect(x, 0, 2, h);
      if (i % 10 === 0 && i < 100) g.fillText(String(i / 10 + 1), x + 50, 66);
    }
  });
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = LinearMipmapLinearFilter;
  return { tex, rect };
}

/* ------------------------------------------------------------------ film stock */

/**
 * Print-film emulation as a 32³ LUT. Input is log2 scene light (−8.5…+5.5 stops
 * around mid grey), output is display code. Dye crosstalk first, then a separate
 * characteristic curve per layer: green-leaning toe, cream shoulder.
 */
export function makeFilmLUT(): Data3DTexture {
  const N = 32, d = new Uint8Array(N * N * N * 4);
  const slope = [0.98, 0.95, 0.9], mid = [0.4, 0.392, 0.37], floor = [0.014, 0.024, 0.023], white = [1, 0.965, 0.885];
  let i = 0;
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const s = [r, g, b].map((v) => 0.18 * 2 ** ((v / (N - 1)) * 14 - 8.5));
    const x = [
      s[0] * 0.9 + s[1] * 0.07 + s[2] * 0.03,
      s[0] * 0.045 + s[1] * 0.91 + s[2] * 0.045,
      s[0] * 0.015 + s[1] * 0.095 + s[2] * 0.89,
    ];
    const y = x.map((v, k) => {
      const st = Math.log2(Math.max(1e-6, v) / 0.18), k0 = Math.log(1 / mid[k] - 1) / slope[k];
      return 1 / (1 + Math.exp(-slope[k] * (st - k0)));
    });
    const l = y[0] * 0.3 + y[1] * 0.59 + y[2] * 0.11;
    // subtractive saturation: dense in the mids, bleaching out in the shoulder
    const sat = lerp(1.2, 0.72, smooth(0.45, 1, l)) * lerp(0.72, 1, smooth(0, 0.16, l));
    for (let k = 0; k < 3; k++) d[i + k] = clamp(floor[k] + (white[k] - floor[k]) * clamp(l + (y[k] - l) * sat, 0, 1), 0, 1) * 255;
    d[i + 3] = 255;
    i += 4;
  }
  const t = new Data3DTexture(d, N, N, N);
  t.format = RGBAFormat; t.type = UnsignedByteType;
  t.minFilter = t.magFilter = LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

export const pixel = (r = 255, g = 255, b = 255, a = 255) => {
  const t = new DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
};
export const V2 = (x = 0, y = 0) => new Vector2(x, y);
