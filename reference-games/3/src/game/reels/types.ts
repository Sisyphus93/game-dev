import type * as THREE from "three";
import type { Player } from "../actors/player";
import type { Suit } from "../actors/suit";
import type { Swarm } from "../actors/swarm";
import type { Surface } from "../core/audio";
import type { Grade } from "../render/lut";
import type { FogLook } from "../render/pipeline";
import type { Builder } from "../world/builder";
import type { Door, Hive } from "../world/entities";
import type { P3 } from "../world/geo";

/** what a reel's script may touch while it plays */
export interface Stage {
  suit: Suit;
  swarm: Swarm;
  player: Player;
  hives: Hive[];
  told: number;
  knocks: number;
  hum: number;
  time: number;
  /** level of the rising bees; -Infinity when there are none */
  tide: number;
  caught: (why: "suit" | "tide") => void;
  finish: () => void;
}

export interface Set {
  hives: Hive[];
  door: Door | null;
  /** objects outside the lit set, drawn first */
  sky?: THREE.Object3D;
}

export interface Reel {
  name: string;
  /** opening card, one sentence */
  card: string;
  start: P3;
  /** puppet heading; the camera starts behind it */
  yaw: number;
  killY: number;
  surface: Surface;
  gi: { min: P3; max: P3; res: [number, number, number]; gain: number };
  sun: { dir: P3; K: number; I: number; span: number };
  sky: (d: THREE.Vector3, out: THREE.Color) => void;
  clear: number;
  look: { exposure: number; bloom: number; halation: number; vignette: number; grain: number; ao: number; grade: Grade; fog: Omit<FogLook, "albedo"> & { albedo: [number, number, number] } };
  wind: [number, number];
  windSound: number;
  motes: { count: number; box: P3; drift: P3; size: number; albedo: [number, number, number]; sun: number };
  build: (b: Builder, sky: THREE.Texture) => Set;
  open?: (s: Stage) => void;
  script?: (s: Stage, dt: number) => void;
  onKnock?: (s: Stage) => void;
  onTold?: (s: Stage) => void;
  onRespawn?: (s: Stage, p: THREE.Vector3) => void;
}
