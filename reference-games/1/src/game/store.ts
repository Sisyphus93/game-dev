import { useSyncExternalStore } from 'react';

export type Phase = 'boot' | 'title' | 'card' | 'play' | 'dead' | 'paused' | 'cut' | 'ending';

export interface Hud {
  phase: Phase;
  load: number;
  loadLabel: string;
  stage: number;
  /** Letters whose ligatures have been cut. */
  freed: string;
  /** Enamel, dentine, pulp. */
  layers: number;
  dash: number;
  /** 0 unseen … 1 found. */
  attention: number;
  cam: 'third' | 'first';
  focal: number;
  stop: number;
  focus: number;
  /** Position along the thread, 0..1, and where the knobs are tied. */
  progress: number;
  /** Thread still to walk, in centimetres at true scale. */
  left: number;
  knobs: number[];
  knob: number;
  /** Nineteen's position on the same thread during the climb; -1 when she is not on it. */
  her: number;
  hint: string;
  pulls: number;
  seconds: number;
  touch: boolean;
  locked: boolean;
  tier: number;
  volume: number;
  sens: number;
  invert: boolean;
  shake: boolean;
  best: number;
  error: string;
}

const saved = (() => { try { return JSON.parse(localStorage.getItem('deciduous') ?? '{}'); } catch { return {}; } })();

let state: Hud = {
  phase: 'boot', load: 0, loadLabel: 'Mixing plaster', stage: 0, freed: '', layers: 3, dash: 1, attention: 0, cam: 'third',
  focal: 40, stop: 2, focus: 6, progress: 0, left: 0, knobs: [], knob: 0, her: -1, hint: '', pulls: 0, seconds: 0, touch: false, locked: false,
  tier: saved.tier ?? -1, volume: saved.volume ?? 0.8, sens: saved.sens ?? 1, invert: saved.invert ?? false, shake: saved.shake ?? true,
  best: saved.best ?? 0, error: '',
};
const subs = new Set<() => void>();

export const hud = {
  get: () => state,
  set(p: Partial<Hud>) {
    let dirty = false;
    for (const k in p) if (!Object.is(state[k as keyof Hud], p[k as keyof Hud])) { dirty = true; break; }
    if (!dirty) return;
    state = { ...state, ...p };
    subs.forEach((f) => f());
    if ('volume' in p || 'sens' in p || 'invert' in p || 'shake' in p || 'tier' in p || 'best' in p) {
      const { volume, sens, invert, shake, tier, best } = state;
      try { localStorage.setItem('deciduous', JSON.stringify({ volume, sens, invert, shake, tier, best })); } catch { /* private mode */ }
    }
  },
  sub(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};

export function useHud<T>(sel: (s: Hud) => T): T {
  return useSyncExternalStore(hud.sub, () => sel(state));
}
