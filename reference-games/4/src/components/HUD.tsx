import type { HudState } from "../game/Game";
import { STAGES } from "../game/Game";
import { cn } from "../utils/cn";

const fmt = (t: number) => {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const f = Math.floor((t % 1) * 12);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
};

function CandleGauge({ flame, cupped }: { flame: number; cupped: boolean }) {
  const v = Math.max(0, Math.min(100, flame)) / 100;
  const h = 14 + v * 52;
  const top = 92 - h;
  const fs = v <= 0 ? 0 : (0.45 + v * 0.65) * (cupped ? 0.6 : 1);
  return (
    <svg viewBox="0 0 48 100" className="h-24 w-12 overflow-visible sm:h-28 sm:w-14" aria-hidden>
      <defs>
        <linearGradient id="wax" x1="0" x2="1">
          <stop offset="0" stopColor="#8d7a58" />
          <stop offset="0.45" stopColor="#f1e3bf" />
          <stop offset="1" stopColor="#8a7452" />
        </linearGradient>
        <radialGradient id="halo">
          <stop offset="0" stopColor="#ffb257" stopOpacity="0.65" />
          <stop offset="1" stopColor="#ff7a1a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="24" cy={top - 9} r={22 * fs} fill="url(#halo)" />
      <path
        d={`M14 ${top + 2} q3 -4 7 -1 q4 3 7 0 q4 -3 6 1 L34 92 L14 92 Z`}
        fill="url(#wax)"
      />
      <path d={`M17 ${top + 1} q1 9 -1 12 q-2 3 -2 -3 Z M31 ${top + 1} q0 14 2 17 q2 2 1 -6 Z`} fill="#efe0ba" />
      <line x1="24" y1={top + 1} x2="24.5" y2={top - 5} stroke="#2a150a" strokeWidth="1.6" />
      <g transform={`translate(24 ${top - 4}) scale(${fs})`}>
        <g className="flicker">
          <path d="M0 -22 C7 -13 10 -5 6 0 C3 4 -3 4 -6 0 C-10 -5 -5 -12 0 -22 Z" fill="#ff8a1f" />
          <path d="M0 -13 C4 -7 5 -3 3 0 C1 2 -1 2 -3 0 C-5 -3 -3 -7 0 -13 Z" fill="#ffe7a3" />
          <ellipse cx="0" cy="1" rx="3" ry="1.6" fill="#3a5cff" opacity="0.8" />
        </g>
      </g>
      <path d="M6 93 H42 L38 97 H10 Z" fill="#b8955a" />
      <path d="M42 93 q7 -2 4 4 q-3 2 -6 0" fill="none" stroke="#b8955a" strokeWidth="1.5" />
    </svg>
  );
}

function Eye({ alert, hunted }: { alert: number; hunted: boolean }) {
  const open = 2 + Math.min(1, alert) * 11;
  return (
    <div className={cn("flex flex-col items-center transition-opacity duration-300", alert > 0.05 || hunted ? "opacity-100" : "opacity-0")}>
      <svg viewBox="0 0 80 36" className="h-7 w-16 sm:h-9 sm:w-20">
        <path d={`M6 18 Q40 ${18 - open * 1.6} 74 18 Q40 ${18 + open * 1.6} 6 18 Z`} fill="rgba(5,3,6,0.7)" stroke={hunted ? "#e0442f" : "#a8e0cc"} strokeWidth="1.6" />
        <circle cx="40" cy="18" r={Math.min(open * 0.62, 7)} fill={hunted ? "#ff4a2e" : "#c9fff0"} />
        <circle cx="40" cy="18" r={Math.min(open * 0.2, 2.4)} fill="#050306" />
      </svg>
      <span className={cn("ink-shadow mt-0.5 font-display text-[10px] tracking-[0.35em]", hunted ? "text-blood brightness-150" : "text-bone/70")}>
        {hunted ? "IT SEES YOU" : "SOMETHING STIRS"}
      </span>
    </div>
  );
}

function Altimeter({ altitude }: { altitude: number }) {
  const max = 36;
  const pct = Math.min(100, (altitude / max) * 100);
  const marks = [
    { y: 0, label: "FIELD" },
    { y: 6, label: "THRESHOLD" },
    { y: 13, label: "CLOCK" },
    { y: 25.5, label: "LAST LANTERN" },
    { y: 30, label: "BELL" },
  ];
  return (
    <div className="relative h-44 w-24 sm:h-60">
      <div className="absolute top-0 right-1 bottom-0 w-px bg-brass/60" />
      {marks.map((m) => (
        <div key={m.label} className="absolute right-1 flex translate-y-1/2 items-center gap-1.5" style={{ bottom: `${(m.y / max) * 100}%` }}>
          <span className={cn("ink-shadow font-display text-[8px] tracking-[0.2em]", altitude >= m.y - 0.3 ? "text-bone/80" : "text-bone/35")}>{m.label}</span>
          <span className="h-px w-2 bg-brass/80" />
        </div>
      ))}
      <div className="absolute right-[-1px] h-2 w-2 translate-y-1/2 rotate-45 bg-ember shadow-[0_0_10px_3px_rgba(255,150,60,0.7)] transition-all duration-150" style={{ bottom: `${pct}%` }} />
    </div>
  );
}

export function HUD({ s, touch }: { s: HudState; touch: boolean }) {
  const stage = STAGES[s.stage - 1];
  const low = s.flame < 35;
  return (
    <div className="pointer-events-none absolute inset-0 text-bone">
      {/* camera-operator frame */}
      {["top-3 left-3 border-t border-l", "top-3 right-3 border-t border-r", "bottom-3 left-3 border-b border-l", "bottom-3 right-3 border-b border-r"].map((c) => (
        <div key={c} className={cn("absolute h-6 w-6 border-bone/35", c)} />
      ))}

      <div className="ink-shadow absolute top-6 left-6 max-w-[42%] sm:max-w-[55%]">
        <div className="font-display text-[10px] tracking-[0.3em] text-brass sm:text-xs">CHAPTER {stage.numeral}</div>
        <div className="font-display text-[13px] leading-snug font-bold tracking-[0.14em] sm:text-lg sm:tracking-[0.18em]">{stage.name.toUpperCase()}</div>
        <div className="font-fell text-[11px] leading-tight text-bone/80 italic sm:text-base">{s.objective}</div>
        <div className="mt-1 hidden font-display text-[9px] tracking-[0.25em] text-moon/70 sm:block">VIGIL · {s.checkpoint.toUpperCase()}</div>
      </div>

      <div className="ink-shadow absolute top-6 right-6 flex flex-col items-end gap-1 text-right">
        <div className="hidden items-center gap-2 font-display text-[11px] tracking-[0.2em] sm:flex">
          <span className="rec-dot h-2 w-2 rounded-full bg-blood" />
          <span className="tabular-nums">{fmt(s.time)}</span>
          <span className="text-bone/50">12 FPS</span>
        </div>
        <div className="flex overflow-hidden rounded-sm border border-brass/60 font-display text-[9px] tracking-[0.12em] sm:text-[10px] sm:tracking-[0.18em]">
          <span className={cn("px-1.5 py-1 sm:px-2", s.camMode === "third" ? "bg-bone text-ink" : "bg-ink/50 text-bone/60")}>
            3RD<span className="hidden sm:inline"> PERSON</span>
          </span>
          <span className={cn("px-1.5 py-1 sm:px-2", s.camMode === "first" ? "bg-bone text-ink" : "bg-ink/50 text-bone/60")}>
            1ST<span className="hidden sm:inline"> PERSON</span>
          </span>
        </div>
        <div className="font-display text-[9px] tracking-[0.12em] text-bone/80 tabular-nums sm:text-[10px] sm:tracking-[0.18em]">
          {s.focal}mm · T{s.aperture.toFixed(1)} · AF {s.focus.toFixed(2)}m
        </div>
        {!touch && <div className="font-display text-[9px] tracking-[0.2em] text-bone/45">V / C — CHANGE LENS</div>}
      </div>

      <div className="absolute top-20 left-1/2 -translate-x-1/2 sm:top-6">
        <Eye alert={s.alert} hunted={s.hunted} />
      </div>

      {s.threatAngle !== null && (
        <div className="absolute top-1/2 left-1/2 h-0 w-0" style={{ transform: `rotate(${s.threatAngle}rad)`, opacity: Math.min(0.95, 0.25 + s.alert) }}>
          <div
            className={cn("absolute -top-[30vh] -left-5 h-0 w-0 border-r-[20px] border-b-[12px] border-l-[20px] border-r-transparent border-l-transparent", s.hunted ? "border-b-blood" : "border-b-moon/70")}
          />
        </div>
      )}

      {/* first-person focus mark */}
      {s.camMode === "first" && (
        <div className="absolute top-1/2 left-1/2 h-8 w-12 -translate-x-1/2 -translate-y-1/2 opacity-60">
          {["top-0 left-0 border-t border-l", "top-0 right-0 border-t border-r", "bottom-0 left-0 border-b border-l", "bottom-0 right-0 border-b border-r"].map((c) => (
            <div key={c} className={cn("absolute h-2 w-2 border-bone", c)} />
          ))}
          <div className="absolute top-1/2 left-1/2 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-bone" />
        </div>
      )}

      {/* flame, flare, lost flames */}
      <div
        className={cn(
          "ink-shadow absolute left-6 flex origin-top-left items-end gap-3",
          touch ? "top-32 scale-[0.8] sm:top-36 [@media(max-height:480px)]:top-28 [@media(max-height:480px)]:scale-[0.62]" : "bottom-6",
        )}
      >
        <CandleGauge flame={s.flame} cupped={s.cupped} />
        <div className="pb-1">
          <div className={cn("font-display text-[10px] tracking-[0.3em]", low ? "text-blood brightness-150" : "text-brass")}>
            {s.cupped ? "FLAME · CUPPED" : low ? "FLAME · GUTTERING" : "FLAME"}
          </div>
          <div className="font-display text-2xl leading-none tabular-nums">{Math.ceil(s.flame)}</div>
          <div className="mt-2 flex items-center gap-2">
            <span className={cn("h-3 w-3 rotate-45 border border-ember transition-all", s.dashReady ? "bg-ember shadow-[0_0_10px_2px_rgba(255,150,60,0.75)]" : "bg-transparent opacity-50")} />
            <span className={cn("font-display text-[10px] tracking-[0.25em]", s.dashReady ? "text-bone" : "text-bone/40")}>FLARE</span>
          </div>
          <div className="mt-2 flex items-center gap-[3px]">
            {Array.from({ length: s.emberTotal }, (_, i) => (
              <svg key={i} viewBox="0 0 10 14" className="h-3.5 w-2.5">
                <path d="M5 0 C8 4 10 7 9 10 C8 13 2 13 1 10 C0 7 3 5 5 0 Z" fill={i < s.embers ? "#ffb257" : "none"} stroke={i < s.embers ? "#ffd9a0" : "rgba(234,223,198,0.4)"} strokeWidth="1" />
              </svg>
            ))}
          </div>
          <div className="mt-0.5 font-display text-[9px] tracking-[0.2em] text-bone/55">
            LOST FLAMES {s.embers}/{s.emberTotal}
          </div>
        </div>
      </div>

      {s.stage >= 2 && (
        <div className="absolute top-1/2 right-6 -translate-y-1/2">
          <Altimeter altitude={s.altitude} />
        </div>
      )}

      {!touch && s.stage === 1 && (
        <div className="ink-shadow absolute right-7 bottom-6 hidden text-right font-display text-[9px] leading-5 tracking-[0.2em] text-bone/55 md:block">
          WASD / ARROWS MOVE · MOUSE LOOK
          <br />
          SPACE LEAP · SHIFT FLARE · E / RMB CUP
          <br />V CAMERA · ESC PAUSE
        </div>
      )}
    </div>
  );
}
