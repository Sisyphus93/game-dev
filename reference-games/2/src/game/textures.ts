import * as THREE from 'three';
import { rng } from './core';

export interface PBRSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

export type SurfaceName =
  | 'stone' | 'cobble' | 'wood' | 'slate' | 'brick' | 'wax' | 'brass' | 'porcelain' | 'cloth' | 'bark';

const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float pnoise(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  vec2 a = mod(i, per), b = mod(i + 1., per);
  return mix(mix(hash12(a), hash12(vec2(b.x, a.y)), u.x), mix(hash12(vec2(a.x, b.y)), hash12(b), u.x), u.y);
}
float fbm(vec2 uv, vec2 freq, int oct){
  float s = 0., a = .5, n = 0.;
  for (int i = 0; i < 7; i++) { if (i >= oct) break; s += a * pnoise(uv * freq, freq); n += a; freq *= 2.; a *= .5; }
  return s / n;
}
vec3 voro(vec2 uv, vec2 freq){
  vec2 p = uv * freq, i = floor(p), f = fract(p);
  float f1 = 8., f2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 c = mod(i + g, freq);
    float d = length(g + hash22(c + 17.) - f);
    if (d < f1) { f2 = f1; f1 = d; id = hash12(c + 3.); } else if (d < f2) f2 = d;
  }
  return vec3(f1, f2, id);
}
float fingerprint(vec2 uv){
  float acc = 0.;
  for (int i = 0; i < 5; i++) {
    vec2 c = hash22(vec2(float(i) * 7.3, 2.1));
    vec2 d = fract(uv - c + .5) - .5;
    d.x *= 1.35;
    float r = length(d);
    float m = smoothstep(.11, .05, r);
    acc = max(acc, m * (sin(r * 420. + fbm(uv, vec2(12.), 3) * 9.) * .5 + .5));
  }
  return acc;
}
struct Surf { vec3 albedo; float height; float rough; };
`;

const SURFACES: Record<SurfaceName, string> = {
  stone: `Surf surface(vec2 uv){
    vec2 w = vec2(fbm(uv, vec2(4.), 4), fbm(uv + .37, vec2(4.), 4)) - .5;
    float base = fbm(uv + w * .25, vec2(4.), 6);
    vec3 col = mix(vec3(.24,.25,.27), vec3(.52,.49,.45), smoothstep(.25,.75,base));
    col = mix(col, col * .62, step(.8, pnoise(uv * 128., vec2(128.))));
    col = mix(col, col * 1.25, step(.86, pnoise(uv * 96. + 3.1, vec2(96.))));
    vec3 v = voro(uv + w * .18, vec2(5.));
    float crack = (1. - smoothstep(0., .045, v.y - v.x)) * smoothstep(.45, .6, fbm(uv + .5, vec2(3.), 4));
    col *= 1. - crack * .65;
    float moss = smoothstep(.55, .72, fbm(uv + .17, vec2(3.), 5) + (fbm(uv, vec2(24.), 3) - .5) * .35);
    col = mix(col, vec3(.2,.27,.13) * (.65 + fbm(uv, vec2(48.), 2) * .8), moss * .85);
    float h = base * .5 + fbm(uv, vec2(24.), 4) * .28 - crack * .35 + moss * .14 * fbm(uv, vec2(64.), 2) + .18;
    return Surf(col, h, .86 - base * .1 + moss * .1);
  }`,
  cobble: `Surf surface(vec2 uv){
    vec2 w = vec2(fbm(uv, vec2(8.), 3), fbm(uv + .3, vec2(8.), 3)) - .5;
    vec3 v = voro(uv + w * .07, vec2(9.));
    float edge = v.y - v.x;
    float stone = smoothstep(.05, .17, edge) * step(.42, v.z);
    vec3 mud = mix(vec3(.12,.085,.062), vec3(.25,.18,.12), fbm(uv, vec2(6.), 6));
    vec3 rock = mix(vec3(.21,.2,.2), vec3(.42,.37,.32), fract(v.z * 7.1)) * (.72 + .56 * fbm(uv, vec2(32.), 3));
    vec3 col = mix(mud, rock, stone);
    float moss = smoothstep(.56, .72, fbm(uv + .7, vec2(5.), 5)) * (1. - stone * .7);
    col = mix(col, vec3(.14,.2,.08) * (.7 + fbm(uv, vec2(64.), 2)), moss * .8);
    float peb = smoothstep(.72, .8, pnoise(uv * 72., vec2(72.))) * (1. - stone);
    col = mix(col, vec3(.33,.3,.27), peb);
    float fp = fingerprint(uv) * (1. - stone);
    float h = stone * (.45 + sqrt(max(edge,0.)) * .42) + fbm(uv, vec2(16.), 5) * .3 + peb * .12 + fp * .06 + moss * .05;
    float rough = mix(.42 + fbm(uv, vec2(10.), 3) * .4, .78, stone);
    return Surf(col, h, rough + moss * .15);
  }`,
  wood: `Surf surface(vec2 uv){
    float planks = 5.;
    float py = uv.y * planks; float id = floor(py); float fy = fract(py);
    float off = hash12(vec2(mod(id, planks), 1.7));
    float n = fbm(vec2(uv.x + off, uv.y), vec2(3., 20.), 5);
    float rings = fract(fy * 2.6 + n * 7. + off * 5.);
    float grain = smoothstep(0., .45, rings) * smoothstep(1., .55, rings);
    float kx = fract(uv.x - off * 3.1 + .5) - .5;
    float knot = exp(-pow(length(vec2(kx * 22., (fy - .5) * 3.)), 2.));
    vec3 col = mix(vec3(.16,.095,.05), vec3(.38,.245,.13), grain * .65 + off * .35);
    col = mix(col, vec3(.07,.04,.025), knot);
    col *= .8 + .4 * fbm(uv, vec2(64., 8.), 3);
    float gap = 1. - smoothstep(0., .045, min(fy, 1. - fy));
    col *= 1. - gap * .8;
    float h = .6 + grain * .16 - gap * .6 + fbm(uv, vec2(48., 6.), 3) * .16 - knot * .1;
    return Surf(col, h, .72 - grain * .18 + gap * .2);
  }`,
  slate: `Surf surface(vec2 uv){
    float rows = 8., cols = 6.;
    float ry = uv.y * rows; float row = floor(ry); float fy = fract(ry);
    float shift = mod(row, 2.) * .5;
    float cx = uv.x * cols + shift; float ci = floor(cx); float fx = fract(cx);
    float curve = .16 * (1. - pow(abs(fx - .5) * 2., 2.));
    float below = step(fy, .2 - curve);
    float id = hash12(vec2(mod(ci, cols), mod(row - below, rows)));
    float gap = (1. - smoothstep(0., .035, min(fx, 1. - fx))) * (1. - below);
    vec3 col = mix(vec3(.14,.17,.22), vec3(.27,.23,.31), id) * (.75 + .5 * fbm(uv, vec2(24.), 4));
    float moss = smoothstep(.62, .76, fbm(uv + .2, vec2(6.), 5));
    col = mix(col, vec3(.16,.2,.1), moss * .8);
    col *= 1. - gap * .6; col *= mix(1., .55, below);
    float h = mix(.35 + (1. - fy) * .5, .18, below) - gap * .3 + fbm(uv, vec2(40.), 3) * .14;
    return Surf(col, h, .4 + fbm(uv, vec2(12.), 3) * .35 + moss * .3);
  }`,
  brick: `Surf surface(vec2 uv){
    vec2 w = (vec2(fbm(uv, vec2(12.), 3), fbm(uv + .4, vec2(12.), 3)) - .5) * .02;
    vec2 p = uv + w;
    float rows = 10., cols = 5.;
    float row = floor(p.y * rows); float cx = p.x * cols + mod(row, 2.) * .5;
    vec2 f = vec2(fract(cx), fract(p.y * rows));
    float id = hash12(vec2(mod(floor(cx), cols), mod(row, rows)));
    float e = min(min(f.x, 1. - f.x) * (rows / cols), min(f.y, 1. - f.y));
    float brick = smoothstep(.04, .11, e);
    vec3 bc = mix(vec3(.23,.2,.2), vec3(.43,.3,.24), id);
    bc = mix(bc, vec3(.33,.32,.3), step(.7, fract(id * 9.3)));
    bc *= .7 + .6 * fbm(uv, vec2(32.), 4);
    vec3 mortar = vec3(.16,.145,.125) * (.8 + .4 * fbm(uv, vec2(64.), 2));
    vec3 col = mix(mortar, bc, brick);
    float moss = smoothstep(.58, .75, fbm(uv + .9, vec2(3.), 5));
    col = mix(col, vec3(.13,.18,.09), moss * .75);
    float h = brick * (.55 + .2 * fbm(uv, vec2(16.), 4)) + .2 + moss * .06;
    return Surf(col, h, .88 - brick * .08);
  }`,
  wax: `Surf surface(vec2 uv){
    float n = fbm(uv, vec2(3.), 5);
    float drip = smoothstep(.54, .76, fbm(uv, vec2(12., 3.), 4));
    vec3 col = mix(vec3(.84,.74,.56), vec3(.96,.91,.8), n);
    col = mix(col, vec3(.8,.66,.47), drip * .45);
    col *= .95 + .08 * pnoise(uv * 96., vec2(96.));
    float fp = fingerprint(uv);
    float h = n * .45 + drip * .28 + fp * .09 + .15;
    return Surf(col, h, .38 + n * .16 + fp * .08);
  }`,
  brass: `Surf surface(vec2 uv){
    vec3 col = vec3(.78,.6,.3) * (.85 + .3 * fbm(uv, vec2(8.), 4));
    float t = smoothstep(.46, .7, fbm(uv, vec2(4.), 6));
    col = mix(col, vec3(.3,.22,.12), t);
    float verd = smoothstep(.62, .76, fbm(uv + .4, vec2(6.), 6));
    col = mix(col, vec3(.2,.4,.33), verd);
    float scratch = step(.9, pnoise(uv * vec2(256., 12.), vec2(256., 12.)));
    col += scratch * .09;
    float h = .5 + fbm(uv, vec2(32.), 3) * .15 - verd * -.05 - scratch * .05;
    return Surf(col, h, .28 + t * .28 + verd * .4 - scratch * .1);
  }`,
  porcelain: `Surf surface(vec2 uv){
    vec3 col = vec3(.87,.85,.8) * (.93 + .12 * fbm(uv, vec2(4.), 4));
    vec2 w = vec2(fbm(uv, vec2(8.), 3), fbm(uv + .5, vec2(8.), 3)) - .5;
    vec3 v = voro(uv + w * .09, vec2(7.));
    float craze = 1. - smoothstep(0., .028, v.y - v.x);
    vec2 cell = floor(uv * 3.); vec2 c = fract(uv * 3.) - .5;
    float on = step(.55, hash12(mod(cell, 3.) + 4.));
    float a = atan(c.y, c.x), r = length(c);
    float petal = smoothstep(.015, 0., r - (.19 + .08 * cos(a * 5.))) * smoothstep(.04, .06, r);
    float vine = smoothstep(.012, 0., abs(r - .34 - .03 * sin(a * 9.))) * step(1.2, a + 2.);
    col = mix(col, vec3(.12,.21,.5), (petal * .82 + vine * .7) * on);
    col = mix(col, vec3(.43,.33,.24), craze * .75);
    float h = .6 - craze * .3 + fbm(uv, vec2(10.), 2) * .06;
    return Surf(col, h, .16 + craze * .45 + fbm(uv, vec2(12.), 3) * .12);
  }`,
  cloth: `Surf surface(vec2 uv){
    float wx = sin(uv.x * 6.2831853 * 48.), wy = sin(uv.y * 6.2831853 * 48.);
    float weave = mix(wx, wy, step(0., wx * wy)) * .5 + .5;
    float fuzz = fbm(uv, vec2(6.), 6);
    vec3 col = vec3(.82,.8,.78) * (.68 + .36 * weave) * (.72 + .56 * fuzz);
    float stain = smoothstep(.55, .72, fbm(uv + .33, vec2(3.), 4));
    col = mix(col, col * vec3(.6,.55,.5), stain);
    float h = weave * .45 + fbm(uv, vec2(32.), 3) * .3;
    return Surf(col, h, .93);
  }`,
  bark: `Surf surface(vec2 uv){
    vec2 w = vec2(fbm(uv, vec2(4., 2.), 4) - .5, fbm(uv + .3, vec2(4.), 3) - .5);
    vec3 v = voro(uv + w * .12, vec2(12., 3.));
    float ridge = smoothstep(0., .35, v.y - v.x);
    vec3 col = mix(vec3(.05,.037,.03), vec3(.23,.19,.16), ridge * fbm(uv, vec2(24., 6.), 4) * 1.4);
    float lichen = smoothstep(.62, .74, fbm(uv + .6, vec2(5.), 5));
    col = mix(col, vec3(.3,.34,.24), lichen * ridge * .7);
    float h = ridge * .6 + fbm(uv, vec2(32., 8.), 4) * .35;
    return Surf(col, h, .9);
  }`,
};

const BAKE_CONFIG: Record<SurfaceName, { size: number; bump: number }> = {
  stone: { size: 512, bump: 5.5 },
  cobble: { size: 512, bump: 6.5 },
  wood: { size: 512, bump: 3.5 },
  slate: { size: 512, bump: 5 },
  brick: { size: 512, bump: 5 },
  wax: { size: 256, bump: 2.2 },
  brass: { size: 256, bump: 1.5 },
  porcelain: { size: 512, bump: 1.6 },
  cloth: { size: 256, bump: 2.2 },
  bark: { size: 256, bump: 6 },
};

export async function bakeSurfaces(
  renderer: THREE.WebGLRenderer,
  sizeScale: number,
  onProgress: (p: number) => void,
): Promise<Record<SurfaceName, PBRSet>> {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const out = {} as Record<SurfaceName, PBRSet>;
  const names = Object.keys(SURFACES) as SurfaceName[];

  for (let n = 0; n < names.length; n++) {
    const name = names[n];
    const size = Math.max(128, Math.round(BAKE_CONFIG[name].size * sizeScale));
    const material = new THREE.ShaderMaterial({
      uniforms: { uPass: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: `precision highp float; varying vec2 vUv; uniform int uPass;
        ${NOISE}
        ${SURFACES[name]}
        void main(){ Surf s = surface(vUv);
          gl_FragColor = uPass == 0 ? vec4(clamp(s.albedo, 0., 1.), clamp(s.height, 0., 1.)) : vec4(vec3(clamp(s.rough, 0., 1.)), 1.); }`,
      blending: THREE.NoBlending,
      depthTest: false,
    });
    quad.material = material;
    const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
    const albedo = new Uint8Array(size * size * 4);
    const rough = new Uint8Array(size * size * 4);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, albedo);
    material.uniforms.uPass.value = 1;
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, rough);
    renderer.setRenderTarget(null);
    target.dispose();
    material.dispose();

    const normal = new Uint8Array(size * size * 4);
    const strength = BAKE_CONFIG[name].bump * (size / 512);
    const h = (x: number, y: number) => albedo[((((y + size) % size) * size + ((x + size) % size)) << 2) + 3] / 255;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
        const dy = (h(x, y - 1) - h(x, y + 1)) * strength;
        const len = Math.hypot(dx, dy, 1);
        const i = (y * size + x) << 2;
        normal[i] = ((dx / len) * 0.5 + 0.5) * 255;
        normal[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
        normal[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
        normal[i + 3] = 255;
      }
    }
    for (let i = 3; i < albedo.length; i += 4) albedo[i] = 255;

    const make = (data: Uint8Array, srgb: boolean) => {
      const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = Math.min(8, anisotropy);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      return t;
    };
    out[name] = { map: make(albedo, true), normalMap: make(normal, false), roughnessMap: make(rough, false) };
    onProgress((n + 1) / names.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  quad.geometry.dispose();
  return out;
}

/* ------------------------------------ Canvas textures ------------------------------------ */

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

export function glowTexture() {
  return canvasTexture(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.2, 'rgba(255,255,255,0.45)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.08)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
}

export function splatTexture(seed: number) {
  const r = rng(seed);
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = '#fff';
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const rad = 26 + r() * 12 + (r() > 0.85 ? 16 : 0);
      const x = 64 + Math.cos(a) * rad, y = 64 + Math.sin(a) * rad;
      if (i === 0) g.moveTo(x, y);
      else g.quadraticCurveTo(64 + Math.cos(a - 0.08) * rad * 1.08, 64 + Math.sin(a - 0.08) * rad * 1.08, x, y);
    }
    g.fill();
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2, d = 40 + r() * 20;
      g.beginPath();
      g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5 + r() * 4, 0, Math.PI * 2);
      g.fill();
    }
  });
}

export function sootTexture(seed: number) {
  const r = rng(seed);
  return canvasTexture(256, 256, (g) => {
    for (let i = 0; i < 260; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 1.6) * 100;
      const x = 128 + Math.cos(a) * d * 0.8, y = 150 + Math.sin(a) * d;
      const rad = 6 + r() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(0,0,0,${0.05 + r() * 0.1})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  });
}

/** A child's wax-crayon drawing – environmental storytelling projected as decals. */
export function drawingTexture(kind: 0 | 1 | 2) {
  const r = rng(91 + kind);
  return canvasTexture(512, 512, (g) => {
    const jitter = (v: number) => v + (r() - 0.5) * 5;
    const line = (pts: number[][], color: string, width = 7) => {
      for (let pass = 0; pass < 2; pass++) {
        g.strokeStyle = color;
        g.lineWidth = width * (pass ? 0.55 : 1);
        g.globalAlpha = pass ? 0.9 : 0.55;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(jitter(x), jitter(y)) : g.moveTo(jitter(x), jitter(y))));
        g.stroke();
      }
      g.globalAlpha = 1;
    };
    const circle = (x: number, y: number, rad: number, color: string, w = 7) => {
      const pts: number[][] = [];
      for (let i = 0; i <= 22; i++) pts.push([x + Math.cos(i / 3.4) * rad, y + Math.sin(i / 3.4) * rad]);
      line(pts, color, w);
    };
    const text = (t: string, x: number, y: number, size: number, color: string) => {
      g.fillStyle = color;
      g.font = `bold ${size}px "IM Fell English", "Comic Sans MS", serif`;
      g.textAlign = 'center';
      for (let i = 0; i < 3; i++) g.fillText(t, jitter(x), jitter(y));
    };
    const chalk = 'rgb(236,228,212)', red = 'rgb(200,62,40)', yellow = 'rgb(246,180,60)', blue = 'rgb(130,170,220)';
    if (kind === 0) {
      // The Snuffer
      circle(330, 110, 34, blue, 6);
      line([[286, 100], [296, 50], [364, 50], [374, 100], [286, 100]], yellow);
      circle(318, 110, 5, blue);
      circle(344, 110, 5, blue);
      line([[330, 145], [330, 270]], chalk);
      [[-70, 0], [-30, 30], [40, 30], [80, -5]].forEach(([dx, dy]) => line([[330, 265], [330 + dx * 0.6, 300 + dy], [330 + dx, 440]], chalk));
      line([[330, 175], [262, 220], [210, 300]], chalk);
      line([[196, 300], [224, 300], [236, 340], [184, 340], [196, 300]], yellow);
      circle(110, 400, 20, chalk);
      line([[110, 420], [110, 455]], chalk);
      line([[110, 380], [100, 362], [112, 340], [122, 362], [110, 380]], red);
      text('HE LOOKS FOR THE LIGHT', 256, 495, 34, chalk);
    } else if (kind === 1) {
      // Wren and her village
      for (let i = 0; i < 4; i++) {
        const x = 60 + i * 110;
        line([[x, 400], [x, 300], [x + 40, 260], [x + 80, 300], [x + 80, 400], [x, 400]], chalk);
        line([[x + 30, 330], [x + 50, 330], [x + 50, 352], [x + 30, 352], [x + 30, 330]], yellow);
      }
      circle(256, 150, 30, chalk);
      line([[256, 180], [256, 240]], chalk);
      line([[256, 120], [242, 100], [258, 70], [270, 100], [256, 120]], red);
      text('LEAVE THEM LIT PAPA', 256, 470, 36, yellow);
    } else {
      // The dawn bell
      line([[200, 330], [215, 220], [256, 180], [297, 220], [312, 330], [200, 330]], yellow, 9);
      circle(256, 348, 14, yellow);
      for (let i = 0; i < 10; i++) {
        const a = Math.PI + (i / 9) * Math.PI;
        line([[256 + Math.cos(a) * 130, 250 + Math.sin(a) * 130], [256 + Math.cos(a) * 190, 250 + Math.sin(a) * 190]], red);
      }
      text('RING FOR MORNING', 256, 440, 40, chalk);
    }
  });
}

export function cobwebTexture(seed: number) {
  const r = rng(seed);
  return canvasTexture(512, 512, (g) => {
    g.strokeStyle = 'rgba(220,225,235,0.8)';
    const spokes: number[] = [];
    for (let i = 0; i < 11; i++) spokes.push((i / 10) * (Math.PI / 2) + (r() - 0.5) * 0.09);
    g.lineWidth = 1.6;
    spokes.forEach((a) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * 520, Math.sin(a) * 520);
      g.stroke();
    });
    g.lineWidth = 1;
    for (let ring = 30; ring < 480; ring += 16 + r() * 16) {
      for (let i = 0; i < spokes.length - 1; i++) {
        if (r() < 0.08) continue;
        const a = spokes[i], b = spokes[i + 1];
        const m = (a + b) / 2;
        g.beginPath();
        g.moveTo(Math.cos(a) * ring, Math.sin(a) * ring);
        g.quadraticCurveTo(Math.cos(m) * ring * 0.86, Math.sin(m) * ring * 0.86, Math.cos(b) * ring, Math.sin(b) * ring);
        g.stroke();
      }
    }
  });
}

export function tatterTexture(seed: number) {
  const r = rng(seed);
  return canvasTexture(
    256,
    256,
    (g) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#000';
      for (let x = 0; x < 256; x += 14 + r() * 18) {
        const h = 14 + r() * r() * 70;
        g.beginPath();
        g.moveTo(x - 7, 256);
        g.lineTo(x + r() * 6, 256 - h);
        g.lineTo(x + 7, 256);
        g.fill();
      }
      for (let i = 0; i < 26; i++) {
        const y = 100 + r() * 140;
        g.beginPath();
        g.ellipse(r() * 256, y, 1 + r() * 3.5, 2 + r() * 8, r() - 0.5, 0, Math.PI * 2);
        g.fill();
      }
    },
    false,
  );
}

/** Wax-paper moon with craters. */
export function moonTexture() {
  const r = rng(5);
  return canvasTexture(256, 256, (g) => {
    const gr = g.createRadialGradient(112, 112, 10, 128, 128, 128);
    gr.addColorStop(0, '#f7f4ea');
    gr.addColorStop(0.85, '#cfd6e2');
    gr.addColorStop(1, '#9aa8c0');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(128, 128, 126, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 40; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 105, rad = 3 + r() * r() * 22;
      g.fillStyle = `rgba(120,135,160,${0.12 + r() * 0.2})`;
      g.beginPath();
      g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, rad, 0, Math.PI * 2);
      g.fill();
    }
  });
}
