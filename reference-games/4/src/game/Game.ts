import * as THREE from "three";
import { AudioEngine } from "./audio";
import { CameraRig } from "./camera";
import { Input } from "./input";
import { Level, type Lantern, type LevelEvents, type LightSource, type PlayerProbe } from "./level";
import { LAYER_HEAD, createMaterials, fxUniforms } from "./materials";
import { STOP_FPS, TAU, clamp, damp, kelvin, noise3, quantize, smoothstep } from "./math";
import { Bursts, Motes } from "./particles";
import { CollisionWorld } from "./physics";
import { Player } from "./player";
import { PlayerRig } from "./playerRig";
import { PostFX, QUALITY, type FrameParams, type Quality } from "./postfx";
import { RigidWorld } from "./rigid";
import { Snuffer, type Zone } from "./snuffer";
import { SPAWN, TOWER, buildStages } from "./stages";
import { loadTextures } from "./textures";
import { Workshop } from "./workshop";

export type Phase = "loading" | "title" | "playing" | "paused" | "dead" | "ringing" | "ending";

export interface HudState {
  phase: Phase;
  stage: number;
  objective: string;
  flame: number;
  dashReady: boolean;
  embers: number;
  emberTotal: number;
  altitude: number;
  camMode: "third" | "first";
  focal: number;
  aperture: number;
  focus: number;
  alert: number;
  hunted: boolean;
  threatAngle: number | null;
  cupped: boolean;
  time: number;
  deaths: number;
  checkpoint: string;
  deathReason: string;
  quality: Quality;
}

export interface GameCallbacks {
  onState(s: HudState): void;
  onWhisper(text: string, duration: number): void;
  onStage(stage: number): void;
}

export const STAGES = [
  { numeral: "I", name: "The Potter's Field", sub: "where the unfinished lie", objective: "Reach the vigil lantern at the chapel door", zone: "yard" as Zone },
  { numeral: "II", name: "The Drowned Nave", sub: "the ink remembers every flame", objective: "Cross the flood to the belfry threshold", zone: "nave" as Zone },
  { numeral: "III", name: "The Belfry", sub: "up, little wick", objective: "Climb the clock tower", zone: "tower" as Zone },
  { numeral: "IV", name: "The Morning Bell", sub: "wake the dawn", objective: "Take the rope and ring the bell", zone: "summit" as Zone },
];

interface Mood {
  moonK: number;
  moon: number;
  fog: THREE.Color;
  density: number;
  base: number;
  falloff: number;
  hemi: number;
  exposure: number;
}

const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const MOODS: Mood[] = [
  { moonK: 9000, moon: 4.6, fog: rgb(0.026, 0.042, 0.078), density: 0.03, base: -0.3, falloff: 0.75, hemi: 2.0, exposure: 1.34 },
  { moonK: 11000, moon: 5.0, fog: rgb(0.016, 0.042, 0.05), density: 0.032, base: -1.6, falloff: 0.55, hemi: 1.8, exposure: 1.38 },
  { moonK: 8200, moon: 4.4, fog: rgb(0.03, 0.034, 0.066), density: 0.017, base: 1, falloff: 0.08, hemi: 1.9, exposure: 1.3 },
  { moonK: 7500, moon: 4.0, fog: rgb(0.038, 0.04, 0.072), density: 0.015, base: 28, falloff: 0.3, hemi: 2.0, exposure: 1.28 },
];
const DAWN: Mood = { moonK: 3500, moon: 9.5, fog: rgb(0.34, 0.2, 0.11), density: 0.0075, base: 4, falloff: 0.09, hemi: 3.6, exposure: 1.42 };

const MOON_DIR = new THREE.Vector3(0.55, 0.72, -0.42).normalize();
const DAWN_DIR = new THREE.Vector3(0.82, 0.36, -0.44).normalize();

