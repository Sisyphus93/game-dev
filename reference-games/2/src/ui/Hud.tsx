import type { HudState } from '../game/Game';
import { cn } from '../utils/cn';

const ROMAN = ['I', 'II', 'III'];

function Flame({ className, cold = false }: { className?: string; cold?: boolean }) {
  return (
    <svg viewBox="0 0 24 32" className={cn('flicker', className)} aria-hidden>
      <path d="M12 1C13 8 21 12 21 21a9 9 0 0 1-18 0C3 15 7 13 8 8c2 2 3 4 3 6 2-3 2-8 1-13Z" fill={cold ? '#7fb2ff' : '#ff8a2a'} />
      <path d="M12 13c1 4 5 6 5 10a5 5 0 0 1-10 0c0-3 3-5 3-8 1 1 2 2 2-2Z" fill={cold ? '#dcebff' : '#ffd27a'} />
    </svg>
  );
}

/** The candle that *is* your health: it melts as wax drains. */
function WaxGauge({ wax, hushing }: { wax: number; hushing: boolean }) {
  const h = 16 + (Math.max(0, wax) / 100) * 64;
  const top = 96 - h;
  const low = wax < 25;
  return (
    <div className="relative h-32 w-12">
      <div className="absolute left-1/2 -translate-x-1/2" style={{ top: `${((top - 30) / 112) * 100}%` }}>
        <Flame className={cn('h-8 w-6 drop-shadow-[0_0_10px_rgba(255,150,50,0.8)]', hushing && 'scale-50 opacity-70')} />
      </div>
      <svg viewBox="0 0 48 112" className="boil absolute inset-0 h-full w-full overflow-visible">
        <line x1="24" y1={top - 1} x2="25" y2={top - 6} stroke="#1a120c" strokeWidth="2" />
        <path
          d={`M11 ${top + 3} Q14 ${top - 2} 19 ${top + 1} Q24 ${top + 4} 30 ${top} Q36 ${top - 1} 37 ${top + 4} L37 96 L11 96 Z`}
          fill={low ? '#b98b6a' : '#e9d2a2'}
        />
        <path d={`M13 ${top + 2} v${Math.min(h - 6, 20)} a3 3 0 0 0 6 0 v-${Math.min(h - 8, 16)} Z`} fill="#f6e6c2" />
        <path d={`M31 ${top + 2} v${Math.min(h - 6, 11)} a2.5 2.5 0 0 0 5 0 v-${Math.min(h - 8, 8)} Z`} fill="#f6e6c2" />
        <rect x="30" y={top + 4} width="7" height={Math.max(0, 92 - top)} fill="#000" opacity="0.14" />
        <path d="M4 96 H44 L39 104 H9 Z" fill="#8a6a34" />
        <path d="M4 96 H44" stroke="#d9b56a" strokeWidth="2" />
      </svg>
    </div>
  );
}

