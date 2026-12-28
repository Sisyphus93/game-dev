import { useEffect, useRef, useState } from 'react';
import { Game, initialHud, type HudState } from './game/Game';
import Hud from './ui/Hud';
import TouchControls from './ui/TouchControls';
import { Loading, Pause, Snuffed, Title, Victory } from './ui/Menus';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [hud, setHud] = useState<HudState>(initialHud);
  const [touch, setTouch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [error, setError] = useState('');

  useEffect(() => {
    const fail = (e: unknown) => {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    };
    let instance: Game;
    try {
      instance = new Game(canvasRef.current!, setHud);
    } catch (e) {
      fail(e);
      return;
    }
    setGame(instance);
    instance.load().catch(fail);
    const onTouch = () => setTouch(true);
    window.addEventListener('touchstart', onTouch, { passive: true, once: true });
    return () => {
      window.removeEventListener('touchstart', onTouch);
      instance.dispose();
      setGame(null);
    };
  }, []);

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Enter' || e.repeat) return;
      if (game.phase === 'title') game.start();
      else if (game.phase === 'paused') game.resume();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  const inGame = hud.phase === 'playing' || hud.phase === 'paused' || hud.phase === 'snuffed';

  return (
    <main className="relative h-full w-full overflow-hidden bg-soot">
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full touch-none" />

      {game && inGame && !hud.dawn && <Hud hud={hud} touch={touch} />}
      {game && touch && hud.phase === 'playing' && !hud.dawn && <TouchControls input={game.input} />}

      {hud.dawn && hud.phase === 'playing' && hud.subtitle && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[14%] flex justify-center px-6">
          <p key={hud.subtitleKey} className="rise hud-shadow text-center font-fell text-2xl italic text-tallow sm:text-3xl">
            {hud.subtitle}
          </p>
        </div>
      )}

      {hud.phase === 'loading' && <Loading progress={hud.loading} />}
      {game && hud.phase === 'title' && <Title touch={touch} onStart={() => game.start()} />}
      {game && hud.phase === 'paused' && (
        <Pause hud={hud} onResume={() => game.resume()} onRestart={() => game.restart()} onTitle={() => game.toTitle()} onMute={() => game.toggleMute()} />
      )}
      {hud.phase === 'snuffed' && <Snuffed reason={hud.deathReason} />}
      {game && hud.phase === 'victory' && <Victory hud={hud} onAgain={() => game.restart()} onTitle={() => game.toTitle()} />}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-soot p-8 text-center font-fell text-lg text-tallow">
          <p>
            The attic stayed dark: this vigil needs WebGL 2.
            <br />
            <span className="text-sm text-tallow/60">{error}</span>
          </p>
        </div>
      )}
    </main>
  );
}
