import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Game } from '../game/Game';
import type { Settings, UiState } from '../game/store';
import { Backstamp, MenuCone } from './marks';
import { STAGE } from './text';

type View = 'main' | 'stages' | 'controls' | 'settings';

function Row({ children, onClick, first }: { children: ReactNode; onClick: () => void; first?: boolean }) {
  const r = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (first) r.current?.focus({ preventScroll: true }); }, [first]);
  return <button ref={r} type="button" className="row lift" onClick={onClick}><MenuCone />{children}</button>;
}

function Controls({ touch }: { touch: boolean }) {
  const k: [string, string][] = touch
    ? [['Move', 'Left stick'], ['Look', 'Drag on the right'], ['Jump', 'Jump button, hold for height'], ['Smear dash', 'Dash button, once per jump'], ['Chase or eye view', 'Cam button']]
    : [['Move', 'W A S D or arrows'], ['Look', 'Mouse'], ['Jump', 'Space, hold for height'], ['Smear dash', 'Shift, once per jump'], ['Tiptoe, silent', 'Ctrl or Q'], ['Chase or eye view', 'V or C'], ['Pause', 'Esc']];
  return (
    <div className="lift space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[1.02rem]">
        {k.map(([a, b]) => <div key={a} className="contents"><dt className="text-ash">{a}</dt><dd>{b}</dd></div>)}
      </dl>
      <p className="max-w-[26rem] text-[1.02rem] leading-relaxed">Hold the jump while you dash to smear upward; through your own eyes, you dash where you look. The cones in the corner lean toward the witnesses. The lamp flame leans toward her.</p>
    </div>
  );
}

function SettingsPanel({ s, game }: { s: Settings; game: Game }) {
  const set = (p: Partial<Settings>) => game.applySettings({ ...s, ...p });
  return (
    <div className="lift max-w-[26rem]">
      <label className="field">Volume<input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set({ volume: +e.target.value })} /></label>
      <label className="field">Look speed<input type="range" min={0.3} max={2.5} step={0.05} value={s.sens} onChange={(e) => set({ sens: +e.target.value })} /></label>
      <label className="field">Picture<select value={s.quality} onChange={(e) => set({ quality: +e.target.value })}><option value={-1}>Automatic</option><option value={3}>Finest</option><option value={2}>Fine</option><option value={1}>Lighter</option><option value={0}>Lightest</option></select></label>
      <label className="field">Animate on twos (12 a second)<input type="checkbox" checked={s.twos} onChange={(e) => set({ twos: e.target.checked })} /></label>
      <label className="field">Camera shake<input type="checkbox" checked={s.shake} onChange={(e) => set({ shake: e.target.checked })} /></label>
      <label className="field">Invert look<input type="checkbox" checked={s.invert} onChange={(e) => set({ invert: e.target.checked })} /></label>
    </div>
  );
}

function Stages({ game }: { game: Game }) {
  return (
    <div>
      {STAGE.slice(1).map((g, i) => (
        <button key={g.name} type="button" className="row lift !items-start py-1.5" onClick={() => void game.start(i + 1)}>
          <MenuCone />
          <span><span className="block">{g.name}</span><span className="block font-shop text-[1rem] leading-snug text-ash">{g.def}</span></span>
        </button>
      ))}
    </div>
  );
}

export function Title({ s, game }: { s: UiState; game: Game }) {
  const [v, set] = useState<View>('main');
  return (
    <div className="expose absolute inset-0 flex flex-col justify-end p-[clamp(1.25rem,4vw,3.5rem)] landscape:justify-center">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgb(13_12_11/0.86),transparent_58%)] landscape:bg-[linear-gradient(to_right,rgb(13_12_11/0.82),transparent_52%)]" />
      <div className="relative w-full max-w-[24rem] landscape:max-w-[21.5rem]">
        <h1 className="sr-only">Bone Dry</h1>
        {v === 'main' && (
          <>
            <p className="lift mb-5 font-print text-[1.24rem] italic leading-snug text-balance">She works by feel, in the gaps between frames. You are the one that moved.</p>
            <nav aria-label="Main menu">
              <Row first onClick={() => void game.start(1)}>Begin</Row>
              <Row onClick={() => set('stages')}>Choose a stage</Row>
              <Row onClick={() => set('controls')}>Controls</Row>
              <Row onClick={() => set('settings')}>Settings</Row>
            </nav>
            <p className="lift mt-5 text-[0.98rem] text-ash">A stop-motion horror. Best with headphones.</p>
          </>
        )}
        {v !== 'main' && (
          <>
            <h2 className="lift mb-3 font-print text-[1.9rem]">{v === 'stages' ? 'Choose a stage' : v === 'controls' ? 'Controls' : 'Settings'}</h2>
            {v === 'stages' ? <Stages game={game} /> : v === 'controls' ? <Controls touch={s.touch} /> : <SettingsPanel s={s.settings} game={game} />}
            <div className="mt-4"><Row first onClick={() => set('main')}>Back</Row></div>
          </>
        )}
      </div>
    </div>
  );
}

