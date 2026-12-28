// Level topology (pure data). The route spirals around the central bell tower.
// Angles: 0° = +z (south, the start side), increasing toward +x. All y values are TOP surfaces.
import { DEG, polar } from "../math";

export type PlatformStyle =
  | "island"
  | "mound"
  | "books"
  | "spool"
  | "thimble"
  | "button"
  | "root"
  | "balcony"
  | "roof"
  | "chimney"
  | "plank"
  | "gutter"
  | "sign"
  | "gear"
  | "piston"
  | "ledge"
  | "swing"
  | "beam"
  | "step"
  | "crown";

export type Vec3Tuple = [number, number, number];

export interface PlatformDef {
  id: string;
  style: PlatformStyle;
  stage: 1 | 2 | 3 | 4;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  r?: number;
  yaw?: number;
  /** ridge height of a pitched roof */
  rise?: number;
  spline?: Vec3Tuple[];
  motion?: { kind: "spin" | "piston" | "swing"; speed: number; amp: number; phase: number };
}

type Extra = Partial<PlatformDef>;

function at(
  id: string,
  style: PlatformStyle,
  stage: PlatformDef["stage"],
  r: number,
  deg: number,
  y: number,
  w: number,
  d: number,
  h: number,
  extra: Extra = {},
): PlatformDef {
  const [x, , z] = polar(r, deg);
  return { id, style, stage, x, y, z, w, d, h, yaw: deg * DEG, ...extra };
}

function ribbon(id: string, style: PlatformStyle, stage: PlatformDef["stage"], pts: Vec3Tuple[], w: number, h: number): PlatformDef {
  const m = pts[Math.floor(pts.length / 2)];
  return { id, style, stage, x: m[0], y: m[1], z: m[2], w, d: w, h, spline: pts };
}

export function splinePoint(pts: Vec3Tuple[], t: number): Vec3Tuple {
  const n = pts.length - 1;
  const f = Math.min(n - 1e-6, Math.max(0, t * n));
  const i = Math.floor(f);
  const u = f - i;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[i + 1];
  const p3 = pts[Math.min(n, i + 2)];
  const out: Vec3Tuple = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] =
      0.5 *
      (2 * p1[k] +
        (-p0[k] + p2[k]) * u +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u * u * u);
  }
  return out;
}

