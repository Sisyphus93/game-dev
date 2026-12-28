import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import '@fontsource/sorts-mill-goudy/latin-400.css';
import '@fontsource/sorts-mill-goudy/latin-400-italic.css';
import '@fontsource-variable/cabin/wght.css';
import { Game } from './game/Game';
import { Store } from './game/store';
import { Hud } from './ui/Hud';
import { Card, Ending, Pause, Title } from './ui/Menus';

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [store] = useState(() => new Store());
  const [game, setGame] = useState<Game | null>(null);
  const s = useSyncExternalStore(store.subscribe, store.get);

  useEffect(() => {
    let g: Game | null = null;
    try {
      g = new Game(canvas.current!, store);
    } catch {
      store.set({ phase: 'unsupported' });
      return;
    }
    setGame(g);
    if (location.hash.includes('dev')) (window as unknown as { __bd: Game }).__bd = g;
    g.boot().catch((e: unknown) => { console.error(e); store.set({ phase: 'unsupported' }); });
    return () => { g?.dispose(); setGame(null); };
  }, [store]);

  const inGame = s.phase === 'play' || s.phase === 'dead' || s.phase === 'pause';
  return (
    <main className="fixed inset-0 overflow-hidden bg-soot">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none outline-none" aria-label="Bone Dry" />
      {game && s.phase === 'title' && <Title s={s} game={game} />}
      {game && inGame && <Hud s={s} game={game} />}
      {game && s.phase === 'pause' && <Pause s={s} game={game} />}
      {game && (s.phase === 'ending' || s.phase === 'fin') && <Ending s={s} game={game} />}
      {(s.phase === 'boot' || s.phase === 'card') && <Card s={s} />}
      {s.phase === 'unsupported' && (
        <div className="absolute inset-0 grid place-content-center gap-3 bg-soot px-6 text-center" role="alert">
          <h1 className="font-print text-[2.4rem]">Bone Dry</h1>
          <p className="max-w-md text-[1.05rem] text-ash">This browser would not open a WebGL 2 view. Turn on hardware acceleration, or try a current Chrome, Edge, Firefox or Safari.</p>
        </div>
      )}
    </main>
  );
}
