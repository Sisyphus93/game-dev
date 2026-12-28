/** Everything audible is synthesised: harmonium, bees, straw, iron, breath. */
import { clamp, damp, rng, smooth } from "./math";

export type Surface = "straw" | "wood" | "wax" | "paper" | "stone";
const SURF: Record<Surface, [number, number, number]> = {
  straw: [2600, 0.9, 0.05],
  wood: [420, 3, 0.075],
  wax: [260, 1.6, 0.08],
  paper: [3400, 0.7, 0.045],
  stone: [1300, 1.6, 0.05],
};

/** harmonium voicings per reel; every telling pulls out one more stop */
const CHORDS = [
  [73.42, 110, 146.83, 174.61, 220],
  [65.41, 98, 155.56, 196, 233.08],
  [61.74, 92.5, 123.47, 130.81, 185],
  [73.42, 110, 146.83, 220, 329.63],
];

interface Voice {
  g: GainNode;
  o: OscillatorNode[];
}

export class Sound {
  ctx: AudioContext | null = null;
  muted = false;
  private out!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private r = rng(31);
  private windG!: GainNode;
  private windF!: BiquadFilterNode;
  private humG!: GainNode;
  private humF!: BiquadFilterNode;
  private humP!: StereoPannerNode;
  private hiveG!: GainNode;
  private hiveP!: StereoPannerNode;
  private pad!: GainNode;
  private voices: Voice[] = [];
  private smokeG!: GainNode;
  private humV = 0;
  private lastStep = 0;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let c: AudioContext;
    try {
      c = new AC();
    } catch {
      return;
    }
    this.ctx = c;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.85;
    this.out.connect(comp).connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = this.r() * 2 - 1;
    const ir = c.createBuffer(2, c.sampleRate * 2.4, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < x.length; i++) {
        const t = i / x.length;
        lp += ((this.r() * 2 - 1) * (1 - t) ** 3.4 - lp) * (0.75 - 0.6 * t);
        x[i] = lp;
      }
    }
    const verb = c.createConvolver();
    verb.buffer = ir;
    this.wet = c.createGain();
    this.wet.gain.value = 0.55;
    this.wet.connect(verb).connect(this.out);

    const loop = (rate = 1) => {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start();
      return s;
    };
    this.windF = c.createBiquadFilter();
    this.windF.type = "bandpass";
    this.windF.frequency.value = 420;
    this.windF.Q.value = 0.8;
    this.windG = c.createGain();
    this.windG.gain.value = 0;
    loop(0.6).connect(this.windF).connect(this.windG).connect(this.out);

    this.smokeG = c.createGain();
    this.smokeG.gain.value = 0;
    const sf = c.createBiquadFilter();
    sf.type = "lowpass";
    sf.frequency.value = 900;
    loop(1.1).connect(sf).connect(this.smokeG).connect(this.out);

    const swarm = (freqs: number[], f0: number) => {
      const g = c.createGain(),
        f = c.createBiquadFilter(),
        p = c.createStereoPanner(),
        am = c.createGain(),
        lfo = c.createOscillator(),
        lg = c.createGain();
      f.type = "bandpass";
      f.frequency.value = f0;
      f.Q.value = 0.8;
      g.gain.value = 0;
      am.gain.value = 0.7;
      lfo.frequency.value = 21;
      lg.gain.value = 0.3;
      lfo.connect(lg).connect(am.gain);
      lfo.start();
      for (const q of freqs) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = q;
        const v = c.createOscillator(),
          vg = c.createGain();
        v.frequency.value = 0.3 + this.r() * 1.7;
        vg.gain.value = q * 0.018;
        v.connect(vg).connect(o.frequency);
        v.start();
        o.connect(am);
        o.start();
      }
      am.connect(f).connect(g).connect(p).connect(this.out);
      p.connect(this.wet);
      return { g, f, p };
    };
    const h = swarm([188, 201, 214, 231, 247, 99], 480);
    this.humG = h.g;
    this.humF = h.f;
    this.humP = h.p;
    const hv = swarm([233, 235.5, 311], 640);
    this.hiveG = hv.g;
    this.hiveP = hv.p;

    this.pad = c.createGain();
    this.pad.gain.value = 0.9;
    this.pad.connect(this.out);
    this.pad.connect(this.wet);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  /** draw stops for a reel; `told` voices sound, the rest wait */
  chord(reel: number, told: number) {
    const c = this.ctx;
    if (!c) return;
    const set = CHORDS[clamp(reel, 0, 3)];
    if (this.voices.length !== set.length || this.reel !== reel) {
      this.voices.forEach((v) => {
        v.g.gain.setTargetAtTime(0, c.currentTime, 0.8);
        v.o.forEach((o) => o.stop(c.currentTime + 4));
      });
      this.reel = reel;
      const reed = c.createPeriodicWave(new Float32Array([0, 1, 0.62, 0.5, 0.2, 0.26, 0.1, 0.13, 0.05, 0.06]), new Float32Array(10));
      this.voices = set.map((f) => {
        const g = c.createGain(),
          lp = c.createBiquadFilter();
        g.gain.value = 0;
        lp.type = "lowpass";
        lp.frequency.value = 620;
        const o = [0.9985, 1.0021].map((k) => {
          const x = c.createOscillator();
          x.setPeriodicWave(reed);
          x.frequency.value = f * k;
          x.connect(lp);
          x.start();
          return x;
        });
        const bel = c.createOscillator(),
          bg = c.createGain(),
          tr = c.createGain();
        bel.frequency.value = 0.09 + this.r() * 0.09;
        bg.gain.value = 0.28;
        tr.gain.value = 0.72;
        bel.connect(bg).connect(tr.gain);
        bel.start();
        lp.connect(tr).connect(g).connect(this.pad);
        o.push(bel);
        return { g, o };
      });
    }
    this.voices.forEach((v, i) => v.g.gain.setTargetAtTime(i <= told + 1 ? 0.036 / (1 + i * 0.25) : 0, c.currentTime, 2.4));
  }
  private reel = -1;

  update(dt: number, s: { hum: number; suit: number; pan: number; hive: number; hivePan: number; wind: number; smoke: number }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    this.humV = damp(this.humV, clamp(s.hum * 0.55 + smooth(16, 1.5, s.suit) * 0.8), 4, dt);
    this.humG.gain.setTargetAtTime(this.humV * 0.11, t, 0.06);
    this.humF.frequency.setTargetAtTime(330 + this.humV * 900, t, 0.1);
    this.humP.pan.setTargetAtTime(clamp(s.pan, -0.9, 0.9), t, 0.08);
    this.hiveG.gain.setTargetAtTime(smooth(17, 2, s.hive) * 0.024, t, 0.1);
    this.hiveP.pan.setTargetAtTime(clamp(s.hivePan, -0.9, 0.9), t, 0.1);
    this.windG.gain.setTargetAtTime(s.wind * (0.04 + 0.02 * Math.sin(t * 0.31) + 0.014 * Math.sin(t * 0.83)), t, 0.3);
    this.windF.frequency.setTargetAtTime(400 + 170 * Math.sin(t * 0.23) + 90 * Math.sin(t * 0.71), t, 0.4);
    this.smokeG.gain.setTargetAtTime(s.smoke * 0.05, t, 0.15);
  }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "sine", at = 0, wet = 0.4) {
    const c = this.ctx!;
    const t = c.currentTime + at,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    if (wet) {
      const w = c.createGain();
      w.gain.value = wet;
      g.connect(w).connect(this.wet);
    }
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private burst(f0: number, f1: number, q: number, dur: number, vol: number, at = 0, type: BiquadFilterType = "bandpass", attack = 0.002, wet = 0.25) {
    const c = this.ctx!;
    const t = c.currentTime + at,
      s = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    if (wet) {
      const w = c.createGain();
      w.gain.value = wet;
      g.connect(w).connect(this.wet);
    }
    s.start(t, this.r() * 2);
    s.stop(t + dur + 0.02);
  }

  knock(i: number) {
    if (!this.ctx) return;
    this.tone(138 + i * 7, 84, 0.26, 0.5, "sine", 0, 0.9);
    this.tone(322, 240, 0.09, 0.16, "triangle", 0, 0.6);
    this.burst(1700, 600, 1.2, 0.07, 0.3, 0, "bandpass", 0.001, 0.7);
    this.burst(900, 300, 0.7, 0.4, 0.05, 0.03);
  }
  step(s: Surface, v: number) {
    if (!this.ctx || this.ctx.currentTime - this.lastStep < 0.09) return;
    this.lastStep = this.ctx.currentTime;
    const [f, q, d] = SURF[s];
    this.burst(f * (0.85 + this.r() * 0.3), f * 0.6, q, d, 0.075 * v, 0, "bandpass", 0.002, 0.12);
    this.tone(105, 60, 0.05, 0.06 * v, "sine", 0, 0);
  }
  jump() {
    if (this.ctx) this.burst(700, 2300, 0.8, 0.16, 0.05, 0, "bandpass", 0.03, 0.1);
  }
  land(v: number, s: Surface) {
    if (!this.ctx) return;
    const [f, q] = SURF[s];
    this.tone(112, 42, 0.16, 0.12 + 0.26 * v, "sine", 0, 0.3);
    this.burst(f, f * 0.5, q, 0.12, 0.08 + 0.12 * v);
  }
  dash() {
    if (!this.ctx) return;
    this.burst(420, 2100, 0.9, 0.26, 0.16, 0, "bandpass", 0.04, 0.3);
    [3120, 4170, 5230].forEach((f, i) => this.tone(f, f * 0.99, 0.16, 0.012, "sine", 0.02 + i * 0.035, 0.6));
  }
  crack() {
    if (!this.ctx) return;
    for (let i = 0; i < 9; i++) this.burst(900 + this.r() * 3000, 500, 2, 0.03 + this.r() * 0.05, 0.13, this.r() * 0.2, "bandpass", 0.001, 0.4);
    this.tone(95, 48, 0.3, 0.2, "triangle", 0.05, 0.5);
  }
  mend() {
    if (this.ctx) for (let i = 0; i < 6; i++) this.burst(700 + i * 260, 1500, 2, 0.05, 0.04, 0.1 * i, "bandpass", 0.03, 0.3);
  }
  told() {
    if (!this.ctx) return;
    this.burst(1500, 160, 0.6, 2.2, 0.09, 0, "lowpass", 0.05, 0.6);
    [146.83, 220, 293.66].forEach((f, i) => this.tone(f, f, 3.2 - i * 0.5, 0.05, "triangle", i * 0.09, 0.9));
  }
  unlock() {
    if (!this.ctx) return;
    this.burst(2600, 1500, 3, 0.05, 0.24);
    this.burst(1400, 800, 3, 0.07, 0.3, 0.2);
    this.tone(210, 120, 0.12, 0.2, "square", 0.2, 0.7);
    for (let i = 0; i < 7; i++) this.tone(150 + this.r() * 130, 110 + this.r() * 120, 0.14, 0.035, "sawtooth", 0.55 + i * 0.12, 0.9);
  }
  caught() {
    if (!this.ctx) return;
    [190, 203, 216, 229, 241, 97].forEach((f) => this.tone(f, f * 1.5, 0.75, 0.13, "sawtooth", 0, 0.8));
    this.burst(500, 3800, 0.6, 0.7, 0.3, 0, "bandpass", 0.25, 0.8);
  }
  fall() {
    if (this.ctx) this.burst(1500, 120, 0.7, 0.9, 0.16, 0, "bandpass", 0.15, 0.6);
  }
  shutter() {
    if (!this.ctx) return;
    this.burst(3200, 1800, 2, 0.022, 0.16, 0, "bandpass", 0.001, 0.1);
    this.burst(1700, 900, 2, 0.035, 0.18, 0.07, "bandpass", 0.001, 0.1);
  }
  bell() {
    if (!this.ctx) return;
    [0.56, 0.92, 1.19, 1.71, 2, 2.74, 3, 3.76].forEach((k, i) => this.tone(104 * k, 104 * k * 0.998, 6 / (1 + i * 0.6), 0.09 / (1 + i * 0.55), "sine", 0, 0.8));
  }
  /** the Teller's voice: breath through two moving formants, one puff per syllable */
  whisper(text: string) {
    if (!this.ctx) return;
    const V: [number, number][] = [
      [310, 2200],
      [480, 1900],
      [700, 1250],
      [520, 950],
      [340, 800],
      [600, 1600],
    ];
    const syl = Math.min(26, (text.match(/[aeiouy]+/gi) ?? []).length);
    let t = 0.1;
    for (let i = 0; i < syl; i++) {
      const [a, b] = V[Math.floor(this.r() * V.length)],
        d = 0.1 + this.r() * 0.09;
      this.burst(a, a * 0.92, 5, d, 0.075, t, "bandpass", 0.025, 0.7);
      this.burst(b, b * 1.05, 7, d, 0.05, t, "bandpass", 0.02, 0.7);
      if (this.r() < 0.3) this.burst(5200, 6000, 1.5, 0.05, 0.018, t + d * 0.8, "bandpass", 0.01, 0.4);
      t += d + (this.r() < 0.16 ? 0.24 : 0.035);
    }
  }
  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
