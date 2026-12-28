/** Keyboard, raw mouse, touch and pad, merged into one intent per frame. */
export class Input {
  private readonly keys = new Set<string>();
  /** radians queued since last read */
  lookX = 0;
  lookY = 0;
  private jumpQ = false;
  private dashQ = false;
  private camQ = false;
  sens = 1;
  invert = false;
  enabled = false;
  locked = false;
  /** virtual stick, right/forward */
  readonly stick = { x: 0, y: 0 };
  touchJump = false;
  padUsed = false;
  /** time since the player last steered the camera */
  idleLook = 9;
  onPause: () => void = () => {};
  private el: HTMLElement | null = null;
  private drag = false;
  private readonly off: (() => void)[] = [];
  private readonly prevBtn: boolean[] = [];
  private lockFails = 0;

  attach(el: HTMLElement) {
    this.el = el;
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (!this.enabled) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jumpQ = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.dashQ = true;
      if (e.code === 'KeyV' || e.code === 'KeyC') this.camQ = true;
      if (e.code === 'Escape' || e.code === 'KeyP') this.onPause();
    });
    on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.drag = false; });
    on(el, 'mousedown', (e: MouseEvent) => {
      if (!this.enabled) return;
      this.drag = true;
      if (!this.locked) this.lock();
      if (e.button === 2) this.dashQ = true;
    });
    on(window, 'mouseup', () => { this.drag = false; });
    on(el, 'contextmenu', (e: Event) => e.preventDefault());
    on(window, 'mousemove', (e: MouseEvent) => {
      if (!this.enabled || (!this.locked && !this.drag)) return;
      this.look(e.movementX * 0.0021, e.movementY * 0.0021);
    });
    on(document, 'pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.el;
      if (was && !this.locked && this.enabled) this.onPause();
    });
    on(document, 'pointerlockerror', () => { this.lockFails++; });
  }
  detach() { this.off.forEach((f) => f()); this.off.length = 0; }

  /** Raw, unaccelerated mouse when the browser allows it; drag-to-look when it does not. */
  lock() {
    const el = this.el;
    if (!el || this.lockFails > 3 || !el.requestPointerLock || matchMedia('(pointer: coarse)').matches) return;
    try {
      const p = el.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined;
      p?.catch?.(() => { try { (el.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => { this.lockFails++; }); } catch { this.lockFails++; } });
    } catch { this.lockFails++; }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  look(dx: number, dy: number) {
    this.lookX += dx * this.sens;
    this.lookY += dy * this.sens * (this.invert ? -1 : 1);
    if (Math.abs(dx) + Math.abs(dy) > 0.0004) this.idleLook = 0;
  }
  press(k: 'jump' | 'dash' | 'cam') { if (k === 'jump') this.jumpQ = true; else if (k === 'dash') this.dashQ = true; else this.camQ = true; }

  /** right, forward in -1..1 */
  move(): [number, number] {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    x += this.stick.x; y += this.stick.y;
    const l = Math.hypot(x, y);
    return l > 1 ? [x / l, y / l] : [x, y];
  }
  get jumpHeld() { return this.keys.has('Space') || this.touchJump || this.padJump; }
  get tip() { return this.keys.has('ControlLeft') || this.keys.has('KeyQ'); }
  private padJump = false;
  take(k: 'jump' | 'dash' | 'cam'): boolean {
    if (k === 'jump') { const v = this.jumpQ; this.jumpQ = false; return v; }
    if (k === 'dash') { const v = this.dashQ; this.dashQ = false; return v; }
    const v = this.camQ; this.camQ = false; return v;
  }
  flush() { this.jumpQ = this.dashQ = this.camQ = false; this.lookX = this.lookY = 0; }

  poll(dt: number) {
    this.idleLook += dt;
    const g = navigator.getGamepads?.().find((p) => p && p.connected);
    if (!g || !this.enabled) { if (this.padUsed) { this.stick.x = this.stick.y = 0; this.padUsed = false; } return; }
    const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
    const lx = dz(g.axes[0] ?? 0), ly = dz(g.axes[1] ?? 0), rx = dz(g.axes[2] ?? 0), ry = dz(g.axes[3] ?? 0);
    if (lx || ly || rx || ry || g.buttons.some((b) => b.pressed)) this.padUsed = true;
    if (!this.padUsed) return;
    this.stick.x = lx; this.stick.y = -ly;
    this.look(rx * Math.abs(rx) * dt * 3.4, ry * Math.abs(ry) * dt * 2.4);
    const hit = (i: number) => { const d = !!g.buttons[i]?.pressed, e = d && !this.prevBtn[i]; this.prevBtn[i] = d; return e; };
    if (hit(0)) this.jumpQ = true;
    if (hit(2) || hit(5)) this.dashQ = true;
    if (hit(3)) this.camQ = true;
    if (hit(9)) this.onPause();
    this.padJump = !!g.buttons[0]?.pressed;
  }
}
