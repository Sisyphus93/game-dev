import { Vector3, type Group } from 'three';
import { clamp01, damp, lerp, smooth } from '../core/math';
import { BLOBS, PRINTS, U } from '../render/scan';
import type { Ctx, Entity, Mats, StageEnv } from '../types';
import { CHALK, SLIPC } from './entities';
import { HandRig, POSES } from './hand';

interface Press { at: Vector3; n: Vector3; from: Vector3; t: number; tell: number; r: number; slot: number; done: boolean; tip: 'i2' | 't2'; yaw: number; harmless: boolean }

const V = new Vector3(), W = new Vector3(), O = new Vector3();
/** ways in, tried in order: straight down, then leaning, then from the side */
const WAYS = [[0, 1, 0], [0.35, 1, 0.1], [-0.35, 1, 0.1], [0.1, 1, 0.4], [0.1, 1, -0.4], [0.9, 0.7, 0], [-0.9, 0.7, 0], [0, 0.7, 0.9], [0, 0.7, -0.9], [0.65, 0.6, 0.65], [-0.65, 0.6, 0.65], [0.65, 0.6, -0.65], [-0.65, 0.6, -0.65]].map((a) => new Vector3(a[0], a[1], a[2]).normalize());

/**
 * Mrs Pell. She works in the gaps between frames, so she is never on screen: only her prints are.
 * The hand itself is left in shot for two exposures per press, the way an animator's sometimes is.
 */
export class Maker {
  attention = 0;
  hunting = false;
  /** 0..1 how close the air says she is */
  presence = 0;
  readonly hover = new Vector3(0, -99, 0);
  private readonly rig: HandRig;
  private readonly last = new Vector3();
  private readonly presses: Press[] = [];
  private print = 0;
  private left = 0;
  private wait = 0;
  private flash = 0;
  private quiet = 0;
  private slot = 0;
  cfg: StageEnv['maker'] = { gain: 0, presses: 0, gap: 1, tell: 1 };
  ents: Entity[] = [];
  onHit: () => void = () => {};
  onHunt: (on: boolean) => void = () => {};

  constructor(mats: Mats, readonly root: Group) {
    this.rig = new HandRig(mats.scan, 0.4);
    this.rig.mesh.visible = false;
    root.add(this.rig.mesh);
  }

  reset(cfg: StageEnv['maker'], ents: Entity[]) {
    this.cfg = cfg; this.ents = ents; this.attention = 0; this.hunting = false; this.presses.length = 0; this.flash = 0; this.left = 0; this.presence = 0;
    this.rig.mesh.visible = false; this.hover.set(0, -99, 0);
    for (let i = 0; i < PRINTS; i++) { U.uPrintP.value[i].set(0, -999, 0, 0.01); U.uPrintN.value[i].set(0, 1, 0, 0); }
    U.uBlobK.value.fill(0);
  }
  calm() { this.attention = 0; this.left = 0; this.presses.length = 0; U.uBlobK.value.fill(0); if (this.hunting) { this.hunting = false; this.onHunt(false); } }

  noise(p: Vector3, amount: number) {
    if (!this.cfg.gain) return;
    this.attention = Math.min(1.05, this.attention + amount * this.cfg.gain * (this.hunting ? 0 : 1));
    if (amount > 0.006) { this.last.copy(p); this.quiet = 0; }
  }

  /** find a surface and a way for an arm to reach it; if a roof is in the way she presses the roof */
  queue(c: Ctx, at: Vector3, tell: number, harmless = false): boolean {
    O.set(at.x, at.y + 1.1, at.z);
    const g = c.world.ray(O, W.set(0, -1, 0), 7);
    if (!g) return false;
    const p = g.point.clone(), n = g.normal.clone();
    let way: Vector3 | null = null, far = 0;
    for (const w of WAYS) { const h = c.world.ray(V.copy(p).addScaledVector(n, 0.35), w, 12, false), d = h ? h.t : 12; if (d > far + 0.5) { far = d; way = w; } if (d > 8.5) break; }
    if (!way) return false;
    if (far < 4.5) {
      const h = c.world.ray(V.set(p.x, p.y + 15, p.z), W.set(0, -1, 0), 14.5);
      if (!h) return false;
      p.copy(h.point); n.copy(h.normal); way = WAYS[0];
    }
    this.slot = (this.slot + 1) % BLOBS;
    this.presses.push({ at: p, n, from: way.clone(), t: 0, tell, r: 1.3, slot: this.slot, done: false, tip: Math.random() < 0.55 ? 't2' : 'i2', yaw: Math.random() * 6.28, harmless });
    c.audio.play('tell', p, 0.8);
    return true;
  }

