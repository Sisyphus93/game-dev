import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Action, Input } from '../game/input';
import { cn } from '../utils/cn';

const R = 56;

function TouchButton({ input, action, label, className }: { input: Input; action: Action; label: string; className: string }) {
  const [down, setDown] = useState(false);
  const press = (v: boolean) => (e: RPointerEvent) => {
    e.stopPropagation();
    if (v) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDown(v);
    input.touch(action, v);
  };
  return (
    <button
      type="button"
      onPointerDown={press(true)}
      onPointerUp={press(false)}
      onPointerCancel={press(false)}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'pointer-events-auto absolute flex touch-none items-center justify-center rounded-full border font-fellsc tracking-widest text-tallow',
        down ? 'scale-95 border-ember bg-ember/35' : 'border-tallow/45 bg-black/40',
        className,
      )}
    >
      {label}
    </button>
  );
}

export default function TouchControls({ input }: { input: Input }) {
  const stickId = useRef<number | null>(null);
  const lookId = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });
  const [stick, setStick] = useState<{ ox: number; oy: number; x: number; y: number } | null>(null);

  const startStick = (e: RPointerEvent) => {
    if (stickId.current !== null) return;
    stickId.current = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setStick({ ox: e.clientX, oy: e.clientY, x: 0, y: 0 });
  };
  const moveStick = (e: RPointerEvent) => {
    if (e.pointerId !== stickId.current || !stick) return;
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setStick({ ...stick, x: dx, y: dy });
    const mag = Math.hypot(dx, dy) / R;
    const k = mag < 0.15 ? 0 : Math.min(1, (mag - 0.15) / 0.7) / mag;
    input.setStick((dx / R) * k, (-dy / R) * k);
  };
  const endStick = (e: RPointerEvent) => {
    if (e.pointerId !== stickId.current) return;
    stickId.current = null;
    setStick(null);
    input.setStick(0, 0);
  };

  const startLook = (e: RPointerEvent) => {
    if (lookId.current !== null) return;
    lookId.current = e.pointerId;
    lookLast.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveLook = (e: RPointerEvent) => {
    if (e.pointerId !== lookId.current) return;
    input.touchLook(e.clientX - lookLast.current.x, e.clientY - lookLast.current.y);
    lookLast.current = { x: e.clientX, y: e.clientY };
  };
  const endLook = (e: RPointerEvent) => {
    if (e.pointerId === lookId.current) lookId.current = null;
  };

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <div
        className="pointer-events-auto absolute bottom-0 left-0 top-[30%] w-[45%] touch-none"
        onPointerDown={startStick}
        onPointerMove={moveStick}
        onPointerUp={endStick}
        onPointerCancel={endStick}
      />
      <div
        className="pointer-events-auto absolute bottom-0 right-0 top-[20%] w-[55%] touch-none"
        onPointerDown={startLook}
        onPointerMove={moveLook}
        onPointerUp={endLook}
        onPointerCancel={endLook}
      />
      {stick ? (
        <div className="absolute" style={{ left: stick.ox - R, top: stick.oy - R, width: R * 2, height: R * 2 }}>
          <div className="absolute inset-0 rounded-full border border-tallow/50 bg-black/30" />
          <div className="absolute h-14 w-14 rounded-full border border-wax bg-wax/40" style={{ left: R - 28 + stick.x, top: R - 28 + stick.y }} />
        </div>
      ) : (
        <div className="absolute bottom-10 left-8 flex h-28 w-28 items-center justify-center rounded-full border border-dashed border-tallow/35 font-fellsc text-xs tracking-widest text-tallow/60">
          move
        </div>
      )}
      <TouchButton input={input} action="jump" label="JUMP" className="bottom-8 right-6 h-24 w-24 text-lg" />
      <TouchButton input={input} action="dash" label="DASH" className="bottom-32 right-4 h-16 w-16 text-sm" />
      <TouchButton input={input} action="hush" label="HUSH" className="bottom-6 right-36 h-16 w-16 text-sm" />
      <TouchButton input={input} action="cam" label="CAM" className="right-4 top-28 h-12 w-12 text-xs" />
      <TouchButton input={input} action="pause" label="❚❚" className="right-20 top-28 h-12 w-12 text-xs" />
    </div>
  );
}
