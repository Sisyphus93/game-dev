import { useSyncExternalStore } from "react";
import type { Tier } from "../game/render/quality";

export type Phase = "boot" | "title" | "play" | "pause" | "dead" | "cut" | "ending" | "error";
export type HumWord = "Quiet" | "Stirring" | "Roused" | "Swarming";

export interface HudState {
  phase: Phase;
  load: number;
  error: string;
  reel: number;
  reelName: string;
  card: string;
  told: number;
  total: number;
  knocks: number;
  takes: number;
  cam: "third" | "first";
  hum: HumWord;
  dash: boolean;
  line: string;
  lineId: number;
  hint: string;
  touch: boolean;
  muted: boolean;
  tier: Tier;
  auto: boolean;
  sens: number;
  invertY: boolean;
  seconds: number;
  border: [number, number, number, number];
}

const initial: HudState = {
  phase: "boot",
  load: 0,
  error: "",
  reel: 0,
  reelName: "",
  card: "",
  told: 0,
  total: 3,
  knocks: 0,
  takes: 1,
  cam: "third",
  hum: "Quiet",
  dash: true,
  line: "",
  lineId: 0,
  hint: "",
  touch: false,
  muted: false,
  tier: "high",
  auto: true,
  sens: 1,
  invertY: false,
  seconds: 0,
  border: [46, 20, 58, 20],
};

class Store {
  state = initial;
  private subs = new Set<() => void>();
  /** elements the game moves directly, without a React render */
  refs: { bee: HTMLElement | null; dist: HTMLElement | null; focus: HTMLElement | null; stick: HTMLElement | null; knob: HTMLElement | null } = { bee: null, dist: null, focus: null, stick: null, knob: null };
  set(p: Partial<HudState>) {
    let changed = false;
    for (const k in p) {
      const key = k as keyof HudState;
      if (p[key] !== this.state[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...p };
    this.subs.forEach((f) => f());
  }
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  };
}
export const hud = new Store();
export function useHud<T>(pick: (s: HudState) => T): T {
  return useSyncExternalStore(hud.subscribe, () => pick(hud.state));
}