  private land(p: Press, c: Ctx) {
    p.done = true;
    const i = this.print++ % PRINTS;
    U.uPrintP.value[i].set(p.at.x, p.at.y, p.at.z, p.r); U.uPrintN.value[i].set(p.n.x, p.n.y, p.n.z, 1);
    const m = this.rig;
    m.pose(p.tip === 'i2' ? POSES.poke : POSES.thumb, c.clock.tick);
    m.reach(p.tip, p.at, V.copy(p.from).negate().clone(), p.yaw);
    m.mesh.visible = true; this.flash = 2;
    c.audio.play('press', p.at, 1.1); c.shake(1.0, p.at);
    const wet = c.world.ray(V.copy(p.at).addScaledVector(p.n, 0.3), W.copy(p.n).negate(), 0.8);
    c.fx.ring(p.at, p.n, p.r, wet && (wet.mat === 0 || wet.mat === 7) ? SLIPC : CHALK);
    for (const e of this.ents) e.press?.(p.at, 2.4, c);
    c.solver.bodies.forEach((b) => { const d = b.p.distanceTo(p.at); if (d < 6 && b.pts.length) { V.subVectors(b.p, p.at).normalize().multiplyScalar((1 - d / 6) * 5 / b.im); V.y += 2 / b.im; b.impulse(V, b.p); } });
    const f = c.player.body.pos;
    if (!p.harmless && c.player.alive && Math.hypot(f.x - p.at.x, f.z - p.at.z) < p.r + 0.12 && f.y - p.at.y < 1.5 && f.y - p.at.y > -1.4) { c.player.harm(0.36, 'press', p.at); this.onHit(); }
  }

  fixed(dt: number, c: Ctx) {
    const P = c.player.body, sp = Math.hypot(P.vel.x, P.vel.z);
    this.quiet += dt;
    if (this.cfg.gain && c.player.alive) {
      if (!this.hunting) {
        this.attention = Math.max(0, this.attention - dt * (sp < 0.3 && P.grounded ? 0.15 : 0.03));
        if (this.attention >= 1) { this.hunting = true; this.left = this.cfg.presses; this.wait = 0.5; this.onHunt(true); c.audio.play('hunt', P.pos, 0.9); }
      } else {
        this.wait -= dt;
        if (this.wait <= 0 && this.left > 0) {
          const k = this.left / this.cfg.presses, hush = this.quiet > 0.7;
          // she aims where the sound was, leading it; hold still and she is only guessing
          const spread = hush ? 2.2 + Math.random() * 2.6 : lerp(0.2, 2.6, Math.pow(k, 2)), a = Math.random() * 6.28;
          V.copy(this.last).addScaledVector(P.vel, hush ? 0 : 0.3 * (1 - k * 0.5)).add(W.set(Math.cos(a) * spread, 0.4, Math.sin(a) * spread));
          if (!this.queue(c, V.clone(), this.cfg.tell)) this.queue(c, this.last.clone(), this.cfg.tell);
          this.left--; this.wait = this.cfg.gap * (0.85 + Math.random() * 0.3);
        }
        if (this.left <= 0 && !this.presses.length) { this.hunting = false; this.attention = 0.12; this.onHunt(false); }
      }
    }
    for (const p of this.presses) {
      p.t += dt;
      const k = clamp01(p.t / p.tell);
      if (!p.done) {
        U.uBlobP.value[p.slot].set(p.at.x, p.at.y, p.at.z, lerp(4.6, 1.75, Math.sqrt(k))); U.uBlobK.value[p.slot] = 0.9 * smooth(0, 0.75, k);
        if (k >= 1) this.land(p, c);
      } else U.uBlobK.value[p.slot] = 0.9 * (1 - smooth(0, 0.3, p.t - p.tell));
    }
    for (let i = this.presses.length - 1; i >= 0; i--) if (this.presses[i].t > this.presses[i].tell + 0.35) { U.uBlobK.value[this.presses[i].slot] = 0; this.presses.splice(i, 1); }
    const next = this.presses.find((p) => !p.done);
    if (next) this.hover.copy(next.at).addScaledVector(next.from, 4); else if (this.attention > 0.35) this.hover.set(this.last.x + Math.sin(c.time * 0.4) * 6, this.last.y + 5, this.last.z + Math.cos(c.time * 0.33) * 6);
    this.presence = damp(this.presence, this.hunting ? 1 : next ? 0.9 : smooth(0.35, 1, this.attention) * 0.7, 3, dt);
  }

  tick() {
    if (this.flash > 0) { this.flash--; if (this.flash === 0) this.rig.mesh.visible = false; }
  }
}
