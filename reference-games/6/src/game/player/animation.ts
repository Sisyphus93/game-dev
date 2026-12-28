// Keyframe clips for the doll, sampled on stop-motion "twos" through Catmull-Rom curves.

export const BONES = [
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "shoulderL",
  "elbowL",
  "handL",
  "shoulderR",
  "elbowR",
  "handR",
  "thighL",
  "kneeL",
  "footL",
  "thighR",
  "kneeR",
  "footR",
] as const;

export type BoneName = (typeof BONES)[number];
export const CHANNELS = BONES.length * 3 + 1; // +1 for hip height

type Rot = [number, number, number];
interface Key {
  t: number;
  y?: number;
  p: Partial<Record<BoneName, Rot>>;
}

export interface Clip {
  duration: number;
  loop: boolean;
  keys: { t: number; v: Float32Array }[];
}

function clip(duration: number, loop: boolean, keys: Key[]): Clip {
  return {
    duration,
    loop,
    keys: keys.map((k) => {
      const v = new Float32Array(CHANNELS);
      BONES.forEach((b, i) => {
        const r = k.p[b];
        if (r) v.set(r, i * 3);
      });
      v[CHANNELS - 1] = k.y ?? 0;
      return { t: k.t, v };
    }),
  };
}

const arms = (lx: number, lz: number, le: number, rx: number, rz: number, re: number): Partial<Record<BoneName, Rot>> => ({
  shoulderL: [lx, 0, lz],
  elbowL: [le, 0, 0],
  shoulderR: [rx, 0, rz],
  elbowR: [re, 0, 0],
});

const run: Key[] = (() => {
  const thigh = [-0.95, -0.5, 0.05, 0.55, 0.62, 0.15, -0.5, -1.05];
  const knee = [0.25, 0.55, 0.3, 0.3, 0.75, 1.55, 1.65, 0.85];
  const foot = [-0.25, 0, 0, 0.35, 0.45, 0.35, 0, -0.2];
  const bob = [-0.035, -0.055, -0.005, 0.03, -0.035, -0.055, -0.005, 0.03];
  return thigh.map((tl, i) => {
    const j = (i + 4) % 8;
    const tr = thigh[j];
    return {
      t: i / 8,
      y: bob[i],
      p: {
        hips: [0, tl * 0.12, 0] as Rot,
        spine: [0.2, 0, 0] as Rot,
        chest: [0.07, -tl * 0.22, 0] as Rot,
        head: [-0.14, tl * 0.08, 0] as Rot,
        thighL: [tl, 0, 0.03] as Rot,
        kneeL: [knee[i], 0, 0] as Rot,
        footL: [foot[i], 0, 0] as Rot,
        thighR: [tr, 0, -0.03] as Rot,
        kneeR: [knee[j], 0, 0] as Rot,
        footR: [foot[j], 0, 0] as Rot,
        ...arms(-tl * 0.85, 0.25, -1.0 - Math.max(0, tl) * 0.3, -tr * 0.5, -0.3, -0.9),
      },
    };
  });
})();

