/**
 * Stop-motion pipeline.
 *
 * Animation is authored as sparse keys with easing, then "shot": every clip is
 * sampled once into an exposure sheet (X-sheet) of held drawings. Nothing at
 * runtime interpolates between two drawings, it only asks which one is under
 * the shutter. The puppet is shot on twos, plants on threes, the Suit on fours.
 */
import { clamp, lerp } from "./math";

export class StopClock {
  n = -1;
  /** quantised time in seconds */
  t = 0;
  /** true on the display frame where the exposure changed */
  fresh = false;
  constructor(public fps: number) {}
  update(time: number) {
    const n = Math.floor(time * this.fps);
    this.fresh = n !== this.n;
    this.n = n;
    this.t = n / this.fps;
    return this.fresh;
  }
}

export const JOINTS = [
  "hips",
  "spine",
  "chest",
  "head",
  "shL",
  "elL",
  "haL",
  "shR",
  "elR",
  "haR",
  "thL",
  "knL",
  "ftL",
  "thR",
  "knR",
  "ftR",
] as const;
export type Joint = (typeof JOINTS)[number];
type Tri = readonly [number, number, number];
export type PoseSpec = Partial<Record<Joint, Tri>> & { y?: number; z?: number };
export type Pose = Float32Array;
export const CHANNELS = JOINTS.length * 3 + 2;

export function compile(p: PoseSpec): Pose {
  const out = new Float32Array(CHANNELS);
  JOINTS.forEach((j, i) => {
    const e = p[j];
    if (e) {
      out[i * 3] = e[0];
      out[i * 3 + 1] = e[1];
      out[i * 3 + 2] = e[2];
    }
  });
  out[CHANNELS - 2] = p.y ?? 0;
  out[CHANNELS - 1] = p.z ?? 0;
  return out;
}

/** Mirror a drawing across the sagittal plane, the way a walk cycle is thumbnailed. */
export function mirror(p: PoseSpec): PoseSpec {
  const out: PoseSpec = { y: p.y, z: p.z };
  for (const j of JOINTS) {
    const e = p[j];
    if (!e) continue;
    const k = (j.endsWith("L") ? j.slice(0, -1) + "R" : j.endsWith("R") ? j.slice(0, -1) + "L" : j) as Joint;
    out[k] = [e[0], -e[1], -e[2]];
  }
  return out;
}

export type Ease = "lin" | "in" | "out" | "io" | "hold" | "back";
const EASE: Record<Ease, (t: number) => number> = {
  lin: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  io: (t) => t * t * (3 - 2 * t),
  hold: () => 0,
  back: (t) => {
    const s = 1.9,
      u = t - 1;
    return u * u * ((s + 1) * u + s) + 1;
  },
};

export interface Key {
  /** frame number at 24 fps */
  f: number;
  p: PoseSpec;
  e?: Ease;
}
export interface XSheet {
  poses: Pose[];
  fps: number;
  loop: boolean;
  dur: number;
}

export function blendPose(a: Pose, b: Pose, t: number, out: Pose) {
  for (let i = 0; i < CHANNELS; i++) out[i] = lerp(a[i], b[i], t);
  return out;
}

/** Bake keys into held drawings. `on` = 1, 2, 3 or 4 frames per drawing. */
export function shoot(keys: Key[], on: number, loop = false): XSheet {
  const compiled = keys.map((k) => compile(k.p));
  const last = keys[keys.length - 1].f;
  const n = Math.max(1, Math.round(last / on) + (loop ? 0 : 1));
  const poses: Pose[] = [];
  for (let i = 0; i < n; i++) {
    const f = Math.min(last, i * on);
    let k = 0;
    while (k < keys.length - 2 && keys[k + 1].f <= f) k++;
    const a = keys[k],
      b = keys[Math.min(k + 1, keys.length - 1)];
    const span = Math.max(1e-4, b.f - a.f);
    const t = EASE[b.e ?? "io"](clamp((f - a.f) / span));
    poses.push(blendPose(compiled[k], compiled[Math.min(k + 1, keys.length - 1)], t, new Float32Array(CHANNELS)));
  }
  return { poses, fps: 24 / on, loop, dur: n / (24 / on) };
}

export function expose(s: XSheet, time: number): Pose {
  let i = Math.floor(time * s.fps);
  if (s.loop) i = ((i % s.poses.length) + s.poses.length) % s.poses.length;
  else i = clamp(i, 0, s.poses.length - 1);
  return s.poses[i];
}

/* ------------------------------------------------------------------ */
/* The puppet's library. +X flexes a leg backwards / bows the spine     */
/* forwards; the puppet faces +Z, its left hand is on +X.              */
/* ------------------------------------------------------------------ */

