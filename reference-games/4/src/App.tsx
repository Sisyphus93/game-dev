import { useCallback, useEffect, useRef, useState } from "react";
import { HUD } from "./components/HUD";
import { Death, Ending, Loading, Pause, Title } from "./components/Screens";
import { TouchControls } from "./components/TouchControls";
import { Game, STAGES, type HudState } from "./game/Game";
import type { Quality } from "./game/postfx";

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [load, setLoad] = useState({ p: 0, label: "Waking the workshop" });
  const [error, setError] = useState<string | null>(null);
  const [whisper, setWhisper] = useState<{ id: number; text: string; duration: number } | null>(null);
  const [card, setCard] = useState<{ id: number; stage: number } | null>(null);
  const [touch, setTouch] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  const [muted, setMuted] = useState(false);
  const [sensitivity, setSensitivity] = useState(1);
  const whisperId = useRef(0);

  useEffect(() => {
    const host = hostRef.current!;
    const game = new Game(host, {
      onState: setHud,
      onWhisper: (text, duration) => setWhisper({ id: ++whisperId.current, text, duration }),
      onStage: (stage) => setCard({ id: ++whisperId.current, stage }),
    });
    gameRef.current = game;
    (window as unknown as { __tallow?: Game }).__tallow = game;
    game
      .init((p, label) => setLoad({ p, label }))
      .catch((e: unknown) => {
        console.error(e);
        setError(e instanceof Error ? e.message : String(e));
      });
    const onTouch = () => setTouch(true);
    window.addEventListener("touchstart", onTouch, { once: true, passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouch);
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!whisper) return;
    const t = window.setTimeout(() => setWhisper((w) => (w?.id === whisper.id ? null : w)), whisper.duration * 1000);
    return () => window.clearTimeout(t);
  }, [whisper]);

  const phase = hud?.phase ?? "loading";

  useEffect(() => {
    if (phase === "title") {
      setWhisper(null);
      setCard(null);
    }
  }, [phase]);

  const onStart = useCallback(() => gameRef.current?.start(), []);
  const onQuality = useCallback((q: Quality) => gameRef.current?.setQuality(q), []);
  const onMute = useCallback(() => {
    setMuted((m) => {
      gameRef.current?.setMuted(!m);
      return !m;
    });
  }, []);
  const onSensitivity = useCallback((v: number) => {
    setSensitivity(v);
    gameRef.current?.setSensitivity(v);
  }, []);

  const inGame = phase === "playing" || phase === "paused" || phase === "dead";
  const stage = card ? STAGES[card.stage - 1] : null;

  return (
    <main className="relative h-full w-full overflow-hidden bg-ink">
      <div ref={hostRef} className="absolute inset-0" />

      {hud && inGame && phase !== "dead" && <HUD s={hud} touch={touch} />}

      {stage && card && phase === "playing" && (
        <div key={card.id} className="title-card ink-shadow pointer-events-none absolute inset-x-0 top-[26%] text-center text-bone">
          <div className="font-display text-xs tracking-[0.5em] text-brass">CHAPTER {stage.numeral}</div>
          <div className="font-display text-2xl font-bold sm:text-5xl">{stage.name.toUpperCase()}</div>
          <div className="mt-1 font-fell text-base tracking-normal text-bone/75 italic sm:text-xl">{stage.sub}</div>
        </div>
      )}

      {whisper && (phase === "playing" || phase === "ringing") && (
        <div
          key={whisper.id}
          className="pointer-events-none absolute inset-x-0 bottom-[24%] flex justify-center px-6 sm:bottom-[17%]"
          style={{ animation: `whisper ${whisper.duration}s ease-out forwards` }}
        >
          <p className="ink-shadow max-w-xl text-center font-fell text-base text-bone italic sm:text-xl">{whisper.text}</p>
        </div>
      )}

      {hud && touch && phase === "playing" && gameRef.current?.input && (
        <TouchControls input={gameRef.current.input} cupped={hud.cupped} dashReady={hud.dashReady} onPause={() => gameRef.current?.pause()} />
      )}

      {phase === "loading" && <Loading progress={load.p} label={load.label} error={error} />}

      {hud && phase === "title" && <Title touch={touch} quality={hud.quality} muted={muted} onStart={onStart} onQuality={onQuality} onMute={onMute} />}

      {hud && phase === "paused" && (
        <Pause
          touch={touch}
          quality={hud.quality}
          muted={muted}
          sensitivity={sensitivity}
          checkpoint={hud.checkpoint}
          onResume={() => gameRef.current?.resume()}
          onLantern={() => gameRef.current?.restartFromLantern()}
          onTitle={() => gameRef.current?.toTitle()}
          onQuality={onQuality}
          onMute={onMute}
          onSensitivity={onSensitivity}
        />
      )}

      {hud && phase === "dead" && <Death reason={hud.deathReason} checkpoint={hud.checkpoint} onRelight={() => gameRef.current?.restartFromLantern()} />}

      {hud && phase === "ending" && <Ending s={hud} onAgain={onStart} onTitle={() => gameRef.current?.toTitle()} />}
    </main>
  );
}
