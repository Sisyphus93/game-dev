import { Vector3 } from 'three';
import { clamp } from './core/math';

type Ctx = AudioContext;
const v = new Vector3();

/**
 * Everything you hear is synthesised: enamel on plaster, thread, springs, a room
 * that is slightly too large. No samples.
 */
export class Sound {
  private c: Ctx | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private bed: { stop(): void } | null = null;
  private hum: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode } | null = null;
  private heart = 0;
  private ear = { pos: new Vector3(), right: new Vector3(1, 0, 0) };
  volume = 0.8;

  /** Must be called from a user gesture. */
  wake() {
    if (this.c) { void this.c.resume(); return; }
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const c = (this.c = new AC());
      this.master = c.createGain(); this.master.gain.value = this.volume;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004;
      this.master.connect(comp); comp.connect(c.destination);
      this.dry = c.createGain(); this.dry.gain.value = 0.85; this.dry.connect(this.master);
      const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.42 * t); d[i] = lp * Math.pow(1 - t, 3.4) * (i < 900 ? i / 900 : 1); } }
      const conv = c.createConvolver(); conv.buffer = ir;
      this.wet = c.createGain(); this.wet.gain.value = 0.5; this.wet.connect(conv); conv.connect(this.master);
      const n = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.c = null; }
  }
  setVolume(k: number) { this.volume = k; if (this.c) this.master.gain.setTargetAtTime(k, this.c.currentTime, 0.05); }
  listen(pos: Vector3, right: Vector3) { this.ear.pos.copy(pos); this.ear.right.copy(right); }
  hush(on: boolean) { if (this.c) this.master.gain.setTargetAtTime(on ? this.volume * 0.18 : this.volume, this.c.currentTime, 0.12); }

  private out(p?: Vector3, send = 0.35, reach = 9) {
    const c = this.c!, g = c.createGain(), pan = c.createStereoPanner(), s = c.createGain();
    if (p) { v.subVectors(p, this.ear.pos); const d = v.length(); g.gain.value = 1 / (1 + (d / reach) ** 2); pan.pan.value = clamp(v.dot(this.ear.right) / Math.max(2, d), -0.85, 0.85); }
    s.gain.value = send; g.connect(pan); pan.connect(this.dry); pan.connect(s); s.connect(this.wet);
    return g;
  }
  private tone(to: AudioNode, type: OscillatorType, f0: number, f1: number, t: number, g: number, at = 0) {
    const c = this.c!, o = c.createOscillator(), a = c.createGain(), T = c.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(f0, T); o.frequency.exponentialRampToValueAtTime(Math.max(8, f1), T + t);
    a.gain.setValueAtTime(0, T); a.gain.linearRampToValueAtTime(g, T + 0.004); a.gain.exponentialRampToValueAtTime(1e-4, T + t);
    o.connect(a); a.connect(to); o.start(T); o.stop(T + t + 0.02);
  }
  private hiss(to: AudioNode, type: BiquadFilterType, f: number, q: number, t: number, g: number, at = 0, f1 = f, attack = 0.003) {
    const c = this.c!, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), T = c.currentTime + at;
    s.buffer = this.noise; s.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, T); b.frequency.exponentialRampToValueAtTime(Math.max(20, f1), T + t);
    a.gain.setValueAtTime(0, T); a.gain.linearRampToValueAtTime(g, T + attack); a.gain.exponentialRampToValueAtTime(1e-4, T + t);
    s.connect(b); b.connect(a); a.connect(to); s.start(T, Math.random()); s.stop(T + t + 0.03);
  }

  play(id: string, p?: Vector3, k = 1) {
    if (!this.c || this.c.state !== 'running') return;
    const r = () => Math.random();
    switch (id) {
      case 'step': { const o = this.out(undefined, 0.22), f = [2100, 900, 1500, 1200, 2600, 3000, 2800, 700, 2300, 1800, 1000, 700][Math.round(k)] ?? 1800; this.tone(o, 'triangle', f * (0.9 + r() * 0.2), f * 0.6, 0.035, 0.12); this.hiss(o, 'bandpass', f * 1.4, 2, 0.03, 0.1); break; }
      case 'jump': { const o = this.out(undefined, 0.2); this.tone(o, 'sine', 260, 520, 0.11, 0.1); this.hiss(o, 'highpass', 3000, 0.7, 0.06, 0.05); break; }
      case 'land': { const o = this.out(undefined, 0.35); this.tone(o, 'sine', 150, 60, 0.13, 0.28 * k); this.tone(o, 'triangle', 1500, 800, 0.05, 0.12 * k); this.hiss(o, 'lowpass', 900, 0.8, 0.14, 0.2 * k); break; }
      case 'dash': { const o = this.out(undefined, 0.3); this.hiss(o, 'bandpass', 700, 1.4, 0.22, 0.32, 0, 3600, 0.02); this.tone(o, 'triangle', 900, 210, 0.16, 0.05); break; }
      case 'snip': { const o = this.out(p, 0.8, 16); this.tone(o, 'triangle', 1240, 1180, 0.5, 0.2); this.tone(o, 'sine', 2490, 2380, 0.7, 0.11, 0.004); this.tone(o, 'sine', 311, 290, 1.4, 0.13, 0.02); this.hiss(o, 'highpass', 5000, 1, 0.04, 0.3); break; }
      case 'tooth': { const o = this.out(undefined, 0.6); [1, 1.498, 2.01].forEach((m, i) => this.tone(o, 'sine', 622 * m, 620 * m, 0.9 - i * 0.2, 0.1 / (i + 1), i * 0.045)); this.tone(o, 'triangle', 2300, 1700, 0.03, 0.14); break; }
      case 'break': { const o = this.out(p, 0.6, 14); this.hiss(o, 'lowpass', 2600, 0.6, 0.38, 0.75, 0, 320); this.tone(o, 'sine', 120, 42, 0.3, 0.6); for (let i = 0; i < 9; i++) this.hiss(o, 'bandpass', 900 + r() * 3200, 4, 0.05, 0.28, 0.04 + r() * 0.5); break; }
      case 'clack': { const o = this.out(p, 0.3, 6); this.tone(o, 'triangle', 1500 + r() * 1300, 1100, 0.028, 0.08 * k); break; }
      case 'knob': { const o = this.out(p, 0.7); [196, 294, 392].forEach((f, i) => this.tone(o, 'sine', f, f * 0.995, 1.3, 0.1, i * 0.07)); this.hiss(o, 'bandpass', 2200, 6, 0.05, 0.4); this.hiss(o, 'bandpass', 1500, 6, 0.06, 0.4, 0.11); break; }
      case 'slam': { const o = this.out(undefined, 1); this.tone(o, 'sine', 95, 28, 0.55, 1.1); this.hiss(o, 'lowpass', 1400, 0.7, 0.3, 1.1, 0, 120); this.hiss(o, 'bandpass', 2700, 3, 0.05, 0.6, 0.012); for (let i = 0; i < 6; i++) this.hiss(o, 'bandpass', 700 + i * 260, 9, 0.07, 0.16, 0.09 + i * 0.045); break; }
      case 'hurt': { const o = this.out(undefined, 0.5); this.hiss(o, 'bandpass', 3400, 1.2, 0.12, 0.7, 0, 900); this.tone(o, 'sawtooth', 780, 140, 0.32, 0.16); this.tone(o, 'sine', 90, 40, 0.3, 0.5); break; }
      case 'die': { const o = this.out(undefined, 0.9); this.hiss(o, 'bandpass', 4200, 0.8, 0.3, 0.8, 0, 700); for (let i = 0; i < 12; i++) this.tone(o, 'triangle', 900 + r() * 2600, 700, 0.06, 0.16, r() * 0.45); this.tone(o, 'sine', 70, 30, 0.8, 0.6); break; }
      case 'glub': { const o = this.out(undefined, 0.4); for (let i = 0; i < 4; i++) this.tone(o, 'sine', 120 + i * 50, 320 + i * 60, 0.12, 0.22, i * 0.12); this.hiss(o, 'lowpass', 500, 1, 0.5, 0.3); break; }
      // hers
      case 'leg': { const o = this.out(p, 0.8, 22); this.tone(o, 'triangle', 720 + r() * 160, 330, 0.09, 0.24 * k); this.tone(o, 'sine', 74, 38, 0.24, 0.5 * k); this.hiss(o, 'bandpass', 3600, 5, 0.04, 0.3 * k); break; }
      case 'raise': { const o = this.out(p, 0.9, 26); this.tone(o, 'sawtooth', 210, 940, 0.55, 0.05); this.tone(o, 'sine', 1850, 2600, 0.55, 0.05); break; }
      case 'stab': { const o = this.out(p, 0.9, 24); this.hiss(o, 'highpass', 2400, 0.8, 0.08, 0.7); this.tone(o, 'sine', 130, 34, 0.35, 0.8); this.tone(o, 'square', 1900, 700, 0.06, 0.08); break; }
      case 'found': { const o = this.out(p, 1, 40); [1, 1.059, 1.414].forEach((m, i) => this.tone(o, 'sawtooth', 330 * m, 300 * m, 1.1, 0.055, i * 0.02)); this.hiss(o, 'bandpass', 1200, 8, 0.7, 0.2, 0, 2600, 0.1); break; }
      case 'loss': { const o = this.out(p, 1, 60); this.tone(o, 'sawtooth', 196, 92, 1.5, 0.12); this.tone(o, 'sine', 392, 170, 1.7, 0.12); this.hiss(o, 'bandpass', 640, 5, 1.3, 0.3, 0, 260, 0.08); break; }
      case 'chatter': { const o = this.out(p, 0.7, 20); for (let i = 0; i < 9; i++) this.tone(o, 'triangle', 1700 + r() * 600, 1200, 0.025, 0.14 * k, i * 0.055 + r() * 0.012); break; }
      case 'jaw': { const o = this.out(p, 0.8, 18); this.tone(o, 'sine', 105, 40, 0.28, 0.8 * k); this.hiss(o, 'bandpass', 1500, 1.4, 0.09, 0.6 * k); this.tone(o, 'triangle', 2100, 900, 0.05, 0.18 * k); break; }
      case 'creak': { const o = this.out(p, 0.8, 20); this.tone(o, 'sawtooth', 160 + r() * 60, 240 + r() * 90, 0.6, 0.045 * k); this.tone(o, 'sawtooth', 170 + r() * 60, 130, 0.5, 0.035 * k, 0.2); break; }
      case 'flare': { const o = this.out(p, 0.4, 12); this.hiss(o, 'bandpass', 420, 0.8, 0.7, 0.7 * k, 0, 1100, 0.08); break; }
      case 'drill': { const o = this.out(p, 0.3, 5); this.tone(o, 'sawtooth', 1480 + r() * 60, 1520, 0.42, 0.035); this.tone(o, 'square', 2960, 3040, 0.42, 0.012); break; }
      case 'drip': { const o = this.out(p, 0.9, 14); this.tone(o, 'sine', 900 + r() * 700, 1700, 0.05, 0.12); break; }
      case 'thread': { const o = this.out(undefined, 0.5); this.tone(o, 'triangle', 330, 1300, 0.32, 0.16); this.hiss(o, 'bandpass', 1300, 3, 0.35, 0.35, 0, 4600, 0.05); break; }
      case 'ui': { const o = this.out(undefined, 0.3); this.tone(o, 'triangle', 1900, 1300, 0.03, 0.1); break; }
    }
  }

  /** Mirror whine: rises as she makes you out. */
  attention(k: number) {
    if (!this.c) return;
    if (!this.hum) {
      const o = this.c.createOscillator(), f = this.c.createBiquadFilter(), g = this.c.createGain();
      o.type = 'sawtooth'; f.type = 'bandpass'; f.Q.value = 12; g.gain.value = 0; o.connect(f); f.connect(g); g.connect(this.dry); g.connect(this.wet); o.start();
      this.hum = { o, f, g };
    }
    const T = this.c.currentTime;
    this.hum.g.gain.setTargetAtTime(k * k * 0.2, T, 0.08); this.hum.o.frequency.setTargetAtTime(220 + 260 * k, T, 0.1); this.hum.f.frequency.setTargetAtTime(700 + 1900 * k, T, 0.1);
  }
  heartbeat(dt: number, rate: number) {
    if (!this.c || rate <= 0) return;
    this.heart += dt * rate;
    if (this.heart < 1) return;
    this.heart = 0;
    const o = this.out(undefined, 0.15);
    this.tone(o, 'sine', 62, 38, 0.13, 0.42); this.tone(o, 'sine', 56, 34, 0.15, 0.3, 0.17);
  }

  /** Room tone and a music box that has lost some of its teeth. */
  ambience(stage: number) {
    this.bed?.stop(); this.bed = null;
    if (!this.c) return;
    const c = this.c, g = c.createGain(), T = c.currentTime;
    g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(1, T + 3); g.connect(this.dry); g.connect(this.wet);
    const root = [55, 49, 46.25, 41.2, 55][stage] ?? 55, nodes: AudioScheduledSourceNode[] = [];
    [[1, 0.075], [1.503, 0.035], [2.996, 0.012], [1.0595 * 2, stage > 1 ? 0.018 : 0.006]].forEach(([m, a], i) => {
      const o = c.createOscillator(), q = c.createGain(), l = c.createOscillator(), lg = c.createGain();
      o.type = i ? 'sine' : 'triangle'; o.frequency.value = root * m; q.gain.value = a;
      l.frequency.value = 0.04 + i * 0.023; lg.gain.value = a * 0.6; l.connect(lg); lg.connect(q.gain);
      o.connect(q); q.connect(g); o.start(); l.start(); nodes.push(o, l);
    });
    const s = c.createBufferSource(), f = c.createBiquadFilter(), ng = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = [420, 700, 520, 360, 420][stage] ?? 420; ng.gain.value = 0.03; s.connect(f); f.connect(ng); ng.connect(g); s.start(); nodes.push(s);
    // original eight-bar tune in a natural minor with the leading note missing
    const tune = [0, 3, 7, 12, 10, 7, 3, -99, 5, 8, 12, 15, -99, 12, 8, 5, 3, 7, 10, 7, 3, 2, -99, 0, -99, -99, 0, 3, 2, -99, 0, -99];
    let i = 0, live = true;
    const play = () => {
      if (!live) return;
      const n = tune[i++ % tune.length];
      if (n > -50 && Math.random() > (stage === 4 ? 0 : 0.24)) {
        const fr = root * 8 * 2 ** (n / 12) * (1 + (Math.random() - 0.5) * 0.007), o = c.createGain(); o.gain.value = stage === 4 ? 0.5 : 0.26; o.connect(this.wet); o.connect(g);
        this.tone(o, 'sine', fr, fr * 0.999, 1.7, 0.09); this.tone(o, 'sine', fr * 3.01, fr * 3, 0.5, 0.022); this.tone(o, 'triangle', fr * 6.2, fr * 6, 0.04, 0.016);
      }
      const rest = i % 32 === 0 ? (stage === 4 ? 900 : 9000 + Math.random() * 9000) : (stage === 4 ? 330 : 400) + (i % 8 === 0 ? 160 : 0);
      timer = window.setTimeout(play, rest);
    };
    let timer = window.setTimeout(play, 3500);
    this.bed = { stop: () => { live = false; clearTimeout(timer); const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.35); nodes.forEach((n) => n.stop(t + 2)); } };
  }
  dispose() { this.bed?.stop(); void this.c?.close(); this.c = null; }
}
