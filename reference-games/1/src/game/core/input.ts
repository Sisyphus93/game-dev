import { hud } from '../store';

export type Button = 'jump' | 'dash' | 'cam' | 'pause';

/** Raw keyboard, mouse and touch, reduced to intent. Edges are consumed once per frame. */
export class Input {
  x = 0;
  y = 0;
  lookX = 0;
  lookY = 0;
  held = { jump: false };
  /** Seconds since the player last steered the camera. */
  idleLook = 9;
  private edges = new Set<Button>();
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private touchJump = false;
  private dragging = false;
  private lockFailed = false;
  private off: (() => void)[] = [];

  constructor(private el: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: Window | Document | HTMLElement, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k, f as EventListener, o));
    };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && hud.get().phase === 'play') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.edges.add('jump');
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.edges.add('dash');
      if (e.code === 'KeyV' || e.code === 'KeyC') this.edges.add('cam');
      if (e.code === 'Escape' || e.code === 'KeyP') this.edges.add('pause');
    });
    on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.dragging = false; });
    on(el, 'mousedown', (e: MouseEvent) => {
      if (hud.get().phase !== 'play') return;
      if (e.button === 0) { this.dragging = true; this.lock(); }
    });
    on(window, 'mouseup', () => { this.dragging = false; });
    on(window, 'mousemove', (e: MouseEvent) => {
      if (document.pointerLockElement === el || this.dragging) this.look(e.movementX, e.movementY);
    });
    on(document, 'pointerlockchange', () => {
      const l = document.pointerLockElement === el;
      if (!l && hud.get().locked && hud.get().phase === 'play') this.edges.add('pause');
      hud.set({ locked: l });
    });
    on(document, 'pointerlockerror', () => { this.lockFailed = true; });
    on(window, 'touchstart', () => hud.set({ touch: true }), { passive: true });
    if (matchMedia('(pointer: coarse)').matches) hud.set({ touch: true });
  }

  /** Embedded previews often refuse pointer lock; dragging keeps working there. */
  lock() {
    if (this.lockFailed || hud.get().touch || document.pointerLockElement === this.el) return;
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => { this.lockFailed = true; });
    } catch { this.lockFailed = true; }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  look(dx: number, dy: number, k = 1) {
    if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
    const s = hud.get();
    this.lookX += dx * 0.0023 * s.sens * k;
    this.lookY += dy * 0.0021 * s.sens * k * (s.invert ? -1 : 1);
    this.idleLook = 0;
  }

  setStick(x: number, y: number) { this.stick.x = x; this.stick.y = y; }
  press(b: Button, down: boolean) {
    if (b === 'jump') this.touchJump = down;
    if (down) this.edges.add(b);
  }
  take(b: Button) { const h = this.edges.has(b); this.edges.delete(b); return h; }
  clear() { this.edges.clear(); this.lookX = this.lookY = 0; }

  poll(dt: number) {
    const k = (...c: string[]) => (c.some((q) => this.keys.has(q)) ? 1 : 0);
    let x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + this.stick.x;
    let y = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + this.stick.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    this.x = x; this.y = y;
    this.held.jump = this.keys.has('Space') || this.touchJump;
    this.idleLook += dt;
  }
  dispose() { this.off.forEach((f) => f()); this.unlock(); }
}
