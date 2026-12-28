import { Vector3 } from 'three';
import type { Sound, StageEnv } from '../types';

type Bed = StageEnv['bed'];
const V = new Vector3();
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** The lullaby, one struck bowl per witness. Twelve witnesses, twelve notes. */
export const LULLABY = [71, 67, 69, 64, 67, 62, 64, 71, 69, 67, 66, 64];

/**
 * Everything is synthesised: struck porcelain is a small bank of inharmonic modes,
 * clay is filtered noise, and the room is a generated impulse response per stage.
 */
export class AudioEngine implements Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private send!: GainNode;
  private conv!: ConvolverNode;
  private wetG!: GainNode;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private bedG: GainNode | null = null;
  private bedStop: (() => void) | null = null;
  private dread!: GainNode;
  private dreadLp!: BiquadFilterNode;
  volume = 0.8;
  private env: StageEnv['reverb'] = { len: 2, tone: 2500, wet: 0.3 };
  private pendingBed: Bed | null = null;
  readonly ear = new Vector3();
  readonly right = new Vector3(1, 0, 0);
  private moist = 1;
  stage = 0;

  /** must be called from a gesture */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.out = c.createGain(); this.out.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3.4; comp.attack.value = 0.004; comp.release.value = 0.22;
    this.out.connect(comp).connect(c.destination);
    this.send = c.createGain(); this.conv = c.createConvolver(); this.wetG = c.createGain(); this.send.connect(this.conv).connect(this.wetG).connect(this.out);
    const n = c.sampleRate * 3;
    this.white = c.createBuffer(1, n, c.sampleRate); this.brown = c.createBuffer(1, n, c.sampleRate);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0); let l = 0;
    for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.4; }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; b[i] = b[i] * k + b[n - 2000 + i] * (1 - k); }
    this.dread = c.createGain(); this.dread.gain.value = 0; this.dreadLp = c.createBiquadFilter(); this.dreadLp.type = 'lowpass'; this.dreadLp.frequency.value = 160;
    for (const f of [46.2, 48.9, 69.6]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(this.dreadLp); o.start(); }
    this.dreadLp.connect(this.dread).connect(this.out); this.dread.connect(this.send);
    this.room(this.env);
    if (this.pendingBed) this.bed(this.pendingBed);
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  suspend(on: boolean) { if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : this.volume, this.ctx.currentTime, 0.12); }

  room(e: StageEnv['reverb']) {
    this.env = e;
    const c = this.ctx; if (!c) return;
    const n = Math.floor(c.sampleRate * e.len), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let y = 0; for (let i = 0; i < n; i++) { const t = i / n, k = Math.min(1, (e.tone * (1 - t * 0.75) * 6.28) / c.sampleRate); y += ((Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) - y) * k; d[i] = y * (i < 500 ? i / 500 : 1); } }
    this.conv.buffer = b; this.wetG.gain.value = e.wet * 2.2;
  }

  /** 0..1 tension bed, driven by how closely she is listening */
  tension(k: number, moisture: number) {
    this.moist = moisture;
    if (!this.ctx) return;
    this.dread.gain.setTargetAtTime(k * k * 0.13, this.ctx.currentTime, 0.25); this.dreadLp.frequency.setTargetAtTime(90 + k * 210, this.ctx.currentTime, 0.3);
  }

  private bus(at: Vector3 | null | undefined, gain: number): { n: AudioNode; t: number } | null {
    const c = this.ctx; if (!c || c.state !== 'running') return null;
    const g = c.createGain(), p = c.createStereoPanner();
    let k = gain, pan = 0;
    if (at) { V.subVectors(at, this.ear); const d = V.length(); k *= 1 / (1 + Math.pow(d / 9, 1.7)); pan = d > 0.4 ? (V.dot(this.right) / d) * Math.min(1, d / 3) * 0.8 : 0; }
    if (k < 0.004) return null;
    g.gain.value = k; p.pan.value = pan; g.connect(p); p.connect(this.out); p.connect(this.send);
    return { n: g, t: c.currentTime + 0.002 };
  }
  private modes(o: AudioNode, t: number, f: number, set: [number, number, number][], g: number) {
    const c = this.ctx!;
    for (const [r, a, d] of set) { const os = c.createOscillator(), e = c.createGain(); os.frequency.value = f * r; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(a * g, t + 0.003); e.gain.exponentialRampToValueAtTime(0.0001, t + d); os.connect(e).connect(o); os.start(t); os.stop(t + d + 0.02); }
  }
  private hiss(o: AudioNode, t: number, type: BiquadFilterType, f0: number, f1: number, q: number, a: number, d: number, g: number, brown = false) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain();
    s.buffer = brown ? this.brown : this.white; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + d);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    s.connect(f).connect(e).connect(o); s.start(t, Math.random() * 2); s.stop(t + a + d + 0.03);
  }
  private thud(o: AudioNode, t: number, f0: number, f1: number, d: number, g: number) {
    const c = this.ctx!, s = c.createOscillator(), e = c.createGain(); s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + d * 0.6); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + d); s.connect(e).connect(o); s.start(t); s.stop(t + d + 0.02);
  }
  private bowl(o: AudioNode, t: number, note: number, g: number, long = 1) {
    this.modes(o, t, hz(note), [[1, 1, 3.4 * long], [1.006, 0.6, 3.1 * long], [2.71, 0.42, 1.7 * long], [5.18, 0.2, 0.8 * long], [8.3, 0.09, 0.35], [0.5, 0.12, 2]], g * 0.2);
    this.hiss(o, t, 'bandpass', 5200, 2600, 2, 0.001, 0.035, g * 0.12);
  }

  note(i: number, delay = 0, gain = 1) { const b = this.bus(null, gain); if (b) this.bowl(b.n, b.t + delay, LULLABY[i % 12], 1, 1.4); }
  /** the whole lullaby, as she used to hum it */
  lullaby() { const at = [0, 0.95, 1.4, 1.9, 3.8, 4.75, 5.2, 5.7, 7.6, 8.55, 9.0, 9.6]; at.forEach((t, i) => this.note(i, t * 1.12 + 1, 0.95)); }

  play(id: string, at: Vector3 | null = null, gain = 1, rate = 1) {
    const b = this.bus(at, gain); if (!b) return;
    const { n, t } = b, r = Math.random;
    const damp = this.moist;
    switch (id) {
      case 'step': this.hiss(n, t, 'bandpass', (damp > 0.5 ? 380 : 1500) * rate, damp > 0.5 ? 180 : 700, 1.4, 0.004, damp > 0.5 ? 0.085 : 0.045, 0.75); this.thud(n, t, 150 * rate, 70, 0.07, 0.36); if (damp < 0.35) this.modes(n, t, 2100 * rate, [[1, 0.1, 0.05], [2.3, 0.05, 0.03]], 1); break;
      case 'jump': this.hiss(n, t, 'bandpass', 420, 1300, 1.6, 0.02, 0.13, 0.5); break;
      case 'land': this.thud(n, t, 130 * rate, 46, 0.2, 0.95); this.hiss(n, t, 'lowpass', 1300, 260, 0.7, 0.003, 0.14, 0.55); if (damp < 0.35) this.modes(n, t, 1500, [[1, 0.14, 0.12], [2.7, 0.07, 0.07]], 1); break;
      case 'dash': this.hiss(n, t, 'bandpass', 300, 1900, 1.1, 0.03, 0.26, 0.95); this.hiss(n, t + 0.02, 'lowpass', 700, 160, 2, 0.02, 0.2, 0.7); break;
      case 'tell': this.hiss(n, t, 'bandpass', 170, 620, 5, 0.75, 0.25, 0.75, true); this.hiss(n, t, 'bandpass', 2400, 3300, 9, 0.6, 0.3, 0.05); break;
      case 'press': this.thud(n, t, 78, 23, 1.15, 1.9); this.thud(n, t, 150, 40, 0.3, 0.9); this.hiss(n, t, 'lowpass', 1500, 110, 1.2, 0.003, 0.46, 1.25); this.hiss(n, t + 0.05, 'bandpass', 900, 330, 3, 0.03, 0.34, 0.65); break;
      case 'hunt': this.modes(n, t, 58.27, [[1, 0.8, 3.2], [1.06, 0.7, 3.2], [2.02, 0.25, 2.4], [2.91, 0.12, 1.8]], 0.55); this.hiss(n, t, 'bandpass', 240, 90, 4, 0.5, 2, 0.4, true); break;
      case 'shatter': for (let i = 0; i < 22; i++) this.modes(n, t + i * i * 0.0018 + r() * 0.05, 1500 + r() * 4600, [[1, 0.2, 0.1 + r() * 0.3], [2.76, 0.1, 0.1]], 0.5); this.hiss(n, t, 'highpass', 2600, 1300, 0.7, 0.002, 0.22, 0.75); this.thud(n, t, 200, 60, 0.12, 0.6); break;
      case 'crumble': for (let i = 0; i < 12; i++) { this.thud(n, t + r() * 0.32, 120 + r() * 170, 60, 0.09, 0.32); this.hiss(n, t + r() * 0.36, 'bandpass', 700 + r() * 2200, 500, 2, 0.002, 0.08, 0.32); } break;
      case 'crack': this.hiss(n, t, 'bandpass', 2600, 1900, 3, 0.001, 0.04, 0.85); this.modes(n, t, 1750, [[1, 0.24, 0.07], [2.4, 0.12, 0.04]], 1); this.hiss(n, t + 0.13, 'bandpass', 2000, 1500, 3, 0.001, 0.05, 0.5); break;
      case 'rewind': for (let i = 0; i < 9; i++) this.hiss(n, t + i * 0.083, 'bandpass', 500 + i * 160, 900 + i * 160, 2, 0.05, 0.02, 0.24); break;
      case 'creak': { const f = 90 + r() * 60; for (let i = 0; i < 9; i++) this.modes(n, t + i * (0.045 + r() * 0.02), f * (1 + i * 0.035), [[1, 0.2, 0.05], [3.1, 0.14, 0.04], [6.3, 0.07, 0.03]], 0.9); break; }
      case 'drink': for (let i = 0; i < 5; i++) this.modes(n, t + i * 0.075, 520 + r() * 520 + i * 60, [[1, 0.16, 0.07]], 0.8); break;
      case 'drip': this.modes(n, t, 900 * rate, [[1, 0.3, 0.05]], 1); this.thud(n, t + 0.01, 520 * rate, 1150 * rate, 0.09, 0.24); break;
      case 'cone0': case 'cone1': case 'cone2': { const i = this.stage * 3 + Number(id[4]); this.bowl(n, t, LULLABY[i % 12], 1.25, 1.5); this.bowl(n, t + 0.05, LULLABY[i % 12] - 24, 0.6, 1.4); break; }
      case 'basin': this.bowl(n, t, 76, 0.55); this.bowl(n, t + 0.16, 83, 0.36); break;
      case 'unseal': for (let i = 0; i < 16; i++) this.thud(n, t + i * 0.03 + r() * 0.1, 90 + r() * 120, 44, 0.18, 0.5); this.hiss(n, t, 'lowpass', 2200, 200, 0.8, 0.01, 0.9, 0.9); this.bowl(n, t + 0.4, 52, 0.7, 1.6); break;
      case 'ignite': this.hiss(n, t, 'lowpass', 90, 900, 0.8, 1.1, 1.8, 1.8, true); this.thud(n, t + 0.7, 60, 26, 1.6, 1.5); break;
      case 'updraft': this.hiss(n, t, 'bandpass', 240, 1100, 1, 0.3, 0.7, 0.75); break;
      case 'sip': this.hiss(n, t, 'bandpass', 1900, 3400, 7, 0.16, 0.1, 0.5); this.hiss(n, t + 0.1, 'bandpass', 700, 420, 5, 0.03, 0.1, 0.45); break;
      case 'grit': this.hiss(n, t, 'bandpass', 1100 + r() * 700, 700, 3, 0.01, 0.075, 0.5); break;
      case 'wake': for (let i = 0; i < 7; i++) { this.hiss(n, t + i * 0.13 + r() * 0.05, 'bandpass', 900 + r() * 900, 600, 4, 0.01, 0.07, 0.7); } this.modes(n, t + 0.3, hz(51), [[1, 0.4, 3], [1.06, 0.4, 3], [1.5, 0.2, 2]], 0.5); break;
      case 'bonedry': this.modes(n, t, 1870, [[1, 0.2, 0.25], [1.41, 0.14, 0.2], [2.9, 0.1, 0.1]], 1); this.hiss(n, t, 'highpass', 3000, 4200, 1, 0.01, 0.4, 0.3); break;
      case 'melt': this.hiss(n, t, 'lowpass', 900, 120, 3, 0.1, 1.5, 0.9); for (let i = 0; i < 8; i++) this.thud(n, t + 0.2 + i * 0.14 + r() * 0.06, 170 + r() * 90, 330 + r() * 170, 0.09, 0.24); break;
      case 'handrise': this.thud(n, t, 52, 24, 2.8, 1.5); this.hiss(n, t, 'lowpass', 120, 520, 1, 1.6, 1.8, 1.2, true); break;
      case 'lift': this.modes(n, t, hz(40), [[1, 0.5, 8], [1.5, 0.35, 8], [2, 0.25, 7], [3, 0.12, 6]], 0.6); break;
      case 'ui': this.modes(n, t, 1320 * rate, [[1, 0.1, 0.12], [2.7, 0.05, 0.06]], 1); break;
      case 'cam': this.hiss(n, t, 'bandpass', 2600, 1700, 5, 0.001, 0.03, 0.4); this.hiss(n, t + 0.07, 'bandpass', 1900, 1300, 5, 0.001, 0.03, 0.4); break;
      case 'respawn': this.play('rewind', at, gain); this.bowl(n, t + 0.7, 64, 0.35); break;
    }
  }

  bed(kind: Bed) {
    this.pendingBed = kind;
    const c = this.ctx; if (!c) return;
    const old = this.bedG, stop = this.bedStop;
    if (old) { old.gain.setTargetAtTime(0, c.currentTime, 0.7); setTimeout(() => { stop?.(); old.disconnect(); }, 3500); }
    const g = (this.bedG = c.createGain()); g.gain.value = 0; g.gain.setTargetAtTime(1, c.currentTime + 0.2, 1.4); g.connect(this.out);
    const rev = c.createGain(); rev.gain.value = 0.4; g.connect(rev).connect(this.send);
    const src: AudioScheduledSourceNode[] = [], timers: number[] = [];
    const loop = (buf: AudioBuffer, type: BiquadFilterType, f: number, q: number, gain: number, lfo = 0, depth = 0) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), e = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; e.gain.value = gain; s.connect(b).connect(e).connect(g); s.start(0, Math.random() * 2); src.push(s); if (lfo) { const o = c.createOscillator(), d = c.createGain(); o.frequency.value = lfo; d.gain.value = depth; o.connect(d).connect(e.gain); o.start(); src.push(o); } };
    const tone = (f: number, gain: number, type: OscillatorType = 'sine', lfo = 0) => { const o = c.createOscillator(), e = c.createGain(); o.type = type; o.frequency.value = f; e.gain.value = gain; o.connect(e).connect(g); o.start(); src.push(o); if (lfo) { const l = c.createOscillator(), d = c.createGain(); l.frequency.value = lfo; d.gain.value = gain * 0.7; l.connect(d).connect(e.gain); l.start(); src.push(l); } };
    const every = (a: number, b: number, f: () => void) => { const go = () => { f(); timers.push(window.setTimeout(go, (a + Math.random() * (b - a)) * 1000)); }; timers.push(window.setTimeout(go, (a + Math.random() * (b - a)) * 1000)); };
    const far = () => V.set(this.ear.x + (Math.random() - 0.5) * 26, this.ear.y + 6, this.ear.z + (Math.random() - 0.5) * 26).clone();
    if (kind === 'cellar') { loop(this.brown, 'lowpass', 170, 0.6, 0.34); loop(this.brown, 'bandpass', 420, 1.2, 0.2, 0.17, 0.12); tone(41, 0.05); tone(41.6, 0.05); every(3, 9, () => this.play('drip', far(), 0.6, 0.6 + Math.random())); every(13, 26, () => this.play('creak', far(), 0.9, 1)); }
    else if (kind === 'loft') { loop(this.brown, 'lowpass', 230, 0.5, 0.2); tone(100, 0.008, 'triangle'); tone(55, 0.035, 'sine', 0.09); tone(55.7, 0.035); every(5, 12, () => this.play('creak', far(), 1)); every(15, 30, () => this.play('grit', far(), 1.6)); }
    else if (kind === 'chalk') { loop(this.white, 'bandpass', 620, 0.8, 0.035, 0.08, 0.02); loop(this.white, 'bandpass', 1900, 5, 0.012, 0.05, 0.009); tone(987, 0.0035, 'sine', 0.13); tone(1318, 0.0028, 'sine', 0.07); tone(73.4, 0.03, 'sine', 0.05); every(7, 16, () => this.play('grit', far(), 1.3)); every(18, 34, () => this.note(Math.floor(Math.random() * 12), 0, 0.12)); }
    else if (kind === 'kiln') { loop(this.brown, 'lowpass', 110, 0.8, 0.75, 0.23, 0.2); loop(this.brown, 'bandpass', 380, 0.8, 0.28, 0.6, 0.12); tone(36.7, 0.09); tone(37.3, 0.09); every(0.3, 1.1, () => this.play('crack', far(), 0.22)); }
    else if (kind === 'rain') { loop(this.white, 'highpass', 1500, 0.4, 0.06, 0.11, 0.015); loop(this.white, 'bandpass', 700, 0.5, 0.06); loop(this.brown, 'lowpass', 200, 0.5, 0.2); every(0.1, 0.4, () => this.play('drip', far(), 0.4, 0.9 + Math.random())); }
    else { loop(this.brown, 'lowpass', 200, 0.5, 0.17); tone(49, 0.03, 'sine', 0.07); let i = 0; every(3.2, 5.5, () => this.note(i++, 0, 0.3)); every(11, 21, () => this.play('creak', far(), 0.6)); }
    this.bedStop = () => { src.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } }); timers.forEach(clearTimeout); };
  }
  dispose() { this.bedStop?.(); void this.ctx?.close(); this.ctx = null; }
}
