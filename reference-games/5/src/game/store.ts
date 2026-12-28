import type { CamMode } from './core/camera';
import type { Harm } from './types';

export type Phase = 'boot' | 'title' | 'card' | 'play' | 'pause' | 'dead' | 'ending' | 'fin' | 'unsupported';

export interface Settings {
  sens: number;
  invert: boolean;
  volume: number;
  /** -1 = automatic */
  quality: number;
  /** animate on twos (12 fps) or ones (24 fps) */
  twos: boolean;
  shake: boolean;
}
export const DEFAULTS: Settings = { sens: 1, invert: false, volume: 0.8, quality: -1, twos: true, shake: true };

export interface UiState {
  phase: Phase;
  load: number;
  stage: number;
  moisture: number;
  cones: boolean[];
  lean: number[];
  cam: CamMode;
  focus: number;
  attention: number;
  hunting: boolean;
  line: { id: number; text: string; kind: 'witness' | 'hint' } | null;
  dead: Harm | null;
  touch: boolean;
  endStep: number;
  settings: Settings;
  tick: number;
}

const KEY = 'bone-dry/settings';
export const loadSettings = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; } };
export const saveSettings = (s: Settings) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };

/** The game writes at the shutter rate; React reads. */
export class Store {
  private s: UiState;
  private readonly subs = new Set<() => void>();
  constructor() {
    this.s = {
      phase: 'boot', load: 0, stage: 0, moisture: 1, cones: [false, false, false], lean: [0, 0, 0], cam: 'chase', focus: 15, attention: 0, hunting: false,
      line: null, dead: null, endStep: 0, tick: 0, settings: loadSettings(),
      touch: typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches,
    };
  }
  get = () => this.s;
  set(p: Partial<UiState>) { this.s = { ...this.s, ...p }; this.subs.forEach((f) => f()); }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
}