function Lanterns({ lit, stage }: { lit: boolean[]; stage: number }) {
  return (
    <div className="flex items-center gap-3">
      {[0, 1, 2].map((s) => (
        <div key={s} className={cn('flex gap-1 rounded-sm border px-1.5 py-1', s === stage ? 'border-wax/50 bg-black/35' : 'border-white/10 bg-black/20 opacity-60')}>
          {[0, 1, 2].map((i) => {
            const on = lit[s * 3 + i];
            return (
              <svg key={i} viewBox="0 0 20 28" className="h-6 w-4" aria-label={on ? 'lit lantern' : 'unlit lantern'}>
                <path d="M10 1v3M5 7 10 4l5 3M5 7h10l1.5 16h-13L5 7Zm-2 18h14" fill="none" stroke={on ? '#e8c989' : '#6b6a75'} strokeWidth="1.5" />
                {on ? (
                  <path className="flicker" d="M10 10c1 3 4 4 4 8a4 4 0 0 1-8 0c0-3 2-3 2.5-5 .8.8 1 1.5 1 2 .7-1 .8-3 .5-5Z" fill="#ffab45" />
                ) : (
                  <path d="M10 15v5" stroke="#6b6a75" strokeWidth="1.5" />
                )}
              </svg>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Watching-eye indicator that points toward the Snuffer and opens with suspicion. */
function Watcher({ hud }: { hud: HudState }) {
  const awake = !['dormant', 'gone', 'dissolve'].includes(hud.snufferState);
  const hunting = hud.snufferState === 'hunt' || hud.snufferState === 'windup' || hud.snufferState === 'slam';
  const s = hunting ? 1 : Math.min(1, hud.suspicion);
  const vis = awake ? Math.max(s > 0.04 ? 0.35 + s * 0.65 : 0, hud.dread > 0.25 ? 0.3 : 0) : 0;
  const a = hud.snufferAngle;
  const open = 0.15 + s * 0.85;
  const color = hunting ? '#ff5a48' : s > 0.35 ? '#dfe9ff' : '#8ea6c9';
  return (
    <div
      className="absolute left-1/2 top-1/2 transition-opacity duration-300"
      style={{ opacity: vis, transform: `translate(-50%,-50%) translate(${Math.sin(a) * 30}vmin, ${-Math.cos(a) * 19}vmin)` }}
    >
      <div className="boil flex flex-col items-center">
        <svg viewBox="-30 -20 60 40" className="h-10 w-16">
          <path d={`M-24 0 Q0 ${-18 * open} 24 0 Q0 ${18 * open} -24 0 Z`} fill="rgba(0,0,0,0.65)" stroke={color} strokeWidth="2" />
          <circle r={5.5 * open} fill={color} />
        </svg>
        <div className="h-1 w-14 overflow-hidden rounded bg-black/60">
          <div className="h-full" style={{ width: `${s * 100}%`, background: color }} />
        </div>
        {hunting && <span className="hud-shadow mt-1 font-fellsc text-sm tracking-widest text-red-300">it sees you</span>}
      </div>
    </div>
  );
}

function Telemetry({ hud }: { hud: HudState }) {
  const first = hud.camMode === 'first';
  return (
    <div className="hud-shadow w-44 border-r-2 border-wax/60 pr-3 text-right font-mono text-[11px] leading-relaxed text-moon/90">
      <div className="flex items-center justify-end gap-2 font-fellsc text-base tracking-wider text-tallow">
        <span className={cn('inline-block h-2 w-2 rounded-full', first ? 'bg-ember' : 'bg-red-500')} />
        {first ? 'Eye · 1st person' : 'Orbit · 3rd person'}
      </div>
      <div>
        {Math.round(hud.focal)}mm · T{hud.fstop.toFixed(1)} · 65mm LF
      </div>
      <div>AF ◎ {(hud.focus * 0.1).toFixed(2)} m</div>
      <div>
        FRM {String(hud.frame).padStart(5, '0')} · 12 fps
      </div>
    </div>
  );
}

export default function Hud({ hud, touch }: { hud: HudState; touch: boolean }) {
  const first = hud.camMode === 'first';
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden font-fell text-tallow">
      {/* viewfinder corners */}
      {['left-3 top-3 border-l border-t', 'right-3 top-3 border-r border-t', 'left-3 bottom-3 border-l border-b', 'right-3 bottom-3 border-r border-b'].map((c) => (
        <div key={c} className={cn('absolute h-6 w-6 border-tallow/35', c)} />
      ))}

      <div className="absolute left-4 top-4 flex items-start gap-3 sm:left-7 sm:top-6">
        <div className="scale-[0.8] origin-top-left sm:scale-100">
          <WaxGauge wax={hud.wax} hushing={hud.hushing} />
        </div>
        <div className="hud-shadow -ml-2 mt-10 space-y-1 sm:ml-0">
          <div className="font-fellsc text-xs tracking-[0.25em] text-wax/80">wax</div>
          <div className={cn('text-2xl leading-none', hud.wax < 25 && 'text-red-300')}>{Math.ceil(hud.wax)}</div>
          <div className="flex items-center gap-1.5 pt-1 text-xs">
            <span className={cn('inline-block h-2.5 w-2.5 rotate-45 border border-ember', hud.dashReady && 'bg-ember shadow-[0_0_8px_#ff9a3c]')} />
            <span className={hud.dashReady ? 'text-tallow' : 'text-tallow/40'}>flare</span>
          </div>
          {hud.hushing && <div className="font-fellsc text-xs tracking-widest text-moon">hushed</div>}
        </div>
      </div>

      <div className="absolute left-1/2 top-3 flex -translate-x-1/2 flex-col items-center gap-1.5 max-md:top-[9.5rem] sm:top-5">
        <div className="hud-shadow whitespace-nowrap font-fellsc text-base tracking-[0.14em] lg:text-xl xl:text-2xl xl:tracking-[0.18em]">
          {ROMAN[hud.stage]} · {hud.stageName}
        </div>
        <Lanterns lit={hud.lanterns} stage={hud.stage} />
        <div className="hud-shadow whitespace-nowrap text-sm italic text-tallow/85">{hud.objective}</div>
      </div>

      <div className={cn('absolute right-4 top-4 sm:right-7 sm:top-6', touch && 'origin-top-right scale-90')}>
        <Telemetry hud={hud} />
        {!touch && (
          <div className="hud-shadow mt-2 pr-3 text-right text-xs italic text-tallow/50">
            V camera · E hush · M {hud.muted ? 'unmute' : 'mute'} · Esc pause
          </div>
        )}
      </div>

      {hud.marker && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-100 ease-linear"
          style={{ left: `${Math.min(hud.marker.x, touch ? 0.8 : 1) * 100}%`, top: `${hud.marker.y * 100}%` }}
        >
          <div className={cn('flex flex-col items-center', hud.marker.edge ? 'opacity-90' : 'opacity-70')}>
            <div className="flex h-7 w-7 rotate-45 items-center justify-center border border-wax/80 bg-black/30">
              <Flame className="h-4 w-3 -rotate-45" />
            </div>
            <span className="hud-shadow mt-2 font-mono text-[10px] text-wax">{(hud.marker.dist * 0.1).toFixed(1)} m</span>
          </div>
        </div>
      )}

      <Watcher hud={hud} />

      {first && (
        <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-tallow/70" />
      )}

      {hud.subtitle && (
        <div key={hud.subtitleKey} className={cn('rise absolute inset-x-0 bottom-[12%] flex justify-center px-6', touch && 'max-md:bottom-[27%] md:bottom-[30%] md:px-48 short:bottom-auto short:top-[30%]')}>
          <p className="hud-shadow max-w-2xl text-center text-base italic leading-snug text-tallow sm:text-xl short:text-base">{hud.subtitle}</p>
        </div>
      )}

      {hud.hint && (
        <div className={cn('absolute inset-x-0 bottom-6 flex justify-center px-6', touch && 'max-md:bottom-auto max-md:top-[16.5rem] md:px-60')}>
          <div key={hud.hint} className="rise border-y border-wax/35 bg-black/45 px-4 py-1.5 text-center text-sm text-tallow/95 sm:text-base short:py-1 short:text-sm">
            {hud.hint}
          </div>
        </div>
      )}

      {!touch && !hud.locked && !hud.dawn && (
        <div className="absolute inset-x-0 bottom-20 flex justify-center">
          <span className="hud-shadow font-fellsc text-sm tracking-widest text-moon/80">click to look with the mouse · or drag</span>
        </div>
      )}
    </div>
  );
}
