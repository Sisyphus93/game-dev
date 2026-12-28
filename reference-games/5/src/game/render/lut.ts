import { ClampToEdgeWrapping, Data3DTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three';
import { clamp01, lerp, smooth } from '../core/math';
import type { StageEnv } from '../types';

/** Log2 shaper shared with the grade shader. */
export const LUT_MIN = -12.47393, LUT_MAX = 4.026069, LUT_N = 36;

const IN = [0.842479062253094, 0.0784335999999992, 0.0792237451477643, 0.0423282422610123, 0.878468636469772, 0.0791661274605434, 0.0423756549057051, 0.0784336, 0.879142973793104];
const OUT = [1.19687900512017, -0.0980208811401368, -0.0990297440797205, -0.0528968517574562, 1.15190312990417, -0.0989611768448433, -0.0529716355144438, -0.0980434501171241, 1.15107367264116];
const mul = (m: number[], v: number[]) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const curve = (x: number) => { const a = x * x, b = a * a; return 15.5 * b * a - 40.14 * b * x + 31.96 * b - 6.868 * a * x + 0.4298 * a + 0.1191 * x - 0.00232; };

/**
 * Film emulation, baked: scene-linear light -> negative (log sigmoid with gamut inset) -> print stock.
 * The print stage adds dye crosstalk, a per-stage split tone, highlight desaturation and a lifted base (D-min).
 */
export function filmLut(look: StageEnv['look']): Data3DTexture {
  const n = LUT_N, d = new Uint16Array(n * n * n * 4), H = DataUtils.toHalfFloat;
  let o = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    let v = [r, g, b].map((i) => Math.pow(2, lerp(LUT_MIN, LUT_MAX, i / (n - 1))));
    v = mul(IN, v).map((c) => curve(clamp01((Math.log2(Math.max(c, 1e-10)) - LUT_MIN) / (LUT_MAX - LUT_MIN))));
    // print density: contrast about mid grey, per-layer gamma like a real dye set
    const gm = [1.0, 1.015, 0.97];
    v = v.map((c, i) => Math.pow(Math.max(0, c), 1.28 * look.con * gm[i]));
    let y = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    const sat = 1.32 * look.sat * (1 - 0.34 * smooth(0.62, 1, y)) * (0.8 + 0.2 * smooth(0, 0.12, y));
    v = v.map((c) => y + (c - y) * sat);
    v = mul(OUT, v).map((c) => Math.max(0, c));
    // dye crosstalk
    v = [v[0] * 0.965 + v[1] * 0.035, v[1] * 0.955 + v[0] * 0.02 + v[2] * 0.025, v[2] * 0.95 + v[1] * 0.05];
    y = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    const lo = 1 - smooth(0.0, 0.5, y), hi = smooth(0.38, 0.95, y);
    v = v.map((c, i) => c * lerp(1, look.lo[i], lo) * lerp(1, look.hi[i], hi));
    v = v.map((c, i) => look.fade * (0.7 + 0.3 * look.lo[i]) + clamp01(c) * (1 - look.fade));
    d[o++] = H(v[0]); d[o++] = H(v[1]); d[o++] = H(v[2]); d[o++] = H(1);
  }
  const t = new Data3DTexture(d, n, n, n);
  t.format = RGBAFormat; t.type = HalfFloatType; t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
