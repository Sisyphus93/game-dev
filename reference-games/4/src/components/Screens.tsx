import type { ReactNode } from "react";
import type { HudState } from "../game/Game";
import type { Quality } from "../game/postfx";
import { cn } from "../utils/cn";

function Button({ children, onClick, primary }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "pointer-events-auto cursor-pointer border px-6 py-3 font-display text-xs tracking-[0.3em] transition-all duration-200 sm:text-sm",
        primary
          ? "border-ember bg-ember/15 text-bone shadow-[0_0_28px_rgba(255,140,40,0.3)] hover:bg-ember hover:text-ink hover:shadow-[0_0_44px_rgba(255,140,40,0.65)]"
          : "border-bone/30 bg-ink/40 text-bone/80 hover:border-bone hover:text-bone",
      )}
    >
      {children}
    </button>
  );
}

export function QualityPicker({ value, onChange }: { value: Quality; onChange: (q: Quality) => void }) {
  return (
    <div className="pointer-events-auto flex items-center gap-2 font-display text-[10px] tracking-[0.25em] text-bone/60">
      <span>FIDELITY</span>
      {(["low", "medium", "high"] as Quality[]).map((q) => (
        <button
          key={q}
          type="button"
          onClick={() => onChange(q)}
          className={cn("cursor-pointer border px-2 py-1 uppercase transition-colors", value === q ? "border-brass bg-brass text-ink" : "border-bone/25 hover:border-bone/70")}
        >
          {q}
        </button>
      ))}
    </div>
  );
}

function Controls({ touch }: { touch: boolean }) {
  const rows: [string, string][] = touch
    ? [
        ["Left thumb", "Move"],
        ["Drag right side", "Look"],
        ["JUMP", "Leap (hold for height)"],
        ["DASH", "Flare forward"],
        ["CUP (hold)", "Hide your flame"],
        ["CAM", "1st / 3rd person"],
      ]
    : [
        ["W A S D · Arrows", "Move"],
        ["Mouse", "Look (click to capture)"],
        ["Space", "Leap (hold for height)"],
        ["Shift", "Flare-dash"],
        ["E · Right mouse", "Cup your flame"],
        ["V · C", "1st / 3rd person"],
      ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-display text-[10px] leading-6 tracking-[0.2em] text-brass">{k.toUpperCase()}</dt>
          <dd className="font-fell text-bone/80 italic">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Loading({ progress, label, error }: { progress: number; label: string; error: string | null }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-ink text-bone">
      <div className="relative h-24 w-6">
        <div className="absolute bottom-0 left-0 w-full bg-gradient-to-r from-[#8d7a58] via-[#f1e3bf] to-[#8a7452]" style={{ height: `${18 + progress * 54}px` }} />
        <div
          className="flicker absolute left-1/2 h-6 w-3 -translate-x-1/2 rounded-[50%_50%_50%_50%/65%_65%_35%_35%] bg-gradient-to-t from-[#ff7a1a] to-[#ffe7a3] shadow-[0_0_30px_12px_rgba(255,140,40,0.35)]"
          style={{ bottom: `${20 + progress * 54}px` }}
        />
      </div>
      <div className="font-display text-3xl tracking-[0.4em]">TALLOW</div>
      {error ? (
        <div className="max-w-md px-6 text-center font-fell text-blood italic">The candle would not light: {error}</div>
      ) : (
        <>
          <div className="h-px w-56 bg-bone/15">
            <div className="h-px bg-ember transition-all duration-300" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="font-fell text-sm text-bone/60 italic">{label}…</div>
        </>
      )}
    </div>
  );
}

interface TitleProps {
  touch: boolean;
  quality: Quality;
  muted: boolean;
  onStart: () => void;
  onQuality: (q: Quality) => void;
  onMute: () => void;
}

export function Title({ touch, quality, muted, onStart, onQuality, onMute }: TitleProps) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-y-auto bg-gradient-to-r from-ink/90 via-ink/45 to-transparent">
      <div className="flex min-h-full flex-col justify-center gap-5 px-7 py-8 sm:px-14 [@media(max-height:640px)]:gap-3 [@media(max-height:640px)]:py-4">
        <div className="rise">
          <div className="font-display text-[10px] tracking-[0.55em] text-brass sm:text-xs">A CANDLE-LIT HORROR IN MINIATURE</div>
          <h1 className="glow-title font-display text-6xl leading-none font-bold tracking-[0.14em] text-bone sm:text-8xl lg:text-9xl [@media(max-height:640px)]:text-6xl">TALLOW</h1>
        </div>
        <p
          className="rise max-w-md font-fell text-base leading-relaxed text-bone/85 sm:text-lg [@media(max-height:640px)]:text-sm [@media(max-height:640px)]:leading-snug [@media(max-height:420px)]:hidden"
          style={{ animationDelay: "0.15s" }}
        >
          A grieving dollmaker built his village on a workbench, and every night something in a brass hood goes about it putting out the little lights.{" "}
          <em>Tonight yours is the last one burning.</em> Cross the field, the drowned nave and the belfry, and ring the morning bell.
        </p>
        <div className="rise flex flex-wrap items-center gap-3" style={{ animationDelay: "0.3s" }}>
          <Button primary onClick={onStart}>
            LIGHT THE WICK
          </Button>
          <Button onClick={onMute}>{muted ? "SOUND OFF" : "SOUND ON"}</Button>
        </div>
        <div className="rise" style={{ animationDelay: "0.4s" }}>
          <Controls touch={touch} />
        </div>
        <div className="rise" style={{ animationDelay: "0.5s" }}>
          <QualityPicker value={quality} onChange={onQuality} />
        </div>
        <div className="font-fell text-xs text-bone/45 italic [@media(max-height:640px)]:hidden">Best with headphones, in a dark room.</div>
      </div>
    </div>
  );
}

