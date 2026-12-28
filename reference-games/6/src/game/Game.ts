// NEEDLEDARK orchestrator: fixed-step simulation, stop-motion clock, stage logic, cinematics, lighting.
import * as THREE from "three";
import { AudioEngine } from "./audio";
import { CameraRig, SENSOR_H, type CameraSubject, type Focusable } from "./camera/rig";
import { Viewmodel } from "./camera/viewmodel";
import { Seamstress, type SeamContext, type SeamEvent } from "./enemy/seamstress";
import { Debris } from "./fx/fracture";
import { Moths } from "./fx/moths";
import { Particles } from "./fx/particles";
import { Input, type InputFrame } from "./input";
import { Level, type LightSource } from "./level/build";
import { Room } from "./level/room";
import { clamp, damp, lerp, noise3, smoothstep } from "./math";
import { Doll, type DollState } from "./player/doll";
import { bakeGI } from "./render/gi";
import { createMaterials, kelvinColor, MOON_DIR, shared, type Materials } from "./render/materials";
import { PostFX, QUALITY, type PostParams, type Quality } from "./render/postfx";
import { createTextures } from "./render/textures";
import { boundRadius, footprint } from "./sim/collision";
import { Controller, PHYS, type ControlFrame } from "./sim/controller";
import { BELL, BUTTONS, MERE, PLATFORM, ROUTE, START } from "./sim/layout";
import { buildSimWorld, stepWorld, type PlankState, type SimWorld } from "./sim/world";

export type Phase = "loading" | "title" | "intro" | "playing" | "paused" | "dead" | "finale" | "won";

export interface HudState {
  stage: number;
  stageName: string;
  objective: string;
  stitches: number;
  wick: number;
  dashReady: boolean;
  buttons: number;
  totalButtons: number;
  lamps: number;
  camera: "third" | "first";
  focal: number;
  fNumber: number;
  focusCm: number;
  frame: number;
  kelvin: number;
  suspicion: number;
  dread: number;
  hunted: boolean;
  seen: boolean;
  sheltered: boolean;
  threat: { angle: number; onScreen: boolean } | null;
  subtitle: { text: string; key: number } | null;
  banner: { title: string; sub: string; key: number } | null;
  elapsed: number;
  deaths: number;
  height: number;
  quality: Quality["name"];
  muted: boolean;
  locked: boolean;
}

export interface GameCallbacks {
  onPhase: (p: Phase) => void;
  onHud: (h: HudState) => void;
}

const STAGES = ["The Button Yard", "Thimble Row", "The Clockwork Throat", "The Waking Bell"];
const ROMAN = ["I", "II", "III", "IV"];
const OBJECTIVES = [
  "Carry your flame across the doll graves to the first Vigil Lamp.",
  "Climb Thimble Row. Stay out of her eye; lamplight shelters you.",
  "Ride her broken clockwork up to the last Vigil Lamp.",
  "Climb the belfry stair and leap into the bell. Wake Ada.",
];
const LAMP_LINES = [
  "The first lamp takes. Far above, something turns its head.",
  "Thimble Row glows again. Her eye finds the light, and hates it.",
  "Three lamps burn. One climb left. Do not let her close the seam.",
];
const UP = new THREE.Vector3(0, 1, 0);

