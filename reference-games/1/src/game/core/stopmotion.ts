import { clamp, lerp } from './math';

/**
 * Stop-motion timing. Everything that is "animated by hand" is posed on an
 * exposure clock and held until the next exposure. The camera and the player's
 * root translation stay continuous so control never feels stepped.
 *
 *   ones   24 poses/s  loose props, thread, beads
 *   twos   12 poses/s  T
 *   threes  8 poses/s  Nineteen
 */
export class ExposureClock {
  frame = 0;
  time = 0;
  private acc = 0;
  constructor(public fps: number) {}
  tick(dt: number) {
    this.acc += dt;
    const s = 1 / this.fps;
    if (this.acc < s) return false;
    const n = Math.floor(this.acc / s);
    this.acc -= n * s;
    this.frame += n;
    this.time += n * s;
    return true;
  }
}

/** [phase 0..1, value] — authored like a dope sheet. */
export type Key = [number, number];

/** Cubic keyframes baked down to a fixed number of held exposures. */
export class HeldCurve {
  private table: Float32Array;
  constructor(keys: Key[], exposures: number, loop: boolean) {
    this.table = new Float32Array(exposures);
    const n = keys.length;
    const at = (i: number): Key => {
      if (loop) {
        const w = Math.floor(i / n), k = keys[((i % n) + n) % n];
        return [k[0] + w, k[1]];
      }
      return keys[clamp(i, 0, n - 1)];
    };
    for (let e = 0; e < exposures; e++) {
      const p = loop ? e / exposures : e / Math.max(1, exposures - 1);
      let i = loop ? -1 : 0;
      while (i < n - 1 && at(i + 1)[0] <= p) i++;
      const a = at(i), b = at(i + 1), z = at(i - 1), y = at(i + 2);
      const h = Math.max(1e-5, b[0] - a[0]);
      const t = clamp((p - a[0]) / h, 0, 1);
      const m0 = ((b[1] - z[1]) / Math.max(1e-5, b[0] - z[0])) * h;
      const m1 = ((y[1] - a[1]) / Math.max(1e-5, y[0] - a[0])) * h;
      const t2 = t * t, t3 = t2 * t;
      this.table[e] = (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1;
    }
  }
  at(phase: number, loop: boolean) {
    const n = this.table.length;
    const i = Math.floor(phase * n);
    return this.table[loop ? ((i % n) + n) % n : clamp(i, 0, n - 1)];
  }
}

export const TRACKS = ['by', 'bp', 'br', 'bw', 'sq', 'lz', 'ly', 'rz', 'ry', 'sp'] as const;
export type Track = (typeof TRACKS)[number];
export type Pose = Record<Track, number>;
export const restPose = (): Pose => ({ by: 0, bp: 0, br: 0, bw: 0, sq: 1, lz: 0, ly: 0, rz: 0, ry: 0, sp: 0 });

/** A clip is a set of held curves; sampling never returns an in-between. */
export class Clip {
  private curves: Partial<Record<Track, HeldCurve>> = {};
  constructor(tracks: Partial<Record<Track, Key[]>>, public exposures: number, public loop = true) {
    for (const k of TRACKS) {
      const t = tracks[k];
      if (t) this.curves[k] = new HeldCurve(t, exposures, loop);
    }
  }
  sample(phase: number, out: Pose) {
    for (const k of TRACKS) out[k] = this.curves[k]?.at(phase, this.loop) ?? (k === 'sq' ? 1 : 0);
    return out;
  }
}

export function mixPose(a: Pose, b: Pose, w: number, out: Pose) {
  for (const k of TRACKS) out[k] = lerp(a[k], b[k], w);
  return out;
}