interface PauseProps {
  touch: boolean;
  quality: Quality;
  muted: boolean;
  sensitivity: number;
  checkpoint: string;
  onResume: () => void;
  onLantern: () => void;
  onTitle: () => void;
  onQuality: (q: Quality) => void;
  onMute: () => void;
  onSensitivity: (v: number) => void;
}

export function Pause(p: PauseProps) {
  return (
    <div className="pointer-events-auto absolute inset-0 overflow-y-auto bg-ink/70 backdrop-blur-sm">
      <div className="flex min-h-full items-center justify-center p-5">
        <div className="rise w-full max-w-md border border-brass/40 bg-ink/85 p-7 text-bone shadow-2xl">
          <div className="font-display text-2xl tracking-[0.35em]">VIGIL PAUSED</div>
          <div className="mb-5 font-fell text-sm text-bone/60 italic">Last lantern: {p.checkpoint}</div>
          <div className="flex flex-col gap-2">
            <Button primary onClick={p.onResume}>
              RESUME
            </Button>
            <Button onClick={p.onLantern}>RETURN TO LANTERN</Button>
            <Button onClick={p.onTitle}>LEAVE THE WORKSHOP</Button>
          </div>
          <div className="mt-5 space-y-3">
            <QualityPicker value={p.quality} onChange={p.onQuality} />
            <label className="flex items-center gap-3 font-display text-[10px] tracking-[0.25em] text-bone/60">
              LOOK SPEED
              <input type="range" min={0.3} max={2.5} step={0.1} value={p.sensitivity} onChange={(e) => p.onSensitivity(Number(e.target.value))} className="flex-1" />
              <span className="w-8 tabular-nums">{p.sensitivity.toFixed(1)}</span>
            </label>
            <button type="button" onClick={p.onMute} className="cursor-pointer font-display text-[10px] tracking-[0.25em] text-bone/60 hover:text-bone">
              SOUND: {p.muted ? "OFF" : "ON"}
            </button>
          </div>
          <div className="mt-5 border-t border-bone/10 pt-4">
            <Controls touch={p.touch} />
          </div>
        </div>
      </div>
    </div>
  );
}

const REASONS: Record<string, string> = {
  ink: "The ink closed over your wick.",
  fall: "You fell into the dark between the model's walls.",
  snuffer: "The brass hood came down, gently, the way one puts out a child's night-light.",
  flame: "Your flame guttered and drowned in its own wax.",
};

export function Death({ reason, checkpoint, onRelight }: { reason: string; checkpoint: string; onRelight: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 text-center text-bone">
      <div className="rise font-display text-5xl font-bold tracking-[0.35em] text-bone/90 sm:text-7xl" style={{ animationDelay: "0.9s", textShadow: "0 0 40px rgba(180,42,32,0.7)" }}>
        SNUFFED
      </div>
      <div className="rise max-w-md font-fell text-lg text-bone/75 italic" style={{ animationDelay: "1.2s" }}>
        {REASONS[reason] ?? REASONS.flame}
      </div>
      <div className="rise flex flex-col items-center gap-2" style={{ animationDelay: "1.5s" }}>
        <Button primary onClick={onRelight}>
          RELIGHT
        </Button>
        <div className="font-display text-[10px] tracking-[0.25em] text-bone/45">AT {checkpoint.toUpperCase()} · SPACE / ENTER</div>
      </div>
    </div>
  );
}

export function Ending({ s, onAgain, onTitle }: { s: HudState; onAgain: () => void; onTitle: () => void }) {
  const all = s.embers >= s.emberTotal;
  const line = all
    ? "Every lost flame rang with you. Across the bench, one by one, the little windows light."
    : s.embers >= s.emberTotal / 2
      ? "Some of the others woke with the bell. The rest are still waiting in the dark corners."
      : "You rang alone. Somewhere below, many small wicks are still cold.";
  const m = Math.floor(s.time / 60);
  const sec = Math.floor(s.time % 60);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-y-auto bg-gradient-to-t from-ink/85 via-ink/15 to-transparent">
      <div className="flex min-h-full flex-col items-center justify-end gap-4 px-6 pb-10 text-center text-bone">
        <div className="rise font-display text-5xl font-bold tracking-[0.35em] sm:text-7xl" style={{ textShadow: "0 0 50px rgba(255,170,80,0.8)" }}>
          MORNING
        </div>
        <p className="rise max-w-lg font-fell text-lg text-bone/90 italic" style={{ animationDelay: "0.4s" }}>
          {line}
        </p>
        <div className="rise flex gap-8 font-display text-xs tracking-[0.25em] text-brass" style={{ animationDelay: "0.7s" }}>
          <div>
            <div className="text-2xl text-bone tabular-nums">
              {m}:{String(sec).padStart(2, "0")}
            </div>
            NIGHT LASTED
          </div>
          <div>
            <div className="text-2xl text-bone tabular-nums">
              {s.embers}/{s.emberTotal}
            </div>
            LOST FLAMES
          </div>
          <div>
            <div className="text-2xl text-bone tabular-nums">{s.deaths}</div>
            TIMES SNUFFED
          </div>
        </div>
        <div className="rise mt-2 flex gap-3" style={{ animationDelay: "1s" }}>
          <Button primary onClick={onAgain}>
            ANOTHER NIGHT
          </Button>
          <Button onClick={onTitle}>TITLE</Button>
        </div>
      </div>
    </div>
  );
}
