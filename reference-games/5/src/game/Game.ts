import { Color, Mesh, NoToneMapping, PCFSoftShadowMap, PointLight, Scene, ShaderMaterial, BackSide, SphereGeometry, SpotLight, Vector2, Vector3, WebGLRenderer, type Material } from 'three';
import { clamp, clamp01, damp, dampAngle, kelvinWB, lerp, noise3, smooth, wrapAngle, StopClock } from './core/math';
import { AudioEngine } from './core/audio';
import { CameraRig, UNIT_MM } from './core/camera';
import { Input } from './core/input';
import { Exit, RisingFire, Siblings, SwingLamp, WitnessCone } from './actors/entities';
import { Maker } from './actors/maker';
import { Player } from './actors/player';
import type { MoveInput } from './physics/controller';
import { GiVolume } from './render/gi';
import { filmLut } from './render/lut';
import { Bursts, Motes, PU, Rain } from './render/particles';
import { Film, OMNI, TIERS } from './render/post';
import { U, makeMats } from './render/scan';
import { COOKIE, buildScans, cookieTexture } from './render/textures';
import { biscuit } from './stages/biscuit';
import { bonedry } from './stages/bonedry';
import { leather } from './stages/leather';
import { slip } from './stages/slip';
import { title } from './stages/title';
import { StageKit } from './stages/kit';
import { saveSettings, type Settings, type Store } from './store';
import type { Ctx, GameEvent, Harm, LightDef, StageDef } from './types';

