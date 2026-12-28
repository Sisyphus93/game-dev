import { clamp } from "./math";

const MOVE: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export interface StickState {
  active: boolean;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

/** Keyboard, mouse (locked or drag) and touch collapsed into one intent. */
export class Input {
  enabled = false;
  sens = 1;
  invertY = false;
  readonly touch: boolean;
  stick: StickState = { active: false, ox: 0, oy: 0, x: 0, y: 0 };
  onStick: ((s: StickState) => void) | null = null;
  onPause: (() => void) | null = null;
  onUnlock: (() => void) | null = null;
  onMute: (() => void) | null = null;
  locked = false;
  jumpHeld = false;
  lastDevice: "keys" | "touch" = "keys";
  /** set by automated tests to drive the puppet directly */
  override: { x: number; y: number } | null = null;

  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private jumpEdge = false;
  private dashEdge = false;
  private camEdge = false;
  private stickId = -1;
  private lookId = -1;
  private lastX = 0;
  private lastY = 0;
  private off: (() => void)[] = [];

  constructor(private el: HTMLElement) {
    this.touch = matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
    if (this.touch) this.lastDevice = "touch";
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement | Document, k: K | string, f: (e: any) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k as string, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k as string, f as EventListener, o));
    };

    on(window, "keydown", (e: KeyboardEvent) => {
      if (e.code === "KeyM" && !e.repeat) this.onMute?.();
      if (!this.enabled) return;
      if (e.code in MOVE || e.code === "Space") e.preventDefault();
      if (e.repeat) return;
      this.lastDevice = "keys";
      this.keys.add(e.code);
      if (e.code === "Space") this.pressJump(true);
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") this.dashEdge = true;
      if (e.code === "KeyV" || e.code === "KeyC") this.camEdge = true;
      if (e.code === "KeyP" || (e.code === "Escape" && !this.locked)) this.onPause?.();
    });
    on(window, "keyup", (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      if (e.code === "Space") this.pressJump(false);
    });
    on(window, "blur", () => this.clear());

    on(document, "pointerlockchange", () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.el;
      if (was && !this.locked) this.onUnlock?.();
    });
    on(document, "mousemove", (e: MouseEvent) => {
      if (!this.locked || !this.enabled) return;
      this.addLook(e.movementX, e.movementY, 0.0021);
    });

    on(this.el, "contextmenu", (e: Event) => e.preventDefault());
    on(this.el, "pointerdown", (e: PointerEvent) => {
      if (!this.enabled) return;
      if (e.pointerType === "mouse") {
        this.lock();
        if (this.lookId < 0) {
          this.lookId = e.pointerId;
          this.lastX = e.clientX;
          this.lastY = e.clientY;
        }
        return;
      }
      this.lastDevice = "touch";
      e.preventDefault();
      if (e.clientX < innerWidth * 0.45 && this.stickId < 0) {
        this.stickId = e.pointerId;
        this.stick = { active: true, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
        this.onStick?.(this.stick);
      } else if (this.lookId < 0) {
        this.lookId = e.pointerId;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
      this.el.setPointerCapture?.(e.pointerId);
    });
    on(this.el, "pointermove", (e: PointerEvent) => {
      if (!this.enabled) return;
      if (e.pointerId === this.stickId) {
        const R = 56;
        let dx = e.clientX - this.stick.ox,
          dy = e.clientY - this.stick.oy;
        const l = Math.hypot(dx, dy);
        if (l > R) {
          dx *= R / l;
          dy *= R / l;
        }
        this.stick = { ...this.stick, x: dx / R, y: dy / R };
        this.onStick?.(this.stick);
      } else if (e.pointerId === this.lookId && !this.locked) {
        this.addLook(e.clientX - this.lastX, e.clientY - this.lastY, e.pointerType === "mouse" ? 0.0042 : 0.0056);
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) {
        this.stickId = -1;
        this.stick = { ...this.stick, active: false, x: 0, y: 0 };
        this.onStick?.(this.stick);
      }
      if (e.pointerId === this.lookId) this.lookId = -1;
    };
    on(window, "pointerup", end);
    on(window, "pointercancel", end);
  }

  private addLook(dx: number, dy: number, k: number) {
    // a pointer-lock warp can report one absurd delta; ignore it
    if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
    this.lookX += dx * k * this.sens;
    this.lookY += dy * k * this.sens * (this.invertY ? -1 : 1);
  }

  lock() {
    if (this.touch || this.locked) return;
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => undefined);
    } catch {
      /* embedded without permission: drag-to-look still works */
    }
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  pressJump(d: boolean) {
    if (d && !this.jumpHeld) this.jumpEdge = true;
    this.jumpHeld = d;
  }
  pressDash() {
    this.dashEdge = true;
  }
  pressCam() {
    this.camEdge = true;
  }

  /** x = strafe, y = forward, length <= 1 */
  move() {
    if (this.override) return this.override;
    let x = 0,
      y = 0;
    for (const k of this.keys) {
      const m = MOVE[k];
      if (m) {
        x += m[0];
        y += m[1];
      }
    }
    x = clamp(x, -1, 1);
    y = clamp(y, -1, 1);
    if (this.stick.active) {
      const l = Math.hypot(this.stick.x, this.stick.y);
      if (l > 0.12) {
        x += this.stick.x;
        y -= this.stick.y;
      }
    }
    const l = Math.hypot(x, y);
    return l > 1 ? { x: x / l, y: y / l } : { x, y };
  }
  takeLook() {
    const r = { x: this.lookX, y: this.lookY };
    this.lookX = this.lookY = 0;
    return r;
  }
  takeJump() {
    const r = this.jumpEdge;
    this.jumpEdge = false;
    return r;
  }
  takeDash() {
    const r = this.dashEdge;
    this.dashEdge = false;
    return r;
  }
  takeCam() {
    const r = this.camEdge;
    this.camEdge = false;
    return r;
  }
  clear() {
    this.keys.clear();
    this.jumpHeld = this.jumpEdge = this.dashEdge = this.camEdge = false;
    this.lookX = this.lookY = 0;
    this.stickId = this.lookId = -1;
    this.stick = { ...this.stick, active: false, x: 0, y: 0 };
    this.onStick?.(this.stick);
  }
  dispose() {
    this.off.forEach((f) => f());
    this.unlock();
  }
}
