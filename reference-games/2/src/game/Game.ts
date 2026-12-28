import * as THREE from 'three';
import { StopClock, clamp, damp, kelvin, lerp, noise3, saturate } from './core';
import { Input, type InputFrame } from './input';
import { AudioEngine } from './audio';
import { bakeSurfaces, splatTexture } from './textures';
import { createMaterials, createShared, type Materials, type SharedUniforms } from './materials';
import { Level, STAGE_NAMES, STORY, type Lantern, type LightSource } from './level';
import { Environment, MOON_DIR } from './environment';
import { ParticlePool, createParticleUniforms, type ParticleUniforms } from './particles';
import { Player, Viewmodel, PLAYER, type PlayerEvents } from './player';
import { Snuffer, type SnufferTarget } from './snuffer';
import { CameraRig } from './camera';
import { PostFX, type Quality } from './post';

export type Phase = 'loading' | 'title' | 'playing' | 'paused' | 'snuffed' | 'victory';

export interface HudState {
  phase: Phase;
  loading: number;
  wax: number;
  dashReady: boolean;
  hushing: boolean;
  stage: number;
  stageName: string;
  objective: string;
  lanterns: boolean[];
  camMode: 'third' | 'first';
  focal: number;
  fstop: number;
  focus: number;
  frame: number;
  suspicion: number;
  dread: number;
  snufferState: string;
  snufferAngle: number;
  marker: { x: number; y: number; dist: number; edge: boolean } | null;
  subtitle: string;
  subtitleKey: number;
  hint: string;
  elapsed: number;
  snuffs: number;
  deathReason: string;
  locked: boolean;
  muted: boolean;
  dawn: boolean;
}

const initialHud: HudState = {
  phase: 'loading', loading: 0, wax: 100, dashReady: true, hushing: false, stage: 0, stageName: STAGE_NAMES[0], objective: '',
  lanterns: new Array(9).fill(false), camMode: 'third', focal: 40, fstop: 2, focus: 6, frame: 0, suspicion: 0, dread: 0,
  snufferState: 'dormant', snufferAngle: 0, marker: null, subtitle: '', subtitleKey: 0, hint: '', elapsed: 0, snuffs: 0,
  deathReason: '', locked: false, muted: false, dawn: false,
};
export { initialHud };

