import type { Group, Material, MeshStandardMaterial, Vector3 } from 'three';
import type { StopClock } from './core/math';
import type { Controller } from './physics/controller';
import type { PhysWorld } from './physics/world';
import type { Solver } from './physics/xpbd';

export interface Mats {
  /** scanned set pieces: rigid, instanced or skinned */
  scan: Material;
  /** clay that has been touched between frames: boils on every tick */
  actor: Material;
  cloth: Material;
  slip: Material;
  water: Material;
  fire: Material;
  flame: Material;
  /** a scan material with its own emissive */
  lit(rgb: [number, number, number], gain: number): MeshStandardMaterial;
}

export interface LightDef {
  pos: Vector3;
  K: number;
  /** candela */
  I: number;
  range: number;
  /** include in the traced GI */
  gi: boolean;
  flicker: number;
  /** animated multiplier */
  k: number;
}

export type Cookie = 'grate' | 'window' | 'lamp' | 'none';

export interface StageEnv {
  /** Kelvin the film stock is balanced for */
  wb: number;
  key: { pos: Vector3; target: Vector3; K: number; I: number; angle: number; pen: number; cookie: Cookie; near: number; far: number };
  /** radiance beyond the set, linear */
  sky: { up: [number, number, number]; side: [number, number, number]; down: [number, number, number] };
  dome: boolean;
  fog: { density: number; base: number; falloff: number; g: number; tint: [number, number, number] };
  exposure: number;
  look: { lo: [number, number, number]; hi: [number, number, number]; sat: number; con: number; fade: number };
  gi: { min: Vector3; max: Vector3; cell: number; gain: number };
  dust: number;
  dustTint: [number, number, number];
  wetY: number;
  reverb: { len: number; tone: number; wet: number };
  bed: 'cellar' | 'loft' | 'chalk' | 'kiln' | 'rain' | 'title';
  /** how hard she feels for you: 0 off */
  maker: { gain: number; presses: number; gap: number; tell: number };
}

export type Step = { p: [number, number, number]; a?: 'walk' | 'jump' | 'dash' | 'lift' | 'wait'; r?: number; t?: number; /** dwell before moving on */ w?: number };

export interface StageDef {
  spawn: { p: Vector3; yaw: number };
  killY: number;
  /** falling into liquid clay instead of a void */
  slip?: number;
  env: StageEnv;
  /** critical path, walked by the verification bot */
  route: Step[];
}

export type Harm = 'press' | 'drink' | 'heat' | 'slip' | 'fall' | 'fire' | 'dry';

export interface PlayerPort {
  body: Controller;
  moisture: number;
  alive: boolean;
  dashing: boolean;
  wet(d: number): void;
  harm(amount: number, kind: Harm, from: Vector3 | null): void;
  chest: Vector3;
}

export interface Fx {
  dust(p: Vector3, count: number, power: number, tint: [number, number, number], up?: number): void;
  ring(p: Vector3, n: Vector3, r: number, tint: [number, number, number]): void;
  ember(p: Vector3, count: number, power: number): void;
  splash(p: Vector3, count: number, power: number, tint: [number, number, number]): void;
}

export interface Sound {
  play(id: string, at?: Vector3 | null, gain?: number, rate?: number): void;
}

export type GameEvent =
  | { t: 'cone'; index: number; text: string; at: Vector3 }
  | { t: 'basin'; p: Vector3; yaw: number; first: boolean }
  | { t: 'exit' }
  | { t: 'unseal' }
  | { t: 'hint'; text: string }
  | { t: 'ending' };

export interface Ctx {
  root: Group;
  world: PhysWorld;
  solver: Solver;
  mats: Mats;
  clock: StopClock;
  player: PlayerPort;
  camPos: Vector3;
  camDir: Vector3;
  fx: Fx;
  audio: Sound;
  time: number;
  /** tell the Maker something moved */
  noise(p: Vector3, amount: number): void;
  shake(amount: number, at?: Vector3 | null): void;
  emit(e: GameEvent): void;
}

export interface Entity {
  /** 120 Hz simulation */
  fixed?(dt: number, c: Ctx): void;
  /** every drawn frame; alpha interpolates between fixed steps */
  frame?(dt: number, alpha: number, c: Ctx): void;
  /** once per exposed frame (12 fps) */
  tick?(c: Ctx): void;
  /** she pressed here */
  press?(at: Vector3, r: number, c: Ctx): void;
  /** player respawned */
  reset?(c: Ctx): void;
}