export function Pause({ s, game }: { s: UiState; game: Game }) {
  const [v, set] = useState<View>('main');
  return (
    <div className="expose absolute inset-0 grid content-center overflow-y-auto bg-soot/70 p-[clamp(1.25rem,6vw,5rem)]" role="dialog" aria-modal="true" aria-label="Paused">
      <div className="w-full max-w-[27rem]">
        <h2 className="mb-4 font-print text-[2.4rem] leading-none">{v === 'main' ? 'Paused' : v === 'controls' ? 'Controls' : 'Settings'}</h2>
        {v === 'main' ? (
          <nav aria-label="Pause menu">
            <Row first onClick={() => game.resume()}>Resume</Row>
            <Row onClick={() => game.retry()}>Back to the last basin</Row>
            <Row onClick={() => set('controls')}>Controls</Row>
            <Row onClick={() => set('settings')}>Settings</Row>
            <Row onClick={() => void game.quit()}>Leave for the title</Row>
          </nav>
        ) : (
          <>{v === 'controls' ? <Controls touch={s.touch} /> : <SettingsPanel s={s.settings} game={game} />}<div className="mt-4"><Row first onClick={() => set('main')}>Back</Row></div></>
        )}
      </div>
    </div>
  );
}

/** Between stages: the state of the clay, defined, while the set is lit. */
export function Card({ s }: { s: UiState }) {
  const g = STAGE[s.stage], boot = s.phase === 'boot' || !g.num;
  return (
    <div className="absolute inset-0 grid place-content-center bg-soot px-6 text-center" role="status">
      {boot ? <p className="font-print text-[1.6rem] italic text-ash">Wedging the clay</p> : (
        <div key={s.stage} className="expose">
          <p className="font-print text-[1.5rem] text-ash">{g.num}</p>
          <h2 className="font-print text-[clamp(3rem,9vw,6.4rem)] leading-[1.02]">{g.name}</h2>
          <p className="mt-3 font-print text-[clamp(1.15rem,2.6vw,1.55rem)] italic text-ash text-balance">{g.def}</p>
        </div>
      )}
      <svg className="mx-auto mt-9" width="96" height="34" viewBox="0 0 66 35" role="progressbar" aria-valuenow={Math.round(s.load * 100)} aria-label="Loading">
        <path d="M3 29.5 H63 L60.5 34 H5.5 Z" fill="var(--color-ash)" />
        {[0, 1, 2].map((i) => { const k = Math.min(1, Math.max(0, s.load * 3 - i)); return <g key={i} transform={`translate(${8 + i * 20} 3.2)`}><path d="M5.2 1.2 L10.2 26 L1 26 Z" fill="none" stroke="var(--color-ash)" strokeWidth="1.5" /><path d="M5.2 1.2 L10.2 26 L1 26 Z" fill="var(--color-kiln)" style={{ clipPath: `inset(${(1 - k) * 100}% 0 0 0)` }} /></g>; })}
      </svg>
    </div>
  );
}

export function Ending({ s, game }: { s: UiState; game: Game }) {
  const L = ['', 'She held you up to the weather, and she let you go.', 'The kiln was found cold in the morning. There was a little clay in the gutter.'];
  const e = s.endStep;
  return (
    <div className="absolute inset-0">
      {(e === 1 || e === 2) && <p key={e} role="status" className="expose lift absolute inset-x-6 bottom-[14%] mx-auto max-w-2xl text-center font-print text-[clamp(1.35rem,3vw,2rem)] italic leading-snug text-balance">{L[e]}</p>}
      {e >= 3 && (
        <div className="expose absolute inset-0 grid place-content-center justify-items-center gap-8 bg-soot/82 px-6 text-center">
          <p className="font-print text-[clamp(2.4rem,8vw,5.6rem)] leading-none"><span>Pell</span><span className={e >= 4 ? 'wash inline-block' : 'inline-block'}>&nbsp;&amp; Daughter</span></p>
          {e >= 5 && (
            <div className="expose grid justify-items-center gap-6">
              <Backstamp level={1} tick={0} size={92} label={false} />
              <div className="w-56"><Row first onClick={() => void game.quit()}>Back to the title</Row></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
