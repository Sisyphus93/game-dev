// The animator's viewfinder & exposure sheet HUD.
import { cn } from "../utils/cn";
import type { HudState } from "../game/Game";

function Corners({ tone }: { tone: string }) {
  const base = "absolute h-6 w-6 sm:h-9 sm:w-9 border-[1.5px]";
  return (
    <>
      <div className={cn(base, "left-2 top-2 border-b-0 border-r-0", tone)} />
      <div className={cn(base, "right-2 top-2 border-b-0 border-l-0", tone)} />
      <div className={cn(base, "bottom-2 left-2 border-r-0 border-t-0", tone)} />
      <div className={cn(base, "bottom-2 right-2 border-l-0 border-t-0", tone)} />
    </>
  );
}

function LampIcon({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 20 28" className="h-6 w-[17px]">
      <path d="M10 1v3M4 9l6-5 6 5Z" fill="#8d6d3c" stroke="#3b2a1a" strokeWidth="1" />
      <rect x="4.5" y="9" width="11" height="13" rx="1" fill={lit ? "#ffb347" : "#1b1722"} stroke="#3b2a1a" strokeWidth="1.4" />
      {lit && <path d="M10 11c3 4 2 8 0 8s-3-3 0-8Z" fill="#fff1c4" className="nd-flame" />}
      <path d="M10 9v13" stroke="#3b2a1a" strokeWidth="0.8" />
      <path d="M3 22h14l-2 4H5Z" fill="#8d6d3c" />
    </svg>
  );
}

