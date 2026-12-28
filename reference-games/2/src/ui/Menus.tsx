import type { ReactNode } from 'react';
import type { HudState } from '../game/Game';

export function MenuButton({ children, onClick, primary }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        primary
          ? 'group relative cursor-pointer whitespace-nowrap border border-ember/80 bg-ember/15 px-6 py-3 font-fellsc text-lg tracking-[0.16em] sm:px-8 sm:text-xl sm:tracking-[0.2em] text-tallow shadow-[0_0_30px_rgba(255,140,50,0.25)] transition-colors hover:bg-ember/35'
          : 'cursor-pointer border border-tallow/30 bg-black/30 px-6 py-2 font-fellsc text-base tracking-[0.2em] text-tallow/85 transition-colors hover:border-tallow/70 hover:text-tallow'
      }
    >
      {children}
    </button>
  );
}

export function Loading({ progress }: { progress: number }) {
  const stage = progress < 0.6 ? 'Pouring wax…' : progress < 0.82 ? 'Raising the little village…' : progress < 0.9 ? 'Hanging cobwebs…' : 'Trimming the wicks…';
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-soot font-fell text-tallow">
      <div className="relative mb-8 h-24 w-8">
        <div className="flicker absolute -top-6 left-1/2 h-8 w-4 -translate-x-1/2 rounded-[50%_50%_50%_50%/65%_65%_35%_35%] bg-gradient-to-t from-orange-600 via-amber-300 to-yellow-100 shadow-[0_0_40px_12px_rgba(255,150,50,0.35)]" />
        <div className="absolute bottom-0 left-0 w-full rounded-t-md bg-wax/90" style={{ height: `${30 + progress * 70}%` }} />
      </div>
      <p className="boil text-xl italic">{stage}</p>
      <div className="mt-4 h-px w-64 bg-tallow/15">
        <div className="h-px bg-ember transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

const KEYS: Array<[string, string]> = [
  ['WASD / Arrows', 'move'],
  ['Mouse', 'look'],
  ['Space', 'jump (hold = higher)'],
  ['Shift', 'flare-dash'],
  ['V / C', '1st ⇄ 3rd camera'],
  ['E / Q / R-click', 'hush your flame'],
  ['Esc · M', 'pause · mute'],
];
const TOUCH: Array<[string, string]> = [
  ['Left thumb', 'move'],
  ['Right drag', 'look'],
  ['JUMP · DASH', 'leap & flare'],
  ['HUSH', 'hide your flame'],
  ['CAM', 'switch camera'],
];

export function Title({ onStart, touch }: { onStart: () => void; touch: boolean }) {
  return (
    <div className="absolute inset-0 overflow-y-auto font-fell text-tallow">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(5,4,10,0.9)_0%,rgba(5,4,10,0.6)_32%,rgba(5,4,10,0)_56%)] max-md:bg-[linear-gradient(180deg,rgba(5,4,10,0.85),rgba(5,4,10,0.45))]" />
      <div className="rise relative flex min-h-full max-w-xl flex-col justify-center px-7 py-10 sm:px-14 short:max-w-3xl short:py-3">
        <p className="font-fellsc text-sm tracking-[0.45em] text-moon/80">a stop-motion vigil</p>
        <h1 className="title-shadow boil mt-1 font-fellsc text-[2.9rem] leading-none tracking-wide min-[420px]:text-6xl sm:text-8xl short:text-5xl">
          Gutter<span className="text-ember">light</span>
        </h1>
        <p className="mt-6 max-w-md text-lg leading-relaxed text-tallow/90 short:mt-2 short:max-w-xl short:text-sm short:leading-snug">
          A dead chandler’s miniature village still stands on his workbench. Something in the attic has put on his brass snuffer and is putting the little
          wax people out, one by one.
        </p>
        <p className="mt-3 max-w-md text-lg italic leading-relaxed text-wax short:mt-1 short:max-w-xl short:text-sm short:leading-snug">
          You are <em>Tallow</em>, the last lit wick. Relight the nine vigil lanterns, climb the tower, and ring for morning.
        </p>
        <div className="mt-7 flex items-center gap-5 short:mt-3">
          <MenuButton primary onClick={onStart}>
            Light the wick
          </MenuButton>
          <span className="text-sm italic text-tallow/50">headphones advised</span>
        </div>
        <dl className="mt-8 grid max-w-md grid-cols-[auto_1fr] gap-x-5 gap-y-0.5 border-t border-tallow/15 pt-4 text-sm short:mt-3 short:max-w-xl short:grid-cols-[auto_1fr_auto_1fr] short:pt-2 short:text-xs">
          {(touch ? TOUCH : KEYS).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-fellsc tracking-wider text-wax">{k}</dt>
              <dd className="text-tallow/70">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function Pause({ hud, onResume, onRestart, onTitle, onMute }: { hud: HudState; onResume: () => void; onRestart: () => void; onTitle: () => void; onMute: () => void }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-6 font-fell text-tallow backdrop-blur-[2px]">
      <div className="rise flex w-full max-w-sm flex-col items-center gap-3 border border-tallow/20 bg-soot/85 px-8 py-8">
        <h2 className="font-fellsc text-4xl tracking-widest">Paused</h2>
        <p className="mb-2 text-center italic text-tallow/70">The flame holds its breath.</p>
        <MenuButton primary onClick={onResume}>
          Resume
        </MenuButton>
        <MenuButton onClick={onMute}>{hud.muted ? 'Sound: off' : 'Sound: on'}</MenuButton>
        <MenuButton onClick={onRestart}>Start over</MenuButton>
        <MenuButton onClick={onTitle}>Title</MenuButton>
      </div>
    </div>
  );
}

export function Snuffed({ reason }: { reason: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center font-fell text-tallow">
      <h2 className="rise title-shadow font-fellsc text-6xl tracking-[0.3em] text-moon sm:text-7xl">Snuffed</h2>
      <p className="rise mt-3 text-xl italic text-tallow/80">{reason}</p>
      <p className="boil mt-8 text-sm italic text-wax/70">A spark remembers the last lantern…</p>
    </div>
  );
}

export function Victory({ hud, onAgain, onTitle }: { hud: HudState; onAgain: () => void; onTitle: () => void }) {
  const m = Math.floor(hud.elapsed / 60), s = Math.floor(hud.elapsed % 60);
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-t from-[#1b0f08]/90 via-[#1b0f08]/35 to-transparent p-6 font-fell text-tallow">
      <div className="rise flex max-w-lg flex-col items-center text-center">
        <p className="font-fellsc tracking-[0.45em] text-wax">the bell is rung</p>
        <h2 className="title-shadow font-fellsc text-7xl tracking-[0.25em] sm:text-8xl">Dawn</h2>
        <p className="mt-4 text-lg italic leading-relaxed">
          Light pours through the attic window. The thing in the brass hat folds itself into ash. In every little window, one by one, the wax people wake.
        </p>
        <dl className="mt-6 grid grid-cols-2 gap-x-10 border-y border-tallow/25 py-3 font-fellsc">
          <dt className="text-wax/80">vigil kept</dt>
          <dd>
            {m}:{String(s).padStart(2, '0')}
          </dd>
          <dt className="text-wax/80">times snuffed</dt>
          <dd>{hud.snuffs}</dd>
        </dl>
        <div className="mt-6 flex gap-4">
          <MenuButton primary onClick={onAgain}>
            Keep vigil again
          </MenuButton>
          <MenuButton onClick={onTitle}>Title</MenuButton>
        </div>
      </div>
    </div>
  );
}
