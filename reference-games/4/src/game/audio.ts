/** Fully synthesised WebAudio soundscape – no sample files. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private droneGain!: GainNode;
  private windGain!: GainNode;
  private dangerGain!: GainNode;
  private heartbeatT = 0;
  private boxT = 6;
  private creakT = 9;
  private dripT = 2;
  muted = false;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(comp);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);
    const conv = ctx.createConvolver();
    const len = ctx.sampleRate * 3.2;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    conv.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.55;
    this.wet.connect(conv);
    conv.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // drone
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.05;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 210;
    lp.connect(this.droneGain);
    this.droneGain.connect(this.dry);
    for (const [f, type] of [
      [55, "sawtooth"],
      [55.35, "sawtooth"],
      [82.6, "triangle"],
      [116.5, "sine"],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(lp);
      o.start();
    }
    // wind
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.035;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 520;
    bp.Q.value = 1.4;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.connect(bp);
    bp.connect(this.windGain);
    this.windGain.connect(this.dry);
    this.windGain.connect(this.wet);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 260;
    lfo.connect(lfoG);
    lfoG.connect(bp.frequency);
    lfo.start();
    src.start();
    // danger cluster (fades up while hunted)
    this.dangerGain = ctx.createGain();
    this.dangerGain.gain.value = 0;
    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.value = 900;
    hp.Q.value = 0.8;
    hp.connect(this.dangerGain);
    this.dangerGain.connect(this.wet);
    this.dangerGain.connect(this.dry);
    for (const f of [311, 329.6, 466.2, 493.9]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      const vib = ctx.createOscillator();
      vib.frequency.value = 5 + Math.random() * 2;
      const vg = ctx.createGain();
      vg.gain.value = 3;
      vib.connect(vg);
      vg.connect(o.frequency);
      o.connect(hp);
      o.start();
      vib.start();
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  suspend() {
    void this.ctx?.suspend();
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = "sine", opts: { to?: number; wet?: number; attack?: number; delay?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(1, opts.to), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + (opts.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.dry);
    if (opts.wet ?? 0.5) {
      const w = ctx.createGain();
      w.gain.value = opts.wet ?? 0.5;
      g.connect(w);
      w.connect(this.wet);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, gain: number, freq: number, q = 1, type: BiquadFilterType = "bandpass", opts: { to?: number; wet?: number; delay?: number; attack?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + (opts.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.dry);
    const w = ctx.createGain();
    w.gain.value = opts.wet ?? 0.3;
    g.connect(w);
    w.connect(this.wet);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  play(name: string, k = 1) {
    if (!this.ctx) return;
    switch (name) {
      case "step":
        this.burst(0.08, 0.09 * k, 620 + Math.random() * 300, 1.6, "bandpass", { wet: 0.15 });
        this.tone(130 + Math.random() * 20, 0.07, 0.05 * k, "sine", { wet: 0.1 });
        break;
      case "jump":
        this.burst(0.2, 0.08, 500, 1.2, "bandpass", { to: 1500 });
        this.tone(210, 0.16, 0.05, "triangle", { to: 340 });
        break;
      case "land":
        this.tone(95, 0.18, 0.2 * k, "sine", { to: 45 });
        this.burst(0.14, 0.12 * k, 320, 0.8, "lowpass");
        break;
      case "dash":
        this.burst(0.38, 0.22, 2200, 0.9, "bandpass", { to: 260, wet: 0.5 });
        this.tone(520, 0.25, 0.04, "sine", { to: 120 });
        break;
      case "ember":
        [0, 0.09, 0.2].forEach((d, i) => this.tone([880, 1046.5, 1318.5][i], 1.6, 0.07, "sine", { delay: d, wet: 1 }));
        break;
      case "lantern":
        this.burst(0.9, 0.18, 300, 0.7, "lowpass", { to: 2400, attack: 0.3, wet: 0.7 });
        [587.3, 740, 880].forEach((f, i) => this.tone(f, 2.2, 0.05, "sine", { delay: 0.15 + i * 0.07, wet: 1 }));
        break;
      case "bell": {
        const base = 146.8 * (k < 1 ? 1.5 : 1);
        const partials: [number, number, number][] = [
          [0.5, 0.18, 7],
          [1, 0.2, 5.5],
          [1.183, 0.12, 4.5],
          [1.506, 0.07, 3.5],
          [2, 0.13, 3],
          [2.514, 0.05, 2],
          [3.011, 0.045, 1.8],
          [4.166, 0.03, 1.2],
        ];
        for (const [m, g, d] of partials) this.tone(base * m * (1 + Math.random() * 0.002), d * Math.max(0.5, k), g * Math.min(1, k), "sine", { wet: 0.9 });
        this.burst(0.12, 0.2 * k, 2600, 2, "bandpass", { wet: 0.8 });
        break;
      }
      case "crumble":
        for (let i = 0; i < 7; i++) this.burst(0.25, 0.12, 180 + Math.random() * 600, 1.4, "bandpass", { delay: i * 0.05 + Math.random() * 0.03 });
        this.tone(62, 0.6, 0.18, "sine", { to: 35 });
        break;
      case "shatter":
        this.burst(0.7, 0.3, 5200, 0.6, "highpass", { wet: 0.8 });
        for (let i = 0; i < 22; i++) this.tone(1800 + Math.random() * 4200, 0.2 + Math.random() * 0.6, 0.02, "sine", { delay: Math.random() * 0.45, wet: 1 });
        break;
      case "snufferStep":
        this.tone(48, 0.45, 0.35 * k, "sine", { to: 28 });
        this.burst(0.09, 0.14 * k, 2400, 6, "bandpass", { wet: 0.9 });
        this.tone(1244, 0.5, 0.012 * k, "triangle", { delay: 0.04, wet: 1 });
        break;
      case "alert":
        [220, 233.1, 440, 466.2].forEach((f) => this.tone(f, 1.8, 0.06, "sawtooth", { attack: 0.4, to: f * 1.06, wet: 0.9 }));
        this.burst(1.3, 0.1, 400, 4, "bandpass", { to: 2000, attack: 0.6, wet: 0.8 });
        break;
      case "snuff":
        this.burst(1.6, 0.4, 3000, 0.7, "lowpass", { to: 90 });
        this.tone(330, 2.4, 0.1, "sine", { to: 55, wet: 1 });
        break;
      case "hurt":
        this.burst(0.35, 0.22, 3800, 0.8, "highpass", { to: 1200 });
        this.tone(180, 0.3, 0.08, "square", { to: 90 });
        break;
      case "moth":
        for (let i = 0; i < 6; i++) this.burst(0.04, 0.04, 1800 + Math.random() * 800, 3, "bandpass", { delay: i * 0.035 });
        break;
      case "splash":
        this.burst(0.8, 0.3, 1200, 0.6, "lowpass", { to: 140, wet: 0.7 });
        break;
      case "dawn":
        [146.8, 220, 293.7, 370, 440, 587.3].forEach((f, i) => this.tone(f, 9, 0.045, "triangle", { attack: 2.5, delay: i * 0.35, wet: 1 }));
        break;
      case "chain":
        for (let i = 0; i < 5; i++) this.tone(1500 + Math.random() * 1400, 0.25, 0.018, "triangle", { delay: i * 0.05, wet: 1 });
        break;
    }
  }

  update(dt: number, danger: number, height: number, playing: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.dangerGain.gain.setTargetAtTime(playing ? Math.max(0, danger - 0.35) * 0.05 : 0, now, 0.4);
    this.windGain.gain.setTargetAtTime(0.028 + Math.min(1, Math.max(0, height) / 30) * 0.07, now, 1);
    this.droneGain.gain.setTargetAtTime(playing ? 0.05 + danger * 0.03 : 0.035, now, 1);
    if (!playing) return;
    if (danger > 0.3) {
      this.heartbeatT -= dt;
      if (this.heartbeatT <= 0) {
        this.heartbeatT = 1.05 - danger * 0.55;
        this.tone(58, 0.14, 0.28 * danger, "sine", { to: 40, wet: 0.05 });
        this.tone(52, 0.14, 0.18 * danger, "sine", { to: 36, delay: 0.17, wet: 0.05 });
      }
    }
    this.boxT -= dt;
    if (this.boxT <= 0 && danger < 0.4) {
      this.boxT = 17 + Math.random() * 14;
      const scale = [587.33, 659.25, 698.46, 880, 932.33, 1108.7, 1174.66];
      let d = 0;
      let n = 3;
      for (let i = 0; i < 7; i++) {
        n = Math.max(0, Math.min(scale.length - 1, n + Math.floor(Math.random() * 5) - 2));
        const f = scale[n] * (1 + (Math.random() - 0.5) * 0.008);
        this.tone(f, 1.8, 0.028, "sine", { delay: d, wet: 1 });
        this.tone(f * 3.01, 0.5, 0.006, "sine", { delay: d, wet: 1 });
        d += 0.34 + (Math.random() < 0.25 ? 0.34 : 0) + i * 0.015;
      }
    }
    this.creakT -= dt;
    if (this.creakT <= 0) {
      this.creakT = 8 + Math.random() * 12;
      this.tone(90 + Math.random() * 60, 0.9, 0.025, "sawtooth", { to: 140 + Math.random() * 80, attack: 0.3, wet: 1 });
    }
    this.dripT -= dt;
    if (this.dripT <= 0) {
      this.dripT = 1.5 + Math.random() * 4;
      this.tone(900 + Math.random() * 700, 0.12, 0.018, "sine", { to: 1800 + Math.random() * 400, wet: 1 });
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