export const PLATFORMS: PlatformDef[] = [
  // ── Stage I · The Button Yard (sewing table) ────────────────────────
  { id: "start", style: "island", stage: 1, x: 0, y: 0, z: 20.5, w: 9, d: 7, h: 1.25, yaw: 0 },
  at("mound", "mound", 1, 19, 22, 0.4, 4, 3.6, 1.65),
  at("books1", "books", 1, 17.2, 38, 0.85, 3.0, 2.2, 2.05),
  at("spool1", "spool", 1, 14.0, 30, 1.25, 2, 2, 2.45, { r: 1.0 }),
  at("thimble1", "thimble", 1, 13.2, 17, 1.6, 1.6, 1.6, 2.8, { r: 0.8 }),
  at("button1", "button", 1, 12.6, 3, 1.55, 2.4, 2.4, 0.5, { r: 1.2 }),
  at("books2", "books", 1, 11.6, -12, 2.0, 2.4, 2.2, 3.2),
  ribbon(
    "root",
    "root",
    1,
    [
      [-3.1, 2.05, 10.5],
      [-5.2, 2.45, 8.6],
      [-4.4, 2.75, 6.5],
      [-1.9, 2.55, 5.5],
    ],
    1.15,
    0.45,
  ),
  at("balcony1", "balcony", 1, 5.4, -8, 2.5, 3.4, 2.4, 0.6),
  { id: "sidebooks", style: "books", stage: 1, x: -7.2, y: 0.9, z: 16.2, w: 2.2, d: 2.0, h: 2.1, yaw: 0.35 },

  // ── Stage II · Thimble Row (crooked rooftops) ───────────────────────
  at("roof1", "roof", 2, 8.2, 18, 3.0, 2.8, 2.4, 0.35, { rise: 0.45 }),
  at("chim1", "chimney", 2, 8.8, 45, 3.8, 1.3, 1.3, 1.5),
  at("roof2", "roof", 2, 9.4, 72, 4.1, 3.0, 2.4, 0.35, { rise: 0.5 }),
  at("roofx", "roof", 2, 12.6, 72, 4.7, 2.2, 2.0, 0.35, { rise: 0.3 }),
  at("plank1", "plank", 2, 8.6, 94, 4.25, 1.5, 1.1, 0.18),
  at("plank2", "plank", 2, 8.4, 104, 4.25, 1.5, 1.1, 0.18),
  at("plank3", "plank", 2, 8.1, 114, 4.25, 1.5, 1.1, 0.18),
  at("roof3", "roof", 2, 8.4, 138, 4.9, 2.8, 2.4, 0.35, { rise: 0.45 }),
  ribbon("gutter", "gutter", 2, [polar(8.0, 153, 5.2), polar(9.4, 165, 5.5), polar(7.6, 180, 5.95), polar(8.4, 194, 6.4)], 0.9, 0.3),
  at("sign", "sign", 2, 8.4, 212, 6.9, 2.1, 1.4, 0.2, { motion: { kind: "swing", speed: 1, amp: 0.55, phase: 0 } }),
  at("roof4", "roof", 2, 8.2, 235, 7.6, 3.0, 2.4, 0.35, { rise: 0.5 }),
  at("chim2", "chimney", 2, 7.0, 256, 8.6, 1.3, 1.3, 2.2),
  at("roof5", "roof", 2, 9.0, 300, 9.0, 2.8, 2.4, 0.35, { rise: 0.4 }),
  at("plank4", "plank", 2, 8.1, 317, 9.8, 1.5, 1.1, 0.18),
  at("plank5", "plank", 2, 7.7, 329, 9.8, 1.5, 1.1, 0.18),
  at("roof6", "roof", 2, 7.6, 351, 10.6, 2.6, 2.2, 0.35, { rise: 0.4 }),
  at("balcony2", "balcony", 2, 5.6, 22, 11.6, 3.2, 2.4, 0.6),

  // ── Stage III · The Clockwork Throat ────────────────────────────────
  at("gear1", "gear", 3, 7.6, 60, 12.4, 3, 3, 0.35, { r: 1.5, motion: { kind: "spin", speed: 0.55, amp: 0, phase: 0 } }),
  at("gear2", "gear", 3, 7.2, 86, 13.3, 2.4, 2.4, 0.35, { r: 1.2, motion: { kind: "spin", speed: -0.75, amp: 0, phase: 0 } }),
  at("piston1", "piston", 3, 7.6, 112, 14.0, 1.6, 1.6, 0.45, { motion: { kind: "piston", speed: 1.25, amp: 0.65, phase: 0 } }),
  at("ledge1", "ledge", 3, 6.0, 135, 15.2, 1.6, 1.4, 0.45),
  at("swing1", "swing", 3, 7.8, 162, 15.8, 2.0, 1.6, 0.24, { motion: { kind: "swing", speed: 1, amp: 0.85, phase: 0 } }),
  at("swing2", "swing", 3, 7.8, 191, 16.5, 2.0, 1.6, 0.24, { motion: { kind: "swing", speed: 1, amp: 0.85, phase: Math.PI } }),
  ribbon("beam", "beam", 3, [polar(8.0, 208, 16.9), polar(6.4, 224, 17.4), polar(8.4, 243, 18.0), polar(7.0, 260, 18.6)], 0.72, 0.3),
  at("gear3", "gear", 3, 7.4, 301, 19.2, 2.3, 2.3, 0.35, { r: 1.15, motion: { kind: "spin", speed: 0.65, amp: 0, phase: 0 } }),
  at("piston2", "piston", 3, 7.2, 328, 20.3, 1.5, 1.5, 0.45, { motion: { kind: "piston", speed: 1.45, amp: 0.55, phase: 2 } }),
  at("ledge2", "ledge", 3, 6.2, 350, 21.6, 1.5, 1.4, 0.45),
  at("balcony3", "balcony", 3, 5.6, 22, 22.6, 3.2, 2.4, 0.6),

  // ── Finale · The Belfry Stair ───────────────────────────────────────
  at("step1", "step", 4, 5.0, 52, 23.6, 1.4, 1.4, 0.45),
  at("step2", "step", 4, 5.0, 80, 24.6, 1.4, 1.4, 0.45),
  at("step3", "step", 4, 5.0, 108, 25.6, 1.4, 1.4, 0.45),
  at("step4", "step", 4, 5.0, 136, 26.6, 1.4, 1.4, 0.45),
  at("step5", "step", 4, 5.6, 167, 27.3, 1.4, 1.4, 0.45),
  at("step6", "step", 4, 5.0, 196, 28.2, 1.4, 1.4, 0.45),
  { id: "crown", style: "crown", stage: 4, x: 0, y: 29, z: 0, w: 8.7, d: 8.7, h: 0.6, r: 4.35 },
];

export const PLATFORM = new Map(PLATFORMS.map((p) => [p.id, p]));

export const ROUTE = [
  "start",
  "mound",
  "books1",
  "spool1",
  "thimble1",
  "button1",
  "books2",
  "root",
  "balcony1",
  "roof1",
  "chim1",
  "roof2",
  "plank1",
  "plank2",
  "plank3",
  "roof3",
  "gutter",
  "sign",
  "roof4",
  "chim2",
  "roof5",
  "plank4",
  "plank5",
  "roof6",
  "balcony2",
  "gear1",
  "gear2",
  "piston1",
  "ledge1",
  "swing1",
  "swing2",
  "beam",
  "gear3",
  "piston2",
  "ledge2",
  "balcony3",
  "step1",
  "step2",
  "step3",
  "step4",
  "step5",
  "step6",
  "crown",
];

export const TOWER = { r: 4.0, top: 28.4, bottom: -1.2 };
export const TABLE = { r: 27, top: -1.2 };
export const MERE = { r: 16.6, level: -0.98 };
export const START = { x: 0, y: 0.02, z: 22.6, yaw: 0 };
export const BELL = { x: 0, y: 29, z: 0 };

