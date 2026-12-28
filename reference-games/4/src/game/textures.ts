import * as THREE from "three";
import stoneUrl from "../assets/tex/stone.jpg";
import groundUrl from "../assets/tex/ground.jpg";
import woodUrl from "../assets/tex/wood.jpg";
import masonryUrl from "../assets/tex/masonry.jpg";
import linenUrl from "../assets/tex/linen.jpg";
import brassUrl from "../assets/tex/brass.jpg";
import roseUrl from "../assets/tex/rosewindow.jpg";
import portraitUrl from "../assets/tex/portrait.jpg";
import maskUrl from "../assets/tex/mask.jpg";
import { Rng, clamp, noise3 } from "./math";

export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface TextureLib {
  stone: PBRSet;
  ground: PBRSet;
  wood: PBRSet;
  masonry: PBRSet;
  linen: PBRSet;
  brass: PBRSet;
  rose: THREE.Texture;
  roseNormal: THREE.Texture;
  portrait: THREE.Texture;
  mask: THREE.Texture;
  maskNormal: THREE.Texture;
  decalScratch: THREE.Texture;
  decalWax: THREE.Texture;
  decalSigil: THREE.Texture;
  lut: THREE.Data3DTexture;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode texture"));
    img.src = url;
  });
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function readImage(img: HTMLImageElement, w: number, h: number) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Two-pass offset cross-fade so photographic sources tile without visible seams. */
function makeSeamless(src: ImageData): ImageData {
  const { width: w, height: h } = src;
  const pass = (input: ImageData, horizontal: boolean) => {
    const out = new ImageData(w, h);
    const a = input.data;
    const o = out.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const ox = horizontal ? (x + (w >> 1)) % w : x;
        const oy = horizontal ? y : (y + (h >> 1)) % h;
        const j = (oy * w + ox) * 4;
        const d = horizontal ? Math.min(x, w - 1 - x) / w : Math.min(y, h - 1 - y) / h;
        let k = clamp(d / 0.2);
        k = k * k * (3 - 2 * k);
        o[i] = a[i] * k + a[j] * (1 - k);
        o[i + 1] = a[i + 1] * k + a[j + 1] * (1 - k);
        o[i + 2] = a[i + 2] * k + a[j + 2] * (1 - k);
        o[i + 3] = 255;
      }
    }
    return out;
  };
  return pass(pass(src, true), false);
}

function heightFromImage(img: ImageData) {
  const { width: w, height: h, data } = img;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    lum[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
  }
  // light 3x3 blur to suppress sensor noise before differentiation
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) s += lum[((y + dy + h) % h) * w + ((x + dx + w) % w)];
      out[y * w + x] = s / 9;
    }
  }
  return out;
}

function normalCanvas(height: Float32Array, w: number, h: number, strength: number) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const H = (x: number, y: number) => height[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (H(x - 1, y) - H(x + 1, y)) * strength;
      const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * w + x) * 4;
      img.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function roughnessCanvas(height: Float32Array, w: number, h: number, base: number, variance: number) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const r = clamp(base + (0.45 - height[i]) * variance) * 255;
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = r;
    img.data[i * 4 + 2] = r;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function canvasTexture(c: HTMLCanvasElement, srgb: boolean, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

async function pbr(
  url: string,
  size: number,
  normalStrength: number,
  roughBase: number,
  roughVar: number,
): Promise<PBRSet> {
  const img = await loadImage(url);
  const data = makeSeamless(readImage(img, size, size));
  const albedo = makeCanvas(size, size);
  albedo.getContext("2d")!.putImageData(data, 0, 0);
  const height = heightFromImage(data);
  return {
    map: canvasTexture(albedo, true),
    normalMap: canvasTexture(normalCanvas(height, size, size, normalStrength), false),
    roughnessMap: canvasTexture(roughnessCanvas(height, size, size, roughBase, roughVar), false),
  };
}

async function plain(url: string, w: number, h: number, normal = 0) {
  const img = await loadImage(url);
  const data = readImage(img, w, h);
  const c = makeCanvas(w, h);
  c.getContext("2d")!.putImageData(data, 0, 0);
  const tex = canvasTexture(c, true, false);
  const nrm =
    normal > 0 ? canvasTexture(normalCanvas(heightFromImage(data), w, h, normal), false, false) : null;
  return { tex, nrm };
}

function scratchDecal() {
  const c = makeCanvas(256, 256);
  const g = c.getContext("2d")!;
  const rng = new Rng(77);
  for (let i = 0; i < 4; i++) {
    const x0 = 50 + i * 42 + rng.range(-8, 8);
    const pts: [number, number][] = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      pts.push([x0 + Math.sin(t * 2.4) * 22 + rng.range(-3, 3), 24 + t * 205 + rng.range(-4, 4)]);
    }
    for (let k = 0; k < 10; k++) {
      const t = k / 10;
      g.strokeStyle = `rgba(8,4,3,${0.95 - t * 0.3})`;
      g.lineWidth = Math.sin(t * Math.PI) * 11 + 1.5;
      g.beginPath();
      g.moveTo(...pts[k]);
      g.lineTo(...pts[k + 1]);
      g.stroke();
    }
    g.strokeStyle = "rgba(170,160,140,0.35)";
    g.lineWidth = 1.5;
    g.beginPath();
    pts.forEach(([x, y], k) => (k ? g.lineTo(x + 6, y) : g.moveTo(x + 6, y)));
    g.stroke();
  }
  return canvasTexture(c, true, false);
}