const contact: PoseSpec = {
  y: -0.018,
  hips: [0.06, 0.16, 0],
  spine: [0.13, -0.12, 0],
  chest: [0.08, -0.16, 0.03],
  head: [-0.14, 0.1, 0],
  thL: [-0.86, 0, 0.03],
  knL: [0.18, 0, 0],
  ftL: [-0.22, 0, 0],
  thR: [0.62, 0, -0.03],
  knR: [0.42, 0, 0],
  ftR: [0.5, 0, 0],
  shL: [0.72, 0, 0.16],
  elL: [-0.55, 0, 0],
  shR: [-0.62, 0, -0.14],
  elR: [-1.05, 0, 0],
};
const down: PoseSpec = {
  y: -0.062,
  hips: [0.1, 0.08, 0.05],
  spine: [0.17, -0.06, -0.03],
  chest: [0.1, -0.08, 0],
  head: [-0.16, 0.05, 0.03],
  thL: [-0.62, 0, 0.03],
  knL: [0.72, 0, 0],
  ftL: [-0.1, 0, 0],
  thR: [0.42, 0, -0.03],
  knR: [1.15, 0, 0],
  ftR: [0.6, 0, 0],
  shL: [0.5, 0, 0.18],
  elL: [-0.6, 0, 0],
  shR: [-0.4, 0, -0.16],
  elR: [-1.0, 0, 0],
};
const passing: PoseSpec = {
  y: 0.004,
  hips: [0.06, 0, 0.03],
  spine: [0.13, 0, 0],
  chest: [0.08, 0, 0],
  head: [-0.12, 0, 0],
  thL: [0.02, 0, 0.02],
  knL: [0.26, 0, 0],
  thR: [-0.34, 0, -0.02],
  knR: [1.42, 0, 0],
  ftR: [0.35, 0, 0],
  shL: [0.05, 0, 0.17],
  elL: [-0.72, 0, 0],
  shR: [0.02, 0, -0.17],
  elR: [-0.9, 0, 0],
};
const up: PoseSpec = {
  y: 0.05,
  hips: [0.02, -0.1, -0.03],
  spine: [0.11, 0.08, 0.02],
  chest: [0.06, 0.1, 0],
  head: [-0.1, -0.06, 0],
  thL: [0.46, 0, 0.02],
  knL: [0.16, 0, 0],
  ftL: [0.5, 0, 0],
  thR: [-0.92, 0, -0.02],
  knR: [0.92, 0, 0],
  ftR: [0.05, 0, 0],
  shL: [-0.36, 0, 0.16],
  elL: [-0.95, 0, 0],
  shR: [0.42, 0, -0.17],
  elR: [-0.6, 0, 0],
};

const REST: PoseSpec = {
  shL: [0.04, 0, 0.13],
  shR: [-0.12, 0, -0.13],
  elL: [-0.22, 0, 0],
  elR: [-0.42, 0, 0],
  spine: [0.05, 0, 0],
  head: [0.05, 0, 0.02],
  thL: [-0.03, 0, 0.05],
  thR: [0.03, 0, -0.05],
  knL: [0.06, 0, 0],
  knR: [0.06, 0, 0],
};

