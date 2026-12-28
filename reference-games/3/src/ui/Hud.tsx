import type { Game } from "../game/Game";
import { cn } from "../utils/cn";
import { hud, useHud } from "./store";

const ORD = ["One", "Two", "Three", "Four"];
const HEX = "M9 1 L16.5 5.3 V13.7 L9 18 L1.5 13.7 V5.3 Z";

/** one cell per hive; three knocks fill it in thirds, telling caps it with wax */
export function Tally({ told, total, knocks = 0, size = 19 }: { told: number; total: number; knocks?: number; size?: number }) {
  return (
    <span className="inline-flex gap-[3px]" role="img" aria-label={`${told} of ${total} hives told`}>
      {Array.from({ length: total }, (_, i) => {
        const full = i < told,
          now = i === told;
        return (
          <svg key={i} width={size} height={size} viewBox="0 0 18 19" aria-hidden>
            {now &&
              [0, 1, 2].map((k) =>
                k < knocks ? <path key={k} d={["M9 9.5 L9 1 L16.5 5.3 V9.5 Z", "M9 9.5 L16.5 9.5 V13.7 L9 18 Z", "M9 9.5 L9 18 L1.5 13.7 V5.3 L9 1 Z"][k]} fill="var(--color-wax)" /> : null,
              )}
            <path d={HEX} fill={full ? "var(--color-wax)" : "none"} stroke={full || (now && knocks) ? "var(--color-wax)" : "var(--color-bone)"} strokeWidth="1.3" />
          </svg>
        );
      })}
    </span>
  );
}

function BeeMark() {
  return (
    <svg width="26" height="26" viewBox="-13 -13 26 26" className="absolute -left-[13px] -top-[13px]" aria-hidden>
      <ellipse cx="-5.5" cy="-1" rx="5.6" ry="3" transform="rotate(28)" fill="#e8e1d0" opacity="0.75" />
      <ellipse cx="5.5" cy="-1" rx="5.6" ry="3" transform="rotate(-28)" fill="#e8e1d0" opacity="0.75" />
      <ellipse cx="0" cy="1.5" rx="3.6" ry="6.4" fill="#17120c" stroke="#e2a53a" strokeWidth="0.8" />
      <path d="M-3.3 0.3H3.3M-3.5 3.2H3.5M-2.6 6H2.6" stroke="#e2a53a" strokeWidth="1.5" />
      <circle cx="0" cy="-6" r="2.5" fill="#17120c" stroke="#e2a53a" strokeWidth="0.8" />
    </svg>
  );
}

/** the woven face plate, or the empty hood you follow */
function ViewMark({ first }: { first: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden className="shrink-0">
      {first ? (
        <g fill="none" stroke="var(--color-wax)" strokeWidth="1.2">
          <circle cx="11" cy="11" r="9" />
          <circle cx="11" cy="11" r="6" />
          <circle cx="11" cy="11" r="3" />
        </g>
      ) : (
        <g fill="none" stroke="var(--color-bone)" strokeWidth="1.3">
          <path d="M11 1.5C6 2 4.2 7 5 12.5c-2.4 1.6-3.4 4-3.6 8h19.2c-.2-4-1.2-6.4-3.6-8C17.800 7 16 2 11 1.500Z" />
        </g>
      )}
    </svg>
  );
}

