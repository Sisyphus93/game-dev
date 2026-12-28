export type Action = 'jump' | 'dash' | 'cam' | 'hush' | 'pause';

export interface InputFrame {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  camPressed: boolean;
  pausePressed: boolean;
  mutePressed: boolean;
  hush: boolean;
}

export class Input {
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private edges = new Set<Action | 'mute'>();
  private touchHeld = new Set<Action>();
  private stickX = 0;
  private stickY = 0;
  private dragging = false;
  private rightMouse = false;
  private lockFailed = false;
  private el: HTMLElement | null = null;
  private abort: AbortController | null = null;
  /** Set while gameplay is active so clicks capture the mouse. */
  wantsLock = false;
  onUnlock: (() => void) | null = null;

  attach(el: HTMLElement) {
    this.detach();
    this.el = el;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    window.addEventListener('keydown', (e) => this.key(e, true), { signal });
    window.addEventListener('keyup', (e) => this.key(e, false), { signal });
    window.addEventListener('blur', () => this.release(), { signal });
    el.addEventListener(
      'mousedown',
      (e) => {
        if (e.button === 2) {
          this.rightMouse = true;
          return;
        }
        this.dragging = true;
        if (this.wantsLock && !this.locked) this.requestLock();
      },
      { signal },
    );
    window.addEventListener(
      'mouseup',
      (e) => {
        if (e.button === 2) this.rightMouse = false;
        else this.dragging = false;
      },
      { signal },
    );
    window.addEventListener(
      'mousemove',
      (e) => {
        if (this.locked || this.dragging) {
          // Guard against browser spikes on lock transitions.
          if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) {
            this.lookX += e.movementX;
            this.lookY += e.movementY;
          }
        }
      },
      { signal },
    );
    el.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (!this.locked) {
          this.release();
          if (this.wantsLock && !this.lockFailed) this.onUnlock?.();
        }
      },
      { signal },
    );
  }

  get locked() {
    return !!this.el && document.pointerLockElement === this.el;
  }

  /** Request raw (unaccelerated) pointer lock, falling back gracefully. */
  requestLock() {
    const el = this.el;
    if (!el || window.matchMedia('(pointer: coarse)').matches) return;
    const fail = () => {
      this.lockFailed = true;
    };
    try {
      const res = el.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined;
      if (res && typeof res.then === 'function') {
        res.then(
          () => (this.lockFailed = false),
          () => {
            try {
              const r2 = el.requestPointerLock() as unknown as Promise<void> | undefined;
              r2?.catch?.(fail);
            } catch {
              fail();
            }
          },
        );
      }
    } catch {
      fail();
    }
  }

  exitLock() {
    this.wantsLock = false;
    if (this.locked) document.exitPointerLock();
  }

  private key(e: KeyboardEvent, down: boolean) {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
    if (down) {
      if (!this.keys.has(code) && !e.repeat) {
        if (code === 'Space') this.edges.add('jump');
        if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyJ') this.edges.add('dash');
        if (code === 'KeyV' || code === 'KeyC') this.edges.add('cam');
        if (code === 'Escape' || code === 'KeyP') this.edges.add('pause');
        if (code === 'KeyM') this.edges.add('mute');
      }
      this.keys.add(code);
    } else this.keys.delete(code);
  }

  /* touch */
  setStick(x: number, y: number) {
    this.stickX = x;
    this.stickY = y;
  }
  touchLook(dx: number, dy: number) {
    this.lookX += dx * 1.7;
    this.lookY += dy * 1.7;
  }
  touch(action: Action, down: boolean) {
    if (down) {
      if (action === 'hush') this.touchHeld.add(action);
      else {
        this.edges.add(action);
        this.touchHeld.add(action);
      }
    } else this.touchHeld.delete(action);
  }

  private release() {
    this.keys.clear();
    this.touchHeld.clear();
    this.dragging = false;
    this.rightMouse = false;
    this.stickX = this.stickY = 0;
  }

  poll(): InputFrame {
    const k = (c: string) => this.keys.has(c);
    let x = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    let y = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    x += this.stickX;
    y += this.stickY;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    const frame: InputFrame = {
      moveX: x,
      moveY: y,
      lookX: this.lookX,
      lookY: this.lookY,
      jumpPressed: this.edges.has('jump'),
      jumpHeld: k('Space') || this.touchHeld.has('jump'),
      dashPressed: this.edges.has('dash'),
      camPressed: this.edges.has('cam'),
      pausePressed: this.edges.has('pause'),
      mutePressed: this.edges.has('mute'),
      hush: k('KeyE') || k('KeyQ') || this.rightMouse || this.touchHeld.has('hush'),
    };
    this.lookX = this.lookY = 0;
    this.edges.clear();
    return frame;
  }

  detach() {
    this.abort?.abort();
    this.abort = null;
    this.release();
    this.edges.clear();
    if (this.locked) document.exitPointerLock();
    this.el = null;
  }
}
