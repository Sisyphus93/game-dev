import * as THREE from "three";
import { hud, type HumWord } from "../ui/store";
import { Player } from "./actors/player";
import { Puppet } from "./actors/puppet";
import { Suit } from "./actors/suit";
import { Swarm } from "./actors/swarm";
import { CameraRig, LENS } from "./camera";
import { Sound } from "./core/audio";
import { Input } from "./core/input";
import { clamp, damp, kelvin, lerp, noise3, smooth, v3, wrapAngle } from "./core/math";
import { loadPhysics, Physics, Q_WALK } from "./core/physics";
import { StopClock } from "./core/stopmotion";
import { IrradianceVolume } from "./render/gi";
import { filmLUT } from "./render/lut";
import { Materials, shared } from "./render/materials";
import { type Frame, type LampSlot, type Look, Pipeline } from "./render/pipeline";
import { pickTier, type Quality, type Tier, TIERS } from "./render/quality";
import { loadScans } from "./render/textures";
import { comb } from "./reels/comb";
import { stairs } from "./reels/stairs";
import { stubble } from "./reels/stubble";
import { telling } from "./reels/telling";
import type { Reel, Set as Stagecraft, Stage } from "./reels/types";
import { Builder, type Ctx } from "./world/builder";
import { Motes, Puffs } from "./world/particles";

export const REELS: Reel[] = [stubble, stairs, comb, telling];
const H = 1 / 60;

interface Loaded extends Stage {
  reel: Reel;
  idx: number;
  phys: Physics;
  ctx: Ctx;
  b: Builder;
  set: Stagecraft;
  gi: IrradianceVolume;
  bake: Generator<number> | null;
  look: Look;
  motes: Motes;
  spawn: THREE.Vector3;
  spawnYaw: number;
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

export class Game {
  private r!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private pipe!: Pipeline;
  private q!: Quality;
  private mats!: Materials;
  private sky!: THREE.Texture;
  private swarm!: Swarm;
  private suit!: Suit;
  private puppet!: Puppet;
  private puffs!: Puffs;
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private bulbs: THREE.PointLight[] = [];
  private rig = new CameraRig();
  private mark!: THREE.Mesh;
  input: Input;
  sound = new Sound();
  st: Loaded | null = null;
  private clocks = { ones: new StopClock(24), twos: new StopClock(12), threes: new StopClock(8), fours: new StopClock(6) };
  private time = 0;
  private acc = 0;
  private lastT = 0;
  private raf = 0;
  private dead = false;
  /** 0 = gate open, 1 = shut */
  private gate = 1;
  private gateTo = 1;
  private gateRate = 3;
  private humShown = 0;
  private deadT = 0;
  private after: (() => void) | null = null;
  private title = 1;
  private stepPhase = 0;
  private hintT = 0;
  private seen = { move: 0, jump: false, dash: false, cam: false };
  private lineT = 0;
  private endT = -1;
  private jump = false;
  private dash = false;
  private perf = { n: 0, t: 0, cool: 3 };
  private auto = true;
  private css = [1, 1];
  private flash = v3();
  private frameState: Frame = { time: 0, tick24: 0, tick12: 0, tick8: 0, focus: 4, focal: 50, fstop: 8, inset: [0, 0, 0, 0], hum: 0, flicker: 1, flash: this.flash };

  constructor(private canvas: HTMLCanvasElement) {
    this.input = new Input(canvas);
    this.input.onPause = () => this.pause();
    this.input.onUnlock = () => this.pause();
    this.input.onMute = () => this.setMuted(!hud.state.muted);
    this.input.onStick = (s) => {
      const { stick, knob } = hud.refs;
      if (!stick || !knob) return;
      stick.style.opacity = s.active ? "1" : "0.35";
      if (s.active) {
        stick.style.left = `${s.ox}px`;
        stick.style.top = `${s.oy}px`;
        stick.style.bottom = "auto";
      }
      knob.style.transform = `translate(${s.x * 40}px, ${s.y * 40}px)`;
    };
    hud.set({ touch: this.input.touch });
  }