export const CLIPS = {
  idle: clip(2.6, true, [
    { t: 0, p: { spine: [0.04, 0, 0], head: [0.04, 0, 0.07], ...arms(0.04, 0.2, -0.28, 0.02, -0.2, -0.3), thighL: [0, 0, 0.04], thighR: [0, 0, -0.04] } },
    { t: 0.25, y: -0.008, p: { spine: [0.05, 0, 0], chest: [-0.05, 0, 0], head: [0.0, 0.1, 0.11], ...arms(0.02, 0.23, -0.3, 0.02, -0.22, -0.32), thighL: [0, 0, 0.04], thighR: [0, 0, -0.04] } },
    { t: 0.5, p: { spine: [0.02, 0, 0], head: [0.08, 0.16, 0.04], ...arms(0.06, 0.18, -0.24, 0.04, -0.18, -0.28), thighL: [0, 0, 0.04], thighR: [0, 0, -0.04] } },
    { t: 0.75, y: -0.006, p: { chest: [-0.04, 0, 0], head: [0.02, -0.16, -0.06], ...arms(0.04, 0.2, -0.27, 0.02, -0.2, -0.3), thighL: [0, 0, 0.04], thighR: [0, 0, -0.04] } },
  ]),
  run: clip(0.667, true, run),
  jump: clip(0.3, false, [
    { t: 0, y: -0.02, p: { spine: [0.18, 0, 0], head: [-0.2, 0, 0], ...arms(0.5, 0.5, -0.5, 0.4, -0.5, -0.6), thighL: [-0.4, 0, 0], kneeL: [0.8, 0, 0], thighR: [0.2, 0, 0], kneeR: [0.4, 0, 0] } },
    { t: 1, p: { spine: [0.05, 0, 0], chest: [-0.08, 0, 0], head: [-0.22, 0, 0], ...arms(-0.5, 1.45, -0.5, -0.4, -1.3, -0.5), thighL: [-1.15, 0, 0.05], kneeL: [1.6, 0, 0], footL: [0.3, 0, 0], thighR: [-0.1, 0, -0.05], kneeR: [0.9, 0, 0], footR: [0.5, 0, 0] } },
  ]),
  apex: clip(0.4, true, [
    { t: 0, p: { spine: [0.12, 0, 0], head: [-0.05, 0, 0], ...arms(-0.3, 1.5, -0.4, -0.3, -1.4, -0.5), thighL: [-1.0, 0, 0.1], kneeL: [1.45, 0, 0], thighR: [-0.55, 0, -0.1], kneeR: [1.25, 0, 0] } },
    { t: 0.5, p: { spine: [0.1, 0, 0], head: [0.02, 0, 0], ...arms(-0.25, 1.65, -0.35, -0.25, -1.55, -0.45), thighL: [-0.9, 0, 0.1], kneeL: [1.35, 0, 0], thighR: [-0.6, 0, -0.1], kneeR: [1.3, 0, 0] } },
  ]),
  fall: clip(0.34, true, [
    { t: 0, p: { spine: [-0.06, 0, 0], head: [0.22, 0, 0], ...arms(-0.3, 2.25, -0.45, -0.2, -1.9, -0.5), thighL: [-0.45, 0, 0.14], kneeL: [0.65, 0, 0], thighR: [0.18, 0, -0.14], kneeR: [0.3, 0, 0], footL: [0.4, 0, 0], footR: [0.4, 0, 0] } },
    { t: 0.5, p: { spine: [-0.04, 0, 0], head: [0.2, 0, 0.06], ...arms(-0.1, 2.55, -0.3, -0.4, -2.2, -0.35), thighL: [0.1, 0, 0.14], kneeL: [0.35, 0, 0], thighR: [-0.4, 0, -0.14], kneeR: [0.7, 0, 0], footL: [0.4, 0, 0], footR: [0.4, 0, 0] } },
  ]),
  land: clip(0.25, false, [
    { t: 0, y: -0.11, p: { spine: [0.4, 0, 0], chest: [0.1, 0, 0], head: [0.05, 0, 0], ...arms(-0.2, 0.85, -0.6, -0.2, -0.7, -0.7), thighL: [-0.95, 0, 0.14], kneeL: [1.65, 0, 0], footL: [-0.65, 0, 0], thighR: [-0.75, 0, -0.14], kneeR: [1.5, 0, 0], footR: [-0.7, 0, 0] } },
    { t: 1, p: { spine: [0.08, 0, 0], head: [0, 0, 0], ...arms(0, 0.3, -0.35, 0, -0.25, -0.4), thighL: [-0.1, 0, 0.04], kneeL: [0.2, 0, 0], thighR: [-0.1, 0, -0.04], kneeR: [0.2, 0, 0] } },
  ]),
  dash: clip(0.2, false, [
    { t: 0, p: { hips: [0.25, 0, 0], spine: [0.55, 0, 0], chest: [0.15, 0, 0], head: [-0.75, 0, 0], ...arms(1.35, 0.45, -0.15, -0.9, -0.3, -0.3), thighL: [0.2, 0, 0], kneeL: [0.45, 0, 0], thighR: [0.55, 0, 0], kneeR: [1.0, 0, 0], footL: [0.5, 0, 0], footR: [0.5, 0, 0] } },
    { t: 1, p: { hips: [0.2, 0, 0], spine: [0.45, 0, 0], chest: [0.1, 0, 0], head: [-0.6, 0, 0], ...arms(1.2, 0.55, -0.25, -0.8, -0.35, -0.35), thighL: [-0.2, 0, 0], kneeL: [0.6, 0, 0], thighR: [0.45, 0, 0], kneeR: [0.9, 0, 0], footL: [0.4, 0, 0], footR: [0.4, 0, 0] } },
  ]),
  hurt: clip(0.5, false, [
    { t: 0, p: { spine: [-0.45, 0, 0.1], head: [-0.35, 0, -0.2], ...arms(-0.9, 1.9, -0.6, -0.8, -1.8, -0.7), thighL: [-0.7, 0, 0.3], kneeL: [0.9, 0, 0], thighR: [0.1, 0, -0.3], kneeR: [1.1, 0, 0] } },
    { t: 1, p: { spine: [0.1, 0, 0], head: [0.15, 0, 0], ...arms(0, 0.5, -0.5, 0, -0.5, -0.5), thighL: [-0.1, 0, 0.05], kneeL: [0.25, 0, 0], thighR: [-0.1, 0, -0.05], kneeR: [0.25, 0, 0] } },
  ]),
  dead: clip(0.9, false, [
    { t: 0, y: -0.02, p: { spine: [-0.3, 0, 0], head: [-0.4, 0, 0], ...arms(-0.8, 1.6, -0.4, -0.8, -1.6, -0.4) } },
    { t: 0.45, y: -0.18, p: { spine: [0.35, 0, 0], head: [0.3, 0, 0.2], ...arms(-0.3, 0.6, -0.4, -0.3, -0.6, -0.4), thighL: [-1.0, 0, 0.2], kneeL: [1.9, 0, 0], thighR: [-1.0, 0, -0.2], kneeR: [1.9, 0, 0] } },
    { t: 1, y: -0.27, p: { hips: [0, 0, 0.1], spine: [0.75, 0, 0.1], chest: [0.3, 0, 0], head: [0.55, 0.2, 0.45], ...arms(-0.25, 0.12, -0.15, -0.3, -0.1, -0.1), thighL: [-1.55, 0, 0.35], kneeL: [1.1, 0, 0], thighR: [-1.5, 0, -0.25], kneeR: [0.9, 0, 0] } },
  ]),
} satisfies Record<string, Clip>;

