import * as THREE from "three";
import { rng } from "../core/math";
import { AO, AO_BLUR, COMP, DOF, DOF_HALF, DOWN, FILM, FOG, GATE, UP } from "./shaders";
import { Blit, FS_VERT } from "./textures";
import { shared } from "./materials";
import type { Quality } from "./quality";

/** height of a 15-perf 65mm frame, millimetres */
export const GATE_MM = 52.63;
/** the set is a miniature: one world unit is ten centimetres on the table */
export const UNIT_MM = 100;

export interface FogLook {
  /** uniform and ground-hugging extinction per unit */
  air: number;
  ground: number;
  base: number;
  falloff: number;
  noise: number;
  g: number;
  far: number;
  sky: number;
  ambient: number;
  sun: number;
  albedo: THREE.Color;
}

export interface Look {
  exposure: number;
  bloom: number;
  halation: number;
  vignette: number;
  grain: number;
  ao: number;
  lut: THREE.Data3DTexture;
  fog: FogLook;
}

export interface Frame {
  time: number;
  tick24: number;
  tick12: number;
  tick8: number;
  focus: number;
  focal: number;
  fstop: number;
  inset: [number, number, number, number];
  hum: number;
  flicker: number;
  flash: THREE.Vector3;
}

export interface LampSlot {
  p: THREE.Vector3;
  c: THREE.Color;
  r: number;
}
export interface Column {
  p: THREE.Vector3;
  r: number;
  h: number;
  d: number;
}

function noiseVolume() {
  const N = 32,
    r = rng(4242);
  const mkGrid = (n: number) => Float32Array.from({ length: n * n * n }, () => r());
  const oct = [4, 8, 16].map((n) => ({ n, g: mkGrid(n) }));
  const at = (g: Float32Array, n: number, x: number, y: number, z: number) => g[(x % n) + n * ((y % n) + n * (z % n))];
  const data = new Uint8Array(N * N * N);
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let z = 0, i = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++, i++) {
        let s = 0,
          a = 0.55,
          w = 0;
        for (const { n, g } of oct) {
          const fx = (x / N) * n,
            fy = (y / N) * n,
            fz = (z / N) * n;
          const X = Math.floor(fx),
            Y = Math.floor(fy),
            Z = Math.floor(fz),
            u = sm(fx - X),
            v = sm(fy - Y),
            t = sm(fz - Z);
          let q = 0;
          for (let c = 0; c < 8; c++) q += at(g, n, X + (c & 1), Y + ((c >> 1) & 1), Z + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? t : 1 - t);
          s += q * a;
          w += a;
          a *= 0.5;
        }
        data[i] = Math.round((s / w) * 255);
      }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const V2 = (x = 0, y = 0) => ({ value: new THREE.Vector2(x, y) });

export class Pipeline {
  private blit = new Blit();
  private scene!: THREE.WebGLRenderTarget;
  private ao!: THREE.WebGLRenderTarget;
  private aoB!: THREE.WebGLRenderTarget;
  private fog!: THREE.WebGLRenderTarget;
  private comp!: THREE.WebGLRenderTarget;
  private half!: THREE.WebGLRenderTarget;
  private dof!: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private ldr!: THREE.WebGLRenderTarget;
  private m: Record<"ao" | "aoBlur" | "fog" | "comp" | "half" | "dof" | "down" | "up" | "film" | "gate", THREE.ShaderMaterial>;
  private w = 0;
  private h = 0;
  private css = new THREE.Vector2(1, 1);
  scale: number;
  paper = new THREE.Color(1, 1, 1);

  constructor(
    private r: THREE.WebGLRenderer,
    private q: Quality,
  ) {
    this.scale = q.scale;
    const mk = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const t = () => ({ value: null as THREE.Texture | null });
    const f = (v = 0) => ({ value: v });
    const mat = () => ({ value: new THREE.Matrix4() });
    const v3 = () => ({ value: new THREE.Vector3() });
    const v4 = () => ({ value: new THREE.Vector4() });
    this.m = {
      ao: mk(AO, { tDepth: t(), uProj: mat(), uPI: mat(), uRes: V2(), uTaps: f(q.ao), uRad: f(0.75), uGain: f(1.15), uSeed: f() }),
      aoBlur: mk(AO_BLUR, { tSrc: t(), tDepth: t(), uPx: V2(), uNF: V2() }),
      fog: mk(FOG, {
        ...shared,
        tDepth: t(),
        tShadow: t(),
        tNoise: { value: noiseVolume() },
        uPI: mat(),
        uVI: mat(),
        uShM: mat(),
        uCam: v3(),
        uSunDir: v3(),
        uSunCol: v3(),
        uFogC: v3(),
        uFogA: v4(),
        uFogB: v4(),
        uAmb: f(1),
        uT: f(),
        uSeed: f(),
        uSteps: f(q.fogSteps),
        uLamp: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
        uLampC: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
        uCol: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
        uColB: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
      }),
      comp: mk(COMP, { tCol: t(), tDepth: t(), tAO: t(), tFog: t(), uFogPx: V2(), uNF: V2(), uAoAmt: f(), uFocus: f(4), uCocK: f(), uMaxN: f(), uMaxF: f() }),
      half: mk(DOF_HALF, { tC: t(), uPx: V2() }),
      dof: mk(DOF, { tH: t(), uPx: V2(), uTaps: f(q.dofTaps), uR: f(10), uAspect: f(1), uSeed: f() }),
      down: mk(DOWN, { tSrc: t(), uPx: V2() }),
      up: mk(UP, { tSrc: t(), tAdd: t(), uPx: V2(), uMix: f(0.6) }),
      film: mk(FILM, {
        tC: t(),
        tDof: t(),
        tBloom: t(),
        tHal: t(),
        tLut: t(),
        uHalfPx: V2(),
        uExp: f(1),
        uBloom: f(0.06),
        uHal: f(0.1),
        uVig: f(0.5),
        uTan: f(0.5),
        uAspect: f(1),
        uFlash: v3(),
      }),
      gate: mk(GATE, {
        tF: t(),
        uPx: V2(),
        uCss: V2(1, 1),
        uInset: v4(),
        uRound: f(16),
        uHum: f(),
        uGrain: f(0.05),
        uTick: f(),
        uTick8: f(),
        uTime: f(),
        uCA: f(0.012),
        uDpr: f(1),
        uPaper: v3(),
      }),
    };
  }