export function Hud({ game }: { game: () => Game | null }) {
  const s = useHud((x) => x);
  const small = s.border[0] < 40;
  const show = s.phase === "play" || s.phase === "pause" || s.phase === "dead";
  const strip = "pointer-events-none absolute inset-x-0 flex items-center justify-between";
  return (
    <>
      <div ref={(e) => void (hud.refs.bee = e)} className="pointer-events-none absolute left-0 top-0 h-0 w-0 opacity-0">
        <BeeMark />
      </div>
      <div ref={(e) => void (hud.refs.dist = e)} aria-hidden className="pointer-events-none absolute left-0 top-0 -ml-2 text-[15px] text-bone opacity-0" />
      {show && (
        <div className={cn("appear", small ? "text-[14px]" : "text-[17px]")}>
          <div className={cn(strip, "top-0", small ? "px-3" : "px-7")} style={{ height: s.border[0] }}>
            <p className="whitespace-nowrap">
              <span className="text-ash">Reel {ORD[s.reel]}</span> <i>{s.reelName}</i>
            </p>
            <div className="flex items-center gap-2 whitespace-nowrap">
              {!small && <span ref={(e) => void (hud.refs.focus = e)} className="text-ash tabular-nums" />}
              <ViewMark first={s.cam === "first"} />
              <span>{s.cam === "first" ? "Behind the straw" : "Following"}</span>
              {s.touch && (
                <button className="link pointer-events-auto ml-2 px-2 py-1" onClick={() => game()?.pause()}>
                  Pause
                </button>
              )}
            </div>
          </div>

          <div className={cn(strip, "bottom-0", small ? "px-3" : "px-7")} style={{ height: s.border[2] }}>
            <div className="flex items-center gap-3 whitespace-nowrap">
              <Tally told={s.told} total={s.total} knocks={s.knocks} size={small ? 16 : 20} />
              <span className={small ? "hidden" : ""}>
                Told {s.told} of {s.total}
              </span>
            </div>
            {!small && <p className="px-6 text-center text-[18px] italic text-bone">{s.hint}</p>}
            <div className="flex items-center gap-5 whitespace-nowrap">
              {s.muted && <span className="text-ash">Sound off</span>}
              <span className={s.dash ? "text-bone" : "text-[#5d564b]"}>Dash</span>
              <span className={s.hum === "Quiet" ? "text-ash" : s.hum === "Stirring" ? "text-bone" : "text-wax"} aria-live="polite">
                {s.hum}
              </span>
              <span className="text-ash">Take {s.takes}</span>
            </div>
          </div>

          {small && s.hint && (
            <p className="pointer-events-none absolute inset-x-0 mx-auto w-fit max-w-[86%] bg-ink px-3 py-1 text-center text-[15px] italic text-bone" style={{ top: s.border[0] + 6 }}>
              {s.hint}
            </p>
          )}

          {/* what the Teller says arrives as a card, the way silent pictures spoke */}
          {s.line && (
            <div key={s.lineId} className="pointer-events-none absolute inset-x-0 flex justify-center px-6" style={{ bottom: s.border[2] + (small ? 12 : 26) }}>
              <p className="card deal max-w-[34ch] px-9 py-6 text-center font-double text-[clamp(18px,2.1vw,29px)] italic leading-[1.18] text-balance" style={{ ["--edge" as string]: "11px" }}>
                {s.line}
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function TouchPads({ game }: { game: () => Game | null }) {
  const touch = useHud((s) => s.touch),
    phase = useHud((s) => s.phase),
    dash = useHud((s) => s.dash),
    cam = useHud((s) => s.cam);
  if (!touch || phase !== "play") return null;
  const pad = "hex pointer-events-auto absolute flex touch-none items-center justify-center bg-ink/85 text-bone active:bg-wax active:text-ink";
  return (
    <div className="pointer-events-none absolute inset-0">
      <div ref={(e) => void (hud.refs.stick = e)} className="absolute bottom-[52px] left-[92px] -ml-[56px] h-[112px] w-[112px] rounded-full border-2 border-bone/60 opacity-35 [&[style*=top]]:-mt-[56px]">
        <div ref={(e) => void (hud.refs.knob = e)} className="absolute left-1/2 top-1/2 -ml-[23px] -mt-[23px] h-[46px] w-[46px] rounded-full bg-bone/80" />
      </div>
      <button
        className={cn(pad, "bottom-[54px] right-[22px] h-[92px] w-[82px] text-[19px]")}
        onPointerDown={() => game()?.input.pressJump(true)}
        onPointerUp={() => game()?.input.pressJump(false)}
        onPointerCancel={() => game()?.input.pressJump(false)}
        onPointerLeave={() => game()?.input.pressJump(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        Jump
      </button>
      <button className={cn(pad, "bottom-[58px] right-[116px] h-[74px] w-[66px] text-[17px]", !dash && "text-ash")} onPointerDown={() => game()?.input.pressDash()} onContextMenu={(e) => e.preventDefault()}>
        Dash
      </button>
      <button className={cn(pad, "bottom-[152px] right-[34px] h-[62px] w-[56px] text-[16px]")} onPointerDown={() => game()?.input.pressCam()} onContextMenu={(e) => e.preventDefault()} aria-label={cam === "first" ? "Switch to following view" : "Switch to first-person view"}>
        View
      </button>
    </div>
  );
}
