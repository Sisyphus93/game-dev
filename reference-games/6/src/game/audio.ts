// Fully procedural WebAudio: drone, wind, a sour music box, heartbeat and foley.
export type Sfx =
  | "step"
  | "jump"
  | "land"
  | "dash"
  | "button"
  | "tear"
  | "lamp"
  | "hurt"
  | "death"
  | "telegraph"
  | "strike"
  | "alert"
  | "needle"
  | "crack"
  | "shatter"
  | "bell"
  | "dawn"
  | "splash"
  | "ui"
  | "toggle";

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const MELODY = [74, 0, 81, 77, 79, 0, 76, 0, 74, 77, 73, 0, 74, 0, 0, 0, 70, 0, 77, 74, 76, 0, 72, 0, 69, 73, 76, 0, 74, 0, 0, 0];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private verb!: ConvolverNode;
  private noise!: AudioBuffer;
  private drone!: GainNode;
  private windFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private nextNote = 0;
  private noteIndex = 0;
  private nextBeat = 0;
  muted = false;

  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(comp);
    this.verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 3);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.verb.connect(wet).connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.3;
    this.sfxBus.connect(send).connect(this.verb);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.5;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.verb);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    this.drone = ctx.createGain();
    this.drone.gain.value = 0.05;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 210;
    this.drone.connect(lp).connect(this.master);
    for (const [f, type] of [
      [36.7, "sawtooth"],
      [37.1, "sawtooth"],
      [55.2, "triangle"],
      [73.6, "sine"],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(this.drone);
      o.start();
    }
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 380;
    this.windFilter.Q.value = 1.4;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.035;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();
    this.nextNote = ctx.currentTime + 1;
    this.nextBeat = ctx.currentTime + 1;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  suspend(on: boolean) {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  update(o: { dread: number; hunted: boolean; playing: boolean; height: number; dawn: number }) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    this.drone.gain.setTargetAtTime(0.045 + o.dread * 0.07 - o.dawn * 0.035, t, 0.4);
    this.windFilter.frequency.setTargetAtTime(320 + o.height * 16 + Math.sin(t * 0.37) * 140, t, 0.3);
    this.windGain.gain.setTargetAtTime(0.028 + Math.min(0.04, o.height * 0.0012) + Math.sin(t * 0.21) * 0.008, t, 0.5);
    while (this.nextNote < t + 0.25) {
      const step = o.hunted ? 0.23 : o.dawn > 0.5 ? 0.3 : 0.42;
      let n = MELODY[this.noteIndex % MELODY.length];
      this.noteIndex++;
      if (n) {
        if (o.dawn > 0.5) n += n % 12 === 5 || n % 12 === 0 ? 1 : 0;
        const detune = o.hunted ? (Math.random() - 0.5) * 70 : (Math.random() - 0.5) * 9;
        const vol = o.hunted ? 0.05 : 0.07 * (1 - o.dread * 0.5);
        this.bellTone(midi(n), this.nextNote, 1.6, vol, this.musicBus, detune);
        if (o.hunted && Math.random() < 0.3) this.bellTone(midi(n + 6), this.nextNote + 0.03, 0.8, vol * 0.5, this.musicBus, 0);
      }
      this.nextNote += step * (o.playing ? 1 : 1.25);
    }
    if (o.dread > 0.12) {
      while (this.nextBeat < t + 0.25) {
        const v = 0.12 + o.dread * 0.38;
        this.thump(this.nextBeat, 62, v);
        this.thump(this.nextBeat + 0.18, 50, v * 0.7);
        this.nextBeat += 1.25 - o.dread * 0.72;
      }
    } else this.nextBeat = t + 0.1;
  }

  private thump(at: number, f: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(f * 1.6, at);
    o.frequency.exponentialRampToValueAtTime(f * 0.6, at + 0.14);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + 0.2);
  }

  private bellTone(f: number, at: number, dur: number, vol: number, bus: AudioNode, detune = 0) {
    const ctx = this.ctx!;
    for (const [mult, amp, d] of [
      [1, 1, 1],
      [2.76, 0.32, 0.45],
      [5.4, 0.12, 0.2],
    ]) {
      if (f * mult > 16000) continue;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f * mult;
      o.detune.value = detune;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol * amp, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur * d);
      o.connect(g).connect(bus);
      o.start(at);
      o.stop(at + dur * d + 0.05);
    }
  }

  private burst(at: number, dur: number, vol: number, type: BiquadFilterType, freq: number, q = 1, endFreq?: number, pan = 0) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    s.connect(f).connect(g).connect(p).connect(this.sfxBus);
    s.start(at, Math.random());
    s.stop(at + dur + 0.02);
  }

  private sweep(at: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "sine") {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + Math.min(0.05, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  play(name: Sfx, vol = 1, pan = 0) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || this.muted) return;
    const t = ctx.currentTime;
    const r = () => 0.85 + Math.random() * 0.3;
    switch (name) {
      case "step":
        this.burst(t, 0.07, 0.09 * vol, "lowpass", 620 * r(), 0.7);
        break;
      case "jump":
        this.burst(t, 0.16, 0.12 * vol, "bandpass", 500, 1.2, 1300);
        this.sweep(t, 190, 330, 0.12, 0.04 * vol, "triangle");
        break;
      case "land":
        this.burst(t, 0.14, 0.24 * vol, "lowpass", 420);
        this.thump(t, 70, 0.16 * vol);
        break;
      case "dash":
        this.burst(t, 0.32, 0.22 * vol, "bandpass", 2400, 2.2, 340);
        break;
      case "button":
        [86, 89, 93].forEach((n, i) => this.bellTone(midi(n), t + i * 0.07, 1.4, 0.12 * vol, this.sfxBus));
        break;
      case "tear":
        this.bellTone(midi(81), t, 0.9, 0.1 * vol, this.sfxBus);
        this.bellTone(midi(88), t + 0.08, 0.9, 0.08 * vol, this.sfxBus);
        break;
      case "lamp":
        this.burst(t, 1.3, 0.2 * vol, "bandpass", 220, 0.8, 1700);
        [62, 69, 74, 78, 81].forEach((n, i) => this.bellTone(midi(n), t + 0.12 + i * 0.11, 3, 0.11 * vol, this.sfxBus));
        break;
      case "hurt":
        this.sweep(t, 620, 110, 0.35, 0.18 * vol, "sawtooth");
        this.burst(t, 0.25, 0.3 * vol, "highpass", 1800);
        break;
      case "death":
        this.sweep(t, 330, 40, 1.8, 0.22 * vol, "sawtooth");
        this.bellTone(midi(50), t, 3, 0.2 * vol, this.sfxBus);
        this.bellTone(midi(51), t + 0.1, 3, 0.18 * vol, this.sfxBus);
        break;
      case "telegraph":
        this.sweep(t, 140, 1500, 1.0, 0.08 * vol, "sawtooth");
        this.sweep(t, 147, 1560, 1.0, 0.06 * vol, "triangle");
        break;
      case "strike":
        this.burst(t, 0.2, 0.55 * vol, "highpass", 2600, 1, 600, pan);
        this.thump(t + 0.02, 90, 0.5 * vol);
        this.bellTone(1870, t, 0.35, 0.1 * vol, this.sfxBus);
        break;
      case "alert":
        for (const f of [392, 415, 587, 622]) this.sweep(t, f, f * 1.9, 0.9, 0.06 * vol, "sawtooth");
        this.burst(t, 0.9, 0.2 * vol, "bandpass", 900, 3, 3200);
        break;
      case "needle":
        this.burst(t, 0.04, 0.16 * vol, "bandpass", 3400 * r(), 9, undefined, pan);
        this.bellTone(2300 * r(), t, 0.09, 0.025 * vol, this.sfxBus);
        break;
      case "crack":
        for (let i = 0; i < 4; i++) this.burst(t + i * 0.025 * r(), 0.06, 0.34 * vol, "bandpass", 900 + Math.random() * 1600, 3, undefined, pan);
        this.thump(t, 110, 0.2 * vol);
        break;
      case "shatter":
        for (let i = 0; i < 14; i++) this.bellTone(1600 + Math.random() * 3600, t + Math.random() * 0.25, 0.25 + Math.random() * 0.4, 0.035 * vol, this.sfxBus);
        this.burst(t, 0.35, 0.4 * vol, "highpass", 3000, 1, undefined, pan);
        break;
      case "bell": {
        for (const [f, a] of [
          [98, 0.4],
          [196, 0.3],
          [233.5, 0.22],
          [294, 0.16],
          [392, 0.14],
          [523, 0.08],
          [784, 0.05],
        ]) {
          this.sweep(t, f, f * 0.995, 7, a * vol * 0.6);
          this.sweep(t + 1.9, f, f * 0.995, 6, a * vol * 0.4);
        }
        this.burst(t, 0.1, 0.4 * vol, "lowpass", 1600);
        break;
      }
      case "dawn":
        [50, 57, 62, 66, 69, 74, 78].forEach((n, i) => this.bellTone(midi(n), t + i * 0.35, 6, 0.09 * vol, this.sfxBus));
        break;
      case "splash":
        this.burst(t, 0.7, 0.4 * vol, "lowpass", 2400, 0.7, 180);
        break;
      case "ui":
        this.bellTone(midi(86), t, 0.3, 0.07 * vol, this.sfxBus);
        break;
      case "toggle":
        this.burst(t, 0.05, 0.2 * vol, "bandpass", 2200, 4);
        this.bellTone(midi(93), t + 0.03, 0.2, 0.05 * vol, this.sfxBus);
        break;
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