function Stitch({ alive }: { alive: boolean }) {
  return (
    <svg viewBox="0 0 34 34" className={cn("h-7 w-7 sm:h-9 sm:w-9 transition-all duration-500", alive ? "" : "opacity-60")}>
      <circle cx="17" cy="17" r="13" fill={alive ? "#e8dcc4" : "#2b2430"} stroke={alive ? "#7b6444" : "#4a3d48"} strokeWidth="2" />
      <circle cx="17" cy="17" r="9.5" fill="none" stroke={alive ? "#b7a283" : "#3b313b"} strokeWidth="1" />
      {[
        [13, 13],
        [21, 13],
        [13, 21],
        [21, 21],
      ].map(([x, y]) => (
        <circle key={`${x}${y}`} cx={x} cy={y} r="1.8" fill="#2a1a18" />
      ))}
      {alive ? (
        <path d="M13 13 21 21M21 13 13 21" stroke="#b3202e" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <path d="M13 13c2 3 1 4 3 6M21 13c-1 2 2 3 1 7" stroke="#7a1824" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}

function Wick({ wick }: { wick: number }) {
  const h = 8 + wick * 46;
  const low = wick < 0.25;
  return (
    <div className="flex items-end gap-2">
      <svg viewBox="0 0 34 92" className="h-[70px] w-[26px] sm:h-[92px] sm:w-[34px] overflow-visible">
        <g transform={`translate(0 ${60 - h})`}>
          <g className={low ? "nd-gutter" : "nd-flame"} style={{ transformOrigin: "17px 18px" }}>
            <ellipse cx="17" cy="12" rx={3.5 + wick * 3} ry={6 + wick * 7} fill="#ff9d2e" opacity="0.9" />
            <ellipse cx="17" cy="15" rx={2 + wick * 1.5} ry={3 + wick * 4} fill="#fff3c8" />
          </g>
          <path d="M17 19v6" stroke="#2a1a10" strokeWidth="1.6" />
          <path d={`M8 26q3-3 9-2t9 1v${h - 2}H8Z`} fill="#e9dab6" />
          <path d={`M10 27q1 ${Math.min(16, h * 0.5)} 3 ${Math.min(14, h * 0.45)}q2-2 1-10`} fill="#f6ebcc" />
          <rect x="22" y="26" width="3" height={Math.max(3, h * 0.35)} rx="1.5" fill="#f3e6c4" />
        </g>
        <path d="M2 86q15 7 30 0l-3-4H5Z" fill="#9a7a45" />
        <rect x="6" y="80" width="22" height="3" rx="1" fill="#6d5430" />
      </svg>
      <div className="pb-1 font-data text-[10px] leading-tight text-[#e8dcc4]/80">
        <div className="tracking-[0.3em]">WICK</div>
        <div className={cn("text-base font-bold", low ? "text-[#ff5a52] animate-pulse" : "text-[#ffc46b]")}>{Math.round(wick * 100)}%</div>
      </div>
    </div>
  );
}

function Spool({ ready }: { ready: boolean }) {
  return (
    <svg viewBox="0 0 40 46" className="h-10 w-9">
      <rect x="4" y="3" width="32" height="7" rx="2" fill="#a87c52" />
      <rect x="4" y="36" width="32" height="7" rx="2" fill="#8d6440" />
      <rect x="10" y="10" width="20" height="26" fill={ready ? "#b3202e" : "#3a2a30"} className="transition-all duration-200" />
      {Array.from({ length: 8 }).map((_, i) => (
        <path key={i} d={`M10 ${13 + i * 3}q10 2 20 -1`} stroke={ready ? "#e2505c" : "#55424a"} strokeWidth="1" fill="none" />
      ))}
      {ready && <path d="M30 30q8 4 5 14" stroke="#e2505c" strokeWidth="1.2" fill="none" />}
    </svg>
  );
}

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

export function HUD({ h, touch, onPause, onCam }: { h: HudState; touch: boolean; onPause: () => void; onCam: () => void }) {
  const first = h.camera === "first";
  const edge = h.dread;
  return (
    <div className="pointer-events-none absolute inset-0 select-none overflow-hidden text-[#e8dcc4]">
      <Corners tone={h.hunted ? "border-[#e0303c]/80" : "border-[#e8dcc4]/40"} />

      {/* dread: red stitches creeping in from the edges */}
      <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100" style={{ opacity: Math.max(0, edge - 0.15) }}>
        <rect x="1.2" y="1.6" width="97.6" height="96.8" fill="none" stroke="#b3202e" strokeWidth="2" strokeDasharray="1.6 1.4" vectorEffect="non-scaling-stroke" />
        {Array.from({ length: 16 }).map((_, i) => {
          const x = (i % 8) * 13 + 4;
          const y = i < 8 ? 0 : 100;
          const d = (i < 8 ? 1 : -1) * (3 + edge * 7 + (i % 3) * 2);
          return <path key={i} d={`M${x} ${y}q3 ${d} 7 0`} stroke="#8a1220" strokeWidth="1.4" fill="none" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>

      {/* stage tag */}
      <div className="absolute left-3 top-3 max-w-[58vw] sm:left-6 sm:top-6 sm:max-w-[310px]">
        <div className="nd-tag -rotate-1 px-3 py-2 sm:px-4 sm:py-3">
          <div className="font-hand text-sm leading-none text-[#8a1c28] sm:text-lg">
            Stage {["I", "II", "III", "IV"][h.stage - 1]}
          </div>
          <div className="font-title text-base leading-tight text-[#2a1a1c] sm:text-2xl">{h.stageName}</div>
          <div className="mt-1 hidden font-body text-[13px] italic leading-snug text-[#4a3830] sm:block">{h.objective}</div>
          <div className="mt-2 flex items-center gap-1.5">
            {[0, 1, 2].map((i) => (
              <LampIcon key={i} lit={i < h.lamps} />
            ))}
            <span className="ml-2 font-data text-[10px] text-[#4a3830] sm:text-[11px]">
              ◉ {h.buttons}/{h.totalButtons}
            </span>
          </div>
        </div>
      </div>

      {/* camera slate */}
      <div className="absolute right-3 top-3 text-right font-data text-[9px] leading-[1.5] tracking-wider sm:right-6 sm:top-6 sm:text-[11px]">
        <div className="flex items-center justify-end gap-2">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#e0303c]" />
          <button
            className="pointer-events-auto rounded-sm border border-[#e8dcc4]/40 bg-black/45 px-2 py-0.5 font-bold text-[#fff3da] backdrop-blur-sm hover:border-[#ffc46b]"
            onClick={onCam}
            title="Toggle camera (V)"
          >
            {first ? "CAM B · PUPPET-EYE (1P)" : "CAM A · CHASE (3P)"}
          </button>
        </div>
        <div className="mt-1 text-[#e8dcc4]/75">
          LF {h.focal}mm · T{h.fNumber.toFixed(1)}
        </div>
        <div className="text-[#e8dcc4]/75">FOCUS {String(h.focusCm).padStart(3, "0")} cm</div>
        <div className="text-[#e8dcc4]/75">FRM {String(h.frame % 100000).padStart(5, "0")} @12</div>
        <div className="flex items-center justify-end gap-1.5 text-[#e8dcc4]/75">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: kelvinCss(h.kelvin) }} />
          METER {h.kelvin}K
        </div>
        <div className="hidden text-[#e8dcc4]/45 sm:block">
          ALT {h.height}cm · {fmtTime(h.elapsed)}
        </div>
      </div>

      {/* pause */}
      <button onClick={onPause} className="pointer-events-auto absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-[#e8dcc4]/30 bg-black/40 px-3 py-1 font-data text-[10px] tracking-[0.3em] text-[#e8dcc4]/70 hover:text-white sm:top-4">
        ❚❚ PAUSE
      </button>

      {/* suspicion thread */}
      {(h.suspicion > 0.02 || h.hunted) && (
        <div className="absolute left-1/2 top-12 w-[220px] -translate-x-1/2 text-center sm:top-14 sm:w-[300px]">
          <div className={cn("flex items-center justify-center gap-2 font-title text-sm tracking-[0.2em] sm:text-lg", h.hunted ? "animate-pulse text-[#ff4a4a]" : "text-[#cfd8ff]")}>
            <svg viewBox="0 0 24 14" className="h-3.5 w-6">
              <path d="M1 7Q12-4 23 7 12 18 1 7Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="12" cy="7" r={2 + h.suspicion * 2} fill="currentColor" />
            </svg>
            {h.hunted ? "SHE IS HUNTING" : h.seen ? "HER EYE IS ON YOU" : "SHE IS LOOKING"}
          </div>
          <svg viewBox="0 0 300 12" className="mt-1 h-3 w-full">
            <path d="M2 6H298" stroke="#e8dcc4" strokeOpacity="0.15" strokeWidth="1.5" />
            <path d={`M2 6 ${Array.from({ length: 30 }, (_, i) => `q5 ${i % 2 ? 4 : -4} 10 0`).join(" ")}`} stroke="#d01828" strokeWidth="2" fill="none" strokeDasharray="400" strokeDashoffset={400 - (h.hunted ? 1 : h.suspicion) * 390} />
          </svg>
        </div>
      )}
      {h.sheltered && (
        <div className="absolute left-1/2 top-12 -translate-x-1/2 whitespace-nowrap font-hand text-lg text-[#ffcf85] sm:top-16">✦ sheltered in lamplight ✦</div>
      )}

      {/* needle pointing toward her */}
      {h.threat && !h.threat.onScreen && (
        <div className="absolute left-1/2 top-1/2 h-0 w-0" style={{ transform: `rotate(${-h.threat.angle}rad)` }}>
          <svg viewBox="0 0 90 16" className="absolute h-4 w-[90px]" style={{ left: "min(34vw, 34vh)", top: -8 }}>
            <path d="M0 8 70 4 90 8 70 12Z" fill={h.hunted ? "#ff3b47" : "#cfd8ff"} opacity="0.85" />
            <ellipse cx="10" cy="8" rx="5" ry="2" fill="#000" />
            <path d="M10 8q-14 10-8 -6" stroke="#d01828" strokeWidth="1.2" fill="none" />
          </svg>
        </div>
      )}

      {/* reticle in puppet-eye mode */}
      {first && (
        <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#e8dcc4]/50">
          <div className="absolute left-1/2 top-1/2 h-0.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e8dcc4]" />
        </div>
      )}

      {/* wick & stitches */}
      <div className={cn("absolute left-3 flex items-end gap-4 sm:left-6", touch ? "top-[148px] sm:top-[210px]" : "bottom-3 sm:bottom-6")}>
        <Wick wick={h.wick} />
        <div className="pb-1">
          <div className="font-data text-[9px] tracking-[0.3em] text-[#e8dcc4]/70">STITCHES</div>
          <div className="mt-1 flex gap-1">
            {[0, 1, 2].map((i) => (
              <Stitch key={i} alive={i < h.stitches} />
            ))}
          </div>
        </div>
      </div>

      {/* dash spool */}
      {!touch && (
        <div className="absolute bottom-3 right-3 flex items-center gap-2 sm:bottom-6 sm:right-6">
          <div className="text-right font-data text-[10px] leading-tight text-[#e8dcc4]/70">
            <div className="tracking-[0.3em]">THREAD-DASH</div>
            <div className={h.dashReady ? "text-[#ff8a8f]" : "text-[#e8dcc4]/40"}>{h.dashReady ? "SHIFT — READY" : "REWINDING"}</div>
          </div>
          <Spool ready={h.dashReady} />
        </div>
      )}

      {/* narrative */}
      {h.banner && (
        <div key={h.banner.key} className="nd-banner absolute left-1/2 top-[31%] w-full -translate-x-1/2 text-center">
          <div className="font-hand text-2xl text-[#ff9aa0]">{h.banner.sub}</div>
          <div className="font-title text-4xl tracking-wide text-[#f4e8cc] drop-shadow-[0_4px_18px_rgba(0,0,0,0.9)] sm:text-5xl">{h.banner.title}</div>
          <div className="mx-auto mt-2 h-px w-56 border-t-2 border-dashed border-[#b3202e]" />
        </div>
      )}
      {h.subtitle && (
        <div key={h.subtitle.key} className={cn("nd-sub absolute left-1/2 w-[92%] max-w-[760px] -translate-x-1/2 text-center", touch ? "bottom-[190px]" : "bottom-28 sm:bottom-[120px]")}>
          <span className="box-decoration-clone rounded bg-black/55 px-3 py-1 font-body text-[15px] italic leading-relaxed text-[#f2e7cf] sm:text-xl">{h.subtitle.text}</span>
        </div>
      )}
      {!touch && !h.locked && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap font-data text-[10px] tracking-wider text-[#e8dcc4]/45">click to capture mouse · or hold & drag to look</div>
      )}
    </div>
  );
}

export function kelvinCss(k: number) {
  if (k <= 1300) return "#ff3020";
  if (k <= 2100) return "#ff8a2a";
  if (k <= 3000) return "#ffb46a";
  if (k <= 4500) return "#ffd9b0";
  if (k <= 6500) return "#fff4ee";
  if (k <= 9000) return "#cfdcff";
  return "#a8c2ff";
}
