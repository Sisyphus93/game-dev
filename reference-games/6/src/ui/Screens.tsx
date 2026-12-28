// Full-screen states: loading, title, pause, unstitched, victory, cinematic bars.
import type { ReactNode } from "react";
import type { HudState } from "../game/Game";
import type { Quality } from "../game/render/postfx";
import { cn } from "../utils/cn";

function Btn({ children, onClick, primary, className }: { children: ReactNode; onClick: () => void; primary?: boolean; className?: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "nd-btn pointer-events-auto px-5 py-2.5 font-title text-lg tracking-wide transition-transform hover:-rotate-1 hover:scale-[1.03] active:scale-95",
        primary ? "bg-[#8d1624] text-[#f6ead0] hover:bg-[#a81a2a]" : "bg-[#e8dcc4] text-[#2a1a1c] hover:bg-[#f6ead0]",
        className,
      )}
    >
      {children}
    </button>
  );
}

function QualityPick({ value, onChange }: { value: Quality["name"]; onChange: (q: Quality["name"]) => void }) {
  return (
    <div className="pointer-events-auto flex items-center gap-1 font-data text-[11px] tracking-widest text-[#e8dcc4]/70">
      <span className="mr-2">EMULSION</span>
      {(["low", "medium", "high"] as const).map((q) => (
        <button key={q} onClick={() => onChange(q)} className={cn("border px-2 py-1 uppercase", value === q ? "border-[#ffc46b] bg-[#ffc46b]/15 text-[#ffd595]" : "border-[#e8dcc4]/25 hover:border-[#e8dcc4]/60")}>
          {q}
        </button>
      ))}
    </div>
  );
}

const KEYS: [string, string][] = [
  ["WASD / ↑←↓→", "walk"],
  ["Mouse", "look"],
  ["Space", "leap (hold = higher)"],
  ["Shift", "thread-dash"],
  ["V / C", "1st ↔ 3rd person"],
  ["P / Esc", "pause"],
  ["M", "mute"],
];

