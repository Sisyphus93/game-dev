export interface FrameInput {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  zoom: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  camPressed: boolean;
  cupHeld: boolean;
}

export class Input {
  private el: HTMLElement;
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private zoom = 0;
  private jumpEdge = false;
  private dashEdge = false;
  private camEdge = false;
  private dragging = false;
  private rightDown = false;
  private hadLock = false;
  sensitivity = 1;
  locked = false;
  touch = { x: 0, y: 0, jump: false, cup: false };
  onPause: () => void = () => {};
  onConfirm: () => void = () => {};
  private cleanups: (() => void)[] = [];

  constructor(el: HTMLElement) {
    this.el = el;
    const on = <K extends keyof WindowEventMap>(t: Window | Document | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void) => {
      t.addEventListener(type, fn as EventListener);
      this.cleanups.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(window, "keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (e.code === "Space") this.jumpEdge = true;
        if (e.code === "ShiftLeft" || e.code === "ShiftRight") this.dashEdge = true;
        if (e.code === "KeyV" || e.code === "KeyC") this.camEdge = true;
        if (e.code === "Escape" || e.code === "KeyP") this.onPause();
        if (e.code === "Enter" || e.code === "Space") this.onConfirm();
      }
      this.keys.add(e.code);
    });
    on(window, "keyup", (e) => this.keys.delete(e.code));
    on(window, "blur", () => this.reset());
    on(el, "mousedown", (e) => {
      if (e.button === 2) this.rightDown = true;
      if (e.button === 0) {
        this.dragging = true;
        if (!this.locked) this.requestLock();
      }
    });
    on(window, "mouseup", (e) => {
      if (e.button === 2) this.rightDown = false;
      if (e.button === 0) this.dragging = false;
    });
    on(el, "contextmenu", (e) => e.preventDefault());
    on(window, "mousemove", (e) => {
      if (this.locked || this.dragging || this.rightDown) {
        // guard against the occasional huge spike some browsers report on lock
        if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) {
          this.lookX += e.movementX;
          this.lookY += e.movementY;
        }
      }
    });
    on(el, "wheel", (e) => {
      this.zoom += Math.sign(e.deltaY);
    });
    const lockChange = () => {
      const now = document.pointerLockElement === this.el;
      if (!now && this.locked && this.hadLock) this.onPause();
      this.locked = now;
      if (now) this.hadLock = true;
    };
    document.addEventListener("pointerlockchange", lockChange);
    this.cleanups.push(() => document.removeEventListener("pointerlockchange", lockChange));
  }

  requestLock() {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    const el = this.el as unknown as { requestPointerLock: (o?: unknown) => Promise<void> | undefined };
    try {
      const r = el.requestPointerLock({ unadjustedMovement: true });
      if (r && typeof r.catch === "function") {
        r.catch(() => {
          try {
            el.requestPointerLock()?.catch?.(() => {});
          } catch {
            /* pointer lock unavailable – drag-look still works */
          }
        });
      }
    } catch {
      /* pointer lock unavailable */
    }
  }

  releaseLock() {
    this.hadLock = false;
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  addTouchLook(dx: number, dy: number) {
    this.lookX += dx * 1.7;
    this.lookY += dy * 1.7;
  }

  pressJump() {
    this.jumpEdge = true;
  }
  pressDash() {
    this.dashEdge = true;
  }
  pressCam() {
    this.camEdge = true;
  }

  reset() {
    this.keys.clear();
    this.rightDown = false;
    this.dragging = false;
    this.jumpEdge = this.dashEdge = this.camEdge = false;
    this.lookX = this.lookY = this.zoom = 0;
    this.touch = { x: 0, y: 0, jump: false, cup: false };
  }

  consume(): FrameInput {
    const k = (c: string) => this.keys.has(c);
    let x = (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0);
    let y = (k("KeyW") || k("ArrowUp") ? 1 : 0) - (k("KeyS") || k("ArrowDown") ? 1 : 0);
    x += this.touch.x;
    y += this.touch.y;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    const out: FrameInput = {
      moveX: x,
      moveY: y,
      lookX: this.lookX * this.sensitivity,
      lookY: this.lookY * this.sensitivity,
      zoom: this.zoom,
      jumpPressed: this.jumpEdge,
      jumpHeld: k("Space") || this.touch.jump,
      dashPressed: this.dashEdge,
      camPressed: this.camEdge,
      cupHeld: k("KeyE") || k("KeyF") || this.rightDown || this.touch.cup,
    };
    this.lookX = this.lookY = this.zoom = 0;
    this.jumpEdge = this.dashEdge = this.camEdge = false;
    return out;
  }

  dispose() {
    this.releaseLock();
    this.cleanups.forEach((f) => f());
  }
}
