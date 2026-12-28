import type { Game } from '../game/game';
import { useHud } from '../game/store';
import { Odontogram, Section } from './Chart';

/** The thread from the first knob to the door, with everyone who is on it. */
function Thread({ compact }: { compact: boolean }) {
  const u = useHud((s) => s.progress), knobs = useHud((s) => s.knobs), at = useHud((s) => s.knob), her = useHud((s) => s.her), left = useHud((s) => s.left);
  const W = 420, sag = 9, y = (x: number) => 15 + sag * 4 * x * (1 - x);
  const line = (a: number, b: number) => { let d = ''; for (let i = 0; i <= 24; i++) { const x = a + ((b - a) * i) / 24; d += `${i ? 'L' : 'M'}${(x * W).toFixed(1)} ${y(x).toFixed(1)}`; } return d; };
  return (
    <div className="flex flex-col items-center gap-0.5">
      <svg viewBox={`-10 -2 ${W + 20} 42`} className={compact ? 'w-[46vw] max-w-[300px]' : 'w-[min(420px,42vw)]'} role="img" aria-label={`${left} centimetres of thread to the door`}>
        <path d={line(u, 1)} fill="none" stroke="#ece3cc" strokeOpacity=".55" strokeWidth="1.3" strokeDasharray="1.5 5" strokeLinecap="round" />
        <path d={line(0, Math.max(0.002, u))} fill="none" stroke="#d8352b" strokeWidth="2.4" strokeLinecap="round" />
        {knobs.map((k, i) => (
          <g key={i} transform={`translate(${k * W} ${y(k)})`}>
            <circle r="4.6" fill={i <= at ? '#d8352b' : '#0c100d'} stroke={i <= at ? '#d8352b' : '#ece3cc'} strokeWidth="1.4" />
            {i <= at && <circle r="1.5" fill="#0c100d" />}
          </g>
        ))}
        {her >= 0 && (
          <g transform={`translate(${her * W} ${y(her)})`}>
            <circle r="8" fill="#0c100d" stroke="#ece3cc" strokeWidth="1.6" /><path d="M-4.500 1.500A5 5 0 0 1 1.500-4.500" stroke="#ece3cc" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          </g>
        )}
        <path transform={`translate(${u * W} ${y(u) - 15}) scale(.23)`} d="M-23-8C-27-22-21-33-12-31C-7-30-5-26 0-27C6-29 10-34 17-31C26-28 27-16 22-6C19 0 21 8 22 18C23 28 19 36 15 36C10 36 10 20 7 12C5 7 1 6-2 7C-6 9-7 16-8 24C-9 32-11 37-15 36C-20 35-21 24-20 14C-19 6-21-1-23-8Z" fill="#ece3cc" stroke="#0c100d" strokeWidth="5" paintOrder="stroke" />
      </svg>
      <p className="text-[15px] leading-none text-[#ece3cc]/85 tabular-nums">{left > 14 ? `${left} cm to the door` : 'The door'}</p>
    </div>
  );
}

/** Her mirror. Only drawn while it is on you. */
function Mirror() {
  const k = useHud((s) => s.attention);
  if (k < 0.04) return null;
  const c = 2 * Math.PI * 26;
  return (
    <svg viewBox="-34 -34 68 68" className={`h-[68px] w-[68px] ${k > 0.6 ? 'rattle' : ''}`} role="img" aria-label="She can see you">
      <circle r="21" fill={`rgba(255,244,214,${0.08 + k * 0.85})`} />
      <circle r="26" fill="none" stroke="#ece3cc" strokeOpacity=".35" strokeWidth="2" />
      <circle r="26" fill="none" stroke={k > 0.6 ? '#d8352b' : '#ece3cc'} strokeWidth="4" strokeDasharray={c} strokeDashoffset={c * (1 - k)} transform="rotate(-90)" />
      <path d="M-13 4A14 14 0 0 1 3-13" fill="none" stroke="#0c100d" strokeOpacity={0.25 + k * 0.5} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function CameraMode({ game }: { game: Game }) {
  const cam = useHud((s) => s.cam), focal = useHud((s) => s.focal);
  return (
    <button onClick={() => game.input.press('cam', true)} className="pointer-events-auto flex items-center gap-3 text-left text-[#ece3cc]" aria-label="Switch camera">
      <span className="text-right leading-tight">
        <span className="block text-[17px]">{cam === 'third' ? 'Third person' : 'First person'}</span>
        <span className="block text-[14px] italic opacity-75">{focal} mm lens</span>
      </span>
      <svg viewBox="-18 -18 36 36" className="h-10 w-10" aria-hidden>
        {cam === 'third'
          ? <><rect x="-16" y="-12" width="32" height="24" rx="2" fill="none" stroke="#ece3cc" strokeWidth="1.5" /><path transform="translate(0 1) scale(.22)" d="M-23-8C-27-22-21-33-12-31C-7-30-5-26 0-27C6-29 10-34 17-31C26-28 27-16 22-6C19 0 21 8 22 18C23 28 19 36 15 36C10 36 10 20 7 12C5 7 1 6-2 7C-6 9-7 16-8 24C-9 32-11 37-15 36C-20 35-21 24-20 14C-19 6-21-1-23-8Z" fill="#ece3cc" /></>
          : <><circle r="14.500" fill="none" stroke="#ece3cc" strokeWidth="1.5" /><circle r="8" fill="#d8352b" className="boil" /><circle r="2.6" fill="#0c100d" /></>}
      </svg>
    </button>
  );
}

export function Hud({ game }: { game: Game }) {
  const phase = useHud((s) => s.phase), freed = useHud((s) => s.freed), layers = useHud((s) => s.layers), dash = useHud((s) => s.dash);
  const hint = useHud((s) => s.hint), touch = useHud((s) => s.touch);
  if (phase !== 'play' && phase !== 'paused') return null;
  return (
    <div className="hud pointer-events-none absolute inset-0 text-[#ece3cc]">
      <div className="absolute left-[max(18px,env(safe-area-inset-left))] top-[max(14px,env(safe-area-inset-top))]"><Odontogram freed={freed} size={touch ? 122 : 158} /></div>
      <div className="absolute left-1/2 top-5 -translate-x-1/2"><Mirror /></div>
      {touch ? (
        <>
          <div className="absolute right-[max(66px,calc(env(safe-area-inset-right)+56px))] top-3"><Section layers={layers} dash={dash} size={66} /></div>
          <div className="absolute left-1/2 top-24 -translate-x-1/2 landscape:top-3"><Thread compact /></div>
        </>
      ) : (
        <>
          <div className="absolute bottom-6 left-6"><Section layers={layers} dash={dash} size={96} /></div>
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2"><Thread compact={false} /></div>
          <div className="absolute bottom-7 right-7"><CameraMode game={game} /></div>
        </>
      )}
      <p aria-live="polite" className={`absolute left-1/2 w-[min(34rem,86vw)] -translate-x-1/2 text-center text-[21px] italic leading-snug transition-opacity duration-500 ${touch ? 'bottom-[34%] landscape:bottom-[22%]' : 'bottom-[7.6rem]'} ${hint ? 'opacity-100' : 'opacity-0'}`}>{hint}</p>
    </div>
  );
}
