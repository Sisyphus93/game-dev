import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Input } from "../game/input";
import { cn } from "../utils/cn";

interface Props {
  input: Input;
  cupped: boolean;
  dashReady: boolean;
  onPause: () => void;
}

const R = 56;

function Pad({ label, className, onDown, onUp, active }: { label: string; className: string; onDown: () => void; onUp?: () => void; active?: boolean }) {
  const [held, setHeld] = useState(false);
  const up = () => {
    setHeld(false);
    onUp?.();
  };
  return (
    <button
      type="button"
      className={cn(
        "pointer-events-auto absolute flex touch-none items-center justify-center rounded-full border font-display text-[11px] tracking-[0.18em] text-bone backdrop-blur-[2px] transition-transform",
        held || active ? "scale-95 border-ember bg-ember/40" : "border-bone/40 bg-ink/35",
        className,
      )}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setHeld(true);
        onDown();
      }}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

export function TouchControls({ input, cupped, dashReady, onPause }: Props) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const stickId = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const lookId = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });

  const local = (e: RPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const stickDown = (e: RPointerEvent) => {
    if (stickId.current !== null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    stickId.current = e.pointerId;
    const p = local(e);
    origin.current = p;
    setStick({ x: p.x, y: p.y, dx: 0, dy: 0 });
  };
  const stickMove = (e: RPointerEvent) => {
    if (e.pointerId !== stickId.current) return;
    const p = local(e);
    let dx = p.x - origin.current.x;
    let dy = p.y - origin.current.y;
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx = (dx / l) * R;
      dy = (dy / l) * R;
    }
    input.touch.x = dx / R;
    input.touch.y = -dy / R;
    setStick({ x: origin.current.x, y: origin.current.y, dx, dy });
  };
  const stickUp = (e: RPointerEvent) => {
    if (e.pointerId !== stickId.current) return;
    stickId.current = null;
    input.touch.x = input.touch.y = 0;
    setStick(null);
  };

  const lookDown = (e: RPointerEvent) => {
    if (lookId.current !== null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    lookId.current = e.pointerId;
    lookLast.current = { x: e.clientX, y: e.clientY };
  };
  const lookMove = (e: RPointerEvent) => {
    if (e.pointerId !== lookId.current) return;
    input.addTouchLook(e.clientX - lookLast.current.x, e.clientY - lookLast.current.y);
    lookLast.current = { x: e.clientX, y: e.clientY };
  };
  const lookUp = (e: RPointerEvent) => {
    if (e.pointerId === lookId.current) lookId.current = null;
  };

  return (
    <div className="pointer-events-none absolute inset-0 touch-none">
      <div className="pointer-events-auto absolute top-1/4 bottom-0 left-0 w-[45%] touch-none" onPointerDown={stickDown} onPointerMove={stickMove} onPointerUp={stickUp} onPointerCancel={stickUp}>
        {stick ? (
          <>
            <div className="absolute rounded-full border border-bone/35 bg-ink/25" style={{ width: R * 2, height: R * 2, left: stick.x - R, top: stick.y - R }} />
            <div className="absolute h-12 w-12 rounded-full border border-ember bg-ember/35" style={{ left: stick.x + stick.dx - 24, top: stick.y + stick.dy - 24 }} />
          </>
        ) : (
          <div className="absolute bottom-10 left-10 flex h-28 w-28 items-center justify-center rounded-full border border-dashed border-bone/25 font-display text-[10px] tracking-[0.25em] text-bone/45">
            MOVE
          </div>
        )}
      </div>
      <div className="pointer-events-auto absolute top-24 right-0 bottom-0 w-[55%] touch-none" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookUp} onPointerCancel={lookUp} />
      <Pad
        label="JUMP"
        className="right-6 bottom-8 h-20 w-20"
        onDown={() => {
          input.touch.jump = true;
          input.pressJump();
        }}
        onUp={() => (input.touch.jump = false)}
      />
      <Pad label="DASH" className={cn("right-28 bottom-6 h-16 w-16", !dashReady && "opacity-45")} onDown={() => input.pressDash()} />
      <Pad label="CUP" active={cupped} className="right-7 bottom-32 h-14 w-14" onDown={() => (input.touch.cup = true)} onUp={() => (input.touch.cup = false)} />
      <Pad label="CAM" className="right-24 bottom-28 h-12 w-12" onDown={() => input.pressCam()} />
      <Pad label="II" className="top-24 right-6 h-10 w-10" onDown={onPause} />
    </div>
  );
}