export function Controls({ touch }: { touch: boolean }) {
  if (touch) return <p className="font-hand text-xl text-[#e8dcc4]/80">Left thumb walks · drag right side to look · JUMP, DASH and CAM buttons</p>;
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1 font-data text-[11px] text-[#e8dcc4]/70 sm:grid-cols-[auto_auto_auto_auto]">
      {KEYS.map(([k, v]) => (
        <div key={k} className="flex items-center gap-2 whitespace-nowrap text-left">
          <kbd className="rounded border border-[#e8dcc4]/30 bg-black/40 px-1.5 py-0.5 text-[#fff0d0]">{k}</kbd>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

export function Loading({ p, label }: { p: number; label: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#05040a] text-[#e8dcc4]">
      <div className="font-title text-4xl tracking-[0.12em] text-[#e8dcc4]/90 sm:text-5xl">NEEDLEDARK</div>
      <svg viewBox="0 0 320 60" className="mt-8 w-[320px] max-w-[80vw]">
        <path d="M10 40H300" stroke="#e8dcc4" strokeOpacity="0.15" strokeWidth="3" strokeLinecap="round" />
        <path d="M10 40H300" stroke="#b3202e" strokeWidth="3" strokeLinecap="round" strokeDasharray="290" strokeDashoffset={290 - p * 290} style={{ transition: "stroke-dashoffset .3s" }} />
        <g transform={`translate(${10 + p * 290} 40)`} style={{ transition: "transform .3s" }}>
          <ellipse className="nd-flame" cx="0" cy="-10" rx="5" ry="10" fill="#ff9d2e" />
          <ellipse cx="0" cy="-7" rx="2.5" ry="5" fill="#fff1c4" />
        </g>
      </svg>
      <div className="mt-3 font-hand text-2xl text-[#e8dcc4]/70">{label}…</div>
    </div>
  );
}

export function Title({ onStart, quality, onQuality, touch }: { onStart: () => void; quality: Quality["name"]; onQuality: (q: Quality["name"]) => void; touch: boolean }) {
  return (
    <div className="absolute inset-0 flex flex-col justify-between overflow-y-auto bg-gradient-to-r from-[#05040a]/85 via-[#05040a]/35 to-transparent p-6 text-[#e8dcc4] sm:p-10">
      <div className="max-w-xl">
        <div className="font-data text-[11px] tracking-[0.5em] text-[#ff9aa0]">A STOP-MOTION VIGIL</div>
        <h1 className="nd-title mt-1 font-title text-[56px] leading-[0.95] tracking-wide text-[#f4e8cc] sm:text-[104px] [@media(max-height:760px)]:text-[64px]">
          Needle
          <br className="[@media(max-height:760px)]:hidden" />
          dark
        </h1>
        <svg viewBox="0 0 400 24" className="mt-1 w-[300px] max-w-full sm:w-[420px]">
          <path d="M2 12q50-12 100 0t100 0 100 0 96-2" stroke="#b3202e" strokeWidth="2.5" fill="none" strokeDasharray="9 6" />
          <path d="M380 4 398 9 380 12Z" fill="#cfd3e0" />
        </svg>
        <p className="mt-3 max-w-md font-body text-base italic leading-relaxed text-[#e8dcc4]/85 sm:text-lg [@media(max-height:760px)]:text-[15px] [@media(max-height:760px)]:leading-snug">
          Forty nights, and Ada has not woken. On the table by her bed, the village she built is being sewn shut by something with needle legs. You are <b className="text-[#fff0c8]">Wisp</b>, a rag doll carrying the last flame. Climb the tower, light the three Vigil Lamps, and ring her awake.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Btn primary onClick={onStart}>
            Begin the Vigil ▸
          </Btn>
          <span className="font-hand text-lg text-[#e8dcc4]/55">headphones recommended</span>
        </div>
      </div>
      <div className="mt-4 space-y-2">
        <QualityPick value={quality} onChange={onQuality} />
        <Controls touch={touch} />
      </div>
    </div>
  );
}

export function Pause(props: {
  hud: HudState | null;
  onResume: () => void;
  onRetry: () => void;
  onTitle: () => void;
  onMute: () => void;
  onCam: () => void;
  onQuality: (q: Quality["name"]) => void;
  touch: boolean;
}) {
  const h = props.hud;
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-[#05040a]/70 p-4 backdrop-blur-[3px]">
      <div className="pointer-events-auto flex w-full max-w-2xl flex-col items-center gap-4 text-center text-[#e8dcc4]">
        <div className="font-title text-4xl tracking-wide sm:text-5xl">The vigil holds</div>
        {h && <div className="font-body italic text-[#e8dcc4]/70">{h.objective}</div>}
        <div className="flex flex-wrap justify-center gap-3">
          <Btn primary onClick={props.onResume}>
            Resume
          </Btn>
          <Btn onClick={props.onRetry}>Back to lamp</Btn>
          <Btn onClick={props.onTitle}>Title</Btn>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-4">
          <button onClick={props.onMute} className="font-data text-[11px] tracking-widest text-[#e8dcc4]/70 hover:text-white">
            SOUND: {h?.muted ? "OFF" : "ON"}
          </button>
          {h && <QualityPick value={h.quality} onChange={props.onQuality} />}
        </div>
        <Controls touch={props.touch} />
      </div>
    </div>
  );
}

export function Unstitched({ onRetry, onTitle }: { onRetry: () => void; onTitle: () => void }) {
  return (
    <div className="nd-fadein absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[radial-gradient(circle_at_center,rgba(60,6,12,0.55),rgba(3,2,5,0.96))] p-6 text-center">
      <div className="nd-jitter font-title text-6xl tracking-[0.08em] text-[#d1303c] sm:text-8xl">Unstitched</div>
      <p className="max-w-md font-body text-lg italic text-[#e8dcc4]/75">Your buttons roll away into the dark. But the lamp remembers your shape.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Btn primary onClick={onRetry}>
          Sew yourself back together
        </Btn>
        <Btn onClick={onTitle}>Title</Btn>
      </div>
      <div className="font-data text-[10px] tracking-widest text-[#e8dcc4]/40">PRESS ENTER</div>
    </div>
  );
}

export function Victory({ hud, onAgain }: { hud: HudState | null; onAgain: () => void }) {
  const t = hud?.elapsed ?? 0;
  const all = hud && hud.buttons === hud.totalButtons;
  return (
    <div className="nd-fadein absolute inset-0 flex flex-col items-center justify-center gap-5 overflow-y-auto bg-gradient-to-t from-[#1a0c10]/95 via-[#3a1c1c]/60 to-[#f0b080]/20 p-6 text-center text-[#f6ead0]">
      <div className="font-title text-6xl tracking-wide drop-shadow-[0_0_30px_rgba(255,180,110,0.6)] sm:text-8xl">Ada wakes</div>
      <p className="max-w-xl font-body text-lg italic leading-relaxed text-[#f6ead0]/85">
        {all
          ? "She finds every button you gathered in her open palm, and knows exactly whose story they tell. She keeps the needle box closed from then on, and leaves a night-light on for Wisp."
          : "She rubs the threads from her eyes and sees a small rag doll asleep beside the fallen bell. Some buttons are still lost somewhere on the table."}
      </p>
      <div className="nd-tag px-8 py-4 font-data text-[13px] text-[#2a1a1c]">
        <div>VIGIL LENGTH · {Math.floor(t / 60)}m {String(Math.floor(t % 60)).padStart(2, "0")}s</div>
        <div>
          BUTTONS · {hud?.buttons ?? 0} / {hud?.totalButtons ?? 9}
        </div>
        <div>UNSTITCHINGS · {hud?.deaths ?? 0}</div>
      </div>
      <Btn primary onClick={onAgain}>
        Keep vigil again
      </Btn>
    </div>
  );
}

export function Cinematic({ hud, skippable, onSkip }: { hud: HudState | null; skippable: boolean; onSkip: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <div className="nd-bar-top absolute inset-x-0 top-0 h-[9vh] bg-black" />
      <div className="nd-bar-bot absolute inset-x-0 bottom-0 h-[9vh] bg-black" />
      {hud?.subtitle && (
        <div key={hud.subtitle.key} className="nd-sub absolute bottom-[12vh] left-1/2 w-[92%] max-w-[780px] -translate-x-1/2 text-center">
          <span className="box-decoration-clone rounded bg-black/55 px-3 py-1 font-body text-lg italic leading-relaxed text-[#f2e7cf] sm:text-2xl">{hud.subtitle.text}</span>
        </div>
      )}
      {skippable && (
        <button onClick={onSkip} className="pointer-events-auto absolute bottom-[2.5vh] right-4 font-data text-[11px] tracking-[0.3em] text-[#e8dcc4]/60 hover:text-white">
          SKIP ▸ SPACE
        </button>
      )}
    </div>
  );
}