export const CLIPS = {
  idle: shoot(
    [
      { f: 0, p: REST },
      { f: 22, p: { ...REST, y: -0.008, spine: [0.075, 0, 0.01], chest: [0.03, 0, 0], head: [0.02, 0.07, 0.03], shL: [0.05, 0, 0.16], shR: [-0.12, 0, -0.16] } },
      { f: 48, p: REST },
    ],
    2,
    true,
  ),
  /** distance-driven; the clock only decides when the shutter opens */
  run: shoot(
    [
      { f: 0, p: contact, e: "lin" },
      { f: 2, p: down, e: "lin" },
      { f: 5, p: passing, e: "lin" },
      { f: 7, p: up, e: "lin" },
      { f: 9, p: mirror(contact), e: "lin" },
      { f: 11, p: mirror(down), e: "lin" },
      { f: 14, p: mirror(passing), e: "lin" },
      { f: 16, p: mirror(up), e: "lin" },
      { f: 18, p: contact, e: "lin" },
    ],
    1,
    true,
  ),
  rise: shoot(
    [
      {
        f: 0,
        p: {
          y: 0.03,
          spine: [-0.05, 0, 0],
          head: [-0.25, 0, 0],
          thL: [0.45, 0, 0.05],
          knL: [0.1, 0, 0],
          ftL: [0.7, 0, 0],
          thR: [0.2, 0, -0.05],
          knR: [0.15, 0, 0],
          ftR: [0.7, 0, 0],
          shL: [0.6, 0, 0.35],
          elL: [-0.2, 0, 0],
          shR: [0.5, 0, -0.35],
          elR: [-0.4, 0, 0],
        },
      },
      {
        f: 6,
        e: "out",
        p: {
          spine: [0.16, 0.05, 0],
          head: [-0.12, 0, 0],
          thL: [-1.12, 0, 0.1],
          knL: [1.35, 0, 0],
          thR: [0.12, 0, -0.08],
          knR: [0.85, 0, 0],
          ftR: [0.4, 0, 0],
          shL: [-1.15, 0, 0.55],
          elL: [-0.55, 0, 0],
          shR: [-0.5, 0, -0.75],
          elR: [-0.6, 0, 0],
        },
      },
    ],
    2,
  ),
  fall: shoot(
    [
      {
        f: 0,
        p: {
          spine: [0.12, 0, 0],
          head: [0.16, 0, 0],
          thL: [-0.72, 0, 0.12],
          knL: [0.85, 0, 0],
          thR: [-0.18, 0, -0.12],
          knR: [0.6, 0, 0],
          shL: [-0.45, 0, 1.45],
          elL: [-0.35, 0, 0],
          shR: [-0.35, 0, -1.4],
          elR: [-0.4, 0, 0],
        },
      },
      {
        f: 4,
        p: {
          spine: [0.16, 0.05, 0],
          head: [0.22, 0, 0.04],
          thL: [-0.55, 0, 0.14],
          knL: [0.7, 0, 0],
          thR: [-0.32, 0, -0.14],
          knR: [0.75, 0, 0],
          shL: [-0.25, 0, 1.75],
          elL: [-0.25, 0, 0],
          shR: [-0.55, 0, -1.65],
          elR: [-0.3, 0, 0],
        },
      },
      {
        f: 8,
        p: {
          spine: [0.12, 0, 0],
          head: [0.16, 0, 0],
          thL: [-0.72, 0, 0.12],
          knL: [0.85, 0, 0],
          thR: [-0.18, 0, -0.12],
          knR: [0.6, 0, 0],
          shL: [-0.45, 0, 1.45],
          elL: [-0.35, 0, 0],
          shR: [-0.35, 0, -1.4],
          elR: [-0.4, 0, 0],
        },
      },
    ],
    2,
    true,
  ),
  land: shoot(
    [
      {
        f: 0,
        p: {
          y: -0.17,
          spine: [0.5, 0, 0],
          chest: [0.2, 0, 0],
          head: [-0.4, 0, 0],
          thL: [-1.25, 0, 0.16],
          knL: [1.75, 0, 0],
          ftL: [-0.42, 0, 0],
          thR: [-1.05, 0, -0.16],
          knR: [1.7, 0, 0],
          ftR: [-0.55, 0, 0],
          shL: [-0.7, 0, 0.55],
          elL: [-0.2, 0, 0],
          shR: [-0.55, 0, -0.6],
          elR: [-0.3, 0, 0],
        },
      },
      { f: 8, e: "back", p: REST },
    ],
    2,
  ),
  dash: shoot(
    [
      {
        f: 0,
        p: {
          y: -0.04,
          hips: [0.45, 0, 0],
          spine: [0.4, 0, 0],
          chest: [0.15, 0, 0],
          head: [-0.75, 0, 0],
          thL: [0.75, 0, 0.05],
          knL: [0.35, 0, 0],
          ftL: [0.7, 0, 0],
          thR: [-0.35, 0, -0.05],
          knR: [1.1, 0, 0],
          ftR: [0.4, 0, 0],
          shL: [1.25, 0, 0.3],
          elL: [-0.1, 0, 0],
          shR: [1.15, 0, -0.3],
          elR: [-0.1, 0, 0],
        },
      },
      {
        f: 4,
        p: {
          y: -0.02,
          hips: [0.5, 0, 0],
          spine: [0.35, 0, 0],
          chest: [0.12, 0, 0],
          head: [-0.75, 0, 0],
          thL: [0.95, 0, 0.05],
          knL: [0.2, 0, 0],
          ftL: [0.8, 0, 0],
          thR: [0.5, 0, -0.05],
          knR: [0.6, 0, 0],
          ftR: [0.6, 0, 0],
          shL: [1.5, 0, 0.35],
          elL: [-0.05, 0, 0],
          shR: [1.4, 0, -0.35],
          elR: [-0.05, 0, 0],
        },
      },
    ],
    2,
  ),
  /** upper body only: lift the key, strike, recoil */
  knock: shoot(
    [
      { f: 0, p: { shR: [-1.75, 0, -0.1], elR: [-1.5, 0, 0], haR: [0.35, 0, 0], spine: [-0.04, -0.14, 0], chest: [0, -0.1, 0], head: [0.06, 0.12, 0] } },
      { f: 4, e: "out", p: { shR: [-1.95, 0, -0.1], elR: [-1.7, 0, 0], haR: [0.5, 0, 0], spine: [-0.07, -0.18, 0], chest: [0, -0.14, 0], head: [0.04, 0.16, 0] } },
      { f: 6, e: "in", p: { shR: [-1.42, 0, 0.02], elR: [-0.28, 0, 0], haR: [-0.25, 0, 0], spine: [0.16, 0.1, 0], chest: [0.08, 0.1, 0], head: [0.1, -0.06, 0] } },
      { f: 9, e: "out", p: { shR: [-1.55, 0, -0.04], elR: [-0.75, 0, 0], haR: [0.1, 0, 0], spine: [0.08, 0, 0], head: [0.1, 0, 0] } },
      { f: 14, p: { shR: [-1.7, 0, -0.08], elR: [-1.35, 0, 0], haR: [0.3, 0, 0], spine: [0, -0.1, 0], head: [0.08, 0.08, 0] } },
    ],
    2,
  ),
};
export type ClipName = keyof typeof CLIPS;
