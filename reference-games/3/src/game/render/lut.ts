/**
 * Film emulation. The cube takes scene-referred light in log2 exposure and
 * returns a graded print: log curve with highlight desaturation, per-layer
 * contrast so toe and shoulder cross over like dye layers do, split-toned
 * dyes, and a lifted base density.
 */
import * as THREE from "three";
import { clamp, lerp, smooth } from "../core/math";

export const LOG_MIN = -9.5;
export const LOG_MAX = 4.6;
export const LUT_N = 32;

export interface Grade {
  /** per-layer contrast (r, g, b) */
  gamma: [number, number, number];
  gain: [number, number, number];
  sat: number;
  /** dye colour in the toe and in the shoulder */
  toe: [number, number, number];
  shoulder: [number, number, number];
  /** base density of the print */
  base: [number, number, number];
}

const IN = [0.842479, 0.0784336, 0.0792237, 0.0423282, 0.8784686, 0.0791661, 0.0423757, 0.0784336, 0.879143];
const OUT = [1.196879, -0.0980209, -0.0990297, -0.0528969, 1.1519031, -0.0989612, -0.0529716, -0.0980435, 1.1510737];
const mul = (m: number[], r: number, g: number, b: number): [number, number, number] => [
  m[0] * r + m[1] * g + m[2] * b,
  m[3] * r + m[4] * g + m[5] * b,
  m[6] * r + m[7] * g + m[8] * b,
];
const sigmoid = (x: number) => {
  const x2 = x * x,
    x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
};

export function filmLUT(g: Grade): THREE.Data3DTexture {
  const N = LUT_N;
  const data = new Uint8Array(N * N * N * 4);
  const ev = (i: number) => 2 ** (LOG_MIN + (i / (N - 1)) * (LOG_MAX - LOG_MIN));
  let o = 0;
  for (let b = 0; b < N; b++)
    for (let gr = 0; gr < N; gr++)
      for (let r = 0; r < N; r++) {
        const v = mul(IN, ev(r), ev(gr), ev(b)).map((x) => sigmoid(clamp((Math.log2(Math.max(x, 1e-10)) + 12.47393) / 16.5))) as [number, number, number];
        for (let c = 0; c < 3; c++) v[c] = Math.max(0, v[c] * g.gain[c]) ** g.gamma[c];
        const l = v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
        // dyes lose saturation towards both ends of the curve
        const s = g.sat * lerp(0.72, 1, smooth(0.02, 0.22, l)) * lerp(1, 0.62, smooth(0.72, 1, l));
        const w = smooth(0.06, 0.72, l);
        const p = mul(OUT, l + (v[0] - l) * s, l + (v[1] - l) * s, l + (v[2] - l) * s);
        for (let c = 0; c < 3; c++) {
          let x = Math.max(0, p[c]) * lerp(g.toe[c], g.shoulder[c], w);
          x = g.base[c] + x * (1 - g.base[c]);
          data[o++] = Math.round(clamp(x) * 255);
        }
        data[o++] = 255;
      }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
