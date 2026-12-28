import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { Game } from '../game/game';
import { useHud } from '../game/store';

function Pad({ onDown, onUp, className, label, children }: { onDown: () => void; onUp?: () => void; className: string; label: string; children: ReactNode }) {
  const [on, set] = useState(false);
  const up = () => { set(false); onUp?.(); };
  return (
    <button
      aria-label={label}
      className={`absolute grid touch-none place-items-center rounded-full border-2 border-[#ece3cc]/70 font-[Federo] text-[#ece3cc] ${on ? 'scale-95 bg-[#d8352b]/70' : 'bg-black/30'} ${className}`}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); set(true); onDown(); }}
      onPointerUp={up} onPointerCancel={up}
    >{children}</button>
  );
}

/** Left thumb walks, right thumb looks, three buttons under the right hand. */
export function Touch({ game }: { game: Game }) {
  const touch = useHud((s) => s.touch), phase = useHud((s) => s.phase), cam = useHud((s) => s.cam);
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null), move = useRef<number | null>(null);
  if (!touch || phase !== 'play') return null;
  const R = 58;

  const down = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.clientX < innerWidth * 0.45 && move.current === null) { move.current = e.pointerId; setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 }); }
    else if (!look.current) look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const drag = (e: PointerEvent) => {
    if (e.pointerId === move.current && stick) {
      let dx = e.clientX - stick.x, dy = e.clientY - stick.y;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      setStick({ ...stick, dx, dy });
      const m = Math.hypot(dx, dy) / R, k = m < 0.14 ? 0 : 1;
      game.input.setStick((dx / R) * k, (-dy / R) * k);
    } else if (look.current?.id === e.pointerId) {
      game.input.look(e.clientX - look.current.x, e.clientY - look.current.y, 2.1);
      look.current.x = e.clientX; look.current.y = e.clientY;
    }
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId === move.current) { move.current = null; setStick(null); game.input.setStick(0, 0); }
    if (look.current?.id === e.pointerId) look.current = null;
  };

  return (
    <div className="absolute inset-0 touch-none" onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}>
      <div className="pointer-events-none absolute rounded-full border-2 border-[#ece3cc]/50 bg-black/20" style={stick ? { left: stick.x - R, top: stick.y - R, width: R * 2, height: R * 2 } : { left: 34, bottom: 40, width: R * 2, height: R * 2, opacity: 0.6 }}>
        <div className="absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-[#ece3cc]/80" style={{ transform: `translate(calc(-50% + ${stick?.dx ?? 0}px), calc(-50% + ${stick?.dy ?? 0}px))` }} />
      </div>
      <Pad label="Jump" className="bottom-[34px] right-[26px] h-[92px] w-[92px] text-[19px]" onDown={() => game.input.press('jump', true)} onUp={() => game.input.press('jump', false)}>JUMP</Pad>
      <Pad label="Dash" className="bottom-[112px] right-[118px] h-[74px] w-[74px] text-[17px]" onDown={() => game.input.press('dash', true)}>DASH</Pad>
      <Pad label={`Camera, now ${cam} person`} className="bottom-[146px] right-[30px] h-[60px] w-[60px] text-[14px] leading-none" onDown={() => game.input.press('cam', true)}><span>CAM<br /><span className="font-[Old_Standard] text-[13px] italic">{cam === 'third' ? '3rd' : '1st'}</span></span></Pad>
      <button aria-label="Pause" onPointerDown={(e) => { e.stopPropagation(); game.pause(); }} className="absolute right-[max(14px,env(safe-area-inset-right))] top-[max(12px,env(safe-area-inset-top))] grid h-11 w-11 place-items-center">
        <span className="flex gap-1.5"><i className="block h-5 w-[5px] bg-[#ece3cc]" /><i className="block h-5 w-[5px] bg-[#ece3cc]" /></span>
      </button>
    </div>
  );
}
