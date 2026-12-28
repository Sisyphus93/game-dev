import { useCallback, useEffect, useRef, useState } from "react";
import { Game, type HudState, type Phase } from "./game/Game";
import type { Quality } from "./game/render/postfx";
import { HUD } from "./ui/HUD";
import { Cinematic, Loading, Pause, Title, Unstitched, Victory } from "./ui/Screens";
import { TouchControls } from "./ui/TouchControls";

export default function App() {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [hud, setHud] = useState<HudState | null>(null);
  const [load, setLoad] = useState({ p: 0, label: "Threading the needle" });
  const [error, setError] = useState<string | null>(null);
  const [touch, setTouch] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  const [quality, setQuality] = useState<Quality["name"]>(touch ? "medium" : "high");

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(canvas.current!, container.current!, {
        onPhase: setPhase,
        onHud: (h) => {
          setHud(h);
          setQuality(h.quality);
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    game.current = g;
    g.load((p, label) => setLoad({ p, label })).catch((e) => {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    });
    const onTouch = () => setTouch(true);
    window.addEventListener("touchstart", onTouch, { once: true });
    return () => {
      window.removeEventListener("touchstart", onTouch);
      g.dispose();
      game.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter") return;
      if (phase === "title") game.current?.start();
      else if (phase === "dead") game.current?.retry();
      else if (phase === "intro") game.current?.skipIntro();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  const pickQuality = useCallback((q: Quality["name"]) => {
    setQuality(q);
    game.current?.setQuality(q);
  }, []);

  const g = game.current;

  return (
    <div ref={container} className="fixed inset-0 overflow-hidden bg-[#05040a]">
      <canvas ref={canvas} className="absolute inset-0 block h-full w-full touch-none" />

      {(phase === "playing" || phase === "paused") && hud && <HUD h={hud} touch={touch} onPause={() => g?.pause()} onCam={() => g?.toggleCamera()} />}
      {phase === "playing" && touch && g && <TouchControls input={g.input} camera={hud?.camera ?? "third"} dashReady={hud?.dashReady ?? true} onCam={() => g.toggleCamera()} />}
      {(phase === "intro" || phase === "finale") && <Cinematic hud={hud} skippable={phase === "intro"} onSkip={() => g?.skipIntro()} />}
      {phase === "title" && <Title onStart={() => g?.start()} quality={quality} onQuality={pickQuality} touch={touch} />}
      {phase === "paused" && g && (
        <Pause
          hud={hud}
          touch={touch}
          onResume={() => g.resume()}
          onRetry={() => g.retry()}
          onTitle={() => g.toTitle()}
          onMute={() => g.toggleMute()}
          onCam={() => g.toggleCamera()}
          onQuality={pickQuality}
        />
      )}
      {phase === "dead" && <Unstitched onRetry={() => g?.retry()} onTitle={() => g?.toTitle()} />}
      {phase === "won" && <Victory hud={hud} onAgain={() => g?.start()} />}
      {phase === "loading" && <Loading p={load.p} label={load.label} />}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/90 p-8 text-center">
          <div className="max-w-lg font-body text-[#e8dcc4]">
            <div className="font-title text-3xl text-[#d1303c]">The candle would not light</div>
            <p className="mt-3 italic">This diorama needs a browser with WebGL 2 enabled.</p>
            <pre className="mt-4 whitespace-pre-wrap text-left font-data text-xs text-[#e8dcc4]/60">{error}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
