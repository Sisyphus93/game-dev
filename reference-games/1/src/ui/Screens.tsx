import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Game } from '../game/game';
import { hud, useHud } from '../game/store';
import { STAGES } from '../game/stages';
import { Odontogram, word } from './Chart';

/* ------------------------------------------------------------------ parts */

export function Btn({ children, onClick, quiet, auto }: { children: ReactNode; onClick: () => void; quiet?: boolean; auto?: boolean }) {
  return (
    <button autoFocus={auto} onClick={onClick} className={`group relative w-fit py-1.5 text-left text-[#ece3cc] ${quiet ? 'text-[19px] opacity-85 hover:opacity-100' : 'text-[27px]'}`}>
      {children}
      <svg className="absolute -bottom-0.5 left-0 h-2 w-full origin-left scale-x-0 transition-transform duration-200 group-hover:scale-x-100 group-focus-visible:scale-x-100" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden><path className="boil" d="M1 5C22 2 40 7 61 4S90 3 99 5" fill="none" stroke="#d8352b" strokeWidth="2.6" vectorEffect="non-scaling-stroke" /></svg>
    </button>
  );
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="grid grid-cols-[9.500rem_1fr] items-center gap-4 text-[18px]">
      {label}
      <input type="range" className="thread" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </label>
  );
}

export function Settings({ game }: { game: Game }) {
  const s = useHud((q) => q);
  const row = 'grid grid-cols-[9.500rem_1fr] items-center gap-4 text-[18px]';
  const opt = (on: boolean) => `border-b-2 pb-0.5 ${on ? 'border-[#d8352b]' : 'border-transparent opacity-60 hover:opacity-100'}`;
  return (
    <div className="flex max-w-md flex-col gap-3 text-[#ece3cc]">
      <Slider label="Volume" min={0} max={1} step={0.05} value={s.volume} onChange={(v) => { hud.set({ volume: v }); game.sound.setVolume(v); }} />
      <Slider label="Look speed" min={0.3} max={2.5} step={0.1} value={s.sens} onChange={(v) => hud.set({ sens: v })} />
      <div className={row}><span>Picture</span><span className="flex gap-5">{['Light', 'Medium', 'Full'].map((n, i) => <button key={n} aria-pressed={s.tier === i} className={opt(s.tier === i)} onClick={() => game.setTier(i as 0 | 1 | 2)}>{n}</button>)}</span></div>
      <div className={row}><span>Camera shake</span><span className="flex gap-5"><button aria-pressed={s.shake} className={opt(s.shake)} onClick={() => hud.set({ shake: true })}>On</button><button aria-pressed={!s.shake} className={opt(!s.shake)} onClick={() => hud.set({ shake: false })}>Reduced</button></span></div>
      <div className={row}><span>Vertical look</span><span className="flex gap-5"><button aria-pressed={!s.invert} className={opt(!s.invert)} onClick={() => hud.set({ invert: false })}>Normal</button><button aria-pressed={s.invert} className={opt(s.invert)} onClick={() => hud.set({ invert: true })}>Inverted</button></span></div>
    </div>
  );
}

const KEYS: [string, string][] = [['W A S D', 'walk'], ['Mouse', 'look'], ['Space', 'jump'], ['Shift', 'dash'], ['V', 'first or third person'], ['Esc', 'pause']];
const TOUCH: [string, string][] = [['Left thumb', 'walk'], ['Right thumb', 'look'], ['JUMP', 'hold to go further'], ['DASH', 'also in the air']];
export function Controls() {
  const touch = useHud((s) => s.touch);
  return (
    <dl className="grid w-fit grid-cols-[auto_auto] gap-x-5 gap-y-1 text-[17px] text-[#ece3cc]">
      {(touch ? TOUCH : KEYS).map(([k, v]) => <div key={k} className="contents"><dt className="font-[Federo] tracking-wide">{k}</dt><dd className="italic opacity-80">{v}</dd></div>)}
    </dl>
  );
}

/* ------------------------------------------------------------------ title */

const WORD = 'DECIDUOUS'.split('');
/** Hang heights follow an upper arch seen from the front: the centrals sit lowest. */
const HANG = [0.1, 0.17, 0.23, 0.27, 0.29, 0.275, 0.235, 0.175, 0.105];