export interface LampDef {
  id: string;
  stage: number;
  x: number;
  y: number;
  z: number;
}

const lamp = (id: string, stage: number, r: number, deg: number, y: number): LampDef => {
  const [x, , z] = polar(r, deg);
  return { id, stage, x, y, z };
};

export const LAMPS: LampDef[] = [lamp("lamp1", 1, 4.65, -8, 2.5), lamp("lamp2", 2, 4.75, 22, 11.6), lamp("lamp3", 3, 4.75, 22, 22.6)];

export interface PickupDef {
  x: number;
  y: number;
  z: number;
}

const onTop = (id: string, dy = 0.6, ox = 0, oz = 0): PickupDef => {
  const p = PLATFORM.get(id)!;
  return { x: p.x + ox, y: p.y + dy, z: p.z + oz };
};

const onSpline = (id: string, t: number, dy = 0.6): PickupDef => {
  const s = splinePoint(PLATFORM.get(id)!.spline!, t);
  return { x: s[0], y: s[1] + dy, z: s[2] };
};

export const BUTTONS: (PickupDef & { line: string })[] = [
  { ...onTop("mound"), line: "“She sewed your eyes last, so you would not see the stitching.”" },
  { ...onTop("spool1", 0.65), line: "“Mother said dreams stop hurting if you close them up.”" },
  { ...onTop("sidebooks"), line: "“The graves are for dolls who were mended too well.”" },
  { ...onTop("chim1"), line: "“Ada built Thimble Row from matchboxes and cigar tins.”" },
  { ...onSpline("gutter", 0.5), line: "“The night of the fever, the needle box was left open.”" },
  { ...onTop("roofx", 0.75), line: "“No window in the Row is lit. No one is dreaming there.”" },
  { ...onTop("gear2"), line: "“Father wound the belfry clock each Sunday. It has not been wound.”" },
  { ...onSpline("beam", 0.52), line: "“Mother Needle only wants to keep her. Keep her. Keep her.”" },
  { ...onTop("step5"), line: "“A bell is only a thimble that learned to shout.”" },
];

export const TEARS: PickupDef[] = [onTop("plank2", 0.55), onTop("chim2", 0.55), onTop("roof5", 0.9), onTop("ledge1", 0.55), onTop("ledge2", 0.55), onTop("step3", 0.55)];

export const URNS: PickupDef[] = [
  { x: -3.1, y: 0, z: 19.0 },
  { x: 3.4, y: 0, z: 21.6 },
  { ...onTop("roof4", 0.25, 0.9, 0.2) },
  { ...onTop("balcony2", 0, 0.9, 0.7) },
  { ...onTop("balcony1", 0, 1.1, 0.4) },
];

/** Gravestones on the start island: [x, z, width, height, yaw] */
export const HEADSTONES: [number, number, number, number, number][] = [
  [-3.6, 21.6, 0.55, 0.75, 0.3],
  [-2.3, 23.1, 0.45, 0.6, -0.2],
  [-3.9, 18.2, 0.5, 0.9, 0.1],
  [-1.7, 18.4, 0.55, 0.65, -0.35],
  [2.2, 18.1, 0.6, 0.8, 0.2],
  [3.9, 19.3, 0.45, 0.55, -0.15],
  [3.6, 23.4, 0.5, 0.7, 0.45],
  [1.4, 20.2, 0.45, 0.5, -0.5],
];

/** Static candles: [x, base y, z, height]. These also feed the baked GI. */
export const CANDLES: [number, number, number, number][] = (() => {
  const out: [number, number, number, number][] = [];
  const add = (id: string, ox: number, oz: number, h: number) => {
    const p = PLATFORM.get(id)!;
    const c = Math.cos(p.yaw ?? 0);
    const s = Math.sin(p.yaw ?? 0);
    out.push([p.x + ox * c + oz * s, p.y, p.z - ox * s + oz * c, h]);
  };
  out.push([-1.4, 0, 23.4, 0.34], [-1.15, 0, 23.55, 0.22], [2.9, 0, 17.6, 0.3], [-4.1, 0, 23.6, 0.4]);
  add("mound", 1.6, -1.4, 0.3);
  add("books1", -1.25, -0.85, 0.28);
  add("button1", 0.75, 0.6, 0.22);
  add("books2", 0.9, 0.75, 0.32);
  add("sidebooks", -0.8, -0.7, 0.45);
  add("roof1", -1.2, -0.9, 0.3);
  add("roof2", 1.25, 0.95, 0.35);
  add("roofx", -0.8, -0.7, 0.35);
  add("roof3", 1.1, -0.95, 0.28);
  add("roof4", -1.25, 0.9, 0.3);
  add("roof5", 1.1, 0.9, 0.42);
  add("roof6", -1.0, -0.8, 0.3);
  add("ledge1", 0.55, -0.5, 0.26);
  add("ledge2", -0.5, -0.5, 0.3);
  add("step2", 0.45, -0.45, 0.22);
  add("step4", -0.45, -0.45, 0.25);
  add("step6", 0.45, -0.45, 0.22);
  add("balcony3", -1.3, 0.8, 0.3);
  return out;
})();
