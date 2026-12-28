import {
  BackSide, LineCurve3, Mesh, NoToneMapping, PCFShadowMap, PlaneGeometry, PointLight, Scene, ShaderMaterial, SphereGeometry, SpotLight, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { Nineteen, type Prey } from './actors/nineteen';
import { Beads, ToothT } from './actors/tooth';
import { Sound } from './audio';
import { CineCamera, LENS } from './camera';
import { Input } from './core/input';
import { clamp, damp, kelvin, nextTask, noise3, V } from './core/math';
import { ExposureClock } from './core/stopmotion';
import { Kit } from './kit';
import { Character, type Intent } from './physics/character';
import { newHit, PhysWorld, Solid, Surf } from './physics/world';
import { Solver } from './physics/xpbd';
import { IrradianceVolume, type GILight } from './render/gi';
import { Materials, shared } from './render/materials';
import { Effects } from './render/particles';
import { Cinema, type Shot, type Tier } from './render/post';
import { loadScans, makeAtlas, type Scans } from './render/textures';
import { block, fin, sweep } from './scan/props';
import { Builder, Stage, type Ligature } from './stages/builder';
import { STAGES } from './stages';
import { hud } from './store';

const hit = newHit(), f = V(), r = V(), tmp = V(), tmp2 = V(), feet = V();

interface Flight { mesh: Mesh; from: Vector3; t: number; letter: string }

export class Game implements Prey {
  t = 0;
  renderer: WebGLRenderer;
  scene = new Scene();
  world = new PhysWorld();
  solver = new Solver(this.world);
  ch = new Character(this.world);
  rig = new CineCamera();
  input: Input;
  sound = new Sound();
  gi = new IrradianceVolume();
  stage: Stage | null = null;
  cinema!: Cinema;
  fx!: Effects;
  lib!: Materials;
  kit!: Kit;
  tooth!: ToothT;
  beads!: Beads;
  her!: Nineteen;
  /** Arc position on the thread. */
  u = 0;
  key = new SpotLight();
  beam = new SpotLight();
  lamp = new PointLight(0xffffff, 0, 17, 2);
  practicals = [0, 1, 2, 3].map(() => new PointLight(0xffffff, 0, 0, 2));
  /** Dev harness: when set the page drives time itself. */
  manual = false;
  private scans!: Scans;
  private sky!: Mesh;
  private c24 = new ExposureClock(24);
  private c12 = new ExposureClock(12);
  private raf = 0;
  private last = 0;
  private fade = 1;
  private fadeTo = 1;
  private slow = 0;
  private iframes = 0;
  private hurtGlow = 0;
  private sinking = 0;
  private dead = 0;
  private freed: string[] = [];
  private freedAtKnob: string[] = [];
  private flights: Flight[] = [];
  private pulls = 0;
  private clockSec = 0;
  private knob = 0;
  private token = 0;
  private refine: Generator<number> | null = null;
  private giLights: GILight[] = [];
  private scale = 1;
  private ft: number[] = [];
  private lastScale = 0;
  private lit = V();
  private sync = 0;
  private hintAt = 0;
  private hinted = new Set<number>();
  private wantCard = 0;
  private lampOn = 1;
  private busy = false;
  private exitT = 0;
  private cut: { t: number; mark: number; line: Mesh | null } | null = null;
  private intent: Intent = { move: V(), jump: false, held: false, dash: false, dashDir: V() };

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.input = new Input(canvas);
    this.ch.onJump = () => { this.sound.play('jump'); this.fx.bursts.emit('dust', this.ch.pos, 6, { size: 0.16, speed: 1.1, life: 0.5, alpha: 0.7 }); };
    this.ch.onLand = (v) => {
      this.tooth.land(v);
      this.sound.play('land', undefined, clamp(v / 18, 0.25, 1));
      if (v > 6) { this.fx.bursts.emit(this.ch.surf === Surf.Wax ? 'wax' : 'dust', this.ch.pos, 14, { size: 0.24, speed: 2.4, life: 0.7, alpha: clamp(v / 16, 0.3, 1) }); this.rig.impulse(tmp.set(0, -v * 0.075, 0), clamp((v - 12) / 30, 0, 0.3)); }
    };
    this.ch.onDash = () => {
      this.tooth.dash(); this.sound.play('dash');
      this.rig.impulse(tmp.copy(this.ch.dashDir).multiplyScalar(-0.5), 0.12);
      this.fx.bursts.emit('dust', tmp.copy(this.ch.pos).setY(this.ch.pos.y + 0.4), 12, { size: 0.2, speed: 1.6, life: 0.55 });
      this.fx.bursts.emit('thread', tmp, 5, { size: 0.02, speed: 3, life: 0.5 });
    };
  }

  /* ---------------------------------------------------------------- boot */

  async boot() {
    const cap = this.renderer.capabilities;
    if (!cap.isWebGL2 || !this.renderer.extensions.has('EXT_color_buffer_float') && !this.renderer.extensions.has('EXT_color_buffer_half_float')) throw new Error('This needs WebGL 2 with floating-point render targets.');
    const saved = hud.get().tier;
    const tier = (saved >= 0 ? saved : hud.get().touch ? 0 : (navigator.hardwareConcurrency ?? 4) >= 8 ? 2 : 1) as Tier;
    const say = (load: number, loadLabel: string) => hud.set({ load, loadLabel });
    say(0.02, 'Reading scans');
    this.scans = await loadScans(this.renderer);
    say(0.1, 'Lettering labels');
    const atlas = await makeAtlas();
    this.lib = new Materials(this.scans, atlas);
    this.kit = new Kit(atlas);
    await this.kit.build((p, l) => say(0.12 + p * 0.5, l));
    this.cinema = new Cinema(this.renderer, tier);
    this.fx = new Effects(this.renderer, [64, 96, 128][tier]);
    hud.set({ tier });

    this.scene.environment = this.scans.env;
    this.sky = new Mesh(new SphereGeometry(260, 40, 24), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { t: { value: this.scans.lab }, uR: { value: 0 }, uK: { value: 1 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); }',
      fragmentShader: `varying vec3 vD; uniform sampler2D t; uniform float uR, uK; void main(){ vec3 d = normalize(vD);
        vec2 u = vec2(atan(d.z, d.x) * .159155 + .5 + uR * .159155, asin(clamp(d.y, -1., 1.)) * .31831 + .5);
        vec3 c = textureLod(t, vec2(fract(u.x), u.y), 1.).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * (1. + 9. * smoothstep(.3, .95, l)) * uK, 1.); }`,
    }));
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    for (const [l, size] of [[this.key, tier === 2 ? 2048 : 1536], [this.beam, 1024]] as [SpotLight, number][]) {
      l.castShadow = true; l.shadow.mapSize.set(size, size); l.shadow.bias = -0.0007; l.shadow.normalBias = 0.05; l.shadow.radius = 1.6;
      l.decay = 2; l.distance = 0; l.shadow.autoUpdate = false; l.shadow.needsUpdate = true;
      this.scene.add(l, l.target);
    }
    this.key.shadow.camera.near = 12; this.key.shadow.camera.far = 170;
    this.beam.shadow.camera.near = 0.6; this.beam.shadow.camera.far = 70; this.beam.intensity = 0; this.beam.angle = 0.2; this.beam.penumbra = 0.4;
    this.scene.add(this.lamp, ...this.practicals);

    this.tooth = new ToothT(this.scene, this.kit, this.lib);
    this.tooth.onStep = (left) => {
      this.sound.play('step', undefined, this.ch.surf);
      const s = Math.sin(this.tooth.yaw), c = Math.cos(this.tooth.yaw), x = left ? -0.22 : 0.22;
      this.fx.bursts.emit(this.ch.surf === Surf.Wax ? 'wax' : 'dust', tmp.set(c * x, 0.03, -s * x).add(this.ch.pos), 2, { size: 0.11, speed: 0.6, life: 0.45, alpha: 0.6 });
    };
    this.beads = new Beads(this.scene, this.kit, this.lib);
    this.beads.onClack = (p, v) => this.sound.play('clack', p, clamp(v * 5, 0.3, 1));

    this.her = new Nineteen(this.scene, this.kit, this.lib, this.beam, this.fx);

    await this.load(0, (p) => say(0.64 + p * 0.36, 'Letting the light settle'));
    say(1, 'Letting the light settle');
    this.title();
    this.fade = 1; this.fadeTo = 0;
    this.last = performance.now();
    if (!this.manual) this.raf = requestAnimationFrame(this.loop);
  }

  private async load(i: number, say?: (p: number) => void) {
    const token = ++this.token;
    this.stage?.b.root.removeFromParent();
    this.disposeStage();
    const def = STAGES[i], b = new Builder(this.kit, this.lib), s = new Stage(def, b);
    this.solver = s.solver = new Solver(this.world);
    this.refine = null;
    def.build(b, s);
    await nextTask();
    const [a0, a1] = [def.gi.min, def.gi.max];
    if (s.goo) {
      const g = new PlaneGeometry(a1[0] - a0[0] + 8, a1[2] - a0[2] + 8, 110, 150);
      g.rotateX(-Math.PI / 2);
      s.goo.mesh = new Mesh(fin(g), this.lib.get(s.goo.kind));
      s.goo.mesh.position.set((a0[0] + a1[0]) / 2, s.goo.y, (a0[2] + a1[2]) / 2);
      s.goo.mesh.receiveShadow = true;
      b.root.add(s.goo.mesh);
      // gives the bounce light something to land on
      b.parts.push({ geo: block(a1[0] - a0[0] + 8, 0.4, a1[2] - a0[2] + 8).translate(s.goo.mesh.position.x, s.goo.y - 1.4, s.goo.mesh.position.z), surf: s.goo.kind === 'goo' ? Surf.Cloth : Surf.Wax });
    }
    b.finish();
    this.world.statics = new Solid(b.parts);
    this.world.movers = b.movers;
    for (const m of b.movers) m.sync();
    s.settle(this.world);
    for (const l of s.ligs) if (this.freed.includes(l.letter)) l.spent();
    this.stage = s;
    this.scene.add(b.root);
    this.fx.setFlames(b.flames);

    const L = def.look, d = V(...L.key.pos).distanceTo(V(...L.key.target));
    this.key.position.set(...L.key.pos); this.key.target.position.set(...L.key.target); this.key.target.updateMatrixWorld();
    this.key.color.copy(kelvin(L.key.kelvin)); this.key.intensity = L.key.lux * d * d; this.key.angle = L.key.angle; this.key.penumbra = L.key.penumbra;
    this.key.shadow.camera.far = d + 95; this.key.updateMatrixWorld();
    (shared.uGIK.value as Vector3).set(...L.shade);
    this.scene.environmentRotation.y = L.room;
    const su = (this.sky.material as ShaderMaterial).uniforms; su.uR.value = L.room; su.uK.value = L.roomGain;

    const pw = (c: { r: number; g: number; b: number }, k: number) => V(c.r, c.g, c.b).multiplyScalar(k);
    this.giLights = [{
      pos: this.key.position.clone(), power: pw(this.key.color, this.key.intensity), dir: V(...L.key.target).sub(this.key.position).normalize(),
      cosOuter: Math.cos(L.key.angle), cosInner: Math.cos(L.key.angle * (1 - L.key.penumbra)), range: 400,
    }, ...s.practicals().map((q) => ({ pos: q.pos, power: pw(q.col, q.cd), range: 46 }))];
    s.practicals().forEach((q, k) => { const p = this.practicals[k + 1]; if (p) { p.position.copy(q.pos); p.color.copy(q.col); p.userData = { cd: q.cd, fl: q.flicker }; } });
    for (let k = s.practicals().length + 1; k < 4; k++) this.practicals[k].userData = { cd: 0, fl: 0 };

    this.gi.setup(V(...a0), V(...a1), def.gi.cell);
    const glow = { r: L.glow[0], g: L.glow[1], b: L.glow[2] } as never;
    const sky = (dir: Vector3, out: Vector3) => this.scans.sky(dir, L.room, out).multiplyScalar(L.roomGain);
    for (let p = 0; p < 2; p++) {
      let at = performance.now();
      for (const k of this.gi.pass(this.world.statics, this.giLights, glow, sky, p ? 20 : 12)) {
        if (performance.now() - at > 24) { say?.((p + k) / 2); await nextTask(); at = performance.now(); if (token !== this.token) return; }
      }
    }
    // four more bounces trickle in during play
    const gi = this.gi, solid = this.world.statics, lights = this.giLights;
    this.refine = (function* () { for (let p = 0; p < 4; p++) yield* gi.pass(solid, lights, glow, sky, 24); })();
    this.knob = 0; this.hinted.clear(); this.exitT = 0; this.u = 0;
    this.her.begin(null, this.freed, i);
    this.key.shadow.needsUpdate = this.beam.shadow.needsUpdate = true;
    hud.set({ stage: i, knobs: s.knobs.map((k) => k.u), knob: 0, progress: 0, her: -1 });
  }

  private disposeStage() {
    if (!this.stage) return;
    this.stage.b.root.traverse((o) => { const m = o as Mesh; if (m.isMesh && !Object.values(this.kit.p).some((p) => p.parts.some((q) => q.geo === m.geometry))) m.geometry.dispose(); });
    this.flights.forEach((x) => x.mesh.removeFromParent()); this.flights = [];
    this.stage = null;
  }

  /* ---------------------------------------------------------------- flow */

  private title() {
    const s = this.stage!;
    const k = s.knobs[0];
    this.ch.place(tmp.copy(k.spawn));
    this.tooth.place(this.ch.pos, 0.4);
    this.rig.snap(this.ch.pos, 0);
    this.ch.frozen = true;
    hud.set({ phase: 'title', hint: '' });
  }

  /** The thread goes taut. */
  start() {
    this.sound.wake(); this.sound.setVolume(hud.get().volume);
    if (this.busy) return;
    this.freed = []; this.pulls = 0; this.clockSec = 0; this.knob = 0;
    this.beads.set([], this.ch.pos);
    void this.enter(0, true);
  }

  private async enter(i: number, fresh = false) {
    if (this.busy) return;
    this.busy = true;
    this.fadeTo = 1;
    await this.wait(fresh ? 0.05 : 0.5);
    this.fade = 1;
    this.sound.play('slam');
    hud.set({ phase: 'card', stage: i, load: 0, attention: 0 });
    this.wantCard = this.t + (fresh ? 3.4 : 3.8);
    this.sound.ambience(i);
    if (!fresh || this.stage?.def.id !== i) await this.load(i, (p) => hud.set({ load: p }));
    while (this.t < this.wantCard) await nextTask();
    this.respawn(true);
    this.sound.play('thread');
    hud.set({ phase: 'play', load: 1, freed: this.freed.join('') });
    this.busy = false;
  }

  private wait(sec: number) { const end = this.t + sec; return new Promise<void>((ok) => { const q = () => (this.t >= end ? ok() : setTimeout(q, 16)); q(); }); }

  private respawn(first = false) {
    const s = this.stage!, k = s.knobs[this.knob];
    if (!first) { this.freed = this.freed.filter((l) => this.freedAtKnob.includes(l) || !s.ligs.some((q) => q.letter === l && !q.cut)); }
    this.tooth.mend(this.solver);
    this.ch.frozen = false;
    this.ch.place(k.spawn);
    // aim down the thread
    s.nearest(k.pos, true);
    const u = k.u, a = s.point(u, tmp).clone(), b = s.point(Math.min(1, u + 7 / s.length), tmp2);
    const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    this.tooth.place(this.ch.pos, yaw + Math.PI);
    this.rig.snap(this.ch.pos, yaw);
    this.beads.set(this.freed, this.ch.pos);
    this.tooth.setDamage(0);
    this.iframes = 1; this.sinking = 0; this.dead = 0; this.hurtGlow = 0;
    this.fade = 1; this.fadeTo = 0; this.exitT = 0; this.u = k.u;
    this.her.begin(s.def.her ?? null, this.freed, s.def.id, k.pos.y);
    this.input.clear();
    this.rig.impulse(tmp.set(0, 0.6, 0), 0.3);
    if (first) this.touchKnob(this.knob, true);
    hud.set({ layers: 3, attention: 0, phase: 'play' });
  }

  private touchKnob(i: number, quiet = false) {
    const s = this.stage!, k = s.knobs[i];
    k.active = true; k.wound.visible = true;
    this.knob = i; this.freedAtKnob = [...this.freed];
    hud.set({ knob: i });
    if (!quiet) {
      this.sound.play('knob', k.pos);
      this.fx.bursts.emit('spark', tmp.copy(k.glow), 12, { size: 0.03, speed: 2.4, life: 0.5 });
    }
  }

  pause() { if (hud.get().phase !== 'play') return; hud.set({ phase: 'paused' }); this.sound.hush(true); this.input.unlock(); }
  resume() { if (hud.get().phase !== 'paused') return; hud.set({ phase: 'play' }); this.sound.hush(false); this.last = performance.now(); this.input.clear(); this.input.lock(); }
  retry() { this.sound.hush(false); hud.set({ phase: 'play' }); this.pulls++; this.fade = 1; this.respawn(); this.sound.play('slam'); }
  async quit() {
    this.sound.hush(false); this.sound.ambience(0);
    this.fade = 1; this.fadeTo = 1; hud.set({ phase: 'boot', load: 0, loadLabel: 'Putting everything back' });
    this.freed = []; this.beads.set([], this.ch.pos); this.tooth.mend(this.solver);
    if (this.stage?.def.id !== 0) await this.load(0, (p) => hud.set({ load: p })); else await this.load(0);
    hud.set({ freed: '' }); this.title(); this.fadeTo = 0;
  }
  setTier(t: Tier) { this.cinema.setTier(t); hud.set({ tier: t }); this.scale = 1; }

  /* ---------------------------------------------------------------- World */

  get pos() { return this.ch.pos; }
  get vel() { return this.ch.vel; }
  get grounded() { return this.ch.grounded; }
  get playing() { return hud.get().phase === 'play' && !this.busy && this.exitT <= 0; }
  clear(a: Vector3, b: Vector3) { return this.world.clear(a, b, hit); }

  hurt(from: Vector3, power = 1) {
    if (this.iframes > 0 || this.dead > 0 || hud.get().phase !== 'play') return;
    const layers = hud.get().layers - 1;
    tmp.subVectors(this.ch.pos, from).setY(0);
    if (tmp.lengthSq() < 1e-3) tmp.set(0, 0, 1);
    tmp.normalize().multiplyScalar(6.5 * power).setY(7);
    this.sound.play('hurt'); this.tooth.hurtFlash(); this.hurtGlow = 1; this.slow = 0.085;
    this.fx.bursts.emit('bone', tmp2.copy(this.ch.pos).setY(this.ch.pos.y + 0.7), 18, { size: 0.045, speed: 5, up: 2, life: 0.9 });
    this.rig.impulse(tmp2.copy(tmp).multiplyScalar(0.16), 0.75);
    if (layers <= 0) { hud.set({ layers: 0 }); this.die('hers'); return; }
    this.ch.launch(tmp); this.iframes = 1.5;
    this.tooth.setDamage(3 - layers);
    hud.set({ layers });
  }

  die(_how: 'fall' | 'crush' | 'hers') {
    if (this.dead > 0 || hud.get().phase !== 'play') return;
    this.dead = 1.9; this.pulls++;
    this.sound.play('die'); this.sound.attention(0);
    this.tooth.shatter(this.solver, this.ch.vel);
    this.ch.frozen = true; this.slow = 0.11;
    this.fx.bursts.emit('bone', tmp.copy(this.ch.pos).setY(this.ch.pos.y + 0.6), 40, { size: 0.06, speed: 6, up: 3, life: 1.2 });
    this.rig.impulse(tmp.set(0, -0.8, 0), 0.9);
    hud.set({ phase: 'dead', layers: 0, pulls: this.pulls, attention: 0 });
  }
  noise(id: string, p?: Vector3, k?: number) { this.sound.play(id, p, k); }
  boom(p: Vector3, power: number) { const d = p.distanceTo(this.rig.cam.position); this.rig.impulse(tmp.set(noise3(this.t * 9, 1, 0) * 0.4, -power * 0.8 / (1 + d * 0.12), 0), power / (1 + d * 0.09)); }
  hint(s: string) { hud.set({ hint: s }); this.hintAt = this.t + 5.5; }

  /* ---------------------------------------------------------------- frame */

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const ms = now - this.last;
    this.last = now;
    this.adapt(ms);
    this.frame(clamp(ms / 1000, 0.0005, 0.05));
  };

  frame(dt: number) {
    if (hud.get().phase === 'paused') { if (this.input.take('pause')) this.resume(); this.render(0); return; }
    this.update(dt);
    this.render(dt);
  }

  /** Resolution follows the frame budget; the stock and lens do not. */
  private adapt(ms: number) {
    if (document.hidden || ms > 200) { this.ft.length = 0; return; }
    this.ft.push(ms);
    if (this.ft.length < 50) return;
    const m = [...this.ft].sort((x, y) => x - y)[25];
    this.ft.length = 0;
    if (performance.now() - this.lastScale < 1500) return;
    const s = this.scale;
    if (m > 19.5) this.scale = Math.max(0.5, s * (m > 30 ? 0.8 : 0.9));
    else if (m < 13.5) this.scale = Math.min(1, s * 1.08);
    if (this.scale !== s) this.lastScale = performance.now();
  }

  update(real: number) {
    let dt = real;
    if (this.slow > 0) { this.slow -= real; dt = real * 0.04; }
    this.t += real;
    const st = hud.get(), s = this.stage, play = st.phase === 'play', I = this.input;
    if (!s) return;
    I.poll(real);
    const t24 = this.c24.tick(dt), t12 = this.c12.tick(real);
    if (play) this.clockSec += real;
    if (I.take('pause') && play && !this.busy) { this.pause(); return; }
    if (I.take('cam') && play) { this.rig.toggle(); this.sound.play('ui'); }

    // --- set
    for (const m of this.world.movers) { m.update?.(m, this.t, dt); if (!m.fixed) m.sync(); m.loaded = false; }
    this.solver.step(Math.min(dt, 1 / 30));

    // --- T
    this.rig.basis(f, r);
    const it = this.intent, ctl = play && !this.busy && this.exitT <= 0;
    it.move.set(0, 0, 0);
    if (ctl) it.move.addScaledVector(r, I.x).addScaledVector(f, I.y);
    const jump = I.take('jump'), dash = I.take('dash');
    it.jump = ctl && jump; it.held = ctl && I.held.jump; it.dash = ctl && dash;
    if (it.dash) {
      if (it.move.lengthSq() > 0.02) it.dashDir.copy(it.move).normalize();
      else if (this.rig.mode === 'first') it.dashDir.copy(f);
      else it.dashDir.set(Math.sin(this.tooth.yaw), 0, Math.cos(this.tooth.yaw));
      // a dash follows the lens: look up and it lifts, in the air it always carries a little
      it.dashDir.y = clamp(Math.sin(this.rig.pitch) * (this.rig.mode === 'first' ? 1 : 0.7), this.ch.grounded ? 0 : -0.2, 0.62) + (this.ch.grounded ? 0 : 0.1);
    }
    this.ch.drag = this.sinking > 0 ? 0.12 : this.iframes > 1.1 ? 0.6 : 1;
    this.ch.ride(dt);
    const n = Math.max(1, Math.ceil(dt * 120));
    for (let i = 0; i < n; i++) { this.ch.step(dt / n, it); it.jump = it.dash = false; }
    this.iframes = Math.max(0, this.iframes - dt);

    const first = this.rig.blend > 0.5;
    let want: number | null = null;
    if (it.move.lengthSq() > 0.02) want = Math.atan2(it.move.x, it.move.z);
    if (this.ch.dashT > 0) want = Math.atan2(this.ch.dashDir.x, this.ch.dashDir.z);
    if (st.phase !== 'dead') this.tooth.update(dt, this.ch, this.world, { wantYaw: want, first: first && play, lookYaw: this.rig.yaw + Math.PI, frozen: this.ch.frozen });
    else if (t24) this.tooth.exposeShards();

    if (play) { this.u = s.nearest(this.ch.pos); this.triggers(s, dt); }
    if (st.phase !== 'title') this.her.update(dt, this);
    this.sound.attention(play ? this.her.attention : 0);
    if (this.cut) this.finale(real);
    for (const k of s.ticks) k(this, dt);
    for (const l of s.ligs) l.update(dt, t24);
    if (t24) for (const b of s.breaks) b.expose();
    this.fly(dt);
    this.beads.update(dt, this.tooth.neck, this.world, st.phase !== 'title');

    // --- camera
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight) || 16 / 9;
    this.rig.shakeScale = st.shake ? 1 : 0.15;
    if (st.phase === 'title') this.titleShot(aspect); else if (!this.cut) this.rig.shot = null;
    this.rig.update(real, this.world, { pos: this.ch.pos, vel: this.ch.vel, grounded: this.ch.grounded, lookX: play ? I.lookX : 0, lookY: play ? I.lookY : 0, idle: play ? I.idleLook : 0, moveX: ctl ? I.x : 0, bob: this.tooth.stride, aspect });
    I.lookX = I.lookY = 0;
    this.tooth.headProxy(this.rig.blend > 0.8 && st.phase !== 'title');
    this.tooth.carry(dt, this.t, { pos: this.rig.cam.position, q: this.rig.cam.quaternion }, st.phase === 'title' ? 0 : this.rig.blend);

    // --- light
    const fl = (k: number, a: number) => 1 + noise3(this.c12.frame * 0.9 + k * 17, k, 0) * a;
    this.lampOn = damp(this.lampOn, st.phase === 'dead' ? 0 : 1, 9, dt);
    this.lamp.position.copy(this.tooth.lampPos);
    this.lamp.color.copy(kelvin(s.def.look.lampK ?? 2500)); this.lamp.intensity = 3.4 * this.lampOn * fl(1, 0.12);
    this.tooth.flicker(this.lampOn * fl(1, 0.12));
    const k0 = s.knobs[this.knob], p0 = this.practicals[0];
    p0.position.copy(k0.glow); p0.color.copy(kelvin(2300)); p0.intensity = damp(p0.intensity, k0.active && st.phase !== 'title' ? 5 : 0, 4, dt); p0.distance = 11;
    for (let i = 1; i < 4; i++) { const p = this.practicals[i]; p.intensity = (p.userData.cd ?? 0) * fl(i + 3, p.userData.fl ?? 0); }

    // --- progress, hints
    if (play) {
      const u = this.u;
      if (this.t > this.hintAt && st.hint) hud.set({ hint: '' });
      s.def.hints?.forEach((h, i) => { if (!this.hinted.has(i) && u >= h[0] && u < h[0] + 0.12) { this.hinted.add(i); this.hint(st.touch ? h[2] : h[1]); } });
      this.sync += real;
      if (this.sync > 1 / 12) { this.sync = 0; hud.set({ progress: u, dash: Math.round(this.ch.dashReady * 10) / 10, cam: this.rig.mode, focal: Math.round(this.rig.focal), stop: Math.round(this.rig.stop * 10) / 10, focus: this.rig.focus, seconds: this.clockSec, attention: Math.round(this.her.attention * 20) / 20, left: Math.round((1 - u) * s.length * 0.85), her: this.her.awake && s.def.her?.mode === 'climb' ? s.atHeight(this.her.climb) : -1 }); }
    }
    if (st.phase === 'dead') {
      this.dead -= real;
      if (this.dead < 0.35) this.fadeTo = 1;
      if (this.dead <= 0) { this.fade = 1; this.sound.play('slam'); this.respawn(); this.sound.play('thread'); }
    }
    this.hurtGlow = Math.max(0, this.hurtGlow - real * 0.9);
    this.fade = damp(this.fade, this.fadeTo, this.fadeTo ? 9 : 3.4, real);

    // --- dust and light transport
    shared.uFrame.value = this.c12.frame;
    (shared.uPlayer.value as Vector3).copy(this.ch.pos).setY(s.goo ? this.ch.pos.y - s.goo.y : 9);
    const cam = this.rig.cam;
    this.fx.update(dt, this.c24.time, { pos: cam.position, right: r.set(1, 0, 0).applyQuaternion(cam.quaternion), proj: this.cinema.h / (2 * Math.tan((cam.fov * Math.PI) / 360)) }, tmp.copy(this.ch.pos).setY(this.ch.pos.y + 0.5), tmp2.copy(this.ch.vel).clampLength(0, 14), feet.set(0, 0, 0));
    if (this.refine) { const end = performance.now() + 2.2; while (performance.now() < end) if (this.refine.next().done) { this.refine = null; break; } }
    this.sound.listen(cam.position, r.set(1, 0, 0).applyQuaternion(cam.quaternion));
    this.sound.heartbeat(real, play && st.layers < 3 ? (st.layers === 1 ? 1.7 : 1) : 0);
    void t12;
  }

  private triggers(s: Stage, dt: number) {
    const p = this.ch.pos, c = tmp.copy(p).setY(p.y + 0.55);
    for (const b of s.breaks) {
      if (b.broken || this.ch.dashT <= 0) continue;
      const m = b.mover;
      feet.copy(c).applyMatrix4(m.inv);
      if (Math.abs(feet.x) < b.half.x + 0.75 && Math.abs(feet.y) < b.half.y + 0.6 && Math.abs(feet.z) < b.half.z + 0.75) {
        b.shatter(this.solver, c.clone(), this.ch.dashDir);
        this.sound.play('break', b.center); this.slow = 0.07;
        this.rig.impulse(tmp2.copy(this.ch.dashDir).multiplyScalar(1.1), 0.55);
        this.fx.bursts.emit('dust', b.center, 46, { size: 0.5, speed: 4.4, spread: b.half.x * 1.3, life: 1.5 });
        this.fx.bursts.emit('bone', b.center, 40, { size: 0.05, speed: 7, up: 2, spread: b.half.x, life: 1.1 });
        for (const l of s.ligs) if (l.sealed === b) l.sealed = null;
      }
    }
    for (const l of s.ligs) {
      if (l.cut || l.sealed) continue;
      if (Math.hypot(p.x - l.pos.x, p.z - l.pos.z) < 0.95 && Math.abs(p.y - l.pos.y - 0.2) < 1.7) this.sever(l);
    }
    for (const v of s.vials) if (!v.taken && v.pos.distanceTo(p) < 1.05 && hud.get().layers < 3) {
      v.taken = true; v.obj.visible = false;
      const layers = hud.get().layers + 1;
      hud.set({ layers }); this.tooth.setDamage(3 - layers); this.sound.play('tooth');
      this.fx.bursts.emit('spark', tmp2.copy(v.pos).setY(v.pos.y + 0.6), 14, { size: 0.03, speed: 2, life: 0.7 });
      this.hint('Oil of cloves. It stops hurting for a while.');
    }
    s.knobs.forEach((k, i) => {
      if (Math.hypot(p.x - k.pos.x, p.z - k.pos.z) > 2.3 || Math.abs(p.y - k.pos.y) > 1.6) return;
      if (!k.active) this.touchKnob(i);
      if (k.exit && this.exitT <= 0 && !this.busy) { this.exitT = 0.01; }
    });
    if (this.exitT > 0) {
      this.exitT += dt;
      if (this.exitT > 1.0 && !this.busy && !this.cut) { if (s.def.id + 1 < STAGES.length) void this.enter(s.def.id + 1); else this.beginFinale(); }
    }
    if (s.goo && p.y < s.goo.y + 0.1) {
      if (this.sinking <= 0) { this.sound.play('glub'); this.fx.bursts.emit(s.goo.kind === 'goo' ? 'goo' : 'wax', tmp2.copy(p).setY(s.goo.y + 0.2), 26, { size: 0.09, speed: 3.4, up: 2.4, life: 0.8 }); }
      this.sinking += dt; this.ch.vel.y = Math.max(this.ch.vel.y, -1.5);
      if (this.sinking > 0.5) this.die('fall');
    }
    if (p.y < s.killY) this.die('fall');
  }

  private sever(l: Ligature) {
    const kind = l.sever();
    this.her.lose(l.letter);
    this.sound.play('snip', l.pos); this.sound.play('loss', tmp2.copy(l.top));
    this.slow = 0.06;
    this.fx.bursts.emit('thread', tmp2.copy(l.pos).setY(l.pos.y + 1), 22, { size: 0.028, speed: 4, up: 1.5, life: 0.9 });
    const m = new Mesh(this.kit.tooth[kind], this.lib.get('tooth'));
    m.castShadow = true; m.scale.setScalar(0.42);
    this.scene.add(m);
    this.flights.push({ mesh: m, from: l.top.clone().lerp(l.pos, 0.35), t: 0, letter: l.letter });
    this.freed.push(l.letter);
    hud.set({ freed: this.freed.join('') });
  }

  /** Teeth shaken loose come down the slack thread and join the string. */
  private fly(dt: number) {
    for (const q of [...this.flights]) {
      q.t += dt / 0.95;
      const k = q.t * q.t;
      tmp.copy(this.tooth.neck);
      q.mesh.position.lerpVectors(q.from, tmp, Math.min(1, k));
      q.mesh.position.y += Math.sin(Math.min(1, k) * Math.PI) * 1.2;
      q.mesh.rotation.set(this.c12.frame * 0.9, this.c12.frame * 0.7, 0);
      if (q.t >= 1) {
        q.mesh.removeFromParent(); this.flights.splice(this.flights.indexOf(q), 1);
        this.beads.add(q.letter); this.sound.play('tooth'); this.fx.bursts.emit('bone', tmp, 8, { size: 0.03, speed: 1.6, life: 0.5 });
      }
    }
  }

  /* ---- the door */

  private beginFinale() {
    this.cut = { t: 0, mark: 0, line: null };
    this.ch.frozen = true; this.ch.vel.set(0, 0, 0);
    this.sound.play('knob'); this.sound.ambience(4);
    hud.set({ phase: 'cut', hint: '', attention: 0 });
  }

  private finale(dt: number) {
    const c = this.cut!, s = this.stage!, k = s.knobs[s.knobs.length - 1], h = this.her;
    c.t += dt;
    const door = V(0, 1.5, 0.4).add(k.pos), mouth = h.mouth(V()), side = V(5.2, 1.2 + c.t * 0.12, 6.4 - c.t * 0.1);
    if (c.t < 1.7) this.rig.shot = { pos: V(3.4, 1.5, 4.6).add(k.pos), look: V(0.1, 0.9, 0.6).add(k.pos), lens: { focal: 50, stop: 2 }, focus: 5.2 };
    else this.rig.shot = { pos: side.add(mouth), look: V(0, 1.2 - (h.dead ? 1.5 : 0), 0).add(mouth), lens: { focal: 34, stop: 2.4 }, focus: 7.6 };
    if (c.mark === 0 && c.t > 1.5) {
      c.mark = 1; this.sound.play('thread');
      const l = door.distanceTo(mouth);
      c.line = new Mesh(sweep(new LineCurve3(V(), V(0, l, 0)), 0.045, 2, 6), this.lib.get('thread', { glow: 0.42 }));
      this.scene.add(c.line);
    }
    if (c.line) { c.line.position.copy(mouth); c.line.quaternion.setFromUnitVectors(V(0, 1, 0), door.sub(mouth).normalize()); }
    if (c.mark === 1 && c.t > 3.3) {
      c.mark = 2;
      this.sound.play('slam'); this.sound.play('loss', mouth); this.rig.impulse(tmp.set(0, -1.6, 0), 1); this.hurtGlow = 0.5;
      this.tooth.visible(false); if (c.line) c.line.visible = false;
      this.fx.bursts.emit('spark', mouth, 40, { size: 0.05, speed: 8, life: 0.9 });
      if (h.count === 0) h.collapse(-9);
      else this.sound.play('chatter', mouth, 1.4);
    }
    if (c.mark === 2 && c.t > 6.6) { c.mark = 3; this.fadeTo = 1; }
    if (c.mark === 3 && c.t > 7.8) {
      if (c.line) { c.line.removeFromParent(); c.line.geometry.dispose(); }
      this.cut = null; this.rig.shot = null;
      hud.set({ phase: 'ending', freed: this.freed.join(''), pulls: this.pulls, seconds: this.clockSec, best: Math.max(hud.get().best, this.freed.length) });
      this.input.unlock();
    }
  }

  private titleShot(aspect: number) {
    const p = this.ch.pos, a = Math.sin(this.t * 0.11) * 0.16;
    const wide = aspect > 1;
    this.rig.shot = {
      pos: V(p.x + 1.6 + a * 2, p.y + 0.62, p.z + 5 - a), look: V(p.x - (wide ? 1.15 : 0), p.y + (wide ? 1.0 : 1.7), p.z),
      lens: LENS.title, focus: Math.hypot(1.6, 5) - 0.35,
    };
  }

  /* ---------------------------------------------------------------- picture */

  render(_dt: number) {
    const s = this.stage;
    if (!s) return;
    const c = this.canvas, tier = this.cinema.tier;
    const dpr = Math.min(window.devicePixelRatio || 1, [0.8, 1.1, 1.5][tier]) * this.scale;
    const cw = Math.max(1, c.clientWidth), ch = Math.max(1, c.clientHeight);
    const cap = Math.min(1, [1280, 1920, 2560][tier] / (cw * dpr));
    const w = Math.round((cw * dpr * cap) / 2) * 2, h = Math.round((ch * dpr * cap) / 2) * 2;
    if (this.cinema.w !== w || this.cinema.h !== h) { this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.cinema.setSize(w, h); }
    if (tier === 2 || this.c24.frame % 2 === 0) this.key.shadow.needsUpdate = true;
    this.beam.shadow.needsUpdate = this.beam.shadow.needsUpdate || this.beam.intensity > 0;

    const L = s.def.look;
    const pts = [this.lamp, ...this.practicals].map((q) => ({ pos: q.position, power: V(q.color.r, q.color.g, q.color.b).multiplyScalar(q.intensity) }));
    const shot: Shot = {
      focus: this.rig.focus, coc: this.rig.coc, exposure: L.exposure, time: this.t, frame24: this.c24.frame, frame12: this.c12.frame,
      fog: { density: L.fog.density, base: L.fog.base, fall: L.fog.fall, albedo: this.lit.set(...L.fog.albedo), g: L.fog.g, ambient: L.fog.ambient },
      points: pts, key: this.key, beam: this.beam, hurt: Math.min(1, this.hurtGlow + (hud.get().layers === 1 ? 0.35 + 0.15 * Math.sin(this.t * 6) : 0)),
      fade: this.fade, vignette: 0.55, grain: 0.075,
    };
    const kd = tmp.copy(this.key.target.position).sub(this.key.position).normalize();
    this.fx.bind(this.cinema, {
      p: this.key.position, d: kd, c: tmp2.set(this.key.color.r, this.key.color.g, this.key.color.b).multiplyScalar(this.key.intensity),
      a: new Vector2(Math.cos(this.key.angle), Math.cos(this.key.angle * (1 - this.key.penumbra))),
    }, { p: this.lamp.position, c: pts[0].power });
    this.cinema.render(this.scene, this.rig.cam, { scene: this.fx.scene, camera: this.rig.cam }, shot);
  }

  dispose() {
    this.token++; cancelAnimationFrame(this.raf); this.input.dispose(); this.sound.dispose(); this.renderer.dispose();
  }
}
