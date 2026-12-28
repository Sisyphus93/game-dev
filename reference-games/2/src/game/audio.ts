/** Fully procedural WebAudio soundscape – no external assets. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private verb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private windFilter!: BiquadFilterNode;
  muted = false;
  private dread = 0;
  private beat = 0;
  private note = 2;
  private dawn = false;

  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.55;
    this.music.connect(this.master);
    this.verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 3.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.verb.connect(wet).connect(this.master);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.startAmbience();
  }

  private startAmbience() {
    const ctx = this.ctx!;
    const drone = ctx.createGain();
    drone.gain.value = 0.045;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 190;
    drone.connect(lp).connect(this.music);
    for (const f of [55, 55.4, 82.6, 110.9]) {
      const o = ctx.createOscillator();
      o.type = f > 100 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      o.connect(drone);
      o.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 70;
    lfo.connect(lfoG).connect(lp.frequency);
    lfo.start();

    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 1.4;
    this.windFilter.frequency.value = 420;
    const wg = ctx.createGain();
    wg.gain.value = 0.05;
    wind.connect(this.windFilter).connect(wg).connect(this.music);
    wg.connect(this.verb);
    wind.start();
    const wl = ctx.createOscillator();
    wl.frequency.value = 0.11;
    const wlg = ctx.createGain();
    wlg.gain.value = 190;
    wl.connect(wlg).connect(this.windFilter.frequency);
    wl.start();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', opts: { to?: number; attack?: number; verb?: number; delay?: number; dest?: AudioNode } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + (opts.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(opts.dest ?? this.sfx);
    if (opts.verb) {
      const s = ctx.createGain();
      s.gain.value = opts.verb;
      g.connect(s).connect(this.verb);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, gain: number, freq: number, type: BiquadFilterType = 'bandpass', opts: { q?: number; to?: number; attack?: number; verb?: number; delay?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + (opts.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    if (opts.verb) {
      const s = ctx.createGain();
      s.gain.value = opts.verb;
      g.connect(s).connect(this.verb);
    }
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  footstep() {
    this.noise(0.07, 0.11, 900 + Math.random() * 500, 'bandpass', { q: 1.6 });
  }
  jump() {
    this.tone(240, 0.14, 0.09, 'sine', { to: 420 });
    this.noise(0.12, 0.07, 1500, 'highpass');
  }
  land(strength: number) {
    this.noise(0.18, 0.18 * Math.min(1, strength / 10) + 0.05, 260, 'lowpass');
    this.tone(90, 0.14, 0.12 * Math.min(1, strength / 12), 'sine', { to: 50 });
  }
  dash() {
    this.noise(0.34, 0.26, 500, 'bandpass', { to: 3200, q: 0.8, verb: 0.3 });
    this.tone(180, 0.25, 0.08, 'triangle', { to: 620 });
  }
  ignite(i: number) {
    this.noise(0.9, 0.2, 700, 'lowpass', { attack: 0.05, verb: 0.4 });
    const base = [293.7, 349.2, 392, 440][i % 4];
    [1, 1.5, 2, 2.5].forEach((m, k) => this.tone(base * m, 2.4 - k * 0.3, 0.07, 'sine', { delay: k * 0.11, verb: 0.8 }));
  }
  collect() {
    this.tone(880, 0.3, 0.07, 'sine', { verb: 0.5 });
    this.tone(1318, 0.4, 0.05, 'sine', { delay: 0.07, verb: 0.5 });
  }
  crack() {
    for (let i = 0; i < 5; i++) this.noise(0.04, 0.22, 2600 + Math.random() * 2000, 'bandpass', { delay: i * 0.09 + Math.random() * 0.04, q: 4 });
  }
  shatter() {
    this.noise(0.6, 0.34, 3200, 'highpass', { verb: 0.5 });
    for (let i = 0; i < 9; i++) this.tone(1400 + Math.random() * 3200, 0.12 + Math.random() * 0.2, 0.035, 'triangle', { delay: Math.random() * 0.25, verb: 0.4 });
  }
  clang() {
    for (const [f, g] of [[212, 0.2], [533, 0.12], [1187, 0.07]]) this.tone(f, 1.2, g, 'triangle', { verb: 0.6 });
    this.noise(0.1, 0.2, 1800);
  }
  thump(closeness: number) {
    if (closeness <= 0) return;
    this.tone(64, 0.35, 0.42 * closeness, 'sine', { to: 34, verb: 0.4 });
    this.noise(0.12, 0.12 * closeness, 170, 'lowpass', { verb: 0.3 });
  }
  alert() {
    this.tone(466, 1.6, 0.08, 'sawtooth', { to: 370, attack: 0.3, verb: 0.9 });
    this.tone(493, 1.6, 0.06, 'sawtooth', { to: 388, attack: 0.3, verb: 0.9 });
  }
  hunt() {
    for (let i = 0; i < 4; i++) this.tone(740 - i * 8, 0.8, 0.05, 'square', { to: 260, delay: i * 0.05, verb: 1 });
    this.tone(55, 1.5, 0.3, 'sawtooth', { to: 41, verb: 0.3 });
  }
  awaken() {
    this.tone(38, 3.4, 0.35, 'sawtooth', { to: 52, attack: 1, verb: 0.7 });
    this.noise(2.6, 0.12, 180, 'lowpass', { attack: 1, verb: 0.8 });
    for (let i = 0; i < 7; i++) this.noise(0.05, 0.18, 1100, 'bandpass', { delay: 1 + i * 0.23 + Math.random() * 0.1, q: 8, verb: 0.9 });
  }
  slam() {
    this.tone(120, 0.7, 0.5, 'sine', { to: 30, verb: 0.5 });
    for (const f of [311, 622, 1245]) this.tone(f, 1.4, 0.08, 'triangle', { verb: 0.8 });
  }
  snuffed() {
    this.noise(1.2, 0.4, 5200, 'highpass', { to: 600, verb: 0.8 });
    this.tone(400, 1.6, 0.15, 'sine', { to: 40, verb: 0.8 });
  }
  rise() {
    this.noise(3.2, 0.16, 120, 'lowpass', { attack: 0.6, to: 420, verb: 0.6 });
    for (let i = 0; i < 6; i++) this.tone(146.8 * Math.pow(2, [0, 3, 7, 10, 12, 15][i] / 12), 2, 0.05, 'triangle', { delay: i * 0.4, verb: 0.9 });
  }
  bell() {
    for (let k = 0; k < 4; k++) {
      for (const [m, g, d] of [[1, 0.28, 5], [2.0, 0.14, 4], [2.4, 0.1, 3.4], [3.0, 0.07, 2.6], [4.2, 0.05, 2], [0.5, 0.2, 6]]) {
        this.tone(196 * m, d, g, 'sine', { delay: k * 1.75, verb: 0.9 });
      }
    }
    this.dawn = true;
  }

  setDread(v: number) {
    this.dread = v;
  }

  resetDawn() {
    this.dawn = false;
  }

  update(dt: number) {
    if (!this.ctx) return;
    if (this.dread > 0.15) {
      this.beat -= dt;
      if (this.beat <= 0) {
        this.beat = 1.15 - Math.min(1, this.dread) * 0.65;
        const g = 0.16 + Math.min(1, this.dread) * 0.26;
        this.tone(58, 0.16, g, 'sine', { to: 40 });
        this.tone(52, 0.18, g * 0.7, 'sine', { to: 36, delay: 0.19 });
      }
    }
    this.note -= dt;
    if (this.note <= 0) {
      // Sparse, detuned music-box lullaby.
      const scale = this.dawn ? [0, 2, 4, 7, 9, 12, 14] : [0, 1, 3, 7, 8, 12, 15];
      const root = this.dawn ? 587.3 : 554.4;
      const n = scale[Math.floor(Math.random() * scale.length)];
      const f = root * Math.pow(2, n / 12) * (this.dawn ? 1 : 0.997 + Math.random() * 0.006);
      this.tone(f, 2.2, 0.028, 'sine', { verb: 1, dest: this.music });
      this.tone(f * 4.01, 0.5, 0.006, 'sine', { verb: 1, dest: this.music });
      this.note = this.dawn ? 0.35 + Math.random() * 0.2 : [0.55, 1.1, 1.7, 3.2][Math.floor(Math.random() * 4)];
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
