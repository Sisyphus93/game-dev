import { useEffect, useRef, type ReactNode } from "react";
import type { Game } from "../game/Game";
import type { Tier } from "../game/render/quality";
import { cn } from "../utils/cn";
import { Tally } from "./Hud";
import { hud, useHud } from "./store";

const REELS = ["Stubble", "The Stairs", "The Comb", "The Telling"];
const ROMAN = ["I", "II", "III", "IV"];
type G = { game: () => Game | null };

function CardButton({ children, onClick, focus, className }: { children: ReactNode; onClick: () => void; focus?: boolean; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <button ref={ref} onClick={onClick} className={cn("card card-button px-9 py-5 font-double text-[27px] leading-none", className)}>
      {children}
    </button>
  );
}

const Key = ({ k, children }: { k: string; children: ReactNode }) => (
  <span className="whitespace-nowrap">
    <span className="text-bone">{k}</span> <span className="text-ash">{children}</span>
  </span>
);

export function Title({ game }: G) {
  const phase = useHud((s) => s.phase),
    load = useHud((s) => s.load),
    touch = useHud((s) => s.touch),
    border = useHud((s) => s.border);
  if (phase !== "title" && phase !== "boot") return null;
  const boot = phase === "boot";
  return (
    <div className="absolute inset-0">
      <div className="absolute flex max-w-[640px] flex-col justify-center" style={{ left: `max(${border[3] + 14}px, 5.2vw)`, top: border[0], bottom: border[2], right: border[1] + 14 }}>
        <h1 className="font-double text-[clamp(46px,min(8.4vw,15vh),124px)] leading-[0.86] tracking-[-0.018em] text-bone">
          Nobody
          <br />
          Told the
          <br />
          <i>Bees</i>
        </h1>
        {boot ? (
          <div className="mt-9 flex items-center gap-4 text-[19px] text-ash">
            <Tally told={Math.floor(load * 6.01)} total={6} />
            <span>Setting the table</span>
          </div>
        ) : (
          <div className="appear">
            <p className="mt-[3.2vh] max-w-[31em] text-[clamp(16px,1.35vw,20px)] leading-[1.4] text-bone text-pretty">
              When somebody in the house dies, somebody has to go out to the hives, knock three times with the door key, and say who. Nobody has. So the bees have put on his good black suit and come in to ask.
            </p>
            <div className="mt-[3.6vh] flex flex-wrap items-center gap-x-8 gap-y-5">
              <CardButton focus onClick={() => void game()?.begin(0)}>
                Take the key
              </CardButton>
              <nav aria-label="Start from another reel" className="flex flex-wrap gap-x-5 gap-y-1 text-[17px]">
                {REELS.slice(1).map((n, i) => (
                  <button key={n} className="link whitespace-nowrap py-2 text-bone" onClick={() => void game()?.begin(i + 1)}>
                    {ROMAN[i + 1]} {n}
                  </button>
                ))}
              </nav>
            </div>
          </div>
        )}
      </div>
      {!boot && border[0] > 40 && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-x-7 overflow-hidden px-6 text-[16px]" style={{ height: border[2] }}>
          {touch ? (
            <>
              <Key k="Left thumb">walks</Key>
              <Key k="Right thumb">looks</Key>
              <span className="text-ash">Best with the sound on</span>
            </>
          ) : (
            <>
              <Key k="W A S D">walk</Key>
              <Key k="Mouse">look</Key>
              <Key k="Space">jump</Key>
              <Key k="Shift">dash</Key>
              <Key k="V">change view</Key>
              <Key k="M">sound</Key>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** the leader between reels */
export function Leader() {
  const phase = useHud((s) => s.phase),
    reel = useHud((s) => s.reel),
    name = useHud((s) => s.reelName),
    card = useHud((s) => s.card),
    load = useHud((s) => s.load);
  if (phase !== "cut") return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="card deal w-[min(560px,92vw)] px-14 py-14 text-center" style={{ ["--edge" as string]: "26px" }}>
        <p className="text-[19px]">Reel {["One", "Two", "Three", "Four"][reel]}</p>
        <h2 className="mt-1 font-double text-[clamp(40px,7vw,64px)] leading-none">{name}</h2>
        <p className="mx-auto mt-6 max-w-[26em] text-[19px] italic leading-snug text-balance">{card}</p>
      </div>
      <p className="absolute bottom-6 text-[16px] text-ash">{load < 0.96 ? "Changing reels" : "Ready"}</p>
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex items-center justify-between gap-6 py-1.5">
    <span>{label}</span>
    {children}
  </label>
);

export function Pause({ game }: G) {
  const s = useHud((x) => x);
  if (s.phase !== "pause") return null;
  const set = (p: Partial<typeof s>) => {
    hud.set(p);
    const i = game()?.input;
    if (i) {
      if (p.sens !== undefined) i.sens = p.sens;
      if (p.invertY !== undefined) i.invertY = p.invertY;
    }
  };
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-ink/70 p-4">
      <div role="dialog" aria-label="Paused" className="card deal max-h-full w-[min(470px,94vw)] overflow-auto px-12 py-11" style={{ ["--edge" as string]: "18px" }}>
        <h2 className="font-double text-[44px] leading-none">The film is stopped</h2>
        <div className="mt-6 flex flex-col items-start gap-1 text-[21px]">
          <button autoFocus className="link py-1" onClick={() => game()?.resume()}>
            Carry on
          </button>
          <button className="link py-1" onClick={() => game()?.restart()}>
            Start this reel again
          </button>
          <button className="link py-1" onClick={() => game()?.toTitle()}>
            Back to the title
          </button>
        </div>
        <div className="mt-6 border-t border-black/40 pt-4 text-[18px]">
          <Row label="Look speed">
            <input type="range" min={0.3} max={2.5} step={0.05} value={s.sens} onChange={(e) => set({ sens: Number(e.target.value) })} className="w-40" />
          </Row>
          <Row label="Invert look">
            <input type="checkbox" checked={s.invertY} onChange={(e) => set({ invertY: e.target.checked })} className="h-5 w-5 accent-black" />
          </Row>
          <Row label="Sound">
            <input type="checkbox" checked={!s.muted} onChange={(e) => game()?.setMuted(!e.target.checked)} className="h-5 w-5 accent-black" />
          </Row>
          <Row label="Picture">
            <select value={s.auto ? "auto" : s.tier} onChange={(e) => game()?.setTier(e.target.value as Tier | "auto")} className="border border-black/60 bg-transparent px-2 py-1">
              <option value="auto">Follow the frame rate</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </Row>
        </div>
      </div>
    </div>
  );
}

export function Ending({ game }: G) {
  const phase = useHud((s) => s.phase),
    takes = useHud((s) => s.takes),
    sec = useHud((s) => s.seconds);
  if (phase !== "ending") return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center p-4">
      <div className="card deal max-h-full w-[min(660px,95vw)] overflow-auto px-[clamp(44px,9vw,92px)] py-[clamp(44px,8vh,84px)] text-center" style={{ ["--edge" as string]: "34px" }}>
        <p className="font-double text-[clamp(24px,3.3vw,36px)] leading-[1.22] text-balance">The bees were quiet for a while. Then they carried the key back to the house, and hung it on its nail, and told him.</p>
        <p className="mt-8 text-[18px]">
          Told in {takes} {takes === 1 ? "take" : "takes"}, {Math.floor(sec / 60)} min {sec % 60} s
        </p>
        <button autoFocus className="link mt-6 py-2 text-[21px]" onClick={() => game()?.toTitle()}>
          Run it again
        </button>
      </div>
    </div>
  );
}

export function Fault() {
  const phase = useHud((s) => s.phase),
    error = useHud((s) => s.error);
  if (phase !== "error") return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-ink p-6">
      <div className="card w-[min(480px,94vw)] px-12 py-12 text-center" style={{ ["--edge" as string]: "18px" }}>
        <p className="font-double text-[27px] leading-snug">{error}</p>
        <button className="link mt-5 text-[20px]" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    </div>
  );
}
