import { Fragment, useRef, type PointerEvent as RPointer, type ReactNode } from 'react';
import type { Game } from '../game/Game';
import { LENS } from '../game/core/camera';
import type { UiState } from '../game/store';
import type { Harm } from '../game/types';
import { Backstamp, ConePack, ThumbMeter } from './marks';
import { STAGE } from './text';

const KEYS: Record<string, [string, string]> = { move: ['W A S D', 'Left stick'], look: ['Mouse', 'Drag'], jump: ['Space', 'Jump'], dash: ['Shift', 'Dash'], cam: ['V', 'Cam'] };
/** swap {tokens} for whichever control the player actually has */
export function withKeys(t: string, touch: boolean): ReactNode {
  return t.split(/(\{\w+\})/).map((p, i) => { const m = /^\{(\w+)\}$/.exec(p); return m ? <kbd key={i}>{KEYS[m[1]][touch ? 1 : 0]}</kbd> : <Fragment key={i}>{p}</Fragment>; });
}

const DEATH: Record<Harm, string> = {
  press: 'She pressed too hard.', slip: 'The slip took you back.', fall: 'Too far to fall, for something so thin.', dry: 'Bone dry. You cracked where you stood.',
  heat: 'Bone dry. You cracked where you stood.', drink: 'They drank you dry.', fire: 'Fired. You would have kept for a thousand years.',
};

export function Hud({ s, game }: { s: UiState; game: Game }) {
  const lens = LENS[s.cam], n = s.cones.filter(Boolean).length, t = s.touch;
  const mood = s.hunting ? 'She has you. Move, then keep still.' : s.attention > 0.5 ? 'She is listening.' : '';
  const dry = s.moisture <= 0;
  return (
    <div className="pointer-events-none absolute inset-0 p-[max(1rem,env(safe-area-inset-top))_max(1.1rem,env(safe-area-inset-right))_max(1rem,env(safe-area-inset-bottom))_max(1.1rem,env(safe-area-inset-left))] select-none">
      <div className="relative h-full w-full">
        <div className={`absolute left-0 top-0 flex items-center gap-3 ${t ? 'pl-[5.4rem]' : ''}`}>
          <ConePack cones={s.cones} lean={s.lean} size={t ? 28 : 34} />
          <div className="lift leading-tight">
            <p className="font-print text-[1.18rem]">{STAGE[s.stage]?.name}</p>
            <p className="text-[0.95rem] text-ash">{n === 3 ? 'All three have spoken' : `Witnesses ${n} of 3`}</p>
          </div>
        </div>

        <button type="button" onClick={() => game.input.press('cam')} className="tap lift pointer-events-auto absolute right-0 top-0 flex min-h-11 items-center gap-3 text-right leading-tight" aria-label={`Camera: ${lens.label}. Switch view`}>
          <span>
            <span className="block text-[1.02rem] font-semibold">{lens.label}{t ? '' : <kbd className="ml-2 !font-semibold">V</kbd>}</span>
            <span className="block text-[0.95rem] tabular-nums text-ash">{lens.f} mm &nbsp;T{lens.T} &nbsp;{s.focus.toFixed(s.focus < 10 ? 1 : 0)} cm</span>
          </span>
          <svg className="lift" width="46" height="30" viewBox="0 0 46 30" aria-hidden="true" fill="none" stroke="var(--color-bone)" strokeWidth="1.7">
            <rect x="1.5" y="1.5" width="43" height="27" rx="2" />
            {s.cam === 'chase'
              ? <><circle cx="23" cy="12.6" r="3.7" /><path d="M16.8 25.4 c0 -9 12.4 -9 12.4 0" /></>
              : <><path d="M10 15 C16 6.4 30 6.4 36 15 C30 23.6 16 23.6 10 15 Z" /><circle cx="23" cy="15" r="3.6" fill="var(--color-bone)" /></>}
          </svg>
        </button>

        <div className={`absolute ${t ? 'left-0 top-0' : 'bottom-0 left-0'}`}>
          <Backstamp level={s.moisture} tick={s.tick} size={t ? 74 : 116} />
          {dry && !t && <p className="lift absolute bottom-3 left-[8.2rem] w-52 text-[1rem] font-semibold text-kiln">Bone dry. Find water before you crack.</p>}
        </div>
        <div className={`absolute flex items-center gap-3 ${t ? 'left-1/2 top-14 -translate-x-1/2' : 'bottom-0 right-0'} ${s.attention > 0.08 || !t ? '' : 'opacity-0'}`}>
          <p className={`lift max-w-44 text-right text-[1rem] leading-snug ${s.hunting ? 'font-semibold text-kiln' : 'text-bone'}`}>{mood}</p>
          <ThumbMeter k={s.attention} hot={s.hunting} size={t ? 44 : 66} />
        </div>

        {s.line && s.phase === 'play' && (
          <div key={s.line.id} role="status" className={`expose lift absolute inset-x-0 mx-auto text-center text-balance ${t ? 'bottom-[46%] max-w-[24rem]' : 'bottom-6 max-w-[33rem]'}`}>
            {s.line.kind === 'witness' ? <p className="font-print text-[1.5rem] italic leading-snug">{s.line.text}</p> : <p className="text-[1.08rem] leading-relaxed">{withKeys(s.line.text, t)}</p>}
          </div>
        )}
        {s.phase === 'dead' && s.dead && (
          <div role="status" className="expose lift absolute inset-x-0 top-[38%] mx-auto max-w-xl text-center">
            <p className="font-print text-[clamp(1.6rem,4vw,2.5rem)] leading-tight text-balance">{DEATH[s.dead]}</p>
            <p className="mt-3 text-[1.05rem] text-ash">Number six, again.</p>
          </div>
        )}
      </div>
      {t && s.phase === 'play' && <TouchPads game={game} />}
    </div>
  );
}

