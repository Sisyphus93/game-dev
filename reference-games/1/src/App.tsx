import { useEffect, useRef, useState } from 'react';
import { Game } from './game/game';
import { hud } from './game/store';
import { Pencil } from './ui/Chart';
import { Hud } from './ui/Hud';
import { Boot, Card, Dead, Ending, Paused, Title } from './ui/Screens';
import { Touch } from './ui/Touch';

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);

  useEffect(() => {
    let g: Game;
    try { g = new Game(canvas.current!); } catch { hud.set({ error: 'This needs WebGL 2.' }); return; }
    if (location.hash.includes('dev')) {
      Object.assign(window, { __g: g, __hud: hud });
      g.manual = location.hash.includes('manual');
    }
    setGame(g);
    g.boot().catch((e) => { console.error(e); hud.set({ error: String(e?.message ?? e) }); });
    const hide = () => { if (document.hidden) g.pause(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); g.dispose(); };
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#070a08]">
      <canvas ref={canvas} className="block h-full w-full touch-none outline-none" aria-label="Deciduous" />
      <Pencil />
      {game && (
        <>
          <Touch game={game} />
          <Hud game={game} />
          <Title game={game} />
          <Card />
          <Dead />
          <Paused game={game} />
          <Ending game={game} />
        </>
      )}
      <Boot />
    </div>
  );
}