export type ClipName = keyof typeof CLIPS;

/** Sample a clip at time t (seconds) into out. */
export function sampleClip(c: Clip, t: number, out: Float32Array) {
  const keys = c.keys;
  const n = keys.length;
  if (n === 1) {
    out.set(keys[0].v);
    return out;
  }
  let u = t / c.duration;
  u = c.loop ? u - Math.floor(u) : Math.min(1, Math.max(0, u));
  let i = 0;
  while (i < n - 1 && keys[i + 1].t <= u) i++;
  const k1 = keys[i];
  const k2 = i + 1 < n ? keys[i + 1] : c.loop ? keys[0] : keys[i];
  const t2 = i + 1 < n ? k2.t : 1;
  const k0 = i > 0 ? keys[i - 1] : c.loop ? keys[n - 1] : k1;
  const k3 = i + 2 < n ? keys[i + 2] : c.loop ? keys[(i + 2) % n] : k2;
  const f = t2 > k1.t ? (u - k1.t) / (t2 - k1.t) : 0;
  const f2 = f * f;
  const f3 = f2 * f;
  for (let j = 0; j < CHANNELS; j++) {
    const p0 = k0.v[j];
    const p1 = k1.v[j];
    const p2 = k2.v[j];
    const p3 = k3.v[j];
    out[j] = 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (3 * p1 - p0 - 3 * p2 + p3) * f3);
  }
  return out;
}