const STAGES = [title, slip, leather, bonedry, biscuit];
const DRAIN = [0, 0.0026, 0.0042, 0.0058, 0.0046];
const H = 1 / 120;
const SHADOW = [768, 1024, 2048, 3072];
const POOL = 5;
const V = new Vector3(), W = new Vector3();
const raf = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export class Game {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly film: Film;
  readonly rig = new CameraRig();
  readonly input = new Input();
  readonly audio = new AudioEngine();
  readonly clock = new StopClock();
  readonly mats = makeMats();
  readonly player: Player;
  readonly maker: Maker;
  readonly fx = new Bursts();
  readonly motes: Motes;
  readonly rain: Rain;
  kit: StageKit | null = null;
  def: StageDef | null = null;
  ctx!: Ctx;
  private readonly key: SpotLight;
  private readonly lamp: PointLight;
  private readonly pool: PointLight[];
  private readonly dome: Mesh;
  private gi: GiVolume | null = null;
  private keyLamp: SwingLamp | null = null;
  private cones: WitnessCone[] = [];
  private exit: Exit | null = null;
  private fire: RisingFire | null = null;
  private check = { p: new Vector3(), yaw: 0 };
  private acc = 0;
  private last = 0;
  private req = 0;
  private time = 0;
  private lineId = 0;
  private lineT = 0;
  private readonly lines: { text: string; kind: 'witness' | 'hint' }[] = [];
  private fade = 1;
  private fadeTo = 0;
  private deadT = 0;
  private endT = 0;
  private titleT = 0;
  private titleNext = 3.2;
  private omen = 0;
  private hurt = 0;
  private stageNo = 0;
  private busy = false;
  private rained = false;
  private disposed = false;
  private readonly soft: boolean;
  private tier = 2;
  private scale = 1;
  private ceil = 1;
  private msAvg = 16;
  private msN = 0;
  private sinceScale = 0;
  private readonly look = new Vector2();
  private readonly move: MoveInput = { x: 0, z: 0, jump: false, jumpHeld: false, dash: false, tip: false, dashDir: new Vector3() };
  /** test hook: freeze adaptive resolution */
  lockScale = false;

  constructor(private readonly canvas: HTMLCanvasElement, readonly store: Store) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    const r = this.renderer, gl = r.getContext();
    const float = !!gl.getExtension('EXT_color_buffer_float');
    r.toneMapping = NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = PCFSoftShadowMap; r.info.autoReset = false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '');
    this.soft = /swiftshader|llvmpipe|software|basic render/i.test(gpu);
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.tier = this.soft ? 0 : mobile ? 1 : /intel|mali|adreno|vega 8|uhd|iris/i.test(gpu) ? 1 : /rtx|radeon rx [67]|apple m[2-9]|rtx/i.test(gpu) ? 3 : 2;
    const q = store.get().settings.quality; if (q >= 0) this.tier = q;
    this.scale = this.soft ? 0.5 : 1;

    this.film = new Film(r, float);
    this.film.setTier(this.tier);
    this.player = new Player(this.mats);
    this.scene.add(this.player.group);
    this.maker = new Maker(this.mats, this.scene as never);
    this.motes = new Motes(this.tier >= 2 ? 96 : 56, float);
    this.rain = new Rain(this.tier >= 2 ? 1500 : 700);
    this.film.addSprites(this.motes.points, this.fx.points, this.rain.mesh);

    this.key = new SpotLight(0xffffff, 1, 0, 0.6, 0.5, 2); this.key.castShadow = true;
    this.key.shadow.bias = -0.0002; this.key.shadow.normalBias = 0.045; this.key.shadow.radius = 2.2;
    this.lamp = new PointLight(0xffffff, 6, 15, 2); this.lamp.shadow.bias = -0.004; this.lamp.shadow.normalBias = 0.05; this.lamp.shadow.camera.near = 0.08; this.lamp.shadow.radius = 2;
    this.pool = Array.from({ length: POOL }, () => new PointLight(0xffffff, 0, 12, 2));
    this.scene.add(this.key, this.key.target, this.lamp, ...this.pool);
    this.applyTier();

    this.dome = new Mesh(new SphereGeometry(200, 24, 14), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { uUp: { value: new Vector3() }, uSide: { value: new Vector3() }, uDown: { value: new Vector3() } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position.z = gl_Position.w * 0.9999; }',
      fragmentShader: 'varying vec3 d; uniform vec3 uUp, uSide, uDown; void main(){ float y = normalize( d ).y; vec3 c = y > 0.0 ? mix( uSide, uUp, smoothstep( 0.0, 0.8, y ) ) : mix( uSide, uDown, smoothstep( 0.0, 0.5, - y ) ); gl_FragColor = vec4( c, 1.0 ); }',
    }));
    this.dome.frustumCulled = false; this.scene.add(this.dome);

    this.player.onDeath = (k) => this.died(k);
    this.maker.onHit = () => { this.hurt = 1; };
    this.maker.onHunt = (on) => { if (on) { this.audio.stage = this.stageNo - 1; } };
    this.input.attach(canvas);
    this.input.onPause = () => { if (this.store.get().phase === 'play') this.pause(); else if (this.store.get().phase === 'pause') this.resume(); };
    this.applySettings(store.get().settings);
    window.addEventListener('resize', this.fit); this.fit();
    document.addEventListener('visibilitychange', this.vis);
  }

  private readonly vis = () => { if (document.hidden && this.store.get().phase === 'play') this.pause(); };
  private readonly fit = () => {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    const cap = this.tier >= 3 ? 1.75 : this.tier === 2 ? 1.35 : 1, dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(1); this.renderer.setSize(Math.max(2, Math.round(w * dpr)), Math.max(2, Math.round(h * dpr)), false);
    this.rig.resize(w / h);
    this.film.resize(w * dpr * this.scale, h * dpr * this.scale);
  };

  private applyTier() {
    const s = SHADOW[this.tier];
    this.key.shadow.mapSize.set(s, s); this.key.shadow.map?.dispose(); this.key.shadow.map = null as never;
    const lampShadow = this.tier >= 2;
    this.lamp.castShadow = lampShadow; this.lamp.shadow.mapSize.set(this.tier >= 3 ? 512 : 256, this.tier >= 3 ? 512 : 256);
    U.uDetail.value = this.tier >= 1 ? 1 : 0; U.uSsr.value = this.tier >= 1 ? 1 : 0;
  }
  setTier(t: number) { this.tier = clamp(Math.round(t), 0, 3); this.film.setTier(this.tier); this.applyTier(); this.fit(); }

  applySettings(s: Settings) {
    this.input.sens = s.sens; this.input.invert = s.invert; this.audio.setVolume(s.volume); this.clock.fps = s.twos ? 12 : 24; this.rig.shakeScale = s.shake ? 1 : 0.15;
    if (s.quality >= 0 && s.quality !== this.tier) { this.setTier(s.quality); this.scale = 1; this.ceil = 1; this.fit(); }
    saveSettings(s); this.store.set({ settings: s });
  }

  /* ------------------------------------------------------------------ loading */

  async boot() {
    const size = this.soft || this.tier === 0 ? 512 : 1024;
    const s = await buildScans(size, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), (p) => this.store.set({ load: p * 0.35 }));
    if (this.disposed) return;
    U.uAlb.value = s.alb; U.uNrm.value = s.nrm; U.uThumb.value = s.thumb;
    await this.load(0, 0.35);
    if (this.disposed) return;
    this.store.set({ phase: 'title' });
    this.fade = 1; this.fadeTo = 0; this.last = performance.now();
    this.loop(this.last);
  }

  private unload() {
    const k = this.kit; if (!k) return;
    this.scene.remove(k.root);
    const shared = new Set<Material>([this.mats.scan, this.mats.actor, this.mats.cloth, this.mats.slip, this.mats.water, this.mats.fire, this.mats.flame]);
    k.root.traverse((o) => { const m = o as Mesh; if (m.geometry) { m.geometry.dispose(); for (const t of Array.isArray(m.material) ? m.material : [m.material]) if (!shared.has(t)) t.dispose(); } });
    this.gi?.dispose(); this.key.map?.dispose(); (this.film.u.lut as { dispose(): void } | null)?.dispose();
    this.kit = null; this.gi = null; this.keyLamp = null; this.exit = null; this.fire = null; this.cones = [];
  }

  async load(no: number, from = 0) {
    this.busy = true;
    const prog = (p: number) => this.store.set({ load: from + (1 - from) * p });
    prog(0.02); await raf();
    this.unload(); this.stageNo = no;
    const k = new StageKit(this.mats, 11), def = STAGES[no](k);
    prog(0.18); await raf();
    const { world, alb } = k.finish();
    prog(0.3); await raf();
    this.kit = k; this.def = def; this.scene.add(k.root);
    const e = def.env, u = this.film.u;
    for (const x of k.ents) { if (x instanceof WitnessCone) this.cones[x.index] = x; else if (x instanceof Exit) this.exit = x; else if (x instanceof RisingFire) this.fire = x; else if (x instanceof SwingLamp && x.isKey) this.keyLamp = x; }

    // ---- light, by colour temperature
    const kc = kelvinWB(e.key.K, e.wb);
    this.key.color.setRGB(...kc); this.key.intensity = e.key.I; this.key.angle = e.key.angle; this.key.penumbra = e.key.pen;
    this.key.position.copy(e.key.pos); this.key.target.position.copy(e.key.target); this.key.shadow.camera.near = e.key.near; this.key.shadow.camera.far = e.key.far; this.key.shadow.camera.updateProjectionMatrix();
    this.key.map = cookieTexture(e.key.cookie); this.key.updateMatrixWorld(); this.key.target.updateMatrixWorld();
    PU.uKeyCol.value.set(kc[0], kc[1], kc[2]).multiplyScalar(e.key.I);
    u.cookie = this.key.map; u.keyCos.set(Math.cos(e.key.angle), Math.cos(e.key.angle * (1 - e.key.pen)));
    u.fog.set(e.fog.density, e.fog.base, e.fog.falloff, e.fog.g); u.fogTint.set(...e.fog.tint);
    u.exposure = e.exposure; u.lut = filmLut(e.look); u.heat = 0; u.glow.set(0, -99, 0.13, 0);
    U.uDust.value = e.dust; U.uDustTint.value.setRGB(...e.dustTint); U.uWetY.value = e.wetY; U.uFireY.value = -99;
    const d = (this.dome.material as ShaderMaterial).uniforms; this.dome.visible = e.dome; d.uUp.value.set(...e.sky.up); d.uSide.value.set(...e.sky.side); d.uDown.value.set(...e.sky.down);

    // ---- trace the irradiance volume against the set that was just built
    const gi = (this.gi = new GiVolume(e.gi.min, e.gi.max, e.gi.cell)), dir = e.key.target.clone().sub(e.key.pos).normalize();
    this.key.shadow.updateMatrices(this.key);
    const gobo = COOKIE[e.key.cookie], G = new Vector3();
    const probes = gi.nx * gi.ny * gi.nz, budget = this.soft ? 260000 : this.tier <= 1 ? 480000 : 900000, rays = clamp(Math.round(budget / probes), 18, 110);
    const job = { bvh: world.bvh, alb, skip: world.triSkip, sky: (_x: number, y: number, _z: number, o: Float64Array) => { const a = e.sky.side, b = y > 0 ? e.sky.up : e.sky.down, t = smooth(0, y > 0 ? 0.8 : 0.5, Math.abs(y)); for (let i = 0; i < 3; i++) o[i] = lerp(a[i], b[i], t); },
      lights: [
        { pos: e.key.pos, col: [kc[0] * e.key.I, kc[1] * e.key.I, kc[2] * e.key.I] as [number, number, number], dir, cosO: Math.cos(e.key.angle), cosI: Math.cos(e.key.angle * (1 - e.key.pen)), gobo: (p: Vector3) => { G.copy(p).applyMatrix4(this.key.shadow.matrix); return gobo(clamp01(G.x), clamp01(G.y)); } },
        ...k.lights.filter((l) => l.gi).map((l) => { const c = kelvinWB(l.K, e.wb); return { pos: l.pos.clone(), col: [c[0] * l.I, c[1] * l.I, c[2] * l.I] as [number, number, number], range: l.range, soft: 0.6 }; }),
      ] };
    for (const p of gi.bake(job, Math.round(rays * 0.34), rays, this.soft ? 60 : 22)) { prog(0.3 + p * 0.55); await raf(); if (this.disposed) return; }
    [U.uGi0, U.uGi1, U.uGi2, U.uGi3].forEach((x, i) => { x.value = gi.tex[i]; });
    U.uGiMin.value.copy(e.gi.min); U.uGiInv.value.set(1 / (gi.cell * gi.nx), 1 / (gi.cell * gi.ny), 1 / (gi.cell * gi.nz)); U.uGiOff.value.set(0.5 / gi.nx, 0.5 / gi.ny, 0.5 / gi.nz); U.uGiK.value = e.gi.gain;

    // ---- wire up
    this.ctx = {
      root: k.root, world, solver: k.solver, mats: this.mats, clock: this.clock, player: this.player, camPos: this.rig.cam.position, camDir: this.rig.fwd, fx: this.fx, audio: this.audio, time: 0,
      noise: (p, a) => this.maker.noise(p, a), shake: (a, at) => this.rig.shake(a, at ?? null), emit: (ev) => this.on(ev),
    };
    this.fx.clear(); this.motes.reseed();
    this.maker.reset(e.maker, k.ents);
    this.check.p.copy(def.spawn.p); this.check.yaw = def.spawn.yaw;
    this.player.drain = DRAIN[no]; this.player.moisture = 1; this.player.spawn(def.spawn.p, def.spawn.yaw, this.ctx);
    this.rig.yaw = def.spawn.yaw; this.rig.pitch = -0.17; this.rig.cut();
    this.audio.stage = Math.max(0, no - 1); this.audio.room(e.reverb); this.audio.bed(e.bed);
    this.rained = false; this.omen = 0; this.lines.length = 0; this.lineT = 0; this.acc = 0; this.hurt = 0; u.drained = 0; u.hurt = 0;
    this.store.set({ stage: no, cones: [false, false, false], lean: [0, 0, 0], line: null, moisture: 1, attention: 0, hunting: false, dead: null });

    // warm the programs at the real output format so the first exposure doesn't stall
    prog(0.88); await raf();
    this.step(1 / 60, true);
    this.renderer.setRenderTarget(this.film.rtScene);
    try { await Promise.race([this.renderer.compileAsync(this.scene, this.rig.cam), new Promise((r) => setTimeout(r, 9000))]); } catch { /* compiled lazily instead */ }
    this.renderer.setRenderTarget(null);
    prog(1); await raf();
    this.busy = false;
  }

  /* ------------------------------------------------------------------ flow */

  async start(no: number) {
    if (this.busy) return;
    this.audio.unlock(); this.audio.play('ui');
    this.input.lock();
    this.store.set({ phase: 'card', stage: no, load: 0 });
    this.fade = 1; this.fadeTo = 1;
    const t0 = performance.now();
    await this.load(no);
    if (this.disposed) return;
    const left = 2600 - (performance.now() - t0); if (left > 0) await new Promise((r) => setTimeout(r, left));
    if (this.disposed) return;
    this.input.flush(); this.input.enabled = true; this.last = performance.now();
    this.store.set({ phase: 'play', cam: this.rig.mode });
    this.fade = 1; this.fadeTo = 0;
  }
  async quit() { this.input.enabled = false; this.input.unlock(); this.store.set({ phase: 'card', stage: 0, load: 0, line: null }); this.fade = 1; this.audio.suspend(false); await this.load(0); if (this.disposed) return; this.titleT = 0; this.last = performance.now(); this.store.set({ phase: 'title', endStep: 0 }); this.fadeTo = 0; }
  pause() { if (this.store.get().phase !== 'play') return; this.input.enabled = false; this.input.unlock(); this.audio.suspend(true); this.store.set({ phase: 'pause' }); }
  resume() { if (this.store.get().phase !== 'pause') return; this.input.flush(); this.input.enabled = true; this.input.lock(); this.audio.suspend(false); this.last = performance.now(); this.store.set({ phase: 'play' }); }
  retry() { this.resume(); if (this.player.alive) this.respawn(); }

  private died(k: Harm) {
    if (this.store.get().phase !== 'play') return;
    this.deadT = 0; this.maker.calm();
    const p = this.player;
    if (k === 'slip') { p.vanish(); this.audio.play('melt', p.body.pos, 1); this.fx.splash(V.set(p.body.pos.x, 0.1, p.body.pos.z), 40, 4, [0.3, 0.34, 0.38]); }
    else { p.shatter(this.ctx, k === 'press' ? 5 : k === 'fall' ? 4 : 2.4); if (k === 'fire') this.fx.ember(p.chest, 60, 5); }
    this.store.set({ phase: 'dead', dead: k, line: null });
  }
  private respawn() {
    const c = this.check;
    this.player.moisture = 1; this.player.spawn(c.p, c.yaw, this.ctx);
    for (const e of this.kit!.ents) e.reset?.(this.ctx);
    this.maker.calm(); this.rig.yaw = c.yaw; this.rig.pitch = -0.17; this.rig.cut(); this.input.flush();
    this.audio.play('respawn', null, 0.5);
    this.store.set({ phase: 'play', dead: null }); this.fade = 1; this.fadeTo = 0;
  }

  private say(text: string, kind: 'witness' | 'hint') {
    if (kind === 'witness') { this.lines.length = 0; this.lineT = 0; }
    this.lines.push({ text, kind });
  }

  private on(e: GameEvent) {
    const s = this.store.get();
    if (s.phase !== 'play' && e.t !== 'unseal') return;
    if (e.t === 'cone') {
      const cones = [...s.cones]; cones[e.index] = true; this.store.set({ cones });
      this.say(e.text, 'witness');
      if (this.stageNo === 1 && cones.filter(Boolean).length === 1) this.omen = 5.2;
      if (cones.every(Boolean) && this.exit) { setTimeout(() => { if (!this.disposed && this.kit) this.exit?.unseal(this.ctx); }, 2300); }
    } else if (e.t === 'unseal') this.say('Something gives way. There is a way out.', 'hint');
    else if (e.t === 'hint') this.say(e.text, 'hint');
    else if (e.t === 'basin') { if (e.first) { this.audio.play('basin', e.p, 0.8); } this.check.p.copy(e.p).y += 0.32; this.check.yaw = e.yaw; }
    else if (e.t === 'exit') { this.input.enabled = false; this.fadeTo = 1; setTimeout(() => { if (!this.disposed) void this.start(this.stageNo + 1); }, 650); }
    else if (e.t === 'ending') this.ending();
  }

  private ending() {
    this.input.enabled = false; this.input.unlock(); this.maker.calm(); this.fade = 1; this.fadeTo = 0; this.endT = 0;
    const a = 2.2; this.player.moisture = 1; this.player.spawn(V.set(Math.cos(a) * 9.2, 50.25, Math.sin(a) * 9.2).clone(), Math.atan2(Math.cos(a), Math.sin(a)) + 0.5, this.ctx);
    this.rig.mode = 'chase'; this.rig.blend = 0; this.audio.bed('rain');
    this.store.set({ phase: 'ending', endStep: 0, line: null });
  }

  /* ------------------------------------------------------------------ frame */

  private readonly loop = (now: number) => {
    if (this.disposed) return;
    this.req = requestAnimationFrame(this.loop);
    const raw = now - this.last; this.last = now;
    if (this.busy) return;
    const dt = Math.min(raw / 1000, this.soft ? 0.12 : 0.075);
    this.adapt(raw);
    if (this.store.get().phase !== 'pause') this.step(Math.max(dt, 0.0005));
    this.draw();
  };

  /** advance everything by dt; `dry` skips input */
  step(dt: number, dry = false) {
    const { input, rig, player, clock } = this, c = this.ctx, k = this.kit!, s = this.store.get(), play = s.phase === 'play', live = play && !dry;
    this.time += dt; c.time = this.time; clock.advance(dt); U.uTime.value = this.time; U.uTick.value = clock.tick % 997;
    input.poll(dt);
    let lx = 0, ly = 0;
    if (live) {
      lx = input.lookX; ly = input.lookY; rig.steer(lx, ly);
      if (input.take('cam')) { rig.toggle(); this.audio.play('cam', null, 0.6); this.store.set({ cam: rig.mode }); }
    }
    input.lookX = input.lookY = 0; this.look.set(lx, ly);
    rig.basis();

    // intent, relative to the lens
    const m = this.move; m.x = m.z = 0; m.jumpHeld = false; m.tip = false;
    if (live) {
      const [r, f] = input.move(), sx = Math.sin(rig.yaw), cz = Math.cos(rig.yaw);
      m.x = rig.right.x * r + sx * f; m.z = rig.right.z * r + cz * f;
      const mag = Math.hypot(m.x, m.z);
      m.jumpHeld = input.jumpHeld; m.tip = input.tip || (mag > 0.05 && mag < 0.45);
      if (m.tip && mag < 0.45 && mag > 0) { m.x /= mag; m.z /= mag; }
      const eye = rig.blend > 0.5, face = eye ? rig.yaw : player.yaw;
      if (mag > 0.2) m.dashDir.set(m.x, 0, m.z).normalize(); else m.dashDir.set(Math.sin(face), 0, Math.cos(face));
      if (!player.body.grounded) m.dashDir.y = eye ? clamp(Math.sin(rig.pitch) * 0.95, -0.45, 0.7) : m.jumpHeld ? 0.42 : 0.04;
      if (rig.mode === 'chase' && input.idleLook > 1.5 && mag > 0.3) { const v = Math.atan2(m.x, m.z), a = wrapAngle(v - rig.yaw); if (Math.abs(a) < 2.3) rig.yaw = dampAngle(rig.yaw, v, 0.75 * Math.abs(Math.sin(a)) * (s.touch ? 1.6 : 1), dt); }
    }
    let jump = live && input.take('jump'), dash = live && input.take('dash');

    this.acc = Math.min(this.acc + dt, H * 12);
    while (this.acc >= H) {
      this.acc -= H;
      for (const e of k.ents) e.fixed?.(H, c);
      k.solver.step(H, 3, c.world);
      m.jump = jump; m.dash = dash; jump = dash = false;
      const ix = m.x, iz = m.z;
      player.fixed(H, m, c);
      m.x = ix; m.z = iz;
      this.maker.fixed(H, c);
      if (play && player.alive && !dry) {
        const p = player.body.pos;
        if (this.def!.slip !== undefined && p.y < this.def!.slip - 0.34) player.harm(1, 'slip', null);
        else if (p.y < this.def!.killY) player.harm(1, 'fall', null);
      }
    }
    const a = this.acc / H;
    if (jump) input.press('jump'); if (dash) input.press('dash');

    for (const e of k.ents) e.frame?.(dt, a, c);
    V.lerpVectors(player.body.prev, player.body.pos, a);
    if (s.phase === 'title' || (dry && this.stageNo === 0)) this.titleCam(dt);
    else if (s.phase === 'ending' || s.phase === 'fin') this.endCam(dt);
    else { if (!player.alive) V.copy(player.body.pos); rig.update(dt, V, player.body, c.world, clock); }
    const lens = { yaw: rig.yaw, pitch: rig.pitch, blend: s.phase === 'play' || s.phase === 'dead' ? rig.blend : 0, fwd: rig.fwd, right: rig.right, pos: rig.cam.position, dist: s.phase === 'play' ? rig.dist : 9 };
    player.frame(dt, a, c, lens, lx, ly);
    if (clock.ticked) { for (const e of k.ents) e.tick?.(c); player.tick(c); this.maker.tick(); this.film.u.flicker = 1 + (Math.random() - 0.5) * 0.034; }
    this.presence(dt);
    this.lights(dt);
    this.flow(dt, s.phase);
    this.fx.update(this.time);
    if (clock.ticked) this.hud();
  }

  /** the lamp flame is the detector: it leans toward the thing displacing the air */
  private presence(dt: number) {
    const mk = this.maker, l = this.player.lampPos; V.subVectors(mk.hover, l).setY(0); const d = V.length() || 1; V.multiplyScalar(1 / d);
    const k = mk.presence * 0.75; this.player.lean(V.x * k + noise3(this.time * 2.2, 0, 4) * 0.12, V.z * k + noise3(this.time * 2, 7, 4) * 0.12, mk.presence * 0.62 + (this.player.moisture < 0.01 ? 0.1 : 0), dt);
    this.audio.ear.copy(this.rig.cam.position); this.audio.right.copy(this.rig.right); this.audio.tension(Math.max(mk.presence, this.player.moisture <= 0 && this.player.alive ? 0.7 : 0), this.player.moisture);
    this.motes.wake.p.copy(this.player.chest); this.motes.wake.v.copy(this.player.body.vel);
  }

  private lights(dt: number) {
    const e = this.def!.env, tick = this.clock.tick, pl = this.player, p = pl.chest;
    if (this.keyLamp) { this.key.position.copy(this.keyLamp.body.p).addScaledVector(this.keyLamp.dir, 0.3); if (this.clock.ticked || tick < 2) { this.key.target.position.copy(this.keyLamp.body.p).addScaledVector(this.keyLamp.dir, 20); } }
    this.film.u.keyDir.subVectors(this.key.target.position, this.key.position).normalize(); PU.uKeyPos.value.copy(this.key.position); PU.uKeyM.value = this.key.shadow.matrix;
    this.film.u.keyMap = PU.uKeyMap.value = this.key.shadow.map?.texture ?? null;
    const lc = kelvinWB(1850, e.wb), fl = (0.86 + 0.14 * noise3(tick * 0.71, 3, 3)) * (1 - this.maker.presence * 0.42), on = pl.root.visible ? 1 : 0;
    this.lamp.color.setRGB(...lc); this.lamp.intensity = 5.2 * fl * on * (e.exposure < 1 ? 1.5 : 1); this.lamp.position.copy(pl.lampPos); PU.uLampP.value.copy(pl.lampPos); PU.uLampC.value.set(...lc).multiplyScalar(this.lamp.intensity);
    const list = this.kit!.lights, eye = this.rig.cam.position;
    const score = (l: LightDef) => (l.I * l.k) / (Math.min(l.pos.distanceToSquared(p), l.pos.distanceToSquared(eye)) + 6);
    const top = [...list].sort((a, b) => score(b) - score(a));
    const om = this.film.u;
    this.pool.forEach((q, i) => {
      const l = top[i]; if (!l) { q.intensity = 0; om.omC[i + 1]?.set(0, 0, 0); return; }
      const c = kelvinWB(l.K, e.wb), g = 1 - (top[POOL] ? smooth(0.6, 1, score(top[POOL]) / Math.max(1e-6, score(l))) : 0);
      q.color.setRGB(...c); q.intensity = l.I * l.k * g * (1 + (l.flicker ? noise3(tick * 0.6 + i * 9, 1, 2) * l.flicker * 2 : 0)); q.distance = l.range; q.position.copy(l.pos);
      if (i + 1 < OMNI) { om.omP[i + 1].set(l.pos.x, l.pos.y, l.pos.z, l.range); om.omC[i + 1].set(c[0], c[1], c[2]).multiplyScalar(q.intensity); }
    });
    om.omP[0].set(pl.lampPos.x, pl.lampPos.y, pl.lampPos.z, 9); om.omC[0].copy(PU.uLampC.value).multiplyScalar(0.6);
    if (this.fire) { const y = this.fire.y; U.uFireY.value = this.fire.lit ? y : -30; om.glow.set(this.fire.lit ? 0.85 : 0.12, y, 0.16, 0); om.heat = damp(om.heat, this.fire.lit ? 1 - smooth(4, 15, eye.y - y) * 0.75 : 0.2, 2, dt); }
  }

  private flow(dt: number, phase: string) {
    const u = this.film.u, st = this.store;
    this.fade = damp(this.fade, this.fadeTo, this.fadeTo > this.fade ? 7 : 1.9, dt); u.fade = this.fade < 0.004 ? 0 : this.fade;
    this.hurt = Math.max(0, this.hurt - dt * 1.7); u.hurt = Math.floor(this.hurt * 8) / 8;
    u.drained = damp(u.drained, this.player.alive && phase === 'play' ? 0.75 * smooth(0.12, 0, this.player.moisture) : phase === 'dead' ? 0.7 : 0, 2.5, dt);
    u.letter = damp(u.letter, phase === 'ending' || phase === 'fin' ? 0.09 : 0, 2, dt);
    u.vignette = damp(u.vignette, 1 + this.maker.presence * 0.4 + (phase === 'title' ? 0.15 : 0), 3, dt);
    if (phase === 'dead') { this.deadT += dt; if (this.deadT > 2.1) this.fadeTo = 1; if (this.deadT > 2.75) this.respawn(); }
    if (phase === 'play') {
      if (this.omen > 0) {
        const o = this.omen; this.omen -= dt; const p = this.player.body.pos;
        for (const [at, x, z] of [[3.6, 5, 5], [2.3, 3.6, 3], [1.1, 7, -2]]) if (o > at && this.omen <= at) { V.copy(this.rig.fwd).setY(0).normalize(); this.maker.queue(this.ctx, W.copy(p).addScaledVector(V, x + 3).addScaledVector(this.rig.right, z).clone(), 0.9, true); }
        if (this.omen <= 0) { this.omen = 0; this.say('That was a thumb. The lamp flame leans toward her.', 'hint'); }
      }
      this.lineT -= dt;
      if (this.lineT <= 0) { const n = this.lines.shift(); if (n) { this.lineT = Math.max(3.8, 1.8 + n.text.length * 0.062); st.set({ line: { id: ++this.lineId, ...n } }); } else if (st.get().line) st.set({ line: null }); }
    }
    if (this.stageNo === 4) {
      const y = this.rig.cam.position.y; this.rain.update(this.rig.cam.position, smooth(26, 47, y), 24);
      if (y > 43 && !this.rained && phase === 'play') { this.rained = true; this.audio.bed('rain'); }
    } else this.rain.update(this.rig.cam.position, 0, 0);
    if (this.stageNo === 0 && phase === 'title') {
      this.titleNext -= dt;
      if (this.titleNext <= 0) { this.titleNext = 5.4 + Math.random() * 4; const S = [[6.3, 1, 1.9], [-6.0, 1, 1.9], [1.9, 1, 2.5], [-3.0, 1, 2.6], [5.6, 5, -2.6]], q = S[Math.floor(Math.random() * S.length)]; this.maker.queue(this.ctx, new Vector3(q[0], q[1], q[2]), 1.25, true); }
    }
    if (phase === 'ending') {
      const t0 = this.endT, t = (this.endT += dt), hit = (a: number) => t0 < a && t >= a;
      this.player.moisture = 1; if (hit(1)) this.audio.lullaby();
      this.player.melt = smooth(7.5, 17, t); if (hit(7.5)) this.audio.play('melt', this.player.chest, 0.8);
      if (hit(3)) st.set({ endStep: 1 }); if (hit(9.5)) st.set({ endStep: 2 }); if (hit(16)) st.set({ endStep: 3 }); if (hit(20.5)) st.set({ endStep: 4 }); if (hit(25)) st.set({ phase: 'fin', endStep: 5 });
      if (t > 17) this.player.vanish();
    }
  }

  private titleCam(dt: number) {
    this.titleT += dt;
    const { cam } = this.rig, t = this.titleT, wide = cam.aspect > 1.05;
    this.rig.f = 35; this.rig.T = 8; this.rig.fov();
    const half = Math.tan((cam.fov * Math.PI) / 360) * cam.aspect, w = wide ? 9.4 : 5.9, d = Math.max(11.2, w / half);
    const a = Math.sin(t * 0.09) * 0.16 + 0.04, sh = wide ? -3.0 : 0.15, up = wide ? 3.5 : 1.5;
    cam.position.set(sh + Math.sin(a) * d, 4.0 + Math.sin(t * 0.13) * 0.35 + (wide ? 0 : 1.2), 0.2 + Math.cos(a) * d);
    this.rig.yaw = Math.PI + a; this.rig.pitch = -0.04; this.rig.basis();
    cam.up.set(0, 1, 0); cam.lookAt(sh * 1.0, up, -0.6); cam.updateMatrixWorld(true);
    // rack between the words and the figure
    const k = smooth(0.35, 0.65, Math.sin(t * 0.16) * 0.5 + 0.5), f = lerp(cam.position.distanceTo(V.set(4.1, 0.8, 1.1)), cam.position.distanceTo(W.set(0, 5.4, -3.6)), k * 0.8);
    this.rig.focus = damp(this.rig.focus, f, 1.6, dt);
  }
  private endCam(dt: number) {
    const { cam } = this.rig, t = this.endT, p = this.player.shown, a = 2.2 + 0.75 - t * 0.022, r = 5.4 + t * 0.12;
    this.rig.f = 35; this.rig.T = 8; this.rig.fov();
    cam.position.set(p.x + Math.cos(a) * r, p.y + 1.5 + t * 0.05, p.z + Math.sin(a) * r); cam.up.set(0, 1, 0); cam.lookAt(p.x, p.y + 0.95, p.z); cam.updateMatrixWorld(true);
    V.set(0, 0, -1).applyQuaternion(cam.quaternion); this.rig.yaw = Math.atan2(V.x, V.z); this.rig.pitch = Math.asin(V.y); this.rig.basis();
    this.rig.focus = damp(this.rig.focus, cam.position.distanceTo(W.set(p.x, p.y + 0.7, p.z)), 3, dt);
  }

  private hud() {
    const s = this.store, p = this.player, r = this.rig;
    const lean = this.cones.map((c) => { V.subVectors(c.p, r.cam.position).setY(0).normalize(); const side = V.dot(r.right), front = V.x * Math.sin(r.yaw) + V.z * Math.cos(r.yaw); return Math.round((front < 0 ? Math.sign(side) || 1 : side) * 20) / 20; });
    s.set({ moisture: p.moisture, lean: lean.length === 3 ? lean : [0, 0, 0], attention: this.maker.hunting ? 1 : clamp01(this.maker.attention), hunting: this.maker.hunting, focus: (r.focus * UNIT_MM) / 10, tick: this.clock.tick });
  }

  draw() {
    const r = this.renderer, u = this.film.u, w = PU.uRes.value.x;
    r.info.reset();
    u.lens.set(this.rig.focus, this.rig.coc(), clamp(w * 0.0125, 5, 27), w);
    this.motes.update(r, 1 / 60, this.rig.cam.position, this.tier === 0 ? 0.5 : 1);
    r.shadowMap.autoUpdate = this.tier >= 2; if (this.tier < 2 && this.clock.ticked) r.shadowMap.needsUpdate = true;
    r.setRenderTarget(this.film.rtScene); r.setClearColor(0x000000, 1); r.clear(true, true, false); r.render(this.scene, this.rig.cam);
    u.keyMap = PU.uKeyMap.value = this.key.shadow.map?.texture ?? null;
    this.film.develop(this.rig.cam, this.clock.tick);
    r.setRenderTarget(null);
  }

  /** hold the frame rate by trading internal resolution first, then whole tiers */
  private adapt(ms: number) {
    if (this.lockScale || ms > 400 || document.hidden) return;
    this.msAvg += (ms - this.msAvg) * 0.06; this.msN++; this.sinceScale += ms;
    if (this.msN < 40 || this.sinceScale < 900) return;
    const min = this.soft ? 0.3 : 0.5;
    if (this.msAvg > 21.5) {
      if (this.scale > min + 0.01) { this.ceil = Math.min(this.ceil, this.scale); this.scale = Math.max(min, this.scale * clamp(Math.sqrt(16.5 / this.msAvg), 0.72, 0.94)); this.fit(); }
      else if (this.tier > 0 && this.store.get().settings.quality < 0 && this.msAvg > 28) { this.setTier(this.tier - 1); this.scale = 0.72; this.ceil = 1; this.fit(); }
      this.sinceScale = 0; this.msN = 0;
    } else if (this.msAvg < 17.4 && this.scale < this.ceil - 0.02 && this.sinceScale > 7000) { this.scale = Math.min(this.ceil - 0.02, this.scale + 0.05); this.sinceScale = 0; this.fit(); }
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.req); window.removeEventListener('resize', this.fit); document.removeEventListener('visibilitychange', this.vis);
    this.input.detach(); this.audio.dispose(); this.unload(); this.renderer.dispose();
  }
}
export { TIERS, Siblings, Color };