interface PoolLight {
  light: THREE.PointLight;
  src: LightSource | null;
  fade: number;
}

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private rig = new CameraRig();
  private audio = new AudioEngine();
  readonly input = new Input();
  private sim!: SimWorld;
  private level!: Level;
  private room!: Room;
  private doll!: Doll;
  private viewmodel!: Viewmodel;
  private seam!: Seamstress;
  private particles!: Particles;
  private debris!: Debris;
  private moths!: Moths;
  private mats!: Materials;
  private controller!: Controller;
  private post!: PostFX;
  private moon!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private fill!: THREE.DirectionalLight;
  private lantern!: THREE.PointLight;
  private night!: THREE.PointLight;
  private pool: PoolLight[] = [];
  private quality: Quality;
  private autoQuality: boolean;
  private phase: Phase = "loading";
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private simTime = 0;
  private frame = 0;
  private disposed = false;
  private needsRender = true;
  private pendingJump = false;
  private pendingDash = false;
  private perfSum = 0;
  private perfN = 0;
  private perfCooldown = 4;
  private resizeObserver: ResizeObserver | null = null;
  private post_params!: PostParams;
  private lanternWorld = new THREE.Vector3();
  private cinematicLook = new THREE.Vector3();

  private stitches = 3;
  private wick = 1;
  private lampsLit = 0;
  private buttons = 0;
  private deaths = 0;
  private elapsed = 0;
  private invuln = 0;
  private hurt = 0;
  private darkTimer = 0;
  private dread = 0;
  private fade = 0;
  private fadeHold = 0;
  private respawnPending: THREE.Vector3 | null = null;
  private dying = 0;
  private dawn = 0;
  private wake = 0;
  private introT = 0;
  private finaleT = 0;
  private finaleCues = 0;
  private bellHinted = false;
  private seen = false;
  private sheltered = false;
  private checkpoint = new THREE.Vector3(START.x, START.y, START.z);
  private checkpointYaw: number = START.yaw;
  private subtitle: HudState["subtitle"] = null;
  private subtitleTime = 0;
  private banner: HudState["banner"] = null;
  private bannerTime = 0;
  private keySeq = 1;

  constructor(
    canvas: HTMLCanvasElement,
    private container: HTMLElement,
    private cb: GameCallbacks,
  ) {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("quality") as Quality["name"] | null;
    const touch = matchMedia("(pointer: coarse)").matches;
    this.quality = QUALITY[q && q in QUALITY ? q : touch ? "medium" : "high"];
    this.autoQuality = !q;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    if (params.has("debug")) (window as unknown as { __nd: Game }).__nd = this;
    this.input.attach(canvas);
    this.input.onPause = () => {
      if (this.phase === "playing") this.pause();
      else if (this.phase === "paused") this.resume();
    };
    this.input.onMute = () => this.toggleMute();
  }

  // ── loading ──────────────────────────────────────────────────────────
  async load(progress: (p: number, label: string) => void) {
    const tick = () => new Promise((r) => setTimeout(r, 16));
    progress(0.04, "Weaving felt and burlap");
    await tick();
    const tex = createTextures();
    if (this.disposed) return;
    progress(0.22, "Sculpting the diorama");
    await tick();
    this.mats = createMaterials(tex);
    this.sim = buildSimWorld();
    this.level = new Level(this.mats, tex, this.sim);
    this.scene.add(this.level.group);
    progress(0.4, "Tucking Ada into bed");
    await tick();
    this.room = new Room(this.mats);
    this.scene.add(this.room.group);
    this.doll = new Doll(tex);
    this.scene.add(this.doll.root, this.doll.world);
    this.seam = new Seamstress(tex);
    this.scene.add(this.seam.group);
    this.particles = new Particles(this.level.lights.filter((l) => l.active && l.priority === 1).map((l) => l.pos));
    this.scene.add(this.particles.group);
    this.debris = new Debris(this.sim.rigid);
    this.scene.add(this.debris.group);
    this.moths = new Moths();
    this.scene.add(this.moths.mesh);
    this.viewmodel = new Viewmodel(tex);
    this.scene.add(this.rig.camera);
    this.rig.camera.add(this.viewmodel.group);
    this.controller = new Controller(this.sim);
    this.setupLights();
    this.setupEnvironment();
    progress(0.5, "Tracing moonlight, ray by ray");
    await tick();
    const moonColor = kelvinColor(8600);
    const bakeLights = [...this.level.lights.filter((l) => l.active), ...this.room.lights].map((l) => ({ pos: l.pos, color: l.color, intensity: l.intensity, range: l.range }));
    const gi = await bakeGI(this.sim.collision, bakeLights, MOON_DIR, moonColor, 1.5, (p) => progress(0.5 + p * 0.42, "Tracing moonlight, ray by ray"));
    if (this.disposed) return;
    shared.uGIVolume.value = gi.texture;
    shared.uGIMin.value.copy(gi.min);
    shared.uGIInvSize.value.copy(gi.invSize);
    shared.uGIIntensity.value = 1.5;
    progress(0.94, "Loading the film");
    await tick();
    this.post = new PostFX(this.renderer, this.quality);
    this.post_params = {
      time: 0,
      focus: 6,
      focalLength: 35,
      fNumber: 1.8,
      sensorHeight: SENSOR_H,
      exposure: 1.6,
      dread: 0,
      hurt: 0,
      fade: 0,
      bloom: 0.16,
      fogColor: new THREE.Color(),
      fogDensity: 0.012,
      moonColor: new THREE.Color(),
      lightPos: Array.from({ length: 6 }, () => new THREE.Vector3()),
      lightColor: Array.from({ length: 6 }, () => new THREE.Color(0, 0, 0)),
      spotPos: new THREE.Vector3(),
      spotDir: new THREE.Vector3(0, -1, 0),
      spotColor: new THREE.Color(0, 0, 0),
      spotCos: 0.95,
      moon: this.moon,
    };
    this.resetWorld();
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    try {
      await this.renderer.compileAsync(this.scene, this.rig.camera);
    } catch {
      // compile lazily if parallel compilation is unavailable
    }
    if (this.disposed) return;
    progress(1, "Lighting the wick");
    this.setPhase("title");
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private setupLights() {
    this.moon = new THREE.DirectionalLight(kelvinColor(8600), 2.3);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.setScalar(this.quality.shadowSize);
    const sc = this.moon.shadow.camera;
    sc.left = sc.bottom = -14;
    sc.right = sc.top = 14;
    sc.near = 5;
    sc.far = 100;
    this.moon.shadow.bias = -0.0005;
    this.moon.shadow.normalBias = 0.03;
    this.scene.add(this.moon, this.moon.target);
    this.hemi = new THREE.HemisphereLight(kelvinColor(11000), new THREE.Color(0x2a1a18), 0.45);
    this.scene.add(this.hemi);
    // cool bounce fill opposite the moon, as on a miniature set
    this.fill = new THREE.DirectionalLight(kelvinColor(7200), 0.55);
    this.fill.position.set(0.45, 0.4, 0.8);
    this.scene.add(this.fill, this.fill.target);
    this.lantern = new THREE.PointLight(kelvinColor(1950), 4, 12, 2);
    this.lantern.castShadow = this.quality.lanternShadow;
    this.lantern.shadow.mapSize.setScalar(512);
    this.lantern.shadow.camera.near = 0.08;
    this.lantern.shadow.camera.far = 12;
    this.lantern.shadow.bias = -0.006;
    this.lantern.shadow.radius = 3;
    this.scene.add(this.lantern);
    for (let i = 0; i < 5; i++) {
      const light = new THREE.PointLight(kelvinColor(1850), 0, 8, 2);
      this.scene.add(light);
      this.pool.push({ light, src: null, fade: 0 });
    }
    this.night = new THREE.PointLight(kelvinColor(2400), 70, 44, 2);
    this.night.position.copy(this.room.lights[0].pos);
    this.scene.add(this.night);
    this.scene.background = new THREE.Color(0.004, 0.006, 0.014);
  }

  private setupEnvironment() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    env.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(10, 32, 16),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          uniforms: { uMoon: { value: MOON_DIR } },
          vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
          fragmentShader: `uniform vec3 uMoon; varying vec3 vD; void main(){
            vec3 d = normalize(vD);
            vec3 c = mix(vec3(0.012,0.009,0.014), vec3(0.05,0.08,0.18), smoothstep(-0.25,0.7,d.y));
            c += vec3(0.45,0.6,1.0) * pow(max(dot(d,uMoon),0.0), 18.0) * 2.6;
            c += vec3(1.0,0.45,0.14) * pow(max(dot(d,normalize(vec3(0.75,0.12,0.6))),0.0), 30.0) * 1.6;
            c += vec3(1.0,0.5,0.18) * pow(max(dot(d,normalize(vec3(-0.7,0.05,0.2))),0.0), 40.0) * 1.1;
            gl_FragColor = vec4(c,1.0); }`,
        }),
      ),
    );
    this.scene.environment = pm.fromScene(env, 0.03).texture;
    this.scene.environmentIntensity = 0.7;
    pm.dispose();
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const pr = Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post?.setSize(size.x, size.y);
    this.needsRender = true;
  }

  setQuality(name: Quality["name"], manual = true) {
    if (manual) this.autoQuality = false;
    if (name === this.quality.name || !this.post) return;
    this.quality = QUALITY[name];
    this.post.dispose();
    this.post = new PostFX(this.renderer, this.quality);
    this.moon.shadow.mapSize.setScalar(this.quality.shadowSize);
    this.moon.shadow.map?.dispose();
    this.moon.shadow.map = null;
    this.lantern.castShadow = this.quality.lanternShadow;
    this.resize();
    this.emitHud();
  }

  // ── phases ───────────────────────────────────────────────────────────
  private setPhase(p: Phase) {
    this.phase = p;
    this.input.active = p === "playing" || p === "intro" || p === "finale";
    if (p === "paused" || p === "dead" || p === "won" || p === "title") this.input.releaseLock();
    this.input.clear();
    this.cb.onPhase(p);
    this.needsRender = true;
  }

  start() {
    this.audio.unlock();
    this.audio.suspend(false);
    this.audio.play("ui");
    this.resetWorld();
    this.introT = 0;
    this.setPhase("intro");
    this.input.requestLock();
  }

  skipIntro() {
    if (this.phase !== "intro") return;
    this.introT = 99;
  }

  pause() {
    if (this.phase !== "playing") return;
    this.setPhase("paused");
    this.audio.suspend(true);
    this.emitHud();
  }

  resume() {
    if (this.phase !== "paused") return;
    this.audio.suspend(false);
    this.setPhase("playing");
    this.input.requestLock();
    this.last = performance.now();
  }

  retry() {
    if (this.phase !== "dead" && this.phase !== "paused") return;
    this.audio.suspend(false);
    this.respawnAtCheckpoint();
    this.setPhase("playing");
    this.input.requestLock();
  }

  toTitle() {
    this.audio.suspend(false);
    this.resetWorld();
    this.setPhase("title");
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    this.emitHud();
  }

  toggleCamera() {
    if (this.phase !== "playing") return;
    this.rig.toggle();
    this.audio.play("toggle");
  }

  private resetWorld() {
    this.stitches = 3;
    this.wick = 1;
    this.lampsLit = 0;
    this.buttons = 0;
    this.deaths = 0;
    this.elapsed = 0;
    this.invuln = 0;
    this.hurt = 0;
    this.dread = 0;
    this.darkTimer = 0;
    this.dying = 0;
    this.fade = 1;
    this.fadeHold = 0;
    this.respawnPending = null;
    this.dawn = 0;
    this.wake = 0;
    this.finaleT = 0;
    this.finaleCues = 0;
    this.bellHinted = false;
    this.subtitle = null;
    this.banner = null;
    this.checkpoint.set(START.x, START.y, START.z);
    this.checkpointYaw = START.yaw;
    for (const l of this.level.lamps) {
      l.lit = false;
      l.ignite = 0;
      l.light.active = false;
      l.flame.visible = false;
      l.glass.emissiveIntensity = 0;
    }
    for (const p of [...this.level.buttons, ...this.level.tears]) {
      p.taken = false;
      p.mesh.visible = true;
    }
    this.level.reset();
    this.resetPlanks();
    this.debris.clear();
    this.seam.reset();
    this.controller.teleport(START.x, START.y, START.z);
    this.controller.heading = Math.PI;
    this.rig.mode = "third";
    this.rig.blend = 0;
    this.rig.snap(this.subject(), START.yaw);
  }

  private resetPlanks() {
    for (const p of this.sim.planks) {
      p.broken = false;
      p.stand = 0;
      p.timer = 0;
      p.collider.enabled = true;
    }
  }

  private respawnAtCheckpoint() {
    this.stitches = 3;
    this.wick = 1;
    this.dying = 0;
    this.invuln = 2;
    this.hurt = 0;
    this.fade = 1;
    this.resetPlanks();
    const c = this.checkpoint;
    this.controller.teleport(c.x, c.y + 0.02, c.z);
    this.rig.snap(this.subject(), this.checkpointYaw);
    this.seam.calm(Math.atan2(c.x, c.z), c.y);
  }

  private say(text: string, seconds = 4.5) {
    this.subtitle = { text, key: this.keySeq++ };
    this.subtitleTime = seconds;
  }

  private announce(stage: number) {
    this.banner = { title: STAGES[stage - 1], sub: `Stage ${ROMAN[stage - 1]}`, key: this.keySeq++ };
    this.bannerTime = 4;
  }

  private subject(): CameraSubject {
    const c = this.controller;
    return { pos: new THREE.Vector3(c.x, c.y, c.z), vel: new THREE.Vector3(c.vx, c.vy, c.vz), grounded: c.grounded, dashing: c.dashT > 0, dead: this.dying > 0 || this.phase === "dead" };
  }

  private center() {
    return new THREE.Vector3(this.controller.x, this.controller.y + PHYS.height * 0.55, this.controller.z);
  }

  private get stage() {
    return Math.min(4, this.lampsLit + 1);
  }

  // ── main loop ────────────────────────────────────────────────────────
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000;
    this.last = now;
    if (this.phase === "paused") {
      if (this.needsRender) this.render();
      this.needsRender = false;
      return;
    }
    const dt = clamp(raw, 0, 0.05);
    this.monitor(raw);
    this.update(dt);
    this.render();
  };

  private monitor(raw: number) {
    if (!this.autoQuality || this.phase !== "playing" || raw > 0.5) return;
    this.perfCooldown -= raw;
    this.perfSum += raw;
    this.perfN++;
    if (this.perfN < 90) return;
    const avg = this.perfSum / this.perfN;
    this.perfSum = 0;
    this.perfN = 0;
    if (avg > 1 / 36 && this.perfCooldown <= 0 && this.quality.name !== "low") {
      this.perfCooldown = 6;
      this.setQuality(this.quality.name === "high" ? "medium" : "low", false);
    }
  }

  private update(dt: number) {
    const prevFrame = this.frame;
    this.time += dt;
    this.frame = Math.floor(this.time * 12);
    const stepped = this.frame !== prevFrame;
    const sm = this.frame / 12;
    shared.uTime.value = this.time;
    shared.uBoil.value = 0;

    const input = this.input.sample();
    if (this.phase === "playing") {
      if (input.camPressed) this.toggleCamera();
      this.rig.look(input.lookDX, input.lookDY);
      this.pendingJump ||= input.jumpPressed;
      this.pendingDash ||= input.dashPressed;
    } else {
      this.pendingJump = this.pendingDash = false;
      if (this.phase === "intro" && input.jumpPressed) this.introT = 99;
    }
    this.simulate(dt, input);

    if (this.phase === "playing") this.logic(dt);
    else if (this.phase === "intro") this.intro(dt);
    else if (this.phase === "finale") this.finale(dt);

    if (stepped) this.stepEnemy(1 / 12);
    this.subtitleTime -= dt;
    if (this.subtitleTime <= 0) this.subtitle = null;
    this.bannerTime -= dt;
    if (this.bannerTime <= 0) this.banner = null;

    this.animate(dt, sm, stepped, input);
    if (stepped) this.emitHud();
  }

  private simulate(dt: number, input: InputFrame) {
    const playing = this.phase === "playing" && this.dying <= 0 && !this.respawnPending;
    this.acc = Math.min(this.acc + dt, 0.1);
    const H = 1 / 120;
    while (this.acc >= H) {
      this.acc -= H;
      this.simTime += H;
      stepWorld(this.sim, this.simTime, H);
      const c: ControlFrame = {
        mx: playing ? input.mx : 0,
        my: playing ? input.my : 0,
        jumpPressed: playing && this.pendingJump,
        jumpHeld: playing && input.jumpHeld,
        dashPressed: playing && this.pendingDash,
        yaw: this.rig.yaw,
        pitch: this.rig.pitch,
        firstPerson: this.rig.mode === "first",
      };
      this.pendingJump = this.pendingDash = false;
      if (!this.respawnPending) this.controller.update(H, c);
      this.playerEvents();
    }
  }

  private playerEvents() {
    const c = this.controller;
    const feet = new THREE.Vector3(c.x, c.y + 0.05, c.z);
    for (const e of c.events) {
      if (this.phase !== "playing") continue;
      if (e.type === "jump") {
        this.audio.play("jump");
        this.particles.burst(feet, { count: 8, color: 0x8a8098, speed: 0.8, life: 0.5, size: 0.07, gravity: 1, up: 0.2 }, false);
      } else if (e.type === "land") {
        const k = clamp((e.speed - 3) / 10, 0, 1);
        this.audio.play("land", 0.4 + k);
        this.rig.impulse(0.25 + k);
        this.viewmodel.impulse(0.3 + k);
        if (k > 0.45) this.rig.addTrauma(k * 0.45);
        this.particles.burst(feet, { count: 10 + Math.floor(k * 26), color: 0x857a8c, speed: 1 + k * 1.6, life: 0.7, size: 0.085, gravity: 0.4, up: 0.15, spread: 0.3, drag: 4 }, false);
      } else if (e.type === "dash") {
        this.audio.play("dash");
        this.rig.kick();
        this.rig.addTrauma(0.14);
        this.particles.burst(this.center(), { count: 26, color: 0xb3202e, speed: 1.2, life: 0.55, size: 0.05, gravity: 0.6, drag: 3, intensity: 2 });
        this.particles.burst(this.center(), { count: 16, color: 0xffb860, speed: 0.6, life: 0.4, size: 0.035, gravity: 0.2, intensity: 4 });
      } else if (e.type === "step") this.audio.play("step");
      else if (e.type === "bonk") this.rig.addTrauma(0.1);
    }
    c.events.length = 0;
    // trail while dashing
    if (c.dashT > 0 && Math.random() < 0.5) this.particles.burst(this.center(), { count: 2, color: 0xd8cbb8, speed: 0.3, life: 0.35, size: 0.06, gravity: 0, intensity: 0.8 }, false);
  }

  // ── game rules ───────────────────────────────────────────────────────
  private logic(dt: number) {
    const c = this.controller;
    const p = this.center();
    this.elapsed += dt;
    this.invuln -= dt;
    this.hurt -= dt;

    if (this.respawnPending) {
      this.fadeHold -= dt;
      this.fade = Math.min(1, this.fade + dt * 5);
      if (this.fadeHold <= 0) {
        const s = this.respawnPending;
        this.respawnPending = null;
        c.teleport(s.x, s.y + 0.02, s.z);
        this.rig.snap(this.subject(), this.rig.yaw);
        this.fade = 1;
      }
      return;
    }
    if (this.dying > 0) {
      this.dying -= dt;
      this.fade = clamp(1 - this.dying / 1.2, 0, 0.85);
      if (this.dying <= 0) this.setPhase("dead");
      return;
    }

    // the wick burns down; lamps refill it
    const nearLamp = this.level.lamps.find((l) => l.lit && Math.hypot(l.def.x - c.x, l.def.z - c.z) < 3.4 && Math.abs(l.def.y - c.y) < 2.6);
    this.sheltered = !!nearLamp;
    this.wick = clamp(this.wick + (nearLamp ? dt * 0.45 : -dt / 150), 0, 1);
    if (this.wick <= 0) {
      this.darkTimer += dt;
      if (this.darkTimer > 7) {
        this.darkTimer = 0;
        this.say("The wick is spent. The dark unpicks a stitch.", 3);
        this.damage(new THREE.Vector3(0, 0, 0));
      }
    } else this.darkTimer = 0;

    // falling into the black mere or off the table
    if ((c.y < MERE.level - 0.02 && Math.hypot(c.x, c.z) < MERE.r) || c.y < -5) {
      this.fall();
      return;
    }

    this.updatePlanks(dt);

    for (const l of this.level.lamps) {
      if (l.lit || Math.hypot(l.def.x - c.x, l.def.z - c.z) > 1.55 || Math.abs(c.y - l.def.y) > 1.2) continue;
      this.lightLamp(l.def.id);
    }
    for (const b of this.level.buttons) {
      if (b.taken || b.mesh.position.distanceTo(p) > 0.78) continue;
      b.taken = true;
      b.mesh.visible = false;
      this.buttons++;
      this.audio.play("button");
      this.particles.burst(b.pos, { count: 34, color: 0xffc766, speed: 1.6, life: 0.9, size: 0.05, gravity: 0.5 });
      this.say(`Button ${this.buttons} of ${BUTTONS.length} — ${BUTTONS[b.index].line}`, 6);
    }
    for (const t of this.level.tears) {
      if (t.taken || t.mesh.position.distanceTo(p) > 0.72) continue;
      t.taken = true;
      t.mesh.visible = false;
      this.wick = Math.min(1, this.wick + 0.4);
      this.audio.play("tear");
      this.particles.burst(t.pos, { count: 22, color: 0xffe2b0, speed: 1.1, life: 0.8, size: 0.05, gravity: -0.6 });
    }
    // dash through porcelain
    for (const u of this.level.urns) {
      if (u.broken || c.dashT <= 0 || u.pos.distanceTo(p) > 0.85) continue;
      u.broken = true;
      u.mesh.visible = false;
      this.audio.play("shatter");
      this.rig.addTrauma(0.3);
      this.debris.shatter({
        center: u.pos.clone(),
        quat: new THREE.Quaternion(),
        half: new THREE.Vector3(0.21, 0.3, 0.21),
        count: 16,
        impact: p.clone(),
        force: 3.2,
        outer: 0xcfd4de,
        inner: 0x8a7468,
        material: this.mats.porcelain,
      });
      this.particles.burst(u.pos, { count: 30, color: 0xffd9a0, speed: 1.5, life: 1, size: 0.045, gravity: -0.4 });
      this.wick = Math.min(1, this.wick + 0.35);
      this.say("A wax tear was hidden in the porcelain. The wick drinks it.", 3);
    }
    // the waking bell
    if (c.y > 28.7 && c.y + PHYS.height > 30.05 && Math.hypot(c.x - BELL.x, c.z - BELL.z) < 1.35) {
      if (this.lampsLit >= 3) this.ringBell();
      else if (!this.bellHinted) {
        this.bellHinted = true;
        this.say("The bell is dumb until all three lamps burn.", 4);
      }
    }
  }

  private updatePlanks(dt: number) {
    const c = this.controller;
    for (const s of this.sim.planks) {
      if (!s.broken) {
        if (c.grounded && c.ground === s.collider) {
          if (s.stand === 0) this.audio.play("crack", 0.35);
          s.stand += dt;
          if (s.stand > 0.55) this.breakPlank(s, this.center());
        } else s.stand = Math.max(0, s.stand - dt * 0.6);
      } else {
        s.timer -= dt;
        const col = s.collider;
        const clear = footprint(col, c.x, c.z, { x: 0, z: 0 }) > 0.35 || Math.abs(c.y - col.top) > 1.3;
        if (s.timer <= 0 && clear) {
          s.broken = false;
          s.stand = 0;
          col.enabled = true;
        }
      }
    }
  }

  private breakPlank(s: PlankState, impact: THREE.Vector3) {
    s.broken = true;
    s.timer = 4.5;
    s.collider.enabled = false;
    const d = s.def;
    this.audio.play("crack", 1);
    this.rig.addTrauma(0.22);
    this.debris.shatter({
      center: new THREE.Vector3(d.x, d.y - d.h / 2, d.z),
      quat: new THREE.Quaternion().setFromAxisAngle(UP, d.yaw ?? 0),
      half: new THREE.Vector3(d.w / 2, d.h / 2, d.d / 2),
      count: 12,
      impact,
      force: 1.4,
      outer: 0xb48c66,
      inner: 0xe0c098,
      material: this.mats.wood,
      life: 3,
    });
    this.particles.burst(new THREE.Vector3(d.x, d.y, d.z), { count: 26, color: 0x9a806a, speed: 1.1, life: 0.9, size: 0.06, gravity: 2, spread: 1 }, false);
  }

  private lightLamp(id: string) {
    const l = this.level.lamps.find((x) => x.def.id === id);
    if (!l || l.lit) return;
    l.lit = true;
    l.light.active = true;
    this.lampsLit++;
    this.stitches = 3;
    this.wick = 1;
    const d = l.def;
    const plat = PLATFORM.get(`balcony${d.stage}`)!;
    this.checkpoint.set(lerp(d.x, plat.x, 0.8), d.y, lerp(d.z, plat.z, 0.8));
    const next = PLATFORM.get(ROUTE[ROUTE.indexOf(plat.id) + 1])!;
    this.checkpointYaw = Math.atan2(-(next.x - this.checkpoint.x), -(next.z - this.checkpoint.z));
    this.audio.play("lamp");
    this.rig.addTrauma(0.25);
    const at = new THREE.Vector3(d.x, d.y + 1.55, d.z);
    this.particles.burst(at, { count: 110, color: 0xffa24a, speed: 3.2, life: 1.6, size: 0.06, gravity: -0.3, drag: 2.5 });
    this.particles.burst(at, { count: 40, color: 0xfff0c8, speed: 1.2, life: 2.4, size: 0.04, gravity: -0.8 });
    this.say(LAMP_LINES[d.stage - 1], 5);
    this.announce(this.stage);
    if (this.lampsLit === 1) this.seam.wake();
  }

  private damage(dir: THREE.Vector3) {
    if (this.invuln > 0 || this.phase !== "playing" || this.dying > 0) return;
    this.stitches--;
    this.hurt = 0.7;
    this.invuln = 1.8;
    this.audio.play("hurt");
    this.rig.addTrauma(0.85);
    this.particles.burst(this.center(), { count: 60, color: 0xd01828, speed: 2.4, life: 1.1, size: 0.055, gravity: 2.5 });
    this.particles.burst(this.center(), { count: 25, color: 0xe8dcc8, speed: 1.6, life: 1.4, size: 0.09, gravity: 1.2 }, false);
    if (this.stitches <= 0) this.die();
    else if (dir.lengthSq() > 0) this.controller.knockback(dir.x * 4.5, 4.2, dir.z * 4.5);
  }

  private fall() {
    const c = this.controller;
    this.audio.play("splash");
    this.particles.burst(new THREE.Vector3(c.x, MERE.level, c.z), { count: 70, color: 0x3a4a6a, speed: 2.2, life: 0.9, size: 0.07, gravity: 7, up: 2.2 }, false);
    this.rig.addTrauma(0.4);
    this.stitches--;
    this.hurt = 0.5;
    if (this.stitches <= 0) {
      this.die();
      return;
    }
    const s = c.safe;
    // if the remembered ledge has since crumbled, fall back to the checkpoint
    const ground = this.sim.collision.ground(s.x, s.z, s.y + 0.1, s.y - 0.4, 0.05);
    this.respawnPending = ground ? new THREE.Vector3(s.x, s.y, s.z) : this.checkpoint.clone();
    this.fadeHold = 0.45;
    this.invuln = 1.5;
  }

  private die() {
    this.stitches = 0;
    this.deaths++;
    this.dying = 1.7;
    this.controller.vx = this.controller.vz = 0;
    this.audio.play("death");
    if (this.controller.y < MERE.level) this.controller.teleport(this.controller.safe.x, this.controller.safe.y, this.controller.safe.z);
  }

  // ── the Seamstress ───────────────────────────────────────────────────
  private stepEnemy(dt: number) {
    const c = this.controller;
    const active = this.phase === "playing";
    const ctx: SeamContext = {
      player: this.center(),
      playerVel: new THREE.Vector3(c.vx, c.vy * 0.4, c.vz),
      stage: this.stage,
      sheltered: this.sheltered || !active,
      alive: active && this.dying <= 0 && !this.respawnPending && this.invuln <= 0.4,
      collision: this.sim.collision,
      adaFace: this.room.adaFace,
    };
    const events: SeamEvent[] = [];
    this.seam.step(dt, ctx, events);
    this.seen = active && this.seam.visibleEye && this.seam.state !== "dormant";
    for (const e of events) {
      if (e.type === "alert") {
        this.audio.play("alert");
        this.rig.addTrauma(0.35);
        if (this.lampsLit === 1) this.say("She sees you. Break her gaze, or reach lamplight.", 4);
      } else if (e.type === "telegraph") this.audio.play("telegraph");
      else if (e.type === "step") {
        const d = e.pos.distanceTo(ctx.player);
        if (d < 16) {
          const local = e.pos.clone().applyMatrix4(this.rig.camera.matrixWorldInverse);
          this.audio.play("needle", clamp(1 - d / 16, 0, 1), clamp(local.x / 8, -1, 1));
          if (d < 5) this.rig.addTrauma(0.09);
        }
        this.particles.burst(e.pos, { count: 4, color: 0x8a8096, speed: 0.6, life: 0.6, size: 0.06, gravity: 2 }, false);
      } else if (e.type === "strike") {
        const d = e.pos.distanceTo(ctx.player);
        this.audio.play("strike", clamp(1.2 - d / 20, 0.3, 1));
        this.rig.addTrauma(e.hit ? 0.8 : clamp(0.55 - d * 0.08, 0.1, 0.45));
        this.particles.burst(e.pos, { count: 36, color: 0xff3040, speed: 2.6, life: 0.6, size: 0.04, gravity: 4 });
        this.particles.burst(e.pos, { count: 16, color: 0x9a90a0, speed: 1.5, life: 0.8, size: 0.08, gravity: 3 }, false);
        for (const s of this.sim.planks) {
          if (!s.broken && boundRadius(s.collider) + 0.5 > Math.hypot(s.def.x - e.pos.x, s.def.z - e.pos.z) && Math.abs(s.def.y - e.pos.y) < 1) this.breakPlank(s, e.pos);
        }
        if (e.hit) this.damage(e.dir.clone().setY(0).normalize());
      } else if (e.type === "shatter") {
        this.audio.play("shatter", 1);
        this.rig.addTrauma(0.9);
        this.debris.shatter({
          center: e.pos,
          quat: e.quat,
          half: new THREE.Vector3(0.43, 0.56, 0.2),
          count: 30,
          impact: e.pos.clone().add(new THREE.Vector3(0, 0, 0.1).applyQuaternion(e.quat)),
          force: 4.5,
          outer: 0xf0e8e0,
          inner: 0x3a1a20,
          material: this.mats.porcelain,
          life: 8,
          gravity: 2.2,
        });
        // her needle legs come apart and drift down
        for (const limb of e.limbs) {
          this.debris.shatter({
            center: limb,
            quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3)),
            half: new THREE.Vector3(0.05, 0.75, 0.05),
            count: 3,
            impact: limb.clone(),
            force: 1.4,
            outer: 0xb8bccb,
            inner: 0x50505c,
            material: this.mats.brass,
            life: 8,
            gravity: 2.6,
          });
        }
        this.particles.burst(e.pos, { count: 260, color: 0xc0182a, speed: 5, life: 2.4, size: 0.07, gravity: 1.4, drag: 1.4 });
        this.particles.burst(e.pos, { count: 200, color: 0x1a1018, speed: 3.5, life: 2.8, size: 0.14, gravity: 1, drag: 1.2 }, false);
        this.say("The porcelain breaks. The thread goes slack.", 4);
      }
    }
  }

  // ── cinematics ───────────────────────────────────────────────────────
  private intro(dt: number) {
    const before = this.introT;
    this.introT += dt;
    const cue = (t: number) => before <= t && this.introT > t;
    if (cue(0.2)) this.say("Forty nights, and Ada has not woken.", 3.4);
    if (cue(3.8)) this.say("Mother Needle is sewing her dreams shut.", 3.4);
    if (cue(7.4)) this.say("You are Wisp, sewn from the hem of Ada's nightgown. Carry the last flame up the tower.", 4.5);
    if (this.introT >= 12) {
      this.setPhase("playing");
      this.say("WASD to walk · Space to leap · Shift to dash · V to see through her button eyes", 6);
      this.announce(1);
      this.input.requestLock();
    }
  }

  private finale(dt: number) {
    const before = this.finaleT;
    this.finaleT += dt;
    const t = this.finaleT;
    const cue = (at: number) => before <= at && t > at;
    this.dawn = smoothstep(4.2, 9.5, t);
    this.wake = smoothstep(5, 11.5, t);
    if (cue(0.6)) this.say("Ada—", 2.5);
    if (cue(4.6) && this.finaleCues === 0) {
      this.finaleCues++;
      this.audio.play("dawn");
      this.say("Dawn comes through the window. The seam falls open.", 4.5);
    }
    if (cue(9.4)) this.say("Ada wakes.", 4);
    if (cue(7.0) && this.lampsLit >= 3) this.level.bellVel += 0.8;
    if (t >= 13.5) this.setPhase("won");
  }

  private ringBell() {
    this.setPhase("finale");
    this.finaleT = 0;
    this.finaleCues = 0;
    this.level.bellVel = 2.4;
    this.audio.play("bell");
    this.rig.addTrauma(1);
    this.seam.unravel();
    const at = new THREE.Vector3(BELL.x, 30.2, BELL.z);
    this.particles.burst(at, { count: 160, color: 0xffd890, speed: 6, life: 2, size: 0.06, gravity: 0, drag: 1.8 });
  }

  private cinematicCamera(keys: { t: number; pos: THREE.Vector3; look: THREE.Vector3 }[], t: number, blendToRig = 0) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const u = smoothstep(a.t, b.t, t);
    const k0 = keys[Math.max(0, i - 1)];
    const k3 = keys[Math.min(keys.length - 1, i + 2)];
    const cr = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3) => {
      const out = new THREE.Vector3();
      const u2 = u * u;
      const u3 = u2 * u;
      for (const ax of ["x", "y", "z"] as const) {
        out[ax] = 0.5 * (2 * p1[ax] + (p2[ax] - p0[ax]) * u + (2 * p0[ax] - 5 * p1[ax] + 4 * p2[ax] - p3[ax]) * u2 + (3 * p1[ax] - p0[ax] - 3 * p2[ax] + p3[ax]) * u3);
      }
      return out;
    };
    const cam = this.rig.camera;
    const rigPos = cam.position.clone();
    const rigQuat = cam.quaternion.clone();
    const pos = cr(k0.pos, a.pos, b.pos, k3.pos);
    const look = cr(k0.look, a.look, b.look, k3.look);
    cam.position.copy(pos);
    cam.lookAt(look);
    if (blendToRig > 0) {
      cam.position.lerp(rigPos, blendToRig);
      cam.quaternion.slerp(rigQuat, blendToRig);
    }
    cam.updateMatrixWorld(true);
    this.cinematicLook.copy(look).lerp(this.center(), blendToRig);
    this.rig.focus = damp(this.rig.focus, cam.position.distanceTo(this.cinematicLook), 5, 1 / 60);
  }

  private updateCamera(dt: number, stepped: boolean) {
    const focusables: Focusable[] = [{ center: this.seam.bodyPos, radius: 1.4 }];
    if (this.rig.blend < 0.6) focusables.push({ center: this.center(), radius: 0.55 });
    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.rig.update(dt, this.subject(), this.sim.collision, stepped, focusables, aspect, !this.input.locked || this.input.active);
    const cam = this.rig.camera;
    const set = (fov: number) => {
      cam.fov = aspect < 1.25 ? (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * Math.min(1.55, 1.25 / aspect)) * 180) / Math.PI : fov;
      cam.updateProjectionMatrix();
    };
    if (this.phase === "title") {
      const a = this.time * 0.055 + 0.55;
      const r = 27 + Math.sin(this.time * 0.11) * 3;
      cam.position.set(Math.sin(a) * r, 13 + Math.sin(this.time * 0.07) * 5, Math.cos(a) * r);
      cam.lookAt(0, 9.5, 0);
      cam.updateMatrixWorld(true);
      this.cinematicLook.set(Math.sin(a) * 4, 9.5, Math.cos(a) * 4);
      this.rig.focus = cam.position.distanceTo(this.cinematicLook);
      set(46);
    } else if (this.phase === "intro") {
      const ada = this.room.adaFace;
      const seam = this.seam.bodyPos;
      const toTable = ada.clone().multiplyScalar(-1).setY(0).normalize();
      const keys = [
        { t: 0, pos: ada.clone().addScaledVector(toTable, 17).add(new THREE.Vector3(0, 7, 3)), look: ada.clone() },
        { t: 3.4, pos: ada.clone().addScaledVector(toTable, 13).add(new THREE.Vector3(0, 6, 1)), look: ada.clone() },
        { t: 5.2, pos: seam.clone().add(new THREE.Vector3(-4, 6, -11)), look: seam.clone() },
        { t: 7.4, pos: seam.clone().add(new THREE.Vector3(3, 1, -9)), look: seam.clone().add(new THREE.Vector3(0, -1, 0)) },
        { t: 9.6, pos: new THREE.Vector3(15, 9, 31), look: new THREE.Vector3(0, 5, 6) },
        { t: 12, pos: new THREE.Vector3(1.5, 3.2, 28.5), look: new THREE.Vector3(0, 1.4, 19) },
      ];
      if (this.introT < 12) this.cinematicCamera(keys, this.introT, smoothstep(10, 12, this.introT));
      set(this.introT > 10 ? cam.fov : 40);
    } else if (this.phase === "finale" || this.phase === "won") {
      const ada = this.room.adaFace;
      const toTable = ada.clone().multiplyScalar(-1).setY(0).normalize();
      const seam = this.seam.bodyPos.clone();
      const orbit = (ang: number, r: number, y: number) => new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r);
      const sa = Math.atan2(seam.x, seam.z);
      const keys = [
        { t: 0, pos: orbit(sa + 0.7, 13, 33), look: new THREE.Vector3(0, 30, 0) },
        { t: 2.6, pos: orbit(sa + 0.35, 14, seam.y + 3), look: seam.clone() },
        { t: 5, pos: orbit(sa - 0.2, 19, seam.y + 5), look: seam.clone() },
        { t: 8, pos: ada.clone().addScaledVector(toTable, 36).add(new THREE.Vector3(0, 22, 14)), look: ada.clone().lerp(new THREE.Vector3(0, 20, 0), 0.5) },
        { t: 11, pos: ada.clone().addScaledVector(toTable, 13).add(new THREE.Vector3(0, 5.5, 2)), look: ada.clone() },
        { t: 14, pos: ada.clone().addScaledVector(toTable, 11.5).add(new THREE.Vector3(0, 5, 1)), look: ada.clone() },
      ];
      this.cinematicCamera(keys, Math.min(14, this.finaleT), 0);
      set(40);
    }
  }

  // ── presentation ─────────────────────────────────────────────────────
  private animate(dt: number, sm: number, stepped: boolean, input: InputFrame) {
    const c = this.controller;
    this.level.update(dt, this.time, sm);
    this.room.update(sm, this.wake);
    this.debris.update();

    // fade recovers unless we are dying or respawning
    if (!this.respawnPending && this.dying <= 0 && this.phase !== "dead") this.fade = Math.max(0, this.fade - dt * 1.8);

    const nearest = this.level.lamps.find((l) => !l.lit && Math.abs(l.def.y - c.y) < 5);
    const lookTarget = this.seam.state === "hunt" || this.seam.state === "stalk" ? this.seam.bodyPos : nearest ? new THREE.Vector3(nearest.def.x, nearest.def.y + 1.5, nearest.def.z) : null;
    const wind = new THREE.Vector3(Math.sin(this.time * 0.7) * 2.2 - c.vx * 1.6, Math.max(0, -c.vy) * 1.4, Math.cos(this.time * 0.53) * 1.8 - c.vz * 1.6);
    const state: DollState = {
      x: c.x,
      y: c.y,
      z: c.z,
      heading: c.heading,
      speed: Math.hypot(c.vx, c.vz),
      vy: c.vy,
      grounded: c.grounded,
      dashing: c.dashT > 0,
      landTimer: c.landTimer,
      dead: this.dying > 0 || this.phase === "dead",
      hurt: this.hurt,
      wind,
      lookTarget: this.phase === "playing" || this.phase === "title" ? lookTarget : null,
      groundAt: (x, z, y) => this.sim.collision.ground(x, z, y + 0.3, y - 0.3, 0.02)?.y ?? null,
    };
    this.doll.update(dt, state, stepped);
    this.doll.root.visible = this.doll.world.visible = !this.respawnPending;
    if (this.invuln > 0 && this.dying <= 0 && this.phase === "playing" && this.invuln < 1.8) this.doll.root.visible = Math.floor(this.time * 12) % 2 === 0 || this.invuln < 0.2;

    this.updateCamera(dt, stepped);
    const cam = this.rig.camera;
    const fp = this.rig.blend > 0.6 && (this.phase === "playing" || this.phase === "paused" || this.phase === "dead");
    this.doll.setFirstPerson(fp);
    this.viewmodel.group.visible = fp;
    const flicker = 0.88 + noise3(this.time * 9, 0.5, 0) * 0.24 - (this.wick < 0.25 && noise3(this.time * 23, 3, 0) > 0.62 ? 0.45 : 0);
    const power = clamp(0.18 + this.wick * 0.82, 0, 1);
    if (fp) {
      const local = new THREE.Vector3(c.vx, c.vy, c.vz).applyQuaternion(cam.quaternion.clone().invert());
      this.viewmodel.update(dt, input.lookDX, input.lookDY, local, c.grounded, power, cam.aspect, stepped);
      this.viewmodel.lanternWorld(this.lanternWorld);
    } else this.lanternWorld.copy(this.doll.lanternPos);
    this.doll.setFlame(power);
    this.lantern.position.copy(this.lanternWorld);
    this.lantern.intensity = (0.7 + 4.4 * power) * flicker * (this.respawnPending ? 0 : 1);

    this.updateLights(dt);
    this.particles.update(this.time, cam, this.renderer.getDrawingBufferSize(new THREE.Vector2()).y, this.lanternWorld, this.lantern.intensity / 5);
    const gather = this.level.lamps.find((l) => l.lit && Math.abs(l.def.y - c.y) < 6);
    const gatherAt = gather ? gather.light.pos : new THREE.Vector3(Math.sin(sm * 0.2) * 8, c.y + 3, Math.cos(sm * 0.2) * 8);
    this.moths.update(this.renderer, dt, this.time, this.lanternWorld, gatherAt, this.center(), this.lantern.intensity / 5);

    // dread
    let target = 0;
    if (this.phase === "playing") {
      const d = this.seam.bodyPos.distanceTo(this.center());
      if (this.seam.state === "hunt") target = 1;
      else if (this.seam.state === "stalk") target = Math.max(this.seam.suspicion * 0.85, clamp(1 - (d - 3) / 9, 0, 0.45));
      if (this.wick < 0.25) target = Math.max(target, 0.65);
      if (this.stitches === 1) target = Math.max(target, 0.5);
      if (this.sheltered) target *= 0.3;
    }
    this.dread = damp(this.dread, target, 2, dt);
    this.audio.update({ dread: this.dread, hunted: this.seam.state === "hunt" && this.phase === "playing", playing: this.phase === "playing", height: c.y, dawn: this.dawn });
  }

  private updateLights(dt: number) {
    const focus = this.phase === "title" || this.phase === "intro" || this.phase === "finale" || this.phase === "won" ? this.cinematicLook : this.center();
    const candidates = this.level.lights
      .filter((l) => l.active)
      .map((l) => ({ l, s: l.pos.distanceToSquared(focus) / (l.priority * l.priority) }))
      .sort((a, b) => a.s - b.s)
      .slice(0, this.pool.length)
      .map((e) => e.l);
    const assigned = new Set(this.pool.map((p) => p.src));
    const pending = candidates.filter((l) => !assigned.has(l));
    for (const slot of this.pool) {
      if (slot.src && !candidates.includes(slot.src)) {
        slot.fade -= dt * 3.5;
        if (slot.fade <= 0) slot.src = null;
      }
      if (!slot.src && pending.length) {
        slot.src = pending.shift()!;
        slot.fade = 0;
      }
      const s = slot.src;
      if (!s) {
        slot.light.intensity = 0;
        continue;
      }
      if (candidates.includes(s)) slot.fade = Math.min(1, slot.fade + dt * 3);
      slot.light.position.copy(s.pos);
      slot.light.color.copy(s.color);
      slot.light.distance = s.range;
      slot.light.intensity = s.active ? s.intensity * slot.fade * (0.86 + noise3(this.time * 7, s.seed, 1) * 0.28) : 0;
    }

    // moonlight follows the action with a texel-snapped shadow frustum
    const f = focus.clone();
    const right = new THREE.Vector3().crossVectors(UP, MOON_DIR).normalize();
    const up = new THREE.Vector3().crossVectors(MOON_DIR, right);
    const span = this.phase === "title" || this.phase === "finale" || this.phase === "intro" ? 26 : 14;
    if (this.moon.shadow.camera.right !== span) {
      const sc = this.moon.shadow.camera;
      sc.left = sc.bottom = -span;
      sc.right = sc.top = span;
      sc.updateProjectionMatrix();
    }
    if (span > 14) f.set(0, 12, 4);
    const texel = (span * 2) / this.moon.shadow.mapSize.x;
    const snap = (axis: THREE.Vector3) => {
      const v = f.dot(axis);
      f.addScaledVector(axis, Math.round(v / texel) * texel - v);
    };
    snap(right);
    snap(up);
    this.moon.target.position.copy(f);
    this.moon.position.copy(f).addScaledVector(MOON_DIR, 50);

    // dawn
    const night = kelvinColor(8600);
    const morning = kelvinColor(3600);
    this.moon.color.copy(night).lerp(morning, this.dawn);
    this.moon.intensity = lerp(2.3, 3.6, this.dawn);
    this.hemi.intensity = lerp(0.45, 0.95, this.dawn);
    this.hemi.color.copy(kelvinColor(11000)).lerp(kelvinColor(4800), this.dawn);
    this.fill.intensity = lerp(0.55, 0.9, this.dawn);
    this.fill.color.copy(kelvinColor(7200)).lerp(kelvinColor(4000), this.dawn);
    // the fill travels with the camera so the near side of the set always reads
    const toCam = this.rig.camera.position.clone().sub(focus).setY(0).normalize();
    this.fill.target.position.copy(focus);
    this.fill.position.copy(focus).addScaledVector(toCam, 10).add(new THREE.Vector3(toCam.z * 5, 7, -toCam.x * 5));
  }

  private render() {
    if (!this.post) return;
    const p = this.post_params;
    const cam = this.rig.camera;
    p.time = this.time;
    p.focus = this.rig.focus;
    p.focalLength = this.phase === "title" || this.phase === "intro" || this.phase === "finale" || this.phase === "won" ? 50 : this.rig.focalLength;
    p.fNumber = this.phase === "title" ? 1.6 : this.rig.fNumber;
    p.dread = this.dread;
    p.hurt = clamp(this.hurt / 0.6, 0, 1);
    p.fade = this.fade;
    p.exposure = this.phase === "title" ? 2.2 : 1.6;
    p.bloom = 0.14 + this.dawn * 0.06;
    p.fogColor.setRGB(0.012, 0.022, 0.05).lerp(new THREE.Color(0.11, 0.075, 0.06), this.dawn);
    p.fogDensity = 0.011;
    p.moonColor.copy(this.moon.color).multiplyScalar(0.085 + this.dawn * 0.09);
    p.lightPos[0].copy(this.lantern.position);
    p.lightColor[0].copy(this.lantern.color).multiplyScalar(this.lantern.intensity * 0.022);
    for (let i = 0; i < 5; i++) {
      const l = this.pool[i].light;
      p.lightPos[i + 1].copy(l.position);
      p.lightColor[i + 1].copy(l.color).multiplyScalar(l.intensity * 0.035);
    }
    const seamOn = this.seam.state === "stalk" || this.seam.state === "hunt" || this.seam.state === "unravel";
    p.spotPos.copy(this.seam.eyePos);
    p.spotDir.copy(this.seam.gazeDir);
    p.spotColor.copy(this.seam.gazeColor).multiplyScalar(seamOn ? (this.seam.state === "hunt" ? 0.55 : 0.3) : 0);
    p.spotCos = Math.cos(this.seam.spot.angle);
    this.post.render(this.scene, cam, p);
  }

  private kelvinAt() {
    // light-meter: mired-weighted mix of what is actually falling on Wisp
    const p = this.center();
    let w = 0;
    let m = 0;
    const add = (k: number, weight: number) => {
      w += weight;
      m += (1e6 / k) * weight;
    };
    add(1950, this.lantern.intensity / (1 + p.distanceToSquared(this.lantern.position) * 2));
    add(lerp(8600, 3600, this.dawn), 1.2);
    for (const s of this.pool) if (s.src) add(s.src.priority > 2 ? 2250 : 1850, s.light.intensity / (1 + p.distanceToSquared(s.light.position)));
    if (this.seen) add(this.seam.state === "hunt" ? 1100 : 11000, 2.5);
    return Math.round(1e6 / (m / Math.max(w, 1e-4)) / 50) * 50;
  }

  private emitHud() {
    if (!this.level) return;
    const c = this.controller;
    let threat: HudState["threat"] = null;
    if (this.phase === "playing" && (this.seam.state === "hunt" || (this.seam.state === "stalk" && this.seam.suspicion > 0.2))) {
      const cam = this.rig.camera;
      const v = this.seam.bodyPos.clone().applyMatrix4(cam.matrixWorldInverse);
      const ndc = this.seam.bodyPos.clone().project(cam);
      const onScreen = v.z < 0 && Math.abs(ndc.x) < 0.85 && Math.abs(ndc.y) < 0.85;
      threat = { angle: Math.atan2(v.y, v.x), onScreen };
    }
    this.cb.onHud({
      stage: this.stage,
      stageName: STAGES[this.stage - 1],
      objective: OBJECTIVES[this.stage - 1],
      stitches: this.stitches,
      wick: this.wick,
      dashReady: c.dashCd <= 0 && (c.grounded || c.airDash),
      buttons: this.buttons,
      totalButtons: BUTTONS.length,
      lamps: this.lampsLit,
      camera: this.rig.mode,
      focal: Math.round(this.rig.focalLength),
      fNumber: Math.round(this.rig.fNumber * 10) / 10,
      focusCm: Math.round(this.rig.focus * 10),
      frame: this.frame,
      kelvin: this.kelvinAt(),
      suspicion: this.seam.suspicion,
      dread: this.dread,
      hunted: this.seam.state === "hunt",
      seen: this.seen,
      sheltered: this.sheltered,
      threat,
      subtitle: this.subtitle,
      banner: this.banner,
      elapsed: this.elapsed,
      deaths: this.deaths,
      height: Math.max(0, Math.round(c.y * 10)),
      quality: this.quality.name,
      muted: this.audio.muted,
      locked: this.input.locked,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    this.input.detach();
    this.audio.dispose();
    this.post?.dispose();
    this.moths?.dispose();
    this.renderer.dispose();
  }
}