export function Title({ game }: { game: Game }) {
  const phase = useHud((s) => s.phase), best = useHud((s) => s.best);
  const [opts, setOpts] = useState(false), [going, setGoing] = useState(false);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const body = useRef(WORD.map((_, i) => ({ a: (i % 2 ? 1 : -1) * 0.05, v: 0, y: 0, vy: 0, r: 0, vr: 0, loose: false })));
  const live = phase === 'title';

  useEffect(() => {
    if (!live) return;
    setGoing(false);
    body.current.forEach((b) => Object.assign(b, { y: 0, vy: 0, r: 0, vr: 0, loose: false }));
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, last = performance.now(), acc = 0, t = 0;
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      acc = Math.min(0.2, acc + (now - last) / 1000); last = now;
      if (acc < 1 / 24) return;
      while (acc >= 1 / 24) {
        acc -= 1 / 24; t += 1 / 24;
        body.current.forEach((b, i) => {
          if (!still) b.v += (-b.a * 19 - b.v * 0.55 + Math.sin(t * 0.9 + i * 1.3) * 0.16 + Math.sin(t * 2.3 + i * 2.1) * 0.07) / 24;
          b.a += b.v / 24;
          if (b.loose) { b.vy += innerHeight * 3.4 / 24; b.y += b.vy / 24; b.r += b.vr / 24; }
        });
      }
      els.current.forEach((el, i) => {
        if (!el) return;
        const b = body.current[i];
        el.style.transform = `rotate(${b.a.toFixed(4)}rad)`;
        const g = el.lastElementChild as HTMLElement, l = el.firstElementChild as HTMLElement;
        g.style.transform = b.loose ? `translateY(${b.y.toFixed(1)}px) rotate(${b.r.toFixed(3)}rad)` : '';
        l.style.transform = b.loose ? `scaleY(${Math.max(0, 1 - b.y / 160).toFixed(3)})` : '';
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [live]);

  if (!live) return null;
  const begin = () => {
    if (going) return;
    setGoing(true);
    game.sound.wake();
    if (!hud.get().touch) game.input.lock();
    const order = [4, 2, 7, 0, 5, 8, 1, 6, 3];
    order.forEach((i, k) => setTimeout(() => { const b = body.current[i]; b.loose = true; b.vr = (Math.random() - 0.5) * 7; game.noise('clack', undefined, 2.2); }, 60 + k * 75));
    setTimeout(() => game.start(), 1080);
  };
  return (
    <main className="absolute inset-0 overflow-hidden text-[#ece3cc]">
      <h1 className="sr-only">Deciduous</h1>
      <div aria-hidden className="absolute inset-x-0 top-0 h-full">
        {WORD.map((c, i) => (
          <div key={i} ref={(el) => { els.current[i] = el; }} className="absolute top-0 flex origin-top flex-col items-center" style={{ left: `${2.2 + i * 10.75}%`, width: '9.6%' }}
            onPointerEnter={(e) => { body.current[i].v += e.movementX >= 0 ? -0.7 : 0.7; }}>
            <i className="block w-[2px] origin-top bg-[#c4251d]" style={{ height: `calc(${HANG[i]} * min(62vh, 66vw))` }} />
            <span className="tooth-type block text-center">{c}</span>
          </div>
        ))}
      </div>
      <div className={`absolute bottom-[max(6vh,28px)] left-[max(6vw,24px)] flex max-w-[34rem] flex-col transition-opacity duration-300 ${going ? 'opacity-0' : ''}`}>
        <p className="text-[clamp(24px,2.5vw,38px)] leading-[1.18]">She has nineteen.<br />You are the twentieth.</p>
        {opts ? (
          <div className="mt-6 flex flex-col gap-5"><Settings game={game} /><Btn quiet onClick={() => setOpts(false)}>Done</Btn></div>
        ) : (
          <>
            <div className="mt-6"><Controls /></div>
            <button autoFocus onClick={begin} className="pull group mt-7 flex w-fit items-center gap-4 text-[29px]">
              <svg viewBox="0 0 74 40" className="h-10 w-[74px] transition-transform duration-150 group-hover:-translate-x-1.5" aria-hidden><path className="boil" d="M74 20C60 17 52 24 38 20" fill="none" stroke="#d8352b" strokeWidth="3" strokeLinecap="round" /><circle cx="21" cy="20" r="15" fill="none" stroke="#c79a4e" strokeWidth="4.500" /><circle cx="21" cy="20" r="15" fill="none" stroke="#f0d493" strokeWidth="1.2" strokeDasharray="20 80" /></svg>
              Pull the thread
            </button>
            <div className="mt-3 flex items-baseline gap-7"><Btn quiet onClick={() => setOpts(true)}>Settings</Btn>{best > 0 && <span className="text-[17px] italic opacity-75">Most teeth taken from her: {word(best)}</span>}</div>
          </>
        )}
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ between stages */

export function Boot() {
  const phase = useHud((s) => s.phase), load = useHud((s) => s.load), label = useHud((s) => s.loadLabel), error = useHud((s) => s.error);
  if (error) return (
    <div className="absolute inset-0 grid place-items-center bg-[#070a08] p-8 text-[#ece3cc]"><div className="max-w-md"><p className="text-[28px]">The lamp will not light.</p><p className="mt-3 text-[18px] leading-relaxed opacity-85">{error} Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration turned on.</p></div></div>
  );
  if (phase !== 'boot') return null;
  return (
    <div className="absolute inset-0 bg-[#070a08] text-[#ece3cc]" role="status">
      <div className="absolute left-0 top-[62%] h-[2px] bg-[#c4251d] transition-[width] duration-300" style={{ width: `${load * 100}%` }} />
      <p className="absolute left-[max(6vw,24px)] top-[calc(62%+18px)] text-[19px] italic">{label}</p>
    </div>
  );
}

export function Card() {
  const phase = useHud((s) => s.phase), i = useHud((s) => s.stage), load = useHud((s) => s.load);
  if (phase !== 'card') return null;
  const d = STAGES[i];
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#050706] text-[#ece3cc]" role="status">
      <div className="card-in absolute bottom-[34%] left-[max(9vw,24px)] max-w-[44rem]">
        <p className="font-[Federo] text-[clamp(52px,9vw,136px)] leading-[0.95]"><span className="text-[#c4251d]">{d.roman}</span>{' '}{d.name}</p>
        <p className="mt-5 max-w-[30rem] text-[clamp(19px,1.9vw,26px)] italic leading-snug">{d.line}</p>
      </div>
      <div className="absolute left-0 top-[78%] h-[2px] bg-[#c4251d] transition-[width] duration-200" style={{ width: `${Math.max(9, load * 100)}%` }} />
    </div>
  );
}

export function Dead() {
  const phase = useHud((s) => s.phase);
  if (phase !== 'dead') return null;
  return <div className="pointer-events-none absolute inset-0 grid place-items-center"><p className="twenty text-[clamp(40px,7vw,104px)] text-[#ece3cc]">She has twenty.</p></div>;
}

export function Paused({ game }: { game: Game }) {
  const phase = useHud((s) => s.phase), freed = useHud((s) => s.freed);
  if (phase !== 'paused') return null;
  return (
    <div className="absolute inset-0 overflow-y-auto bg-black/72 text-[#ece3cc]">
      <div className="flex min-h-full flex-wrap items-center gap-x-[9vw] gap-y-10 px-[max(9vw,24px)] py-10">
        <div>
          <p className="mb-5 font-[Federo] text-[clamp(44px,5.500vw,80px)] leading-none">Held</p>
          <div className="flex flex-col gap-1"><Btn auto onClick={() => game.resume()}>Keep walking</Btn><Btn onClick={() => game.retry()}>Back to the last doorknob</Btn><Btn onClick={() => void game.quit()}>Leave the drawer</Btn></div>
          <div className="mt-9"><Settings game={game} /></div>
        </div>
        <div className="flex flex-col items-center gap-6"><Odontogram freed={freed} size={300} /><Controls /></div>
      </div>
    </div>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)} min ${String(Math.floor(s % 60)).padStart(2, '0')} s`;

export function Ending({ game }: { game: Game }) {
  const phase = useHud((s) => s.phase), freed = useHud((s) => s.freed), pulls = useHud((s) => s.pulls), sec = useHud((s) => s.seconds);
  if (phase !== 'ending') return null;
  const left = 19 - freed.length;
  return (
    <main className="absolute inset-0 overflow-y-auto bg-[#050706] text-[#ece3cc]">
      <div className="card-in flex min-h-full flex-wrap items-center gap-x-[8vw] gap-y-10 px-[max(8vw,24px)] py-12">
        <div className="max-w-[36rem]">
          <h1 className="font-[Federo] text-[clamp(46px,7vw,108px)] leading-[0.98]">She has {word(left)}.</h1>
          <p className="mt-6 text-[clamp(18px,1.55vw,23px)] leading-relaxed">
            {left === 0
              ? 'In the morning there is a coin under the pillow and nobody in the house can say who left it. The child runs a tongue along the gap. Under the gum, something much bigger has already started to climb.'
              : 'You are out. The others are still in the dark, lined up by size, holding up a smile. She can wait. There is always another child, and they always come loose.'}
          </p>
          <p className="mt-6 text-[18px] italic opacity-85">{freed.length === 1 ? 'One ligature' : `${word(freed.length)[0].toUpperCase()}${word(freed.length).slice(1)} ligatures`} cut in {clock(sec)}. {pulls === 0 ? 'The door never had to slam.' : `The door slammed for you ${pulls === 1 ? 'once' : pulls === 2 ? 'twice' : `${word(Math.min(20, pulls))}${pulls > 20 ? ' times and more' : ' times'}`}.`}</p>
          <div className="mt-8 flex flex-wrap gap-x-10 gap-y-2"><Btn auto onClick={() => game.start()}>Go back for {left === 0 ? 'another' : 'the rest'}</Btn><Btn onClick={() => void game.quit()}>Close the drawer</Btn></div>
        </div>
        <Odontogram freed={freed} size={380} />
      </div>
    </main>
  );
}