  setQuality(q: Quality) {
    this.q = q;
    this.scale = Math.min(this.scale, q.scale);
    this.m.ao.uniforms.uTaps.value = q.ao;
    this.m.fog.uniforms.uSteps.value = q.fogSteps;
    this.m.dof.uniforms.uTaps.value = q.dofTaps;
    this.alloc();
  }

  resize(cssW: number, cssH: number, scale = this.scale) {
    this.css.set(cssW, cssH);
    this.scale = scale;
    this.alloc();
  }

  private alloc() {
    const W = Math.max(16, Math.round(this.css.x * this.scale)),
      H = Math.max(16, Math.round(this.css.y * this.scale));
    this.free();
    this.w = W;
    this.h = H;
    const hdr = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false } as const;
    this.scene = new THREE.WebGLRenderTarget(W, H, { ...hdr, depthBuffer: true, samples: this.q.msaa });
    const dt = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.scene.depthTexture = dt;
    const hw = Math.ceil(W / 2),
      hh = Math.ceil(H / 2);
    const byte = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.ao = new THREE.WebGLRenderTarget(hw, hh, byte);
    this.aoB = new THREE.WebGLRenderTarget(hw, hh, byte);
    this.fog = new THREE.WebGLRenderTarget(Math.ceil(W * this.q.fogScale), Math.ceil(H * this.q.fogScale), hdr);
    this.comp = new THREE.WebGLRenderTarget(W, H, hdr);
    this.half = new THREE.WebGLRenderTarget(hw, hh, hdr);
    this.dof = new THREE.WebGLRenderTarget(hw, hh, hdr);
    this.ldr = new THREE.WebGLRenderTarget(W, H, byte);
    this.down = [];
    this.up = [];
    for (let i = 1; i <= 5; i++) {
      const w = Math.max(2, W >> i),
        h = Math.max(2, H >> i);
      this.down.push(new THREE.WebGLRenderTarget(w, h, hdr));
      if (i < 5) this.up.push(new THREE.WebGLRenderTarget(w, h, hdr));
    }
  }

  private free() {
    if (!this.scene) return;
    this.scene.depthTexture?.dispose();
    [this.scene, this.ao, this.aoB, this.fog, this.comp, this.half, this.dof, this.ldr, ...this.down, ...this.up].forEach((t) => t.dispose());
  }

  /** px radius of the blur disc for a point at infinity; the thin lens equation in millimetres */
  private cocScale(focus: number, focal: number, N: number) {
    const s = Math.max(focus * UNIT_MM, focal * 1.6);
    return ((focal * focal) / (N * (s - focal)) / GATE_MM) * this.h * 0.5;
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, sun: THREE.DirectionalLight, look: Look, fr: Frame, lamps: LampSlot[], cols: Column[]) {
    const r = this.r,
      b = this.blit,
      m = this.m;
    const depth = this.scene.depthTexture;
    r.setRenderTarget(this.scene);
    r.clear(true, true, false);
    r.render(scene, cam);

    const nf = [cam.near, cam.far] as const;
    if (this.q.ao > 0 && look.ao > 0) {
      const u = m.ao.uniforms;
      u.tDepth.value = depth;
      u.uProj.value.copy(cam.projectionMatrix);
      u.uPI.value.copy(cam.projectionMatrixInverse);
      u.uRes.value.set(this.ao.width, this.ao.height);
      u.uSeed.value = fr.tick12 % 8;
      b.run(r, m.ao, this.ao);
      const v = m.aoBlur.uniforms;
      v.tSrc.value = this.ao.texture;
      v.tDepth.value = depth;
      v.uPx.value.set(1 / this.ao.width, 1 / this.ao.height);
      v.uNF.value.set(...nf);
      b.run(r, m.aoBlur, this.aoB);
    }

    {
      const u = m.fog.uniforms,
        f = look.fog;
      u.tDepth.value = depth;
      u.tShadow.value = sun.shadow.map?.texture ?? null;
      u.uShM.value.copy(sun.shadow.matrix);
      u.uPI.value.copy(cam.projectionMatrixInverse);
      u.uVI.value.copy(cam.matrixWorld);
      u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
      u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
      u.uSunCol.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.shadow.map ? sun.intensity * f.sun : 0);
      u.uFogC.value.set(f.albedo.r, f.albedo.g, f.albedo.b);
      u.uFogA.value.set(f.air, f.ground, f.base, f.falloff);
      u.uFogB.value.set(f.noise, f.g, f.far, f.sky);
      u.uAmb.value = f.ambient;
      u.uT.value = fr.tick8 / 8;
      u.uSeed.value = fr.tick12 % 16;
      for (let i = 0; i < 6; i++) {
        const l = lamps[i];
        if (l) {
          u.uLamp.value[i].set(l.p.x, l.p.y, l.p.z, l.r);
          u.uLampC.value[i].set(l.c.r, l.c.g, l.c.b);
        } else u.uLamp.value[i].set(0, 0, 0, 0);
      }
      for (let i = 0; i < 4; i++) {
        const c = cols[i];
        if (c) {
          u.uCol.value[i].set(c.p.x, c.p.y, c.p.z, c.r);
          u.uColB.value[i].set(c.h, c.d, 0, 0);
        } else u.uCol.value[i].set(0, 0, 0, 0);
      }
      b.run(r, m.fog, this.fog);
    }

    const K = this.cocScale(fr.focus, fr.focal, fr.fstop),
      maxN = this.h * 0.024,
      maxF = this.h * 0.0165;
    {
      const u = m.comp.uniforms;
      u.tCol.value = this.scene.texture;
      u.tDepth.value = depth;
      u.tAO.value = this.aoB.texture;
      u.tFog.value = this.fog.texture;
      u.uFogPx.value.set(1 / this.fog.width, 1 / this.fog.height);
      u.uNF.value.set(...nf);
      u.uAoAmt.value = this.q.ao > 0 ? look.ao : 0;
      u.uFocus.value = fr.focus;
      u.uCocK.value = K;
      u.uMaxN.value = maxN;
      u.uMaxF.value = maxF;
      b.run(r, m.comp, this.comp);
    }
    {
      m.half.uniforms.tC.value = this.comp.texture;
      m.half.uniforms.uPx.value.set(1 / this.w, 1 / this.h);
      b.run(r, m.half, this.half);
      const u = m.dof.uniforms;
      u.tH.value = this.half.texture;
      u.uPx.value.set(1 / this.half.width, 1 / this.half.height);
      u.uR.value = Math.max(maxN, maxF) * 0.5;
      u.uAspect.value = this.w / this.h;
      u.uSeed.value = fr.tick12 % 16;
      b.run(r, m.dof, this.dof);
    }
    {
      let src = this.dof.texture as THREE.Texture;
      for (const d of this.down) {
        m.down.uniforms.tSrc.value = src;
        m.down.uniforms.uPx.value.set(0.5 / d.width, 0.5 / d.height);
        b.run(r, m.down, d);
        src = d.texture;
      }
      for (let i = this.up.length - 1; i >= 0; i--) {
        const t = this.up[i];
        m.up.uniforms.tSrc.value = src;
        m.up.uniforms.tAdd.value = this.down[i].texture;
        m.up.uniforms.uPx.value.set(0.5 / t.width, 0.5 / t.height);
        m.up.uniforms.uMix.value = 0.62;
        b.run(r, m.up, t);
        src = t.texture;
      }
    }
    {
      const u = m.film.uniforms;
      u.tC.value = this.comp.texture;
      u.tDof.value = this.dof.texture;
      u.tBloom.value = this.up[0].texture;
      u.tHal.value = this.up[1].texture;
      u.tLut.value = look.lut;
      u.uHalfPx.value.set(1 / this.dof.width, 1 / this.dof.height);
      u.uExp.value = look.exposure * fr.flicker;
      u.uBloom.value = look.bloom;
      u.uHal.value = look.halation;
      u.uVig.value = look.vignette;
      u.uTan.value = Math.tan((cam.fov * Math.PI) / 360);
      u.uAspect.value = cam.aspect;
      u.uFlash.value.copy(fr.flash);
      b.run(r, m.film, this.ldr);
    }
    {
      const u = m.gate.uniforms;
      u.tF.value = this.ldr.texture;
      u.uPx.value.set(1 / this.w, 1 / this.h);
      u.uCss.value.copy(this.css);
      u.uInset.value.set(...fr.inset);
      u.uHum.value = fr.hum;
      u.uGrain.value = look.grain;
      u.uTick.value = fr.tick24 % 512;
      u.uTick8.value = fr.tick8 % 256;
      u.uTime.value = fr.time % 600;
      u.uDpr.value = r.getPixelRatio();
      b.run(r, m.gate, null);
    }
  }

  get resolution() {
    return [this.w, this.h] as const;
  }
  dispose() {
    this.free();
    Object.values(this.m).forEach((x) => x.dispose());
  }
}