export class Game {
  input!: Input;
  readonly audio = new AudioEngine();
  phase: Phase = "loading";
  private container: HTMLElement;
  private cb: GameCallbacks;
  private canvas: HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new CameraRig();
  private postfx!: PostFX;
  private collision = new CollisionWorld();
  private rigid = new RigidWorld();
  private bursts!: Bursts;
  private motes!: Motes;
  private level!: Level;
  private workshop!: Workshop;
  private player = new Player();
  private rig!: PlayerRig;
  private snuffer!: Snuffer;
  private hemi!: THREE.HemisphereLight;
  private moon!: THREE.DirectionalLight;
  private flameLight!: THREE.PointLight;
  private pool: { light: THREE.PointLight; source: LightSource | null; w: number }[] = [];
  private params!: FrameParams;
  private mood: Mood = { ...MOODS[0], fog: MOODS[0].fog.clone() };
  private quality: Quality = "high";
  private resScale = 1;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private raf = 0;
  private last = 0;
  private time = 0;
  private acc = 0;
  private stage = 0;
  private hudT = 0;
  private fade = 1;
  private damageFlash = 0;
  private dawn = 0;
  private dawnTarget = 0;
  private dawnShadowDone = false;
  private deadT = 0;
  private deaths = 0;
  private runTime = 0;
  private ringT = 0;
  private graceT = 0;
  private lookDelta = new THREE.Vector2();
  private dashImpulse = new THREE.Vector3();
  private checkpoint: Lantern | null = null;
  private deathReason = "";
  private resizeObs: ResizeObserver | null = null;
  private disposed = false;
  private cleanups: (() => void)[] = [];
  private fpVisual = false;
  private frameNo = 0;

  constructor(container: HTMLElement, cb: GameCallbacks) {
    this.container = container;
    this.cb = cb;
    this.canvas = document.createElement("canvas");
    this.canvas.style.cssText = "width:100%;height:100%;display:block;touch-action:none;outline:none;";
    container.appendChild(this.canvas);
  }

  async init(onProgress: (p: number, label: string) => void) {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    this.quality = coarse || Math.min(window.innerWidth, window.innerHeight) < 500 ? "low" : "high";
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    onProgress(0.03, "Sculpting textures");
    const tex = await loadTextures((p) => onProgress(0.03 + p * 0.45, "Casting wax and stone"));
    if (this.disposed) return;
    await frame();
    const mats = createMaterials(tex);
    onProgress(0.52, "Raising the diorama");
    await frame();
    this.bursts = new Bursts();
    this.scene.add(this.bursts.points);
    const events: LevelEvents = {
      damage: (a, knock, source) => this.onDamage(a, knock, source),
      sound: (n, k) => this.audio.play(n, k),
      shake: (a) => this.cam.shake(a),
      whisper: (t, d) => this.cb.onWhisper(t, d ?? 5),
      ember: () => this.cb.onWhisper(`A lost flame returns to you. ${this.level.emberCount} of ${this.level.embers.length}.`, 3.2),
      lantern: (l) => {
        this.checkpoint = l;
        this.player.flame = 100;
        this.cb.onWhisper(`${l.name}. Your vigil holds here.`, 4);
      },
    };
    this.level = new Level(this.scene, mats, tex, this.collision, this.rigid, this.bursts, events);
    buildStages(this.level);
    this.collision.build();
    onProgress(0.7, "Seating the Dollmaker");
    await frame();
    this.workshop = new Workshop(this.scene, mats, tex);
    this.rig = new PlayerRig(mats, this.cam.camera);
    this.rig.onStep = () => this.audio.play("step", this.player.cupped ? 0.4 : 1);
    this.scene.add(this.rig.root, this.rig.scarfMesh, this.cam.camera);
    this.snuffer = new Snuffer(this.scene, mats, this.rigid, this.bursts, {
      caught: () => this.die("snuffer"),
      sound: (n, k) => this.audio.play(n, k),
      shake: (a) => this.cam.shake(a),
    });
    this.motes = new Motes(this.quality === "low" ? 64 : 112);
    this.scene.add(this.motes.points);
    this.setupLights();
    this.buildEnvironment();
    onProgress(0.82, "Lighting the candles");
    await frame();

    this.postfx = new PostFX(this.renderer, tex.lut);
    this.postfx.setQuality(this.quality);
    this.applyQuality();
    this.resize();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.container);

    this.input = new Input(this.canvas);
    this.input.onPause = () => {
      if (this.phase === "playing") this.pause();
      else if (this.phase === "paused") this.resume();
    };
    this.input.onConfirm = () => {
      if (this.phase === "dead" && this.deadT > 1.2) this.respawn();
    };
    const vis = () => {
      if (document.hidden && this.phase === "playing") this.pause();
    };
    document.addEventListener("visibilitychange", vis);
    this.cleanups.push(() => document.removeEventListener("visibilitychange", vis));

