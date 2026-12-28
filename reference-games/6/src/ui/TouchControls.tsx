// Virtual movement stick, drag-look zone and JUMP / DASH / CAM pads.
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Input } from "../game/input";
import { cn } from "../utils/cn";

const R = 58;

export function TouchControls({ input, camera, dashReady, onCam }: { input: Input; camera: "third" | "first"; dashReady: boolean; onCam: () => void }) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const stickId = useRef<number | null>(null);
  const lookId = useRef<number | null>(null);
  const last = useRef({ x: 0, y: 0 });
  const origin = useRef({ x: 0, y: 0 });

  const local = (e: RPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const moveStick = (e: RPointerEvent) => {
    let dx = e.clientX - origin.current.x;
    let dy = e.clientY - origin.current.y;
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx *= R / l;
      dy *= R / l;
    }
    const dead = (v: number) => (Math.abs(v) < 0.12 ? 0 : v);
    input.setStick(dead(dx / R), dead(-dy / R));
    setStick((s) => (s ? { ...s, dx, dy } : s));
  };

  const endStick = (e: RPointerEvent) => {
    if (e.pointerId !== stickId.current) return;
    stickId.current = null;
    input.setStick(0, 0);
    setStick(null);
  };

  const pad = "pointer-events-auto absolute flex items-center justify-center rounded-full border-2 font-title tracking-wider text-[#f6ead0] backdrop-blur-sm select-none";

  return (
    <div className="absolute inset-0 touch-none select-none">
      {/* movement zone */}
      <div
        className="absolute bottom-0 left-0 h-[55%] w-[45%] touch-none"
        onPointerDown={(e) => {
          if (stickId.current !== null) return;
          stickId.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          origin.current = { x: e.clientX, y: e.clientY };
          const p = local(e);
          setStick({ x: p.x, y: p.y, dx: 0, dy: 0 });
        }}
        onPointerMove={(e) => e.pointerId === stickId.current && moveStick(e)}
        onPointerUp={endStick}
        onPointerCancel={endStick}
      >
        {stick ? (
          <div className="pointer-events-none absolute" style={{ left: stick.x, top: stick.y }}>
            <div className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-[#e8dcc4]/50 bg-black/25" style={{ width: R * 2, height: R * 2 }} />
            <div className="absolute h-14 w-14 rounded-full border-2 border-[#7b6444] bg-[#e8dcc4]/80" style={{ left: stick.dx - 28, top: stick.dy - 28 }} />
          </div>
        ) : (
          <div className="pointer-events-none absolute bottom-8 left-8 flex h-28 w-28 items-center justify-center rounded-full border-2 border-dashed border-[#e8dcc4]/30 font-data text-[10px] tracking-widest text-[#e8dcc4]/50">
            MOVE
          </div>
        )}
      </div>
      {/* look zone */}
      <div
        className="absolute right-0 top-[20%] h-[80%] w-[55%] touch-none"
        onPointerDown={(e) => {
          if (lookId.current !== null) return;
          lookId.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== lookId.current) return;
          input.touchLook(e.clientX - last.current.x, e.clientY - last.current.y);
          last.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => e.pointerId === lookId.current && (lookId.current = null)}
        onPointerCancel={(e) => e.pointerId === lookId.current && (lookId.current = null)}
      />
      <button
        className={cn(pad, "bottom-6 right-5 h-[92px] w-[92px] border-[#f6ead0]/60 bg-[#8d1624]/70 text-xl active:scale-95")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          input.touchJump(true);
        }}
        onPointerUp={() => input.touchJump(false)}
        onPointerCancel={() => input.touchJump(false)}
      >
        JUMP
      </button>
      <button
        className={cn(pad, "bottom-[118px] right-6 h-[70px] w-[70px] border-[#ff8a8f]/60 bg-black/45 text-base active:scale-95", !dashReady && "opacity-50")}
        onPointerDown={() => input.touchDash()}
      >
        DASH
      </button>
      <button className={cn(pad, "bottom-6 right-[124px] h-[62px] w-[62px] border-[#ffc46b]/60 bg-black/45 text-sm active:scale-95")} onPointerDown={onCam}>
        {camera === "third" ? "CAM 1P" : "CAM 3P"}
      </button>
    </div>
  );
}
