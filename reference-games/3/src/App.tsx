import { useCallback, useEffect, useRef } from "react";
import { Game } from "./game/Game";
import { Ending, Fault, Leader, Pause, Title } from "./ui/Cards";
import { Hud, TouchPads } from "./ui/Hud";

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const get = useCallback(() => game.current, []);

  useEffect(() => {
    const g = new Game(canvas.current!);
    game.current = g;
    void g.boot();
    return () => {
      game.current = null;
      g.dispose();
    };
  }, []);

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full outline-none" aria-label="Nobody Told the Bees, a stop-motion horror platformer" />
      <Hud game={get} />
      <TouchPads game={get} />
      <Title game={get} />
      <Leader />
      <Pause game={get} />
      <Ending game={get} />
      <Fault />
    </main>
  );
}