    this.player.reset(SPAWN, 0);
    this.cam.place(SPAWN, 0);
    this.snuffer.setZone("yard", new THREE.Vector3(0, 0, 40), true);
    this.scene.updateMatrixWorld(true);
    this.collision.syncDynamics();
    this.postfx.renderStaticShadow(this.scene, MOON_DIR, new THREE.Vector3(0, 8, -16));
    onProgress(0.9, "Winding the clockwork");
    await frame();
    this.cam.camera.layers.enableAll();
    try {
      await this.renderer.compileAsync(this.scene, this.cam.camera);
    } catch {
      /* parallel compile unsupported – materials compile on first use */
    }
    this.cam.camera.layers.set(0);
    this.cam.camera.layers.enable(LAYER_HEAD);
    if (this.disposed) return;
    this.phase = "title";
    onProgress(1, "Ready");
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.emit();
  }

  private setupLights() {
    this.hemi = new THREE.HemisphereLight(kelvin(12000), new THREE.Color(0.16, 0.11, 0.075), 0.9);
    this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(kelvin(8200), 2.3);
    this.moon.castShadow = true;
    const s = this.moon.shadow;
    s.mapSize.set(2048, 2048);
    s.camera.near = 1;
    s.camera.far = 95;
    s.camera.left = s.camera.bottom = -17;
    s.camera.right = s.camera.top = 17;
    s.bias = -0.0004;
    s.normalBias = 0.035;
    s.radius = 2.5;
    s.autoUpdate = false;
    s.camera.layers.enable(LAYER_HEAD);
    this.scene.add(this.moon, this.moon.target);

    this.flameLight = new THREE.PointLight(kelvin(1850), 2.6, 10, 1.25);
    this.flameLight.castShadow = true;
    const f = this.flameLight.shadow;
    f.mapSize.set(512, 512);
    f.camera.near = 0.42;
    f.camera.far = 10;
    f.bias = -0.006;
    f.normalBias = 0.03;
    f.radius = 3;
    f.autoUpdate = false;
    f.camera.layers.enable(2); // layer filter: the wax head never occludes its own wick
    this.scene.add(this.flameLight);

    for (let i = 0; i < 6; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 8, 1.6);
      this.scene.add(light);
      this.pool.push({ light, source: null, w: 0 });
    }
    this.params = {
      time: 0,
      stopTime: 0,
      moonDir: MOON_DIR.clone(),
      moonColor: new THREE.Color(),
      fogColor: new THREE.Color(),
      density: 0.03,
      heightBase: 0,
      heightFalloff: 0.5,
      lights: [],
      spotPos: new THREE.Vector3(),
      spotDir: new THREE.Vector3(0, -1, 0),
      spotColor: new THREE.Color(0, 0, 0),
      focus: 5,
      focal: 40,
      aperture: 2,
      nearExempt: 0,
      exposure: 1.2,
      damage: 0,
      fade: 1,
      lowFlame: 0,
    };
  }

  private buildEnvironment() {
    const env = new THREE.Scene();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.025, 0.04), side: THREE.BackSide }));
    env.add(shell);
    const panel = (w: number, h: number, color: THREE.Color, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    panel(9, 12, new THREE.Color(0.5, 0.75, 1.5), 13, 9, -10);
    panel(30, 8, new THREE.Color(0.05, 0.03, 0.02), 0, -10, 0);
    panel(4, 6, new THREE.Color(0.14, 0.18, 0.3), -14, 6, 4);
    for (const [x, y, z] of [
      [-8, 0, -12],
      [10, -1, 9],
      [-11, 2, 8],
      [2, 1, -15],
    ]) {
      panel(0.5, 0.9, new THREE.Color(7, 3, 0.9), x, y, z);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const rt = pmrem.fromScene(env, 0.03);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.85;
    pmrem.dispose();
  }

  private applyQuality() {
    const low = this.quality === "low";
    this.flameLight.castShadow = !low;
    const size = this.quality === "high" ? 2048 : 1024;
    if (this.moon.shadow.mapSize.x !== size) {
      this.moon.shadow.mapSize.set(size, size);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.resScale = 1;
    this.postfx.setQuality(q);
    this.applyQuality();
    this.resize();
    this.emit();
  }

  setSensitivity(v: number) {
    if (this.input) this.input.sensitivity = v;
  }

  setMuted(m: boolean) {
    this.audio.setMuted(m);
  }

  private resize() {
    if (!this.renderer || !this.postfx) return;
    const w = Math.max(2, this.container.clientWidth);
    const h = Math.max(2, this.container.clientHeight);
    const q = QUALITY[this.quality];
    const ratio = Math.min(window.devicePixelRatio || 1, q.maxPixel) * q.pixel * this.resScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    const buf = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.postfx.setSize(buf.x, buf.y);
    this.cam.resize(w, h);
  }

  // ------------------------------------------------------------ flow
  start() {
    if (this.phase !== "title" && this.phase !== "ending") return;
    this.audio.start();
    this.input.reset();
    this.level.resetAll();
    this.snuffer.reset();
    this.checkpoint = null;
    this.deaths = 0;
    this.runTime = 0;
    this.dawn = this.dawnTarget = 0;
    if (this.dawnShadowDone) {
      this.postfx.renderStaticShadow(this.scene, MOON_DIR, new THREE.Vector3(0, 8, -16));
      this.dawnShadowDone = false;
    }
    this.player.reset(SPAWN, 0);
    this.player.flame = 100;
    this.cam.mode = "third";
    this.cam.blend = 0;
    this.cam.place(SPAWN, 0);
    this.rig.reset();
    this.stage = 0;
    this.fade = 1;
    this.phase = "playing";
    this.input.requestLock();
    this.enterStage(1);
    this.emit();
  }

  pause() {
    if (this.phase !== "playing") return;
    this.phase = "paused";
    this.input.releaseLock();
    this.input.reset();
    this.audio.suspend();
    this.emit();
  }

  resume() {
    if (this.phase !== "paused") return;
    this.phase = "playing";
    this.audio.start();
    this.input.requestLock();
    this.emit();
  }

  restartFromLantern() {
    if (this.phase === "paused") this.audio.start();
    this.respawn();
    this.input.requestLock();
  }

  toTitle() {
    this.phase = "title";
    this.input.releaseLock();
    this.level.resetAll();
    this.snuffer.reset();
    this.snuffer.setZone("yard", new THREE.Vector3(0, 0, 40), true);
    this.player.reset(SPAWN, 0);
    this.rig.reset();
    this.dawn = this.dawnTarget = 0;
    this.fade = 1;
    this.cam.mode = "third";
    this.cam.blend = 0;
    this.audio.start();
    this.emit();
  }

  respawn() {
    const pos = this.checkpoint ? this.checkpoint.spawn : SPAWN;
    const yaw = this.checkpoint ? this.checkpoint.spawnYaw : 0;
    this.player.reset(pos, yaw);
    this.player.flame = 100;
    this.cam.place(pos, yaw);
    this.level.resetDynamic();
    this.snuffer.reset();
    this.rig.reset();
    this.graceT = 3.5;
    this.fade = 1;
    this.damageFlash = 0;
    this.phase = "playing";
    this.stage = this.stageFor(pos);
    this.input.reset();
    this.emit();
  }

  private die(reason: string) {
    if (this.phase !== "playing") return;
    this.phase = "dead";
    this.deathReason = reason;
    this.deaths++;
    this.deadT = 0;
    this.player.flame = 0;
    this.audio.play("snuff");
    if (reason === "ink") this.audio.play("splash");
    this.cam.shake(0.5);
    this.bursts.emit(this.rig.flameWorld, { count: 70, color: new THREE.Color(0.35, 0.38, 0.45), speed: 0.8, up: 1.6, life: 2, size: 0.09, gravity: -1.2 });
    if (reason === "ink") this.bursts.emit(this.player.position, { count: 120, color: new THREE.Color(0.05, 0.09, 0.14), speed: 3.5, up: 1.4, life: 1.2, size: 0.09, gravity: 9 });
    this.emit();
  }

  private onDamage(amount: number, knock: THREE.Vector3 | null, source: string) {
    if (this.phase !== "playing") return;
    if (source !== "moth" && this.player.invuln > 0) return;
    this.player.hurt(amount, knock);
    if (source !== "moth") {
      this.damageFlash = 1;
      this.audio.play("hurt");
      this.bursts.emit(this.player.center, { count: 30, color: new THREE.Color(2.6, 1.1, 0.3), speed: 2.5, life: 0.7, size: 0.045 });
    } else this.damageFlash = Math.max(this.damageFlash, 0.25);
    if (this.player.flame <= 0) this.die("flame");
  }

  private stageFor(p: THREE.Vector3) {
    if (p.z > -6.9) return 1;
    const d = Math.hypot(p.x - TOWER.x, p.z - TOWER.z);
    if (p.z > -48.4 && d > 7.8) return 2;
    if (p.y > 29.3 && d < 6) return 4;
    return 3;
  }

  private enterStage(n: number) {
    if (n === this.stage) return;
    const forward = n > this.stage;
    this.stage = n;
    if (forward) this.cb.onStage(n);
    if (n === 3 && forward) this.level.rose?.shatter();
  }

  private ring() {
    this.phase = "ringing";
    this.ringT = 0;
    this.level.bell?.ring();
    this.input.releaseLock();
    this.cam.mode = "third";
    this.cb.onWhisper("The Morning Bell.", 4);
    this.emit();
  }

  // ------------------------------------------------------------ loop
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = clamp(raw, 0.001, 1 / 20);
    this.adapt(raw);
    this.step(dt);
  };

  private adapt(raw: number) {
    if (document.hidden || raw > 0.5) return;
    this.fpsAcc += raw;
    this.fpsFrames++;
    if (this.fpsAcc < 1.6) return;
    const fps = this.fpsFrames / this.fpsAcc;
    this.fpsAcc = this.fpsFrames = 0;
    const before = this.resScale;
    if (fps < 42) this.resScale = Math.max(0.55, this.resScale * 0.86);
    else if (fps > 57) this.resScale = Math.min(1, this.resScale * 1.07);
    if (Math.abs(before - this.resScale) > 0.01) this.resize();
  }

  private step(dt: number) {
    const paused = this.phase === "paused";
    if (!paused) this.time += dt;
    const t = this.time;
    const st = quantize(t, STOP_FPS);
    fxUniforms.uTime.value = t;
    fxUniforms.uStopTime.value = st;

    const input = this.input.consume();
    const player = this.player;
    this.lookDelta.set(input.lookX, input.lookY);
    this.graceT -= dt;
    player.events.length = 0;

    if (this.phase === "playing") {
      this.runTime += dt;
      if (input.camPressed) {
        this.cam.toggle();
        this.audio.play("chain");
      }
      this.cam.look(input.lookX, input.lookY, input.zoom);
      player.intent.x = input.moveX;
      player.intent.y = input.moveY;
      player.intent.jumpHeld = input.jumpHeld;
      player.intent.cup = input.cupHeld;
      if (input.jumpPressed) player.queueJump();
      if (input.dashPressed) player.queueDash();
    } else {
      player.intent.x = player.intent.y = 0;
      player.intent.jumpHeld = false;
      player.intent.cup = false;
    }

    const probe: PlayerProbe = { pos: player.position, center: player.center, vel: player.velocity, cupped: player.cupped, dashing: player.dashTime > 0 };

    if (!paused) {
      this.rigid.step(dt);
      this.level.update(dt, t, probe, this.phase === "playing");
      this.collision.syncDynamics();

      if (this.phase === "playing" || this.phase === "title" || this.phase === "ringing") {
        player.carry();
        this.acc = Math.min(this.acc + dt, 0.1);
        const h = 1 / 120;
        while (this.acc >= h) {
          player.update(h, this.cam.yaw, this.collision);
          this.acc -= h;
        }
      }
      this.handlePlayerEvents();
      this.checkHazards();

      probe.center = player.center;
      const sensing = this.phase === "playing" && this.graceT <= 0;
      this.snuffer.update(dt, t, probe, this.collision, sensing);

      if (this.phase === "playing") {
        const n = this.stageFor(player.position);
        if (player.onGround || n === 4) this.enterStage(n);
        this.updateSnufferZone();
        const bell = this.level.bell;
        if (bell && this.stage === 4) {
          const c = player.center;
          if (Math.hypot(c.x - bell.ropeEnd.x, c.z - bell.ropeEnd.z) < 0.85 && c.y + 0.9 > bell.ropeEnd.y - 0.3) this.ring();
        }
      }
    }

    if (this.phase === "dead") this.deadT += dt;
    if (this.phase === "ringing") {
      const before = this.ringT;
      this.ringT += dt;
      const crossed = (s: number) => before < s && this.ringT >= s;
      if (crossed(1.6)) {
        this.dawnTarget = 1;
        this.audio.play("dawn");
      }
      if (crossed(3.0)) {
        this.snuffer.destroy();
        this.level.rose?.shatter();
      }
      if (crossed(4.2)) this.cb.onWhisper("The Dollmaker lifts his head. For the first time in years, he sees the morning.", 6);
      if (this.ringT > 11) {
        this.phase = "ending";
        this.emit();
      }
    }

    // ---------------- camera ----------------
    const title = this.phase === "title";
    if (title) {
      // three-quarter portrait: the doll sits on the right third, clear of the type
      this.player.facing = Math.PI - 0.32;
      const a = -0.32 + Math.sin(t * 0.09) * 0.14;
      const narrow = this.cam.camera.aspect < 1;
      const c = new THREE.Vector3(SPAWN.x - (narrow ? 0.02 : 1.05), 0.95, SPAWN.z);
      this.cam.cinematic(dt, c, 3.9, 0.45, a, 42);
    } else if (this.phase === "ringing" || this.phase === "ending") {
      const k = this.phase === "ending" ? 11 + (t % 1000) * 0.2 : this.ringT;
      const pull = smoothstep(1, 10, Math.min(k, 11));
      this.cam.cinematic(dt, new THREE.Vector3(TOWER.x, 32, TOWER.z), 9 + pull * 17, 0.5 + pull * 6, -0.9 + (this.phase === "ending" ? 1.2 + t * 0.04 : this.ringT * 0.11), 32);
      const s = noise3(t * 20, 0, 0) * (this.ringT < 6 ? 0.03 : 0);
      this.cam.camera.position.y += s;
    } else if (!paused) {
      this.cam.update(dt, t, player, this.collision);
    }

    const fp = !title && this.phase !== "ringing" && this.phase !== "ending" && this.cam.isFirstVisual;
    if (fp !== this.fpVisual) {
      this.fpVisual = fp;
      if (fp) this.cam.camera.layers.disable(LAYER_HEAD);
      else this.cam.camera.layers.enable(LAYER_HEAD);
      this.rig.setFirstPerson(fp);
    }

    if (title) this.cam.focus = this.cam.camera.position.distanceTo(player.center);
    if (!paused) {
      this.rig.update(dt, t, player, this.collision, this.lookDelta, fp, this.phase === "dead");
      this.cam.camera.updateMatrixWorld(true);
      this.rig.updateView(this.cam.camera);
      this.dawn = damp(this.dawn, this.dawnTarget, 0.55, dt);
      this.updateAtmosphere(dt, t, st);
      this.dashImpulse.multiplyScalar(Math.exp(-4 * dt));
      const emitter = title || this.phase === "ringing" || this.phase === "ending" ? (title ? player.position : new THREE.Vector3(TOWER.x, 30, TOWER.z)) : player.position;
      this.motes.update(this.renderer, dt, t, emitter, this.rig.flameWorld, this.dashImpulse, this.phase !== "dead", this.postfxHeight());
      this.bursts.setHeight(this.postfxHeight());
      this.workshop.update(t, this.dawn, player.position);
      const danger = this.snuffer.state === "hunt" ? 1 : this.snuffer.alert * 0.8;
      this.audio.update(dt, this.phase === "playing" ? danger : 0, player.position.y, this.phase === "playing" || this.phase === "title");
    }

    // ---------------- post parameters ----------------
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.8);
    let fadeTarget = 0;
    if (this.phase === "dead") fadeTarget = smoothstep(0.35, this.deathReason === "snuffer" ? 2.2 : 1.7, this.deadT) * 0.93;
    this.fade = this.phase === "dead" ? Math.max(fadeTarget, this.fade - dt) : damp(this.fade, 0, 2.6, dt);
    const p = this.params;
    p.time = t;
    p.stopTime = st;
    p.focus = this.cam.focus;
    p.focal = this.cam.camera.getFocalLength();
    p.aperture = this.cam.aperture;
    p.nearExempt = fp ? 0.85 : 0;
    p.damage = this.damageFlash * 0.75;
    p.fade = this.fade;
    p.lowFlame = this.phase === "playing" || this.phase === "dead" ? 1 - smoothstep(12, 55, player.flame) : 0;
    // shadows "on twos": moon and wick alternate frames
    this.frameNo++;
    const ms = this.moon.shadow;
    const fs = this.flameLight.shadow;
    ms.needsUpdate = !ms.map || this.frameNo % 2 === 0;
    fs.needsUpdate = !fs.map || this.frameNo % 2 === 1;
    this.postfx.render(this.scene, this.cam.camera, p);

    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 1 / 15;
      this.emit();
    }
  }

  private postfxHeight() {
    return this.renderer.domElement.height;
  }

  private handlePlayerEvents() {
    const player = this.player;
    for (const e of player.events) {
      if (e.type === "jump") this.audio.play("jump");
      else if (e.type === "land") {
        const k = clamp(e.impact / 12);
        this.audio.play("land", 0.35 + k);
        this.cam.land(e.impact);
        if (player.ground && !player.ground.object) this.level.splat(player.position, player.groundNormal, 0.22 + k * 0.45);
        this.bursts.emit(player.position, { count: Math.floor(8 + k * 40), color: new THREE.Color(0.12, 0.11, 0.11), speed: 1.2 + k * 2, up: 0.25, life: 0.8, size: 0.07, gravity: 2, spread: 0.3 });
      } else if (e.type === "dash") {
        this.audio.play("dash");
        this.cam.shake(0.16);
        this.dashImpulse.copy(e.dir).multiplyScalar(7);
        this.bursts.emit(this.rig.flameWorld, { count: 46, color: new THREE.Color(3.2, 1.3, 0.3), speed: 1.8, life: 0.7, size: 0.04, gravity: -0.4, spread: 0.2 });
        if (player.onGround) this.level.splat(player.position, player.groundNormal, 0.3);
      }
    }
  }

  private checkHazards() {
    if (this.phase !== "playing") return;
    const p = this.player.position;
    if (this.level.waterAt(p)) this.die("ink");
    else if (p.y < -5) this.die("fall");
    else if (this.stage >= 3 && this.checkpoint && p.y < this.checkpoint.spawn.y - 15) this.die("fall");
    else if (this.player.flame <= 0) this.die("flame");
  }

  private updateSnufferZone() {
    if (this.graceT > 0) return;
    const p = this.player.position;
    let zone: Zone = STAGES[this.stage - 1]?.zone ?? "none";
    // it only stirs once you wander up the field
    if (this.stage === 1 && p.z > 22) zone = this.snuffer.zone === "yard" ? "yard" : "none";
    if (this.stage === 3 && p.y < 7) zone = "none";
    if (this.stage === 4 && p.y < 29.5) return;
    this.snuffer.setZone(zone, p);
  }

  private updateAtmosphere(dt: number, t: number, st: number) {
    const target = MOODS[clamp(this.phase === "title" ? 0 : this.stage - 1, 0, 3)];
    const m = this.mood;
    const k = 1 - Math.exp(-0.9 * dt);
    const d = this.dawn;
    const L = (a: number, b: number) => a + (b - a) * d;
    m.moonK += (target.moonK - m.moonK) * k;
    m.moon += (target.moon - m.moon) * k;
    m.fog.lerp(target.fog, k);
    m.density += (target.density - m.density) * k;
    m.base += (target.base - m.base) * k;
    m.falloff += (target.falloff - m.falloff) * k;
    m.hemi += (target.hemi - m.hemi) * k;
    m.exposure += (target.exposure - m.exposure) * k;

    const moonColor = kelvin(L(m.moonK, DAWN.moonK));
    const moonI = L(m.moon, DAWN.moon);
    this.moon.color.copy(moonColor);
    this.moon.intensity = moonI;
    const dir = MOON_DIR.clone().lerp(DAWN_DIR, d).normalize();
    if (d > 0.5 && !this.dawnShadowDone) {
      this.dawnShadowDone = true;
      this.postfx.renderStaticShadow(this.scene, DAWN_DIR, new THREE.Vector3(0, 8, -16));
    }
    // texel-snapped shadow frustum that follows the action
    const focus = this.phase === "ringing" || this.phase === "ending" ? new THREE.Vector3(TOWER.x, 30, TOWER.z) : this.player.position.clone();
    if (this.phase === "title") focus.z -= 4;
    const snap = 34 / this.moon.shadow.mapSize.x;
    focus.set(Math.round(focus.x / snap) * snap, Math.round(focus.y / snap) * snap, Math.round(focus.z / snap) * snap);
    this.moon.target.position.copy(focus);
    this.moon.position.copy(focus).addScaledVector(dir, 45);
    this.hemi.intensity = L(m.hemi, DAWN.hemi);
    this.scene.environmentIntensity = L(0.85, 1.8);
    this.hemi.color.copy(kelvin(L(12000, 4200)));

    // the wick: black-body 1850 K, flickering on twos
    const flicker = 1 + noise3(st * 9, 1.3, 0) * 0.16;
    this.flameLight.position.copy(this.rig.flameWorld);
    this.flameLight.position.y += 0.06;
    this.flameLight.intensity = (this.rig.flame.power.value / 1.7) * 2.45 * flicker;
    this.flameLight.distance = this.player.cupped ? 5 : 10;

    this.updateLightPool(dt, st);

    const p = this.params;
    p.moonDir.copy(dir);
    p.moonColor.copy(moonColor).multiplyScalar(moonI * L(0.034, 0.022));
    p.fogColor.copy(m.fog).lerp(DAWN.fog, d);
    p.density = L(m.density, DAWN.density);
    p.heightBase = L(m.base, DAWN.base);
    p.heightFalloff = L(m.falloff, DAWN.falloff);
    p.exposure = L(m.exposure, DAWN.exposure);
    p.lights.length = 0;
    p.lights.push({ pos: this.flameLight.position, color: this.flameLight.color.clone().multiplyScalar(this.flameLight.intensity * 0.55), radius: 3.6 });
    const vols = this.pool
      .filter((s) => s.source && s.w > 0.05)
      .sort((a, b) => a.light.position.distanceToSquared(this.cam.camera.position) - b.light.position.distanceToSquared(this.cam.camera.position))
      .slice(0, 5);
    for (const s of vols) p.lights.push({ pos: s.light.position, color: s.light.color.clone().multiplyScalar(s.light.intensity * 0.22), radius: Math.min(5, s.light.distance * 0.6) });
    const sn = this.snuffer;
    if (sn.state !== "dormant" && sn.state !== "gone") {
      p.spotPos.copy(sn.eye);
      p.spotDir.copy(sn.eyeDir);
      p.spotColor.copy(sn.lightColor).multiplyScalar(0.9);
    } else p.spotColor.setRGB(0, 0, 0);
    void t;
  }

  private updateLightPool(dt: number, st: number) {
    const ref = this.phase === "playing" || this.phase === "dead" ? this.player.position : this.cam.camera.position;
    const scored = this.level.lights
      .filter((l) => l.on)
      .map((l) => ({ l, s: l.pos.distanceTo(ref) - l.radius * 0.6 }))
      .sort((a, b) => a.s - b.s)
      .slice(0, this.pool.length)
      .map((x) => x.l);
    const assigned = new Set(this.pool.map((p) => p.source));
    const incoming = scored.filter((l) => !assigned.has(l));
    for (const slot of this.pool) {
      const keep = slot.source && scored.includes(slot.source);
      if (keep) slot.w = Math.min(1, slot.w + dt * 2.5);
      else {
        slot.w = Math.max(0, slot.w - dt * 4);
        if (slot.w <= 0) {
          slot.source = incoming.shift() ?? null;
        }
      }
      const s = slot.source;
      if (!s || !s.on) {
        slot.light.intensity = 0;
        continue;
      }
      const flicker = 1 + noise3(st * 8 + s.seed, s.seed, 0) * s.flicker * 1.6;
      slot.light.position.copy(s.pos);
      slot.light.color.copy(s.color);
      slot.light.distance = s.radius;
      slot.light.intensity = s.intensity * flicker * slot.w;
    }
  }

  private emit() {
    if (!this.level) return;
    const p = this.player;
    const sn = this.snuffer;
    let threatAngle: number | null = null;
    if (sn.state !== "dormant" && sn.state !== "gone" && sn.alert > 0.08) {
      const dx = sn.position.x - p.position.x;
      const dz = sn.position.z - p.position.z;
      const yaw = this.cam.yaw;
      const ahead = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
      const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      threatAngle = Math.atan2(side, ahead) % TAU;
    }
    this.cb.onState({
      phase: this.phase,
      stage: Math.max(1, this.stage),
      objective: STAGES[Math.max(0, this.stage - 1)].objective,
      flame: p.flame,
      dashReady: p.dashReady,
      embers: this.level.emberCount,
      emberTotal: this.level.embers.length,
      altitude: Math.max(0, p.position.y),
      camMode: this.cam.mode,
      focal: Math.round(this.cam.mode === "third" ? 40 : 24),
      aperture: this.cam.mode === "third" ? 2.0 : 2.8,
      focus: this.cam.focus * 0.15,
      alert: sn.alert,
      hunted: sn.state === "hunt" || sn.state === "snuffing",
      threatAngle,
      cupped: p.cupped,
      time: this.runTime,
      deaths: this.deaths,
      checkpoint: this.checkpoint?.name ?? "The Open Grave",
      deathReason: this.deathReason,
      quality: this.quality,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs?.disconnect();
    this.cleanups.forEach((f) => f());
    this.input?.dispose();
    this.audio.dispose();
    this.rig?.dispose();
    this.postfx?.dispose();
    this.renderer?.dispose();
    this.canvas.remove();
  }
}

function frame() {
  return new Promise<void>((r) => requestAnimationFrame(() => r()));
}