function waxDecal() {
  const c = makeCanvas(128, 128);
  const g = c.getContext("2d")!;
  const rng = new Rng(9);
  g.fillStyle = "rgba(236,222,190,0.95)";
  g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const r = 30 + noise3(Math.cos(a) * 2.5, Math.sin(a) * 2.5, 3) * 14;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.fill();
  for (let i = 0; i < 14; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(38, 56);
    g.beginPath();
    g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rng.range(1.5, 5), 0, Math.PI * 2);
    g.fill();
  }
  const grd = g.createRadialGradient(58, 56, 2, 64, 64, 34);
  grd.addColorStop(0, "rgba(255,250,232,0.7)");
  grd.addColorStop(1, "rgba(180,150,110,0)");
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return canvasTexture(c, true, false);
}

function sigilDecal() {
  const c = makeCanvas(256, 256);
  const g = c.getContext("2d")!;
  g.strokeStyle = "white";
  g.lineCap = "round";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(128, 128, 110, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 2;
  g.beginPath();
  g.arc(128, 128, 96, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96);
    g.lineTo(128 + Math.cos(a) * (i % 3 === 0 ? 70 : 84), 128 + Math.sin(a) * (i % 3 === 0 ? 70 : 84));
    g.stroke();
  }
  // flame glyph
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(128, 62);
  g.bezierCurveTo(168, 108, 160, 150, 128, 156);
  g.bezierCurveTo(96, 150, 92, 112, 128, 62);
  g.stroke();
  g.beginPath();
  g.moveTo(128, 156);
  g.lineTo(128, 196);
  g.moveTo(104, 196);
  g.lineTo(152, 196);
  g.stroke();
  return canvasTexture(c, true, false);
}

/** A print-film emulation cube: soft toe, warm shoulder, teal shadows, restrained greens. */
function filmLUT(size = 32) {
  const data = new Uint8Array(size * size * size * 4);
  const curve = (x: number) => {
    const s = x * x * (3 - 2 * x);
    return x + (s - x) * 0.45;
  };
  let i = 0;
  for (let bz = 0; bz < size; bz++) {
    for (let gy = 0; gy < size; gy++) {
      for (let rx = 0; rx < size; rx++) {
        let r = rx / (size - 1);
        let g = gy / (size - 1);
        let b = bz / (size - 1);
        r = curve(r);
        g = curve(g);
        b = curve(b);
        const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
        const shadow = (1 - l) * (1 - l);
        const high = l * l;
        r += -0.018 * shadow + 0.045 * high;
        g += 0.008 * shadow + 0.012 * high;
        b += 0.03 * shadow - 0.038 * high;
        // tame greens, keep ambers rich
        const greenness = clamp(g - Math.max(r, b));
        g -= greenness * 0.35;
        r += greenness * 0.08;
        const l2 = r * 0.2126 + g * 0.7152 + b * 0.0722;
        const sat = 0.94 + 0.1 * (1 - Math.abs(l2 - 0.5) * 2);
        r = l2 + (r - l2) * sat;
        g = l2 + (g - l2) * sat;
        b = l2 + (b - l2) * sat;
        // lifted print black & soft white
        data[i++] = clamp(0.012 + r * 0.975) * 255;
        data[i++] = clamp(0.011 + g * 0.97) * 255;
        data[i++] = clamp(0.016 + b * 0.955) * 255;
        data[i++] = 255;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export async function loadTextures(onProgress: (p: number) => void): Promise<TextureLib> {
  let done = 0;
  const total = 9;
  const step = <T>(p: Promise<T>) =>
    p.then((v) => {
      onProgress(++done / total);
      return v;
    });
  const stone = await step(pbr(stoneUrl, 768, 3.2, 0.82, 0.5));
  const ground = await step(pbr(groundUrl, 768, 3.6, 0.86, 0.45));
  const wood = await step(pbr(woodUrl, 768, 2.6, 0.62, 0.55));
  const masonry = await step(pbr(masonryUrl, 768, 4.0, 0.85, 0.35));
  const linen = await step(pbr(linenUrl, 512, 2.4, 0.9, 0.2));
  const brass = await step(pbr(brassUrl, 512, 1.6, 0.38, 0.55));
  const rose = await step(plain(roseUrl, 768, 768, 1.5));
  const portrait = await step(plain(portraitUrl, 384, 580));
  const mask = await step(plain(maskUrl, 512, 512, 2.5));
  return {
    stone,
    ground,
    wood,
    masonry,
    linen,
    brass,
    rose: rose.tex,
    roseNormal: rose.nrm!,
    portrait: portrait.tex,
    mask: mask.tex,
    maskNormal: mask.nrm!,
    decalScratch: scratchDecal(),
    decalWax: waxDecal(),
    decalSigil: sigilDecal(),
    lut: filmLUT(),
  };
}