/** Left half: floating stick. Right half: drag to look. Buttons sit under the right thumb. */
function TouchPads({ game }: { game: Game }) {
  const knob = useRef<HTMLDivElement>(null), base = useRef<HTMLDivElement>(null), org = useRef<[number, number] | null>(null), look = useRef<[number, number] | null>(null);
  const R = 52;
  const place = (x: number, y: number) => { if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`; };
  const down = (e: RPointer) => { e.currentTarget.setPointerCapture(e.pointerId); org.current = [e.clientX, e.clientY]; const b = base.current; if (b) { b.style.left = `${e.clientX}px`; b.style.top = `${e.clientY}px`; b.style.opacity = '1'; } };
  const move = (e: RPointer) => { const o = org.current; if (!o) return; let x = e.clientX - o[0], y = e.clientY - o[1]; const l = Math.hypot(x, y); if (l > R) { x *= R / l; y *= R / l; } place(x, y); game.input.stick.x = x / R; game.input.stick.y = -y / R; };
  const up = () => { org.current = null; place(0, 0); game.input.stick.x = game.input.stick.y = 0; if (base.current) base.current.style.opacity = '0.45'; };
  const lm = (e: RPointer) => { const l = look.current; if (!l) return; game.input.look((e.clientX - l[0]) * 0.0052, (e.clientY - l[1]) * 0.0046); look.current = [e.clientX, e.clientY]; };
  const btn = 'tap pointer-events-auto absolute grid place-items-center rounded-full border-2 border-bone/70 bg-soot/35 font-semibold text-bone active:bg-celadon/60 touch-none';
  return (
    <>
      <div className="pointer-events-auto absolute bottom-0 left-0 h-[68%] w-[46%] touch-none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Move" role="application" />
      <div className="pointer-events-auto absolute bottom-0 right-0 h-[80%] w-[54%] touch-none" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); look.current = [e.clientX, e.clientY]; }} onPointerMove={lm} onPointerUp={() => { look.current = null; }} onPointerCancel={() => { look.current = null; }} aria-label="Look" role="application" />
      <div ref={base} className="absolute left-[5.6rem] top-[calc(100%-7.4rem)] -ml-[52px] -mt-[52px] h-[104px] w-[104px] rounded-full border-2 border-bone/60 opacity-45"><div ref={knob} className="absolute left-1/2 top-1/2 -ml-6 -mt-6 h-12 w-12 rounded-full bg-bone/70" /></div>
      <button type="button" className={`${btn} bottom-7 right-5 h-[5.2rem] w-[5.2rem] text-[1.05rem]`} onPointerDown={() => { game.input.touchJump = true; game.input.press('jump'); }} onPointerUp={() => { game.input.touchJump = false; }} onPointerCancel={() => { game.input.touchJump = false; }}>Jump</button>
      <button type="button" className={`${btn} bottom-[7.6rem] right-[5.4rem] h-16 w-16 text-[0.98rem]`} onPointerDown={() => game.input.press('dash')}>Dash</button>
      <button type="button" className={`${btn} bottom-[9.6rem] right-4 h-12 w-12 text-[0.92rem]`} onPointerDown={() => game.input.press('cam')}>Cam</button>
      <button type="button" className={`${btn} bottom-7 right-[7.4rem] h-11 w-11`} onClick={() => game.pause()} aria-label="Pause"><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M2 1 V15 M12 1 V15" stroke="currentColor" strokeWidth="3" /></svg></button>
    </>
  );
}