interface PoolLight {
  light: THREE.PointLight;
  source: LightSource | null;
  fade: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Game {
  readonly input = new Input();
  readonly audio = new AudioEngine();
  private renderer: THREE.WebGLRenderer;
  private canvas: HTMLCanvasElement;
  private onState: (s: HudState) => void;
  private scene = new THREE.Scene();
  private particleScene = new THREE.Scene();
  private quality!: Quality;
  private mobile: boolean;
  private post!: PostFX;
  private shared: SharedUniforms = createShared();
  private mats!: Materials;
  private level!: Level;
  private env!: Environment;
  private player!: Player;
  private viewmodel!: Viewmodel;
  private snuffer!: Snuffer;
  readonly rig = new CameraRig();
  private clock = new StopClock();
  private pUniforms: ParticleUniforms = createParticleUniforms();
  private embers!: ParticlePool;
  private smoke!: ParticlePool;
  private dust!: ParticlePool;
  private sparks!: ParticlePool;
  private motes!: ParticlePool;
  private moon!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private flameLight!: THREE.PointLight;
  private pool: PoolLight[] = [];
  private splats: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private splatIndex = 0;
  private fogLights: Array<{ pos: THREE.Vector3; color: THREE.Color; range: number }> = [];

  phase: Phase = 'loading';
  private stage = 0;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private disposed = false;
  private hudT = 0;
  private hud: HudState = { ...initialHud };
  private checkpoint = { pos: V(0, 0, 16.5), facing: Math.PI };
  private elapsed = 0;
  private snuffs = 0;
  private snuffT = 0;
  private deathReason = '';
  private fade = 1;
  private flash = 0;
  private dashBlur = 0;
  private hitCooldown = 0;
  private subtitle = '';
  private subtitleKey = 0;
  private subtitleT = 0;
  private hint = '';
  private hintT = 0;
  private hinted = new Set<string>();
  private dawnT = -1;
  private awakenTimer = -1;
  private riseShake = 0;
  private renderScale = 1;
  private frameTimes: number[] = [];
  private resizeHandler = () => this.resize();
  private muted = false;
  private autoAlign = true;

  constructor(canvas: HTMLCanvasElement, onState: (s: HudState) => void) {
    this.canvas = canvas;
    this.onState = onState;
    this.mobile = window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 600;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
  }

  private publish(patch: Partial<HudState>) {
    this.hud = { ...this.hud, ...patch };
    this.onState(this.hud);
  }

  private tick() {
    return new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  }

  async load() {
    const low = new URLSearchParams(window.location.search).get('q') === 'low';
    this.quality = this.mobile || low
      ? { msaa: 0, aoSamples: 6, volSteps: 14, dofStep: 1.3 }
      : { msaa: 4, aoSamples: 10, volSteps: 26, dofStep: 0.8 };
    this.publish({ phase: 'loading', loading: 0.02 });
    await this.tick();
    await document.fonts?.load('40px "IM Fell English"').catch(() => undefined);
    const surfaces = await bakeSurfaces(this.renderer, this.mobile || low ? 0.5 : 1, (p) => this.publish({ loading: 0.05 + p * 0.55 }));
    if (this.disposed) return;
    this.mats = createMaterials(surfaces, this.shared);
    await this.tick();

    this.level = new Level(this.mats, this.shared, {
      crack: (p) => {
        this.audio.crack();
        this.dustBurst(p, 14, 0.8);
      },
      shatter: (p) => {
        this.audio.shatter();
        this.dustBurst(p, 34, 2.2);
        this.sparks.burst(p, 24, 3.5, 0.8, 0.9, 0.035, kelvin(5200).multiplyScalar(1.4), 0.6);
        this.rig.addTrauma(0.35);
      },
    });
    this.publish({ loading: 0.7 });
    await this.tick();
    this.env = new Environment(this.mats, this.shared, this.level.world, this.level.group);
    this.publish({ loading: 0.82 });
    await this.tick();
    this.player = new Player(this.mats, this.shared);
    this.viewmodel = new Viewmodel(this.mats, this.shared);
    this.snuffer = new Snuffer(this.mats, {
      awaken: () => {
        this.audio.awaken();
        this.say('Something in the rafters has seen your flame.');
        this.rig.addTrauma(0.5);
      },
      alert: () => {
        this.audio.alert();
        this.showHint('hush', 'Hold E / HUSH to cup your flame, or put stone between you and its eyes.');
      },
      hunt: () => this.audio.hunt(),
      footfall: (p) => {
        const d = p.distanceTo(this.player.pos);
        const k = saturate(1 - d / 16);
        this.audio.thump(k * 0.8);
        if (k > 0.15) this.rig.addTrauma(k * 0.14);
        this.dustBurst(p, 4, 0.6);
      },
      strike: (p) => {
        this.audio.slam();
        const k = saturate(1 - p.distanceTo(this.player.pos) / 12);
        this.rig.addTrauma(0.2 + k * 0.6);
        this.dustBurst(p, 26, 2);
        this.sparks.burst(p, 30, 4, 0.4, 0.7, 0.04, kelvin(14000).multiplyScalar(2), 1);
      },
      caught: () => this.snuff('caught'),
    });
    this.scene.add(this.level.group, this.env.group, this.player.group, this.player.worldExtras, this.snuffer.group);

    this.setupLights();
    this.setupParticles();
    this.setupSplats();
    this.publish({ loading: 0.9 });
    await this.tick();

    this.post = new PostFX(this.renderer, this.quality, this.pUniforms);
    this.input.attach(this.canvas);
    this.input.onUnlock = () => {
      if (this.phase === 'playing') this.pause();
    };
    window.addEventListener('resize', this.resizeHandler);
    this.resize();
    this.resetRun();
    this.titlePatrol();
    this.phase = 'title';
    this.rig.cine = 1;
    this.rig.setCinematic(true);
    try {
      this.rig.orbitShot(0, 'title');
      this.rig.update(1 / 60, this.clock, this.player, this.level.world, false);
      await this.renderer.compileAsync(this.scene, this.rig.camera);
    } catch {
      /* compile lazily on first frame instead */
    }
    if (this.disposed) return;
    this.publish({ loading: 1, phase: 'title' });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    if (new URLSearchParams(window.location.search).has('debug')) (window as unknown as { __game: Game }).__game = this;
  }

  private setupLights() {
    const scene = this.scene;
    scene.background = new THREE.Color('#05060b');
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec3 vP; uniform vec3 uMoon;
          void main(){ vec3 d = normalize(vP);
            vec3 c = mix(vec3(0.012, 0.009, 0.008), vec3(0.035, 0.05, 0.085), smoothstep(-0.2, 0.5, d.y));
            c += vec3(0.05, 0.07, 0.1) * exp(-abs(d.y) * 6.0);
            float m = max(dot(d, uMoon), 0.0);
            c += vec3(2.2, 2.5, 3.2) * pow(m, 180.0) + vec3(0.12, 0.17, 0.28) * pow(m, 6.0);
            gl_FragColor = vec4(c, 1.0); }`,
        uniforms: { uMoon: { value: MOON_DIR.clone() } },
      }),
    );
    envScene.add(sky);
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 8), new THREE.MeshBasicMaterial({ color: kelvin(1900).multiplyScalar(5) }));
      const a = i * 1.1;
      s.position.set(Math.cos(a) * 30, 2 + (i % 3) * 4, Math.sin(a) * 30);
      envScene.add(s);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    scene.environmentIntensity = 0.75;
    pmrem.dispose();

    this.moon = new THREE.DirectionalLight(kelvin(8200), 1.7);
    this.moon.position.copy(MOON_DIR).multiplyScalar(48).add(V(0, 9, 0));
    this.moon.target.position.set(0, 9, 0);
    this.moon.castShadow = true;
    const sm = this.moon.shadow;
    sm.mapSize.setScalar(this.mobile ? 1024 : 2048);
    sm.camera.left = -28;
    sm.camera.right = 28;
    sm.camera.top = 30;
    sm.camera.bottom = -28;
    sm.camera.near = 8;
    sm.camera.far = 100;
    sm.bias = -0.0005;
    sm.normalBias = 0.05;
    sm.radius = 2;
    sm.camera.layers.enable(1);
    this.hemi = new THREE.HemisphereLight(kelvin(11000), kelvin(2600), 0.55);
    this.flameLight = new THREE.PointLight(kelvin(1850), 6, 11, 1.6);
    if (!this.mobile) {
      this.flameLight.castShadow = true;
      this.flameLight.shadow.mapSize.setScalar(512);
      this.flameLight.shadow.camera.near = 1.05;
      this.flameLight.shadow.bias = -0.006;
      this.flameLight.shadow.normalBias = 0.03;
      this.flameLight.shadow.radius = 3;
      this.flameLight.shadow.camera.layers.enable(1);
    }
    scene.add(this.moon, this.moon.target, this.hemi, this.flameLight);
    const count = this.mobile ? 4 : 6;
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 1.6);
      scene.add(light);
      this.pool.push({ light, source: null, fade: 0 });
    }
  }

  private setupParticles() {
    const u = this.pUniforms;
    this.embers = new ParticlePool(700, u, { additive: true, gravity: -0.35, drag: 1.6, turbulence: 0.14 });
    this.smoke = new ParticlePool(500, u, { additive: false, gravity: -0.3, drag: 1.3, turbulence: 0.22, opacity: 0.4 });
    this.dust = new ParticlePool(600, u, { additive: false, gravity: 0.7, drag: 3.2, turbulence: 0.05, opacity: 0.55 });
    this.sparks = new ParticlePool(500, u, { additive: true, gravity: 6, drag: 0.8, turbulence: 0.02 });
    this.motes = new ParticlePool(this.mobile ? 900 : 2200, u, { additive: true, gravity: 0, drag: 0.001, turbulence: 0.3, opacity: 0.65, loop: true });
    const ash = new THREE.Color(0.35, 0.42, 0.55);
    const warm = kelvin(2400).multiplyScalar(0.8);
    for (let i = 0; i < this.motes.capacity; i++) {
      const a = Math.random() * Math.PI * 2, r = 2 + Math.sqrt(Math.random()) * 25;
      const life = 10 + Math.random() * 14;
      this.motes.emit(Math.cos(a) * r, Math.random() * 30, Math.sin(a) * r, (Math.random() - 0.5) * 0.12, -0.08 - Math.random() * 0.14, (Math.random() - 0.5) * 0.12, life, 0.018 + Math.random() * 0.035, Math.random() > 0.9 ? warm : ash, Math.random() * life);
    }
    for (const p of [this.motes, this.dust, this.smoke, this.embers, this.sparks]) this.particleScene.add(p.points);
  }

  private setupSplats() {
    const tex = [splatTexture(1), splatTexture(2), splatTexture(3)];
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshStandardMaterial({
        map: tex[i % 3], color: '#d8c29a', transparent: true, opacity: 0, roughness: 0.25, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.splats.push({ mesh, life: 0 });
    }
  }

  private splat(p: THREE.Vector3, size: number) {
    const s = this.splats[this.splatIndex++ % this.splats.length];
    s.mesh.position.set(p.x, p.y + 0.012 + (this.splatIndex % 5) * 0.001, p.z);
    s.mesh.rotation.y = Math.random() * 6;
    s.mesh.scale.setScalar(size);
    s.mesh.visible = true;
    s.life = 1;
  }

  private dustBurst(p: THREE.Vector3, n: number, speed: number) {
    const c = new THREE.Color(0.09, 0.075, 0.065);
    this.dust.burst(p, n, speed, 0.4, 1.1, 0.16, c, speed * 0.25);
  }

  private say(text: string, dur = 6) {
    this.subtitle = text;
    this.subtitleKey++;
    this.subtitleT = dur;
  }

  private showHint(key: string, text: string, dur = 6) {
    if (this.hinted.has(key)) return;
    this.hinted.add(key);
    this.hint = text;
    this.hintT = dur;
  }

  /* ------------------------------------------ flow ------------------------------------------ */

  private resetRun() {
    this.level.reset();
    this.stage = 0;
    this.checkpoint = { pos: this.level.spawn.clone(), facing: Math.PI };
    this.player.respawn(this.checkpoint.pos, Math.PI);
    this.player.wax = 100;
    this.snuffer.reset(0, true);
    this.rig.snap(this.player.pos, 0);
    this.elapsed = 0;
    this.snuffs = 0;
    this.dawnT = -1;
    this.awakenTimer = -1;
    this.subtitle = '';
    this.hint = '';
    this.hinted.clear();
    this.flash = 0;
    this.applyDawn(0);
    this.audio.resetDawn();
    for (const s of this.splats) s.mesh.visible = false;
  }

  private titlePatrol() {
    this.snuffer.reset(1, false);
    this.snuffer.patrolFrom(0.75);
  }

  start() {
    if (this.phase !== 'title') return;
    this.audio.unlock();
    this.phase = 'playing';
    this.snuffer.retreat();
    this.rig.setCinematic(false, 0.45);
    this.fade = 0;
    this.input.wantsLock = true;
    this.input.requestLock();
    this.input.poll();
    this.say('“If one wick survives, let it climb.” Relight the vigil lanterns.', 7);
    this.showHint('move', 'WASD move · mouse look · SPACE jump · SHIFT flare-dash · V camera', 9);
    this.publish({ phase: 'playing' });
  }

  pause() {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.input.exitLock();
    this.publish({ phase: 'paused' });
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.audio.unlock();
    this.phase = 'playing';
    this.input.wantsLock = true;
    this.input.requestLock();
    this.input.poll();
    this.last = performance.now();
    this.publish({ phase: 'playing' });
  }

  restart() {
    this.resetRun();
    this.audio.unlock();
    this.phase = 'playing';
    this.rig.cine = 0;
    this.rig.setCinematic(false);
    this.fade = 1;
    this.input.wantsLock = true;
    this.input.requestLock();
    this.input.poll();
    this.say('The wick is lit again.', 4);
    this.publish({ phase: 'playing' });
  }

  toTitle() {
    this.resetRun();
    this.titlePatrol();
    this.phase = 'title';
    this.input.exitLock();
    this.rig.setCinematic(true);
    this.publish({ phase: 'title' });
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.unlock();
    this.audio.setMuted(this.muted);
    this.publish({ muted: this.muted });
  }

  toggleCamera() {
    this.rig.toggle();
    this.publish({ camMode: this.rig.mode });
  }

  private snuff(reason: 'caught' | 'water' | 'fall' | 'melted') {
    if (this.phase !== 'playing' || this.dawnT >= 0) return;
    this.phase = 'snuffed';
    this.snuffT = 0;
    this.snuffs++;
    this.deathReason = {
      caught: 'The brass bell came down over you.',
      water: 'Black water does not burn.',
      fall: 'The draught took your flame on the way down.',
      melted: 'You burned down to nothing.',
    }[reason];
    this.audio.snuffed();
    this.rig.addTrauma(0.6);
    const p = this.player.flamePos;
    const c = new THREE.Color(0.11, 0.11, 0.13);
    for (let i = 0; i < 50; i++) {
      this.smoke.emit(p.x, p.y - 0.1, p.z, (Math.random() - 0.5) * 0.5, 0.3 + Math.random() * 0.9, (Math.random() - 0.5) * 0.5, 1.8 + Math.random(), 0.18 + Math.random() * 0.2, c);
    }
    this.sparks.burst(p, 16, 1.5, 0.2, 0.6, 0.03, kelvin(1900).multiplyScalar(3), 0.5);
    this.publish({ phase: 'snuffed', deathReason: this.deathReason, snuffs: this.snuffs });
  }

  private respawn() {
    this.player.respawn(this.checkpoint.pos, this.checkpoint.facing);
    this.player.wax = Math.max(this.player.wax, 70);
    this.rig.snap(this.player.pos, Math.atan2(-Math.sin(this.checkpoint.facing), -Math.cos(this.checkpoint.facing)));
    if (this.stage > 0) this.rig.yaw = Math.atan2(this.player.pos.x, this.player.pos.z);
    this.snuffer.reset(this.stage, this.snuffer.state === 'dormant');
    for (const b of this.level.breakables) if (b.kind === 'slab') b.reset();
    this.phase = 'playing';
    this.hitCooldown = 1;
    this.publish({ phase: 'playing' });
  }

  private light(l: Lantern) {
    l.ignite();
    this.audio.ignite(l.index);
    this.player.interactT = 0;
    this.player.facing = Math.atan2(l.base.x - this.player.pos.x, l.base.z - this.player.pos.z);
    this.player.wax = Math.min(100, this.player.wax + 40);
    this.checkpoint = { pos: l.spawn.clone(), facing: Math.atan2(-l.spawn.x, -l.spawn.z) };
    this.sparks.burst(l.flamePos, 60, 3, 0.15, 1.3, 0.04, kelvin(2100).multiplyScalar(3.5), 1.2);
    this.embers.burst(l.flamePos, 30, 1.2, 0.3, 2.2, 0.05, kelvin(1800).multiplyScalar(2.5), 0.6);
    this.rig.kick(1.2);
    this.rig.addTrauma(0.22);
    const lit = this.level.lanterns.filter((x) => x.lit).length;
    this.say(STORY[lit - 1], 7);
    if (lit === 1) this.awakenTimer = 3.5;
    if (this.level.stageComplete(l.stage) && l.stage === this.stage) {
      const gate = this.level.gates[l.stage];
      gate.open();
      this.audio.rise();
      this.riseShake = gate.duration + 0.4;
      this.stage = Math.min(2, this.stage + 1);
      if (l.stage === 2) {
        this.hint = 'The belfry opens. Climb to the Dawn Bell and ring it.';
        this.hintT = 9;
        this.stage = 2;
      } else {
        this.snuffer.setStage(this.stage);
        this.hint = l.stage === 0 ? 'A stair of wax rises around the tower. Climb.' : 'The tower gives you its ribs. Climb the spire.';
        this.hintT = 9;
      }
    }
  }

  /* ------------------------------------------ frame ----------------------------------------- */

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    this.frame(Math.min(raw, 1 / 20));
    this.adaptResolution(raw);
  };

  /** Advances one frame; exposed for deterministic testing. */
  frame(dt: number) {
    const input = this.input.poll();
    if (input.mutePressed) this.toggleMute();
    if (input.pausePressed) {
      if (this.phase === 'playing') this.pause();
      else if (this.phase === 'paused') this.resume();
    }
    const simulating = this.phase !== 'paused';
    const sdt = simulating ? dt : 0;
    this.clock.advance(sdt);
    this.shared.uTime.value = this.clock.time;
    this.shared.uBoil.value = this.clock.frame % 1000;
    this.pUniforms.uTime.value = this.clock.time;

    if (this.phase === 'playing') {
      if (input.camPressed && this.dawnT < 0) this.toggleCamera();
      this.rig.look(input.lookX, input.lookY);
    }
    if (simulating) this.simulate(sdt, input);
    this.updatePresentation(sdt, input);
    this.render(sdt);

    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 1 / 15;
      this.pushHud();
    }
  }

  private simulate(dt: number, input: InputFrame) {
    const playing = this.phase === 'playing' && this.dawnT < 0;
    const player = this.player;
    const level = this.level;
    const events: PlayerEvents = {
      jump: () => this.audio.jump(),
      land: (impact) => {
        this.audio.land(impact);
        const g = player.ground;
        if (impact > 6) {
          this.rig.kick(Math.min(2.2, impact * 0.11));
          this.rig.addTrauma(Math.max(0, (impact - 9) * 0.04));
          this.dustBurst(player.pos, Math.round(impact), 1.2);
          const unstable = level.movers.some((m) => m.collider === g) || level.bridge.contains(g) || level.breakables.some((b) => b.collider === g);
          if (!unstable && g) this.splat(player.pos, 0.35 + impact * 0.035);
        }
      },
      dash: () => {
        this.audio.dash();
        this.dashBlur = 1;
        this.rig.addTrauma(0.18);
        this.sparks.burst(player.flamePos, 18, 1.6, 0.2, 0.6, 0.04, kelvin(2000).multiplyScalar(3), 0);
      },
      step: () => {
        this.audio.footstep();
        if (Math.random() < 0.5) this.dustBurst(player.pos, 2, 0.35);
      },
    };

    this.acc += dt;
    const h = 1 / 120;
    let steps = 0;
    let first = true;
    while (this.acc >= h && steps < 8) {
      this.acc -= h;
      steps++;
      level.physicsStep(h, player.pos, player.grounded ? player.ground : null);
      if (this.phase === 'title') continue;
      if (player.dashing) this.breakSeals();
      player.step(
        h,
        playing
          ? { moveX: input.moveX, moveY: input.moveY, jumpPressed: first && input.jumpPressed, jumpHeld: input.jumpHeld, dashPressed: first && input.dashPressed, hush: input.hush }
          : { moveX: 0, moveY: 0, jumpPressed: false, jumpHeld: false, dashPressed: false, hush: false },
        this.rig.yaw,
        level.world,
        events,
      );
      first = false;
    }
    if (steps === 8) this.acc = 0;

    if (this.phase === 'playing' && this.dawnT < 0) this.gameplay(dt);
    if (this.phase === 'snuffed') {
      this.snuffT += dt;
      if (this.snuffT > 2.4) this.respawn();
    }
    if (this.dawnT >= 0) this.updateDawn(dt);
  }

  private breakSeals() {
    const p = this.player.pos;
    for (const b of this.level.breakables) {
      if (b.kind !== 'seal' || b.state !== 'idle') continue;
      const c = b.collider;
      if (p.y + PLAYER.height > c.bottom && p.y < c.top && c.overlapsXZ(p.x, p.z, PLAYER.radius + 0.32)) {
        const dir = V(Math.sin(this.player.facing), 0.25, Math.cos(this.player.facing)).multiplyScalar(4.5);
        b.shatter(dir);
        this.rig.addTrauma(0.4);
      }
    }
  }

  private nearestLitLantern() {
    let best = Infinity;
    for (const l of this.level.lanterns) {
      if (!l.lit) continue;
      best = Math.min(best, l.base.distanceTo(this.player.pos));
    }
    return best;
  }

  private gameplay(dt: number) {
    const p = this.player;
    const level = this.level;
    this.elapsed += dt;
    this.hitCooldown -= dt;
    if (p.grounded && p.ground) {
      const b = level.breakables.find((x) => x.collider === p.ground);
      b?.trigger();
    }

    // Lanterns.
    for (const l of level.lanterns) {
      if (l.lit || l.stage > this.stage) continue;
      const d = Math.hypot(p.pos.x - l.base.x, p.pos.z - l.base.z);
      if (d < 1.2 && Math.abs(p.pos.y - l.base.y) < 1.3) this.light(l);
    }

    // Wax drops.
    for (const d of level.drops) {
      if (d.taken) continue;
      if (Math.hypot(p.pos.x - d.pos.x, p.pos.z - d.pos.z) < 0.65 && Math.abs(p.pos.y + 0.6 - d.pos.y) < 0.85) {
        level.takeDrop(d);
        p.wax = Math.min(100, p.wax + 16);
        this.audio.collect();
        this.sparks.burst(d.pos, 18, 1.4, 0.1, 0.8, 0.035, kelvin(2300).multiplyScalar(3), 0.8);
      }
    }

    // Censers.
    if (this.hitCooldown <= 0) {
      for (const c of level.censers) {
        const y = clamp(c.hitPos.y, p.pos.y + 0.2, p.pos.y + 0.95);
        if (Math.hypot(c.hitPos.x - p.pos.x, c.hitPos.y - y, c.hitPos.z - p.pos.z) < 0.62) {
          const push = c.dir.clone().multiplyScalar(c.swingSign * 8.5);
          push.y = 5.5;
          p.knockback(push);
          p.wax -= 18;
          this.flash = 0.7;
          this.hitCooldown = 1;
          this.audio.clang();
          this.rig.addTrauma(0.7);
          this.sparks.burst(c.hitPos, 40, 4, 0.3, 0.9, 0.04, kelvin(2000).multiplyScalar(3), 1);
        }
      }
    }

    // Kick relics about.
    for (const prop of level.props) {
      const m = prop.mesh.position;
      const dx = m.x - p.pos.x, dz = m.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.46 && Math.abs(m.y - p.pos.y - 0.3) < 0.7 && prop.body.velocity.lengthSq() < 6) {
        const s = 1.2 + p.horizontalSpeed * 0.55 + (p.dashing ? 5 : 0);
        prop.body.velocity.set((dx / (d || 1)) * s, 2.2, (dz / (d || 1)) * s);
        prop.body.angular.set(dz * 14, (Math.random() - 0.5) * 8, -dx * 14);
      }
    }

    // Water, falls and melting.
    for (const pond of level.ponds) {
      if (p.grounded && p.pos.y < 0.15 && Math.hypot(p.pos.x - pond.x, p.pos.z - pond.z) < pond.r - 0.35) this.snuff('water');
    }
    if (p.pos.y < -0.45) this.snuff('water');
    if (this.checkpoint.pos.y > 3 && p.pos.y < this.checkpoint.pos.y - 5.2) this.snuff('fall');
    const safeDist = this.nearestLitLantern();
    if (safeDist < 3.2) p.wax = Math.min(100, p.wax + dt * 5);
    else p.wax -= dt * (p.hushing ? 0.12 : 0.34);
    if (p.wax <= 0) {
      p.wax = 0;
      this.snuff('melted');
    }
    if (p.wax < 25) this.showHint('wax', 'Your wax runs low. Gather wax drops or stand by a lit lantern.');

    // Awaken the Snuffer a few breaths after the first light.
    if (this.awakenTimer >= 0) {
      this.awakenTimer -= dt;
      if (this.awakenTimer < 0) this.snuffer.awaken();
    }

    // Contextual hints.
    if (Math.hypot(p.pos.x - 0.1, p.pos.z + 13) < 3.6 && p.pos.y > 2) {
      const seal = level.breakables.find((b) => b.kind === 'seal');
      if (seal?.state === 'idle') this.showHint('seal', 'Cracked porcelain. Flare-dash (SHIFT / DASH) straight through it.');
    }
    if (Math.hypot(p.pos.x - 13.6, p.pos.z - 5) < 7) this.showHint('censer', 'Watch the censer. Cross when it swings away.');
    if (p.pos.y > 4.6) this.showHint('high', 'Falls from height will blow you out. Hold SPACE longer to jump higher.', 7);
    if (p.pos.y > 12.4) this.showHint('spire', 'Jump, then SHIFT mid-air to cross the widest gaps.', 7);

    // Ring the Dawn Bell.
    const allLit = level.lanterns.every((l) => l.lit);
    if (allLit && p.pos.y > 24.7 && Math.hypot(p.pos.x, p.pos.z) < 1.35) this.ringBell();
  }

  private ringBell() {
    this.dawnT = 0;
    this.level.bell.ring();
    this.audio.bell();
    this.snuffer.dissolve();
    this.rig.setCinematic(true, 0.4);
    this.rig.mode = 'third';
    this.rig.addTrauma(0.8);
    this.input.exitLock();
    this.say('“Morning, little one. You kept them lit.”', 8);
    this.sparks.burst(this.level.bell.pos, 160, 9, 0.6, 2.4, 0.07, kelvin(3200).multiplyScalar(3), 1);
  }

  private updateDawn(dt: number) {
    this.dawnT += dt;
    this.applyDawn(saturate(this.dawnT / 6));
    if (this.dawnT < 4 && this.clock.stepped) {
      const c = new THREE.Color(0.14, 0.13, 0.14);
      const s = this.snuffer.pos;
      for (let i = 0; i < 10; i++) {
        this.smoke.emit(s.x + (Math.random() - 0.5) * 2, s.y + Math.random() * 3 - 1, s.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.2, Math.random() * 1.5, (Math.random() - 0.5) * 1.2, 2.5, 0.2 + Math.random() * 0.25, c);
        this.embers.emit(s.x + (Math.random() - 0.5) * 1.5, s.y + Math.random() * 3 - 1, s.z + (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, 2.2, 0.05, kelvin(5000).multiplyScalar(2.5));
      }
    }
    if (this.dawnT > 7.5 && this.phase === 'playing') {
      this.phase = 'victory';
      this.publish({ phase: 'victory', elapsed: this.elapsed, snuffs: this.snuffs });
    }
  }

  private applyDawn(t: number) {
    this.shared.uDawn.value = t;
    this.moon.color.copy(kelvin(8200)).lerp(kelvin(4300), t);
    this.moon.intensity = lerp(1.7, 6.5, t);
    this.hemi.color.copy(kelvin(11000)).lerp(kelvin(5600), t);
    this.hemi.intensity = lerp(0.55, 2.4, t);
    this.scene.environmentIntensity = lerp(0.75, 1.75, t);
    this.env.setDawn(t);
  }

  private updatePresentation(dt: number, input: InputFrame) {
    const p = this.player;
    const level = this.level;
    const stop = this.clock;
    const moving = p.horizontalSpeed > 0.4 || !p.grounded;

    level.update(dt, stop);
    p.animate(dt, stop, level.world, moving);

    // Gate assembly rumble.
    if (this.riseShake > 0 && dt > 0) {
      this.riseShake -= dt;
      this.rig.addTrauma(dt * 0.45);
      const gate = level.gates[Math.max(0, level.lanterns.every((l) => l.lit) ? 2 : this.stage - 1)];
      const tip = gate?.tip;
      if (tip && stop.stepped) this.dustBurst(tip, 6, 0.8);
      if (gate && stop.stepped) for (const part of gate.parts) if (!part.col.enabled && part.obj.visible) this.dustBurst(part.obj.position, 4, 0.7);
    }

    if (this.phase === 'title') {
      this.rig.orbitShot(dt, 'title');
      this.fade = damp(this.fade, 0, 1.6, dt);
    } else if (this.dawnT >= 0) {
      this.rig.orbitShot(dt, 'victory');
    }
    if (dt > 0) this.rig.update(dt, stop, p, level.world, this.autoAlign);
    p.setFirstPerson(this.firstPersonView);

    // The Snuffer.
    const safe = this.nearestLitLantern() < 3.4;
    const target: SnufferTarget = {
      pos: p.pos,
      head: p.head(),
      hushing: p.hushing,
      safe,
      alive: this.phase === 'playing' && this.dawnT < 0,
    };
    if (dt > 0) this.snuffer.update(dt, stop, target, level.world);

    this.viewmodel.update(dt, stop, p, input.lookX, input.lookY);
    this.env.update(dt, stop, this.rig.camera, p.pos, level.lanterns, this.rig.blend > 0.5);
    this.updateParticles(stop);
    this.updateLights(dt);

    // Timers & screen effects.
    if (this.phase === 'snuffed') this.fade = damp(this.fade, this.snuffT > 1.9 ? 1 : 0.86, 3, dt);
    else if (this.phase !== 'title') this.fade = damp(this.fade, 0, 2.5, dt);
    this.flash = damp(this.flash, 0, 4, dt);
    this.dashBlur = damp(this.dashBlur, p.dashing ? 1 : 0, p.dashing ? 30 : 7, dt);
    if (this.subtitleT > 0) this.subtitleT -= dt;
    else this.subtitle = '';
    if (this.hintT > 0) this.hintT -= dt;
    else this.hint = '';
    for (const s of this.splats) {
      if (!s.mesh.visible) continue;
      s.life -= dt / 14;
      (s.mesh.material as THREE.MeshStandardMaterial).opacity = Math.min(0.85, s.life * 2);
      if (s.life <= 0) s.mesh.visible = false;
    }
    this.audio.setDread(this.dread());
    this.audio.update(dt);
  }

  private dread() {
    if (this.snuffer.state === 'dormant' || this.dawnT >= 0 || this.phase === 'title') return 0;
    const d = this.snuffer.pos.distanceTo(this.player.pos);
    const s = this.snuffer.state === 'hunt' || this.snuffer.state === 'windup' ? 1 : this.snuffer.suspicion * 0.8;
    return Math.max(s, saturate(1 - (d - 4) / 9) * 0.55);
  }

  private updateParticles(stop: StopClock) {
    if (!stop.stepped) return;
    const p = this.player;
    if (this.phase !== 'snuffed' && this.phase !== 'title') {
      const f = p.flamePos;
      this.embers.emit(f.x + (Math.random() - 0.5) * 0.05, f.y + 0.05, f.z + (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.25, 0.25 + Math.random() * 0.3, (Math.random() - 0.5) * 0.25, 0.9 + Math.random() * 0.6, 0.022, kelvin(1800).multiplyScalar(2.5));
      if (p.dashing || p.horizontalSpeed > 6) {
        for (let i = 0; i < 6; i++) this.embers.emit(f.x, f.y - Math.random() * 0.4, f.z, -p.vel.x * 0.05, Math.random() * 0.4, -p.vel.z * 0.05, 0.7, 0.05, kelvin(2000).multiplyScalar(3));
      }
    }
    for (const l of this.level.lanterns) {
      if (!l.lit || stop.frame % 3 !== l.index % 3 || l.flamePos.distanceTo(p.pos) > 24) continue;
      this.embers.emit(l.flamePos.x, l.flamePos.y + 0.1, l.flamePos.z, (Math.random() - 0.5) * 0.2, 0.4, (Math.random() - 0.5) * 0.2, 1.8, 0.022, kelvin(1900).multiplyScalar(2));
    }
    const sm = new THREE.Color(0.16, 0.14, 0.14);
    for (const c of this.level.censers) {
      if (c.pos.distanceTo(p.pos) > 26) continue;
      this.smoke.emit(c.hitPos.x, c.hitPos.y + 0.35, c.hitPos.z, (Math.random() - 0.5) * 0.2, 0.2, (Math.random() - 0.5) * 0.2, 2.4, 0.16, sm);
    }
    if (this.snuffer.group.visible && stop.frame % 2 === 0) {
      const e = this.snuffer.eyePos;
      const dark = new THREE.Color(0.015, 0.018, 0.028);
      for (let i = 0; i < 2; i++)
        this.smoke.emit(e.x + (Math.random() - 0.5) * 1.2, e.y - 0.5 - Math.random() * 2, e.z + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.3, -0.1, (Math.random() - 0.5) * 0.3, 2.2, 0.45, dark);
    }
    if (p.hushing && stop.frame % 4 === 0) {
      this.smoke.emit(p.flamePos.x, p.flamePos.y, p.flamePos.z, 0, 0.3, 0, 1.4, 0.1, sm);
    }
  }

  private updateLights(dt: number) {
    const p = this.player;
    const stop = this.clock;
    const tq = stop.tq;
    const flick = (seed: number) => 0.86 + noise3(tq * 7, seed, 0.3) * 0.28;
    const alive = this.phase !== 'snuffed';
    const wax = 0.45 + 0.55 * saturate(p.wax / 60);
    const strength = alive ? (p.hushing ? 0.16 : 1) * wax : 0;
    this.shared.uFlameStrength.value = damp(this.shared.uFlameStrength.value, strength, 9, dt);
    this.shared.uFlamePos.value.copy(p.flamePos);
    this.flameLight.position.copy(p.flamePos).y += 0.06;
    this.flameLight.intensity = 6.5 * this.shared.uFlameStrength.value * flick(1.7);
    this.flameLight.distance = 6 + 6 * wax;

    // Assign the pool to the most relevant light sources, cross-fading to avoid pops.
    const focus = this.phase === 'title' ? V(0, 4, 8) : p.pos;
    const wanted = this.level.lights
      .filter((l) => l.on)
      .map((l) => ({ l, d: l.pos.distanceTo(focus) - l.intensity * 0.3 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.pool.length)
      .map((x) => x.l);
    for (const slot of this.pool) {
      const keep = slot.source && wanted.includes(slot.source);
      slot.fade = clamp(slot.fade + (keep ? dt * 3 : -dt * 4), 0, 1);
      if (!keep && slot.fade <= 0) slot.source = null;
    }
    for (const src of wanted) {
      if (this.pool.some((s) => s.source === src)) continue;
      const free = this.pool.find((s) => !s.source);
      if (!free) break;
      free.source = src;
      free.fade = 0.05;
    }
    for (const slot of this.pool) {
      const s = slot.source;
      if (!s) {
        slot.light.intensity = 0;
        continue;
      }
      slot.light.position.copy(s.pos);
      slot.light.color.copy(s.color);
      slot.light.distance = s.range;
      slot.light.intensity = s.intensity * slot.fade * flick(s.seed);
    }

    // Volumetric in-scattering lights.
    this.fogLights.length = 0;
    this.fogLights.push({ pos: this.flameLight.position, color: this.flameLight.color.clone().multiplyScalar(this.flameLight.intensity * 0.022), range: 4.5 });
    for (const slot of this.pool) {
      if (slot.light.intensity <= 0.01) continue;
      this.fogLights.push({ pos: slot.light.position, color: slot.light.color.clone().multiplyScalar(slot.light.intensity * 0.02), range: Math.min(6, slot.light.distance * 0.55) });
    }
    if (this.dawnT >= 0) this.fogLights.push({ pos: this.level.bell.pos, color: kelvin(3400).multiplyScalar(0.5 * saturate(this.dawnT / 3)), range: 14 });
  }

  /** True once the eye rig fully owns the frame (swap head geometry for shadow proxies). */
  private get firstPersonView() {
    return this.rig.blend > 0.55 && this.rig.cine < 0.02;
  }

  private render(dt: number) {
    const cam = this.rig.camera;
    const firstPerson = this.firstPersonView;
    if (firstPerson) cam.layers.disable(1);
    else cam.layers.enable(1);
    const vm = firstPerson && this.phase !== 'title' ? this.viewmodel : null;
    if (vm) {
      vm.resize(cam.aspect, cam.fov);
      vm.syncLights(cam, MOON_DIR, this.scene.environment, this.moon.color, this.shared.uFlameStrength.value);
    }
    const dawn = this.shared.uDawn.value;
    const flicker = 1 + (noise3(this.clock.frame * 0.77, 3.1, 0) - 0.5) * 0.07;
    const fogColor = new THREE.Color(0.012, 0.022, 0.036).lerp(new THREE.Color(0.24, 0.14, 0.085), dawn);
    const scatter = kelvin(8500).multiplyScalar(0.05).lerp(kelvin(3600).multiplyScalar(0.42), dawn);
    this.post.render({
      scene: this.scene,
      camera: cam,
      particles: this.particleScene,
      viewmodel: vm,
      focus: this.rig.focus,
      focal: this.rig.focal,
      fstop: this.rig.fstop,
      cocScale: lerp(0.34, 2.1, this.rig.cine),
      time: this.clock.time,
      frame: this.clock.frame,
      moon: this.moon,
      lights: this.fogLights,
      spot: this.snuffer.eye,
      fogColor,
      fogDensity: lerp(0.028, 0.014, this.rig.cine),
      moonScatter: scatter,
      exposure: lerp(1.35, 1.52, dawn) * (1 + this.rig.cine * (dawn > 0 ? 0 : 0.9)) * flicker,
      fade: saturate(this.fade),
      flash: this.flash,
      dash: this.dashBlur,
      dread: this.dread(),
    });
    for (const pool of [this.embers, this.smoke, this.dust, this.sparks, this.motes]) pool.flush();
    void dt;
  }

  private adaptResolution(raw: number) {
    if (this.phase !== 'playing' && this.phase !== 'title') return;
    this.frameTimes.push(raw);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    let next = this.renderScale;
    if (avg > 0.027) next = Math.max(0.55, this.renderScale * 0.85);
    else if (avg < 0.0175) next = Math.min(1, this.renderScale * 1.1);
    if (Math.abs(next - this.renderScale) > 0.01) {
      this.renderScale = next;
      this.resize();
    }
  }

  private resize() {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    let ratio = Math.min(window.devicePixelRatio || 1, this.mobile ? 1.25 : 1.5);
    const budget = this.mobile ? 1.1e6 : 2.4e6;
    ratio *= Math.min(1, Math.sqrt(budget / (w * h * ratio * ratio)));
    ratio *= this.renderScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.rig.resize(w / h);
    this.post?.setSize(size.x, size.y);
  }

  private pushHud() {
    const p = this.player;
    const level = this.level;
    const lit = level.lanterns.map((l) => l.lit);
    const all = lit.every(Boolean);
    const stageLit = level.lanterns.filter((l) => l.stage === this.stage && l.lit).length;
    const objective = all ? 'Ring the Dawn Bell atop the tower' : `Relight the vigil lanterns  ${stageLit} / 3`;

    let marker: HudState['marker'] = null;
    if (this.phase === 'playing' && this.dawnT < 0) {
      let target: THREE.Vector3 | null = null;
      let best = Infinity;
      for (const l of level.lanterns) {
        if (l.lit || l.stage !== this.stage) continue;
        const d = l.flamePos.distanceTo(p.pos);
        if (d < best) {
          best = d;
          target = l.flamePos;
        }
      }
      if (all) target = level.bell.pos;
      if (target) {
        const cam = this.rig.camera;
        const local = target.clone().add(V(0, 0.6, 0)).applyMatrix4(cam.matrixWorldInverse);
        const ndc = local.clone().applyMatrix4(cam.projectionMatrix);
        const behind = local.z > 0;
        let x = (ndc.x + 1) / 2, y = (1 - ndc.y) / 2;
        let edge = false;
        if (behind || x < 0.06 || x > 0.94 || y < 0.3 || y > 0.8) {
          const a = Math.atan2(local.y, local.x);
          x = 0.5 + Math.cos(a) * 0.44;
          y = 0.54 - Math.sin(a) * 0.23;
          if (behind && Math.abs(Math.sin(a)) > 0.9) y = 0.78;
          edge = true;
        }
        const dist = target.distanceTo(p.pos);
        if (dist > 3.5 || (edge && dist > 2.2)) marker = { x, y, dist, edge };
      }
    }
    const s = this.snuffer.pos.clone().add(V(0, 2, 0)).applyMatrix4(this.rig.camera.matrixWorldInverse);
    this.publish({
      phase: this.phase,
      wax: p.wax,
      dashReady: p.airDash > 0,
      hushing: p.hushing,
      stage: this.stage,
      stageName: STAGE_NAMES[this.stage],
      objective,
      lanterns: lit,
      camMode: this.rig.mode,
      focal: this.rig.focal,
      fstop: this.rig.fstop,
      focus: this.rig.focus,
      frame: this.clock.frame,
      suspicion: this.snuffer.state === 'dormant' ? 0 : this.snuffer.suspicion,
      dread: this.dread(),
      snufferState: this.dawnT >= 0 ? 'gone' : this.snuffer.state,
      snufferAngle: Math.atan2(s.x, -s.z),
      marker,
      subtitle: this.subtitle,
      subtitleKey: this.subtitleKey,
      hint: this.hint,
      elapsed: this.elapsed,
      snuffs: this.snuffs,
      locked: this.input.locked,
      muted: this.muted,
      dawn: this.dawnT >= 0,
    });
  }

  /* --------------------------------------- debugging --------------------------------------- */

  /** Test helper: warp the wick (used for automated visual checks). */
  warp(x: number, y: number, z: number, yaw?: number, pitch?: number) {
    this.player.respawn(V(x, y, z), this.player.facing);
    this.rig.snap(this.player.pos, yaw ?? this.rig.yaw);
    if (pitch !== undefined) this.rig.orbitPitch = pitch;
    this.autoAlign = false;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resizeHandler);
    this.input.detach();
    this.audio.dispose();
    this.post?.dispose();
    this.renderer.dispose();
  }
}
