// Keyboard, raw (unadjusted) mouse look with pointer lock + drag fallback, and touch input.

export interface InputFrame {
  mx: number;
  my: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  camPressed: boolean;
  lookDX: number; // radians
  lookDY: number;
}

export class Input {
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private jumpEdge = false;
  private dashEdge = false;
  private camEdge = false;
  private stick = { x: 0, y: 0 };
  private touchJumpHeld = false;
  private dragging = false;
  private lastDrag = { x: 0, y: 0 };
  private ignoreUnlock = false;
  private canvas: HTMLCanvasElement | null = null;
  private cleanup: (() => void)[] = [];
  locked = false;
  onPause: () => void = () => {};
  onMute: () => void = () => {};
  onLockChange: (locked: boolean) => void = () => {};
  active = false;

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const on = <K extends keyof WindowEventMap>(target: Window | Document | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    on(window, "keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code) && this.active) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "Space") this.jumpEdge = true;
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") this.dashEdge = true;
      if (e.code === "KeyV" || e.code === "KeyC") this.camEdge = true;
      if (e.code === "KeyM") this.onMute();
      if ((e.code === "Escape" || e.code === "KeyP") && !this.locked) this.onPause();
    });
    on(window, "keyup", (e) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    on(document, "mousemove" as keyof WindowEventMap, (ev) => {
      const e = ev as MouseEvent;
      if (!this.active) return;
      if (this.locked) {
        this.lookX += e.movementX * 0.0023;
        this.lookY += e.movementY * 0.0021;
      } else if (this.dragging) {
        this.lookX += (e.clientX - this.lastDrag.x) * 0.0052;
        this.lookY += (e.clientY - this.lastDrag.y) * 0.0045;
        this.lastDrag = { x: e.clientX, y: e.clientY };
      }
    });
    on(canvas, "mousedown", (e) => {
      if (!this.active) return;
      this.dragging = true;
      this.lastDrag = { x: e.clientX, y: e.clientY };
      if (!this.locked) this.requestLock();
    });
    on(window, "mouseup", () => (this.dragging = false));
    on(document, "pointerlockchange" as keyof WindowEventMap, () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.canvas;
      this.onLockChange(this.locked);
      if (was && !this.locked && !this.ignoreUnlock && this.active) this.onPause();
      this.ignoreUnlock = false;
    });
    on(canvas, "contextmenu", (e) => e.preventDefault());
  }

  /** Raw mouse input (unadjusted movement) where supported. */
  requestLock() {
    const c = this.canvas as (HTMLCanvasElement & { requestPointerLock: (o?: { unadjustedMovement?: boolean }) => Promise<void> | void }) | null;
    if (!c || !c.requestPointerLock || matchMedia("(pointer: coarse)").matches) return;
    try {
      const p = c.requestPointerLock({ unadjustedMovement: true });
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          const q = c.requestPointerLock();
          if (q && typeof q.catch === "function") q.catch(() => {});
        });
      }
    } catch {
      // pointer lock unavailable (sandboxed frame): drag-to-look still works
    }
  }

  releaseLock() {
    if (document.pointerLockElement) {
      this.ignoreUnlock = true;
      document.exitPointerLock();
    }
  }

  setStick(x: number, y: number) {
    this.stick.x = x;
    this.stick.y = y;
  }

  touchLook(dx: number, dy: number) {
    this.lookX += dx * 0.0062;
    this.lookY += dy * 0.0052;
  }

  touchJump(down: boolean) {
    if (down && !this.touchJumpHeld) this.jumpEdge = true;
    this.touchJumpHeld = down;
  }

  touchDash() {
    this.dashEdge = true;
  }

  touchCam() {
    this.camEdge = true;
  }

  clear() {
    this.jumpEdge = this.dashEdge = this.camEdge = false;
    this.lookX = this.lookY = 0;
  }

  sample(): InputFrame {
    const k = this.keys;
    let mx = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    let my = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    if (this.stick.x || this.stick.y) {
      mx = this.stick.x;
      my = this.stick.y;
    }
    const f: InputFrame = {
      mx,
      my,
      jumpPressed: this.jumpEdge,
      jumpHeld: k.has("Space") || this.touchJumpHeld,
      dashPressed: this.dashEdge,
      camPressed: this.camEdge,
      lookDX: this.lookX,
      lookDY: this.lookY,
    };
    this.clear();
    return f;
  }

  detach() {
    this.releaseLock();
    for (const c of this.cleanup) c();
    this.cleanup = [];
  }
}