  /* ------------------------------------------------------------------ */
  async boot() {
    try {
      this.r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, powerPreference: "high-performance", stencil: false });
    } catch {
      hud.set({ phase: "error", error: "This film needs WebGL 2, and the browser would not give it a projector." });
      return;
    }
    const r = this.r;
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.info.autoReset = false;
    const tier = pickTier(r.getContext(), this.input.touch);
    this.q = TIERS[tier];
    hud.set({ tier });
    this.pipe = new Pipeline(r, this.q);
    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.raf);
      hud.set({ phase: "error", error: "The projector lamp went. Reload to strike it again." });
    });
    window.addEventListener("resize", this.resize);
    this.resize();

    await loadPhysics();
    if (this.dead) return;
    const { scans, sky } = await loadScans(r, this.q.texture, (f) => hud.set({ load: f * 0.35 }));
    if (this.dead) return;
    this.sky = sky;
    this.mats = new Materials(scans);
    this.swarm = new Swarm(r, this.q.swarm);
    this.puffs = new Puffs();
    this.scene.add(this.swarm.mesh, this.puffs.mesh);
    this.puppet = new Puppet(this.scene, () => this.st!.phys, this.mats);
    this.suit = new Suit(this.scene, () => this.st!.phys, this.swarm, this.mats);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0007;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 170;
    this.sun.shadow.mapSize.setScalar(this.q.shadow);
    this.scene.add(this.sun, this.sun.target);
    for (let i = 0; i < this.q.lamps; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 9, 2);
      this.bulbs.push(l);
      this.scene.add(l);
    }
    this.rig.cam.add(this.puppet.view);
    this.scene.add(this.rig.cam);
    this.mark = this.landingMark();
    this.scene.add(this.mark);

    const p = new URLSearchParams(location.search);
    const at = clamp(Number(p.get("reel") ?? 1) - 1, 0, 3);
    await this.load(at || 0);
    if (this.dead) return;
    hud.set({ phase: "title", load: 1 });
    this.openGate(1.4);
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    if (p.has("debug")) (window as unknown as Record<string, unknown>).__bees = { game: this, hud, THREE };
  }

  private landingMark() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d")!,
      g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.45, "rgba(0,0,0,.72)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    m.renderOrder = 3;
    return m;
  }

  /** strike the set, build the next one, trace its light */
  private async load(i: number) {
    this.strike();
    const reel = REELS[i];
    hud.set({ reel: i, reelName: reel.name, card: reel.card, told: 0, knocks: 0, total: 3, load: 0.4, cam: this.rig.mode });
    await nextFrame();
    const phys = new Physics();
    this.swarm.release();
    const view = { pos: v3(...reel.start), vel: v3(), grounded: true };
    const ctx: Ctx = {
      phys,
      mats: this.mats,
      q: this.q,
      puffs: this.puffs,
      swarm: this.swarm,
      sound: this.sound,
      clocks: this.clocks,
      player: view,
      time: this.time,
      shake: (a) => this.rig.shake(a),
      noise: (a) => {
        if (this.st) this.st.hum = clamp(this.st.hum + a);
      },
    };
    const b = new Builder(ctx);
    const set = reel.build(b, this.sky);
    await nextFrame();
    b.finish();
    phys.step();
    this.scene.add(b.group);
    if (set.sky) b.group.add(set.sky);
    this.scene.background = null;
    this.r.setClearColor(reel.clear, 1);
    hud.set({ load: 0.55 });
    await nextFrame();

    const sunDir = v3(...reel.sun.dir).normalize(),
      sunCol = kelvin(reel.sun.K);
    this.sun.color.copy(sunCol);
    this.sun.intensity = reel.sun.I;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -reel.sun.span;
    sc.right = sc.top = reel.sun.span;
    sc.updateProjectionMatrix();

    const gi = new IrradianceVolume(
      {
        min: v3(...reel.gi.min),
        max: v3(...reel.gi.max),
        res: reel.gi.res,
        sunDir,
        sun: sunCol.clone().multiplyScalar(reel.sun.I),
        sky: reel.sky,
        lamps: b.lamps.map((l) => ({ p: l.p, c: l.c.clone().multiplyScalar(l.I * l.level) })),
        gain: reel.gi.gain,
      },
      phys,
    );
    // two passes behind the closed gate: direct, then the first bounce
    for (let p = 0; p < 2; p++) {
      const run = gi.pass(p ? Math.round(this.q.giRays * 0.6) : 16);
      let t = performance.now();
      for (;;) {
        const s = run.next();
        if (s.done) break;
        if (performance.now() - t > 24) {
          hud.set({ load: 0.55 + 0.2 * (p + s.value) });
          await nextFrame();
          if (this.dead) return;
          t = performance.now();
        }
      }
    }
    gi.bind();

    const player = new Player(phys, b.tread, b.updrafts);
    player.teleport(v3(...reel.start), reel.yaw);
    ctx.player = player;
    const lk = reel.look;
    const m = reel.motes;
    const motes = new Motes({ count: Math.round(m.count * (0.4 + 0.6 * this.q.foliage)), box: v3(...m.box), drift: v3(...m.drift), size: m.size, albedo: new THREE.Color(...m.albedo), sun: m.sun });
    this.scene.add(motes.mesh);
    this.suit.dress();
    this.st = {
      reel,
      idx: i,
      phys,
      ctx,
      b,
      set,
      gi,
      bake: null,
      motes,
      look: { ...lk, lut: filmLUT(lk.grade), fog: { ...lk.fog, albedo: new THREE.Color(...lk.fog.albedo) } },
      suit: this.suit,
      swarm: this.swarm,
      player,
      hives: set.hives,
      told: 0,
      knocks: 0,
      hum: 0,
      time: 0,
      tide: -Infinity,
      spawn: v3(...reel.start),
      spawnYaw: reel.yaw,
      caught: (w) => this.caught(w),
      finish: () => {
        this.endT = 0;
      },
    };
    hud.set({ total: set.hives.length });
    shared.uWindA.value.set(...reel.wind);
    this.puppet.reset(player.pos, reel.yaw);
    this.rig.cut(wrapAngle(reel.yaw + Math.PI), player.pos.y);
    this.suit.constrain = null;
    this.suit.vanish();
    this.suit.form = 0;
    reel.open?.(this.st);
    this.swarm.snap();
    this.humShown = 0;
    this.stepPhase = 0;
    this.sound.chord(i, 0);
    this.placeSun(player.pos);
    // warm every shader before the gate opens
    hud.set({ load: 0.97 });
    await nextFrame();
    try {
      await this.r.compileAsync(this.scene, this.rig.cam);
    } catch {
      /* compile lazily instead */
    }
  }

  private strike() {
    const s = this.st;
    if (!s) return;
    this.st = null;
    this.scene.remove(s.b.group, s.motes.mesh);
    s.motes.dispose();
    s.b.dispose();
    s.gi.dispose();
    s.look.lut.dispose();
    s.phys.dispose();
  }

  /* ------------------------------------------------------------------ */
  private openGate(rate = 2.6) {
    this.gateTo = 0;
    this.gateRate = rate;
  }
  private shutGate(rate = 3.4, then?: () => void) {
    this.gateTo = 1;
    this.gateRate = rate;
    this.after = then ?? null;
  }

  /** from the title */
  async begin(i = 0) {
    this.sound.start();
    this.sound.setMuted(hud.state.muted);
    this.input.lock();
    if (this.st?.idx !== i) return this.cut(i);
    this.sound.chord(i, 0);
    this.sound.bell();
    hud.set({ phase: "play", takes: 1, seconds: 0 });
    this.input.enabled = true;
    this.input.clear();
    this.hintT = 0;
  }
  /** close, change reel, open */
  cut(i: number) {
    this.input.enabled = false;
    this.input.clear();
    this.sound.shutter();
    this.shutGate(3.2, () => {
      hud.set({ phase: "cut", hint: "", line: "" });
      void this.load(i).then(async () => {
        if (this.dead) return;
        this.title = 0;
        await new Promise((r) => setTimeout(r, 1700));
        hud.set({ phase: "play" });
        this.lastT = performance.now();
        this.input.enabled = true;
        this.input.clear();
        this.sound.bell();
        this.openGate(1.7);
      });
    });
  }
  pause() {
    if (hud.state.phase !== "play") return;
    this.input.enabled = false;
    this.input.clear();
    this.input.unlock();
    hud.set({ phase: "pause" });
  }
  resume() {
    if (hud.state.phase !== "pause") return;
    this.input.lock();
    this.input.enabled = true;
    this.lastT = performance.now();
    hud.set({ phase: "play" });
  }
  restart(i = this.st?.idx ?? 0) {
    hud.set({ phase: "play" });
    this.input.lock();
    this.cut(i);
  }
  toTitle() {
    this.input.enabled = false;
    this.input.clear();
    this.input.unlock();
    hud.set({ phase: "cut", hint: "", line: "", card: "" });
    this.shutGate(6, () => {
      void this.load(0).then(() => {
        if (this.dead) return;
        this.title = 1;
        this.rig.mode = "third";
        this.rig.blend = 0;
        this.seen = { move: 0, jump: false, dash: false, cam: false };
        hud.set({ phase: "title", takes: 1, seconds: 0, cam: "third" });
        this.lastT = performance.now();
        this.openGate(1.4);
      });
    });
  }
  setMuted(m: boolean) {
    this.sound.setMuted(m);
    hud.set({ muted: m });
  }
  setTier(t: Tier | "auto") {
    this.auto = t === "auto";
    const tier = t === "auto" ? pickTier(this.r.getContext(), this.input.touch) : t;
    this.apply(tier);
    this.pipe.resize(this.css[0], this.css[1], TIERS[tier].scale);
    hud.set({ auto: this.auto });
  }
  private apply(t: Tier) {
    this.q = { ...TIERS[t], swarm: this.q.swarm, lamps: this.q.lamps, texture: this.q.texture };
    this.pipe.setQuality(this.q);
    this.sun.shadow.mapSize.setScalar(this.q.shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    hud.set({ tier: t });
  }

  private resize = () => {
    const w = Math.max(1, this.canvas.clientWidth || innerWidth),
      h = Math.max(1, this.canvas.clientHeight || innerHeight);
    this.css = [w, h];
    const small = Math.min(w, h) < 520;
    this.r.setPixelRatio(Math.min(devicePixelRatio || 1, this.q.tier === "high" ? 2 : 1.5));
    this.r.setSize(w, h, false);
    this.rig.aspect = w / h;
    this.pipe.resize(w, h);
    hud.set({ border: small ? [34, 9, 38, 9] : [46, 20, 58, 20] });
  };

  /* ------------------------------------------------------------------ */
  private caught(why: "suit" | "tide" | "fall") {
    if (hud.state.phase !== "play" || this.deadT > 0 || this.endT >= 0) return;
    this.deadT = 0.01;
    if (why === "fall") this.sound.fall();
    else {
      this.sound.caught();
      this.rig.shake(0.9);
      const p = this.st!.player.pos;
      this.swarm.blast.set(p.x, p.y + 0.8, p.z, -90);
    }
    this.input.enabled = false;
    this.input.clear();
    this.shutGate(why === "fall" ? 2.8 : 4.6, () => {
      const s = this.st!;
      s.player.teleport(s.spawn, s.spawnYaw);
      this.puppet.reset(s.spawn, s.spawnYaw);
      this.rig.cut(wrapAngle(s.spawnYaw + Math.PI), s.spawn.y);
      s.hum = 0;
      s.reel.onRespawn?.(s, s.spawn);
      hud.set({ takes: hud.state.takes + 1 });
      this.sound.shutter();
      setTimeout(() => {
        this.deadT = 0;
        if (this.dead) return;
        if (hud.state.phase === "play") this.input.enabled = true;
        this.openGate(2.6);
      }, 380);
    });
  }

  private say(t: string, secs = 6) {
    hud.set({ line: t, lineId: hud.state.lineId + 1 });
    this.lineT = secs;
    this.sound.whisper(t);
  }

  /** one 60 Hz step of the world; also driven directly by the test harness */
  fixed(dt: number, move: { x: number; z: number }, jump: boolean, held: boolean, dash: boolean) {
    const s = this.st!;
    s.time += dt;
    s.ctx.time = this.time;
    for (const e of s.b.entities) e.fixed?.(dt);
    s.phys.step();
    const p = s.player;
    p.step(dt, { ...move, jump, held, dash });
    this.suit.fixed(dt);
    const surf = s.reel.surface;
    for (const e of p.events) {
      if (e === "jump") {
        this.sound.jump();
        this.seen.jump = true;
        this.puffs.emit({ p: p.pos, n: 4, spread: 0.15, out: 0.7, up: 0.2, size: 0.12, life: 0.5, color: DUST[s.idx] });
      } else if (e === "land") {
        const v = clamp((p.impact - 5) / 13);
        this.sound.land(v, surf);
        this.puppet.land();
        this.rig.shake(v * 0.42);
        if (v > 0.45) s.ctx.noise(0.04 + v * 0.1);
        this.puffs.emit({ p: p.pos, n: 5 + Math.round(v * 12), spread: 0.22, out: 0.9 + v * 1.4, up: 0.35, size: 0.15 + v * 0.12, life: 0.7, color: DUST[s.idx] });
        this.puffs.emit({ p: p.pos, n: 5, spread: 0.2, out: 1.2, up: 1.5 + v, size: -0.013, life: 0.6, color: DUST[s.idx] });
      } else if (e === "dash") {
        this.sound.dash();
        s.ctx.noise(0.12);
        this.seen.dash = true;
        this.rig.shake(0.16);
        this.puffs.emit({ p: v3(p.pos.x, p.pos.y + 0.3, p.pos.z), n: 9, spread: 0.2, out: 0.3, up: 0.3, size: 0.16, life: 0.55, color: DUST[s.idx], dir: p.vel.clone().multiplyScalar(-0.12) });
      }
    }
    // footfalls belong to the drawing, not to the clock
    const ph = Math.floor(this.puppet.phase * 2 + 0.12);
    if (ph !== this.stepPhase) {
      this.stepPhase = ph;
      const sp = Math.hypot(p.vel.x, p.vel.z);
      if (p.grounded && sp > 1) {
        this.sound.step(surf, clamp(sp / 5));
        if (sp > 3.4) this.puffs.emit({ p: p.pos, n: 2, spread: 0.1, out: 0.4, up: 0.25, size: 0.075, life: 0.45, color: DUST[s.idx] });
      }
    }
    if (hud.state.phase !== "play" && hud.state.phase !== "ending") return;

    // tellings
    if (this.deadT <= 0 && this.endT < 0) {
      let live = 0;
      for (const h of s.hives) {
        if (h.told || !h.inRange(p.pos) || !p.grounded) continue;
        const e = h.advance(dt);
        live = h.knocks;
        if (e) {
          s.knocks++;
          this.puppet.strike();
          this.sound.knock(h.knocks);
          this.rig.shake(0.2);
          s.ctx.noise(0.1);
          s.reel.onKnock?.(s);
        } else if (h.knocks === 0 || h.told) this.puppet.strike();
        if (e === "told") {
          s.told++;
          live = 0;
          s.hum = Math.max(0, s.hum - 0.45);
          this.say(h.line, h === s.hives[3] ? 9 : 6.5);
          this.sound.chord(s.idx, s.told);
          const out = v3(p.pos.x - h.pos.x, 0, p.pos.z - h.pos.z);
          if (out.lengthSq() < 0.7) out.set(0, 0, 1);
          out.setLength(1.45);
          s.spawn.copy(h.pos).add(out).setY(h.pos.y + 0.12);
          s.spawnYaw = Math.atan2(out.x, out.z);
          s.reel.onTold?.(s);
          hud.set({ told: s.told });
        }
      }
      hud.set({ knocks: live });
      const d = s.set.door;
      if (d && !d.open && s.told >= 3 && d.pos.distanceTo(p.pos) < 2.6) {
        d.unlock();
        this.puppet.strike();
      }
      if (d?.entered(p.pos)) {
        this.deadT = 1;
        this.cut(s.idx + 1);
        setTimeout(() => (this.deadT = 0), 1500);
      }
      s.reel.script?.(s, dt);
      if (this.suit.mode === "hunt" && this.suit.form > 0.7) {
        const a = this.suit.pos;
        if (Math.hypot(a.x - p.pos.x, a.z - p.pos.z) < 0.95 && Math.abs(a.y - p.pos.y) < 2.3) this.caught("suit");
      }
      if (p.pos.y < s.reel.killY) this.caught("fall");
      s.hum = clamp(s.hum - dt * (p.lifted > 0 ? 0.6 : 0.075));
      const near = this.suit.form > 0.5 && this.suit.mode !== "gone" ? this.suit.pos.distanceTo(p.pos) : 99;
      if (this.suit.mode === "hunt" || this.suit.mode === "rise") s.hum = clamp(s.hum + dt * 0.3 * smooth(7, 2.2, near));
    }
    if (this.endT >= 0) this.ending(dt);
  }

  private ending(dt: number) {
    const was = this.endT;
    this.endT += dt;
    if (was < 0.2 && this.endT >= 0.2) {
      this.input.enabled = false;
      this.input.clear();
      this.rig.mode = "third";
    }
    this.rig.yaw += dt * 0.22;
    if (was < 6.4 && this.endT >= 6.4) {
      this.sound.bell();
      this.shutGate(0.55, () => {
        this.input.unlock();
        this.endT = -1;
        hud.set({ phase: "ending", hint: "", line: "" });
      });
    }
  }

  /* ------------------------------------------------------------------ */
  private loop = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const s = this.st;
    const raw = (now - this.lastT) / 1000;
    this.lastT = now;
    if (!s) {
      this.moveGate(Math.min(raw, 0.05));
      return;
    }
    this.tick(clamp(raw, 0, 0.1), raw);
  };

  private moveGate(dt: number) {
    const g = this.gate;
    this.gate = this.gateTo > g ? Math.min(this.gateTo, g + dt * this.gateRate) : Math.max(this.gateTo, g - dt * this.gateRate);
    if (this.gate === 1 && this.gateTo === 1 && this.after) {
      const f = this.after;
      this.after = null;
      f();
    }
  }

  /** one display frame */
  tick(dt: number, raw = dt) {
    const s = this.st!,
      phase = hud.state.phase,
      live = phase !== "pause";
    if (live) this.time += dt;
    const c = this.clocks;
    c.ones.update(this.time);
    c.twos.update(this.time);
    c.threes.update(this.time);
    c.fours.update(this.time);
    this.moveGate(dt);

    const look = this.input.takeLook();
    if (phase === "play") {
      this.rig.look(look.x, look.y);
      if (this.input.takeCam()) {
        this.rig.toggle();
        this.seen.cam = true;
        this.sound.shutter();
        hud.set({ cam: this.rig.mode });
      }
      if (this.input.takeJump()) this.jump = true;
      if (this.input.takeDash()) this.dash = true;
      hud.set({ seconds: hud.state.seconds });
    }

    if (live) {
      const mv = phase === "play" && this.input.enabled ? this.input.move() : { x: 0, y: 0 };
      const f = this.rig.forward,
        fx = f.x,
        fz = f.z;
      const wish = { x: fx * mv.y - fz * mv.x, z: fz * mv.y + fx * mv.x };
      this.seen.move += Math.hypot(mv.x, mv.y) * dt;
      this.acc += dt;
      let n = 0;
      while (this.acc >= H && n < 6) {
        this.fixed(H, wish, this.jump, this.input.jumpHeld, this.dash);
        this.jump = this.dash = false;
        this.acc -= H;
        n++;
        if (this.st !== s) return;
      }
      if (n === 6) this.acc = 0;
    }
    this.present(dt, look);
    this.hud(dt);
    if (live && phase !== "cut") this.adapt(raw);
    this.refineLight();
  }

  private placeSun(p: THREE.Vector3) {
    const s = this.st!,
      d = v3(...s.reel.sun.dir).normalize(),
      span = s.reel.sun.span * 2;
    // slide the shadow frustum in whole texels so edges do not crawl
    const right = v3(0, 1, 0).cross(d).normalize(),
      up = d.clone().cross(right),
      tx = span / this.q.shadow;
    const u = Math.round(p.dot(right) / tx) * tx,
      v = Math.round(p.dot(up) / tx) * tx,
      w = p.dot(d);
    const c = right.multiplyScalar(u).addScaledVector(up, v).addScaledVector(d, w);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(d, 85);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  private present(dt: number, look: { x: number; y: number }) {
    const s = this.st!,
      p = s.player,
      c = this.clocks,
      cam = this.rig.cam,
      phase = hud.state.phase;
    const pos = v3().lerpVectors(p.prev, p.pos, clamp(this.acc / H));
    if (pos.distanceToSquared(p.pos) > 4) pos.copy(p.pos);
    this.puffs.update(c.twos.t);
    shared.uWindT.value = c.threes.t;

    // what the Teller is thinking about
    let near: (typeof s.hives)[number] | null = null,
      nd = 1e9;
    for (const h of s.hives) {
      if (h.told || (h as unknown as { hidden?: boolean }).hidden) continue;
      const d = h.pos.distanceTo(pos);
      if (d < nd) {
        nd = d;
        near = h;
      }
    }
    const sd = this.suit.mode === "gone" ? 99 : this.suit.pos.distanceTo(pos);
    const goal = near ? near.top : s.set.door ? s.set.door.pos.clone().setY(s.set.door.pos.y + 1.4) : null;
    const knocking = near && near.inRange(p.pos) && p.grounded && phase === "play" && !near.told ? near : null;
    if (knocking && Math.hypot(p.vel.x, p.vel.z) < 0.5) {
      const a = Math.atan2(knocking.pos.x - pos.x, knocking.pos.z - pos.z);
      p.yaw += wrapAngle(a - p.yaw) * (1 - Math.exp(-dt * 9));
    }
    const eyes = sd < 26 ? v3(this.suit.pos.x, this.suit.pos.y + 2.6, this.suit.pos.z) : nd < 9 && near ? near.top : null;
    this.puppet.update(dt, c.twos, { pos, yaw: p.yaw, vel: p.vel, grounded: p.grounded, dashing: p.dashT > 0, airTime: p.airTime, knockAt: knocking ? knocking.top : null, look: knocking ? knocking.top : eyes });
    this.suit.frame(c.fours, c.twos);

    // camera
    const bob = this.puppet.bob;
    this.rig.update(dt, pos, p.vel, bob, s.phys, c.ones.n);
    let focus = this.rig.focus,
      fstop = this.rig.fstop;
    const tt = phase === "title" || phase === "boot" ? 1 : 0;
    this.title = damp(this.title, tt, tt ? 9 : 1.5, dt);
    if (this.title < 0.002) this.title = 0;
    if (this.title > 0) {
      const k = smooth(0, 1, this.title),
        t = this.time;
      const tp = v3(-0.35 + 0.22 * Math.sin(t * 0.11), 0.92 + 0.05 * Math.sin(t * 0.17), 2.05 + 0.18 * Math.cos(t * 0.09)),
        ta = v3(-4.35, 1.78 + 0.04 * Math.sin(t * 0.13), -8);
      const m = new THREE.Matrix4().lookAt(tp, ta, v3(0, 1, 0)),
        q = new THREE.Quaternion().setFromRotationMatrix(m);
      if (s.idx === 0) {
        cam.position.lerp(tp, k);
        cam.quaternion.slerp(q, k);
        focus = lerp(focus, 4.7, k);
        fstop = lerp(fstop, 7, k);
        cam.updateMatrixWorld(true);
      }
    }
    const first = this.rig.blend > 0.86 && this.title === 0;
    this.puppet.setFirst(first);
    const pull = goal ? clamp(wrapAngle(this.rig.yaw - Math.atan2(-(goal.x - pos.x), -(goal.z - pos.z))) * -1, -1, 1) : 0;
    this.puppet.sway(dt, look, p.vel, this.rig.yaw, c.twos, !!knocking, pull);

    // landing mark: in a low sun the real shadow is never under you
    const g = p.grounded ? null : s.phys.ray(v3(pos.x, pos.y + 0.2, pos.z), v3(0, -1, 0), 14, Q_WALK);
    const gh = p.grounded ? 0 : g ? g.dist - 0.2 : 99;
    this.mark.visible = gh < 14;
    if (this.mark.visible) {
      const n = g?.normal ?? v3(0, 1, 0);
      this.mark.position.set(pos.x, pos.y - gh + 0.02, pos.z).addScaledVector(n, 0.012);
      this.mark.quaternion.setFromUnitVectors(v3(0, 0, 1), n);
      this.mark.scale.setScalar(lerp(0.78, 0.95, clamp(gh / 5)));
      (this.mark.material as THREE.MeshBasicMaterial).opacity = p.grounded ? 0.3 : 0.62;
    }

    for (const e of s.b.entities) e.frame?.(dt);
    s.b.strings.update();

    // gaffer: the nearest flames get the real lamps
    const focusP = this.title > 0.5 ? v3(-2.5, 1, -2) : pos;
    const L = s.b.lamps
      .filter((l) => l.level > 0.02)
      .map((l) => ({ l, d: l.p.distanceTo(focusP) }))
      .sort((a, b) => a.d - b.d);
    const slots: LampSlot[] = [];
    const cut = L[this.bulbs.length]?.d ?? 60;
    this.bulbs.forEach((bulb, i) => {
      const e = L[i];
      if (!e || e.d > 34) {
        bulb.intensity = 0;
        return;
      }
      const fl = 0.86 + 0.24 * noise3(c.twos.n * 0.71 + e.l.seed, e.l.seed, 0.5) + 0.1 * noise3(c.twos.n * 2.3, e.l.seed, 3);
      const f = smooth(cut + 0.01, cut * 0.72, e.d);
      bulb.position.copy(e.l.p);
      bulb.color.copy(e.l.c);
      bulb.intensity = e.l.I * e.l.level * fl * f;
      bulb.distance = e.l.r;
      slots.push({ p: e.l.p, c: e.l.c.clone().multiplyScalar(bulb.intensity), r: e.l.r });
    });
    const cols = s.b.columns
      .map((k) => ({ k, d: Math.hypot(k.p.x - pos.x, k.p.z - pos.z) + Math.max(0, Math.abs(k.p.y + k.h / 2 - pos.y) - k.h / 2) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4)
      .map((x) => x.k);

    this.placeSun(this.title > 0.5 ? v3(-3, 0, -7) : pos);
    s.motes.update(cam.position, c.twos.t, this.sun);
    if (c.ones.fresh) this.swarm.tick(c.ones.t, this.sun);

    // sound follows the picture
    const rel = (q: THREE.Vector3) => Math.sin(wrapAngle(Math.atan2(-(q.x - pos.x), -(q.z - pos.z)) - this.rig.yaw)) * -1;
    const closeTide = s.tide > -Infinity ? Math.max(0.5, pos.y - s.tide) * 1.6 : 99;
    this.sound.update(dt, { hum: phase === "title" ? 0.05 : s.hum, suit: Math.min(sd, closeTide), pan: rel(this.suit.pos), hive: nd, hivePan: near ? rel(near.pos) : 0, wind: s.reel.windSound, smoke: p.lifted > 0 ? 1 : 0 });

    // the gate
    this.humShown = damp(this.humShown, s.hum, 5, dt);
    const [w, h] = this.css,
      e = smooth(0, 1, this.gate),
      grief = phase === "title" ? 0 : this.humShown ** 1.35 * Math.min(w, h) * 0.17;
    const b0 = hud.state.border;
    const f = this.frameState;
    f.inset[0] = lerp(b0[0] + grief, h / 2 + 4, e);
    f.inset[1] = lerp(b0[1] + grief * 1.25, w / 2 + 4, e);
    f.inset[2] = lerp(b0[2] + grief, h / 2 + 4, e);
    f.inset[3] = lerp(b0[3] + grief * 1.25, w / 2 + 4, e);
    f.hum = phase === "title" ? 0 : this.humShown * 5 + smooth(8, 2, sd) * (this.suit.mode === "still" ? 0 : 3.5);
    f.time = this.time;
    f.tick24 = c.ones.n;
    f.tick12 = c.twos.n;
    f.tick8 = c.threes.n;
    f.focus = focus;
    f.focal = this.rig.focal;
    f.fstop = fstop;
    // hand-cranked exposure
    f.flicker = 1 + 0.02 * noise3(c.twos.n * 0.9, 4, 2) + 0.012 * noise3(c.ones.n * 3.1, 9, 1);
    if (this.endT > 0) this.flash.setScalar(smooth(3.4, 7, this.endT) * 0.5);
    else this.flash.setScalar(0);

    if (this.gate >= 1 && this.gateTo === 1 && phase === "cut") return;
    this.r.info.reset();
    this.pipe.render(this.scene, cam, this.sun, s.look, f, slots, cols);
  }

  private hud(dt: number) {
    const s = this.st!,
      st = hud.state,
      p = s.player;
    if (st.phase === "play") {
      this.sec += dt;
      if (this.sec >= 1) {
        hud.set({ seconds: st.seconds + Math.floor(this.sec) });
        this.sec %= 1;
      }
    }
    const w: HumWord = s.hum > 0.72 ? "Swarming" : s.hum > 0.4 ? "Roused" : s.hum > 0.14 ? "Stirring" : "Quiet";
    hud.set({ hum: w, dash: p.dashReady >= 1 });
    if (this.lineT > 0) {
      this.lineT -= dt;
      if (this.lineT <= 0) hud.set({ line: "" });
    }
    if (hud.refs.focus && this.clocks.threes.fresh) hud.refs.focus.textContent = `${LENS[this.rig.mode].f} mm, focus ${this.rig.focus < 20 ? this.rig.focus.toFixed(1) : "far"}`;

    // a bee walks the inside edge of the border towards the next hive
    const bee = hud.refs.bee;
    if (bee) {
      let t: THREE.Vector3 | null = null,
        d = 1e9;
      for (const h of s.hives) {
        if (h.told || (h as unknown as { hidden?: boolean }).hidden) continue;
        const k = h.pos.distanceTo(p.pos);
        if (k < d) {
          d = k;
          t = h.top;
        }
      }
      if (!t && s.set.door) {
        t = s.set.door.pos.clone().setY(s.set.door.pos.y + 1.4);
        d = t.distanceTo(p.pos);
      }
      const on = !!t && st.phase === "play" && this.gate < 0.3 && d > 2.6;
      bee.style.opacity = on ? "1" : "0";
      if (on && t && this.clocks.threes.fresh) {
        const [w2, h2] = this.css,
          ins = this.frameState.inset;
        const v = t.clone().applyMatrix4(this.rig.cam.matrixWorldInverse),
          behind = v.z > -0.1;
        const n = t.clone().project(this.rig.cam);
        let x = n.x,
          y = n.y;
        if (behind) {
          x = -x;
          y = -Math.abs(y) - 0.6;
        }
        const m = Math.max(Math.abs(x), Math.abs(y), 1e-3);
        const inside = !behind && m < 0.97;
        let px: number, py: number, rot: number;
        if (inside) {
          px = (x * 0.5 + 0.5) * w2;
          py = ins[0] - 3;
          rot = 180;
        } else {
          x /= m;
          y /= m;
          px = clamp((x * 0.5 + 0.5) * w2, ins[3] - 3, w2 - ins[1] + 3);
          py = clamp((0.5 - y * 0.5) * h2, ins[0] - 3, h2 - ins[2] + 3);
          rot = (Math.atan2(x, y) * 180) / Math.PI;
        }
        bee.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) rotate(${(rot + (this.clocks.threes.n % 2 ? 7 : -7)).toFixed(0)}deg)`;
        if (hud.refs.dist) {
          hud.refs.dist.textContent = `${Math.round(d)}`;
          hud.refs.dist.style.transform = `translate(${clamp(px, 30, w2 - 40).toFixed(1)}px, ${(py < h2 / 2 ? py - 24 : py + 10).toFixed(1)}px)`;
        }
      }
      if (hud.refs.dist) hud.refs.dist.style.opacity = on ? "1" : "0";
    }
    this.hints(dt);
  }
  private sec = 0;

  private hints(dt: number) {
    const s = this.st!,
      T = this.input.lastDevice === "touch";
    if (hud.state.phase !== "play") return;
    this.hintT += dt;
    let h = "";
    if (s.idx === 0) {
      const h1 = s.hives[0];
      if (this.seen.move < 0.9) h = T ? "Left thumb walks. Right thumb looks." : "W A S D to walk. Mouse to look.";
      else if (!h1.told) h = h1.inRange(s.player.pos) ? "Stay in the ring for three knocks." : "Walk to the hive and stand inside the chalk ring.";
      else if (!this.seen.jump) h = T ? "Hold Jump to go higher." : "Space to jump. Hold it to go higher.";
      else if (!this.seen.dash && s.told >= 1 && s.player.pos.distanceTo(h1.pos) > 11) h = T ? "Dash works in mid-air. The bees can hear it." : "Shift to dash, in mid-air too. The bees can hear it.";
      else if (!this.seen.cam && s.told >= 2) h = T ? "View puts you behind the straw face." : "V puts you behind the straw face.";
      else if (s.told >= 3 && !s.set.door?.open) h = "Every hive here has been told. Find the door.";
    } else if (s.idx === 1) {
      if (s.told === 1 && s.hum > 0.05) h = "It has no eyes. It goes where the noise was.";
      else if (this.hintT < 9 && s.told === 0) h = "Smoke lifts you, and quiets them.";
    } else if (s.idx === 2) {
      if (s.told === 0 && s.player.pos.y > 1.4 && s.player.pos.y < 6) h = "They are coming up behind you. Pale wax will not hold.";
    } else if (s.idx === 3 && s.told === 3 && this.endT < 0) h = "One more.";
    if (this.endT >= 0) h = "";
    hud.set({ hint: h });
  }

  /** hold the frame rate by trading resolution first, then passes */
  private adapt(raw: number) {
    if (raw > 0.4) return;
    const f = this.perf;
    f.cool -= raw;
    f.n++;
    f.t += raw;
    if (f.t < 1.1) return;
    const ms = (f.t / f.n) * 1000;
    f.n = f.t = 0;
    if (!this.auto || f.cool > 0) return;
    const sc = this.pipe.scale;
    if (ms > 21.5) {
      if (sc > this.q.minScale + 0.02) this.pipe.resize(this.css[0], this.css[1], Math.max(this.q.minScale, sc * clamp(18 / ms, 0.72, 0.93)));
      else if (this.q.tier !== "low") {
        this.apply(this.q.tier === "high" ? "medium" : "low");
        f.cool = 2;
      }
    } else if (ms < 12.5 && sc < this.q.scale - 0.02) {
      this.pipe.resize(this.css[0], this.css[1], Math.min(this.q.scale, sc * 1.06));
      f.cool = 1.5;
    }
  }

  /** keep tracing between frames until the probes settle */
  private refineLight() {
    const s = this.st!;
    if (s.gi.passes >= 7 && !s.bake) return;
    s.bake ??= s.gi.pass(this.q.giRays);
    const t = performance.now();
    while (performance.now() - t < 2.6) {
      if (s.bake.next().done) {
        s.bake = null;
        break;
      }
    }
  }

  get stats() {
    const [w, h] = this.pipe.resolution;
    return { calls: this.r.info.render.calls, tris: this.r.info.render.triangles, w, h, tier: this.q.tier, scale: this.pipe.scale, gi: this.st?.gi.passes, rays: this.st?.gi.rays };
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.input.dispose();
    this.sound.dispose();
    if (this.st) this.strike();
    this.puppet?.dispose();
    this.suit?.dispose();
    this.swarm?.dispose();
    this.puffs?.dispose();
    this.mats?.dispose();
    this.pipe?.dispose();
    this.r?.dispose();
  }
}

const DUST: [number, number, number][] = [
  [0.62, 0.48, 0.28],
  [0.55, 0.52, 0.46],
  [0.75, 0.5, 0.2],
  [0.85, 0.85, 0.84],
];
