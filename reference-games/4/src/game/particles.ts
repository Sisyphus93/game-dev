import * as THREE from "three";
import { FX_DEPTH_GLSL, LAYER_FX, fxUniforms } from "./materials";

const quadVert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Stateful GPU particle simulation (position/life stored in float textures). */
export class Motes {
  readonly points: THREE.Points;
  private targets: THREE.WebGLRenderTarget[];
  private idx = 0;
  private sim: THREE.ShaderMaterial;
  private draw: THREE.ShaderMaterial;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private init: THREE.DataTexture;
  private first = true;

  constructor(size: number) {
    const data = new Float32Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data[i * 4] = (Math.random() - 0.5) * 20;
      data[i * 4 + 1] = Math.random() * 8;
      data[i * 4 + 2] = (Math.random() - 0.5) * 20 + 34;
      data[i * 4 + 3] = Math.random();
    }
    this.init = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
    this.init.needsUpdate = true;
    const opts = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    this.targets = [new THREE.WebGLRenderTarget(size, size, opts), new THREE.WebGLRenderTarget(size, size, opts)];
    this.sim = new THREE.ShaderMaterial({
      defines: { SIZE: size.toFixed(1) },
      uniforms: {
        tPos: { value: this.init },
        uDt: { value: 0 },
        uTime: { value: 0 },
        uEmitter: { value: new THREE.Vector3() },
        uFlame: { value: new THREE.Vector3() },
        uDash: { value: new THREE.Vector3() },
        uFlameOn: { value: 1 },
      },
      vertexShader: quadVert,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPos; uniform float uDt; uniform float uTime; uniform float uFlameOn;
        uniform vec3 uEmitter; uniform vec3 uFlame; uniform vec3 uDash;
        varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        vec3 flow(vec3 p){
          return vec3(sin(p.y*1.3+uTime*0.31)+cos(p.z*0.9-uTime*0.17),
                      sin(p.z*1.1+uTime*0.23)*0.6+cos(p.x*1.2),
                      sin(p.x*0.8+uTime*0.27)+cos(p.y*1.4)) * 0.22;
        }
        void main(){
          vec4 s = texture2D(tPos, vUv);
          float idx = floor(gl_FragCoord.x) + floor(gl_FragCoord.y) * SIZE;
          bool ember = mod(idx, 11.0) < 0.5;
          vec3 p = s.xyz;
          float life = s.w - uDt * (ember ? 0.7 : 0.09);
          vec3 v = flow(p*0.7) + vec3(0.14, -0.06, 0.05);
          if (ember) v += vec3(0.0, 0.55, 0.0);
          vec3 d = p - uFlame;
          float r2 = dot(d,d);
          v.y += exp(-r2*3.0) * 0.8 * uFlameOn;
          v += normalize(d + 1e-4) * exp(-r2*7.0) * 0.4;
          v += uDash * exp(-r2*0.7);
          p += v * uDt;
          if (life <= 0.0 || length(p - uEmitter) > 15.0) {
            vec3 r = vec3(hash(vUv + uTime), hash(vUv*1.7 - uTime), hash(vUv*2.3 + uTime*0.5));
            if (ember && uFlameOn > 0.5) {
              p = uFlame + (r - 0.5) * vec3(0.12, 0.08, 0.12) + vec3(0.0, 0.08, 0.0);
              life = 0.35 + hash(vUv.yx + uTime) * 0.65;
            } else {
              p = uEmitter + (r - 0.5) * vec3(20.0, 9.0, 20.0) + vec3(0.0, 2.0, 0.0);
              life = 0.5 + hash(vUv.yx - uTime) * 0.5;
            }
          }
          gl_FragColor = vec4(p, life);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sim));

    const geo = new THREE.BufferGeometry();
    const refs = new Float32Array(size * size * 2);
    for (let i = 0; i < size * size; i++) {
      refs[i * 2] = ((i % size) + 0.5) / size;
      refs[i * 2 + 1] = (Math.floor(i / size) + 0.5) / size;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(size * size * 3), 3));
    geo.setAttribute("aRef", new THREE.BufferAttribute(refs, 2));
    this.draw = new THREE.ShaderMaterial({
      defines: { SIZE: size.toFixed(1) },
      uniforms: {
        tPos: { value: null },
        uHeight: { value: 800 },
        uFlame: { value: new THREE.Vector3() },
        uFlameOn: { value: 1 },
        uSceneDepth: fxUniforms.uSceneDepth,
        uResolution: fxUniforms.uResolution,
        uNear: fxUniforms.uNear,
        uFar: fxUniforms.uFar,
      },
      vertexShader: /* glsl */ `
        uniform sampler2D tPos; uniform float uHeight; uniform vec3 uFlame; uniform float uFlameOn;
        attribute vec2 aRef;
        varying float vDist; varying float vEmber; varying float vLife; varying float vLit;
        void main(){
          vec4 s = texture2D(tPos, aRef);
          float idx = floor(aRef.x*SIZE) + floor(aRef.y*SIZE)*SIZE;
          vEmber = mod(idx, 11.0) < 0.5 ? 1.0 : 0.0;
          vLife = s.w;
          vec4 mv = viewMatrix * vec4(s.xyz, 1.0);
          vDist = -mv.z;
          vec3 df = s.xyz - uFlame;
          vLit = uFlameOn / (1.0 + dot(df,df)*1.3);
          float size = mix(0.014, 0.018, vEmber);
          gl_PointSize = clamp(size * uHeight * projectionMatrix[1][1] * 0.5 / max(vDist, 0.3), 0.0, 14.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vDist; varying float vEmber; varying float vLife; varying float vLit;
        ${FX_DEPTH_GLSL}
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          if (r > 1.0) discard;
          vec3 ash = vec3(0.07,0.09,0.14) + vec3(1.0,0.5,0.14) * vLit * 1.1;
          vec3 ember = vec3(3.6,1.25,0.22);
          vec3 col = mix(ash, ember, vEmber);
          float a = (1.0 - r*r) * smoothstep(0.0, 0.22, vLife) * fxVisibility(vDist, 0.15) * smoothstep(0.25, 0.9, vDist);
          gl_FragColor = vec4(col, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.draw);
    this.points.frustumCulled = false;
    this.points.layers.set(LAYER_FX);
  }

  update(renderer: THREE.WebGLRenderer, dt: number, time: number, emitter: THREE.Vector3, flame: THREE.Vector3, dash: THREE.Vector3, flameOn: boolean, height: number) {
    const u = this.sim.uniforms;
    u.tPos.value = this.first ? this.init : this.targets[this.idx].texture;
    u.uDt.value = Math.min(dt, 0.05);
    u.uTime.value = time % 1000;
    u.uEmitter.value.copy(emitter);
    u.uFlame.value.copy(flame);
    u.uDash.value.copy(dash);
    u.uFlameOn.value = flameOn ? 1 : 0;
    const next = 1 - this.idx;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.targets[next]);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prevTarget);
    this.idx = next;
    this.first = false;
    this.draw.uniforms.tPos.value = this.targets[this.idx].texture;
    this.draw.uniforms.uFlame.value.copy(flame);
    this.draw.uniforms.uFlameOn.value = flameOn ? 1 : 0;
    this.draw.uniforms.uHeight.value = height;
  }
}

export interface BurstOpts {
  count: number;
  color: THREE.Color;
  speed?: number;
  up?: number;
  life?: number;
  size?: number;
  gravity?: number;
  spread?: number;
}

/** Ballistic GPU bursts: the CPU only writes spawn data, motion lives in the vertex shader. */
export class Bursts {
  readonly points: THREE.Points;
  private max = 2000;
  private head = 0;
  private pos: THREE.BufferAttribute;
  private vel: THREE.BufferAttribute;
  private data: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(this.max * 3), 3);
    this.vel = new THREE.BufferAttribute(new Float32Array(this.max * 3), 3);
    this.data = new THREE.BufferAttribute(new Float32Array(this.max * 4).fill(-100), 4);
    this.col = new THREE.BufferAttribute(new Float32Array(this.max * 3), 3);
    g.setAttribute("position", this.pos);
    g.setAttribute("aVel", this.vel);
    g.setAttribute("aData", this.data);
    g.setAttribute("aColor", this.col);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: fxUniforms.uTime,
        uHeight: { value: 800 },
        uSceneDepth: fxUniforms.uSceneDepth,
        uResolution: fxUniforms.uResolution,
        uNear: fxUniforms.uNear,
        uFar: fxUniforms.uFar,
      },
      vertexShader: /* glsl */ `
        attribute vec3 aVel; attribute vec4 aData; attribute vec3 aColor;
        uniform float uTime; uniform float uHeight;
        varying vec3 vColor; varying float vFade; varying float vDist;
        void main(){
          float t = uTime - aData.x;
          if (t < 0.0 || t > aData.y) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; vFade = 0.0; vDist = 0.0; vColor = vec3(0.0); return; }
          float drag = 2.2;
          vec3 p = position + aVel * (1.0 - exp(-drag*t)) / drag + vec3(0.0, -0.5*aData.w*t*t, 0.0);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vDist = -mv.z;
          vFade = 1.0 - t / aData.y;
          vColor = aColor;
          gl_PointSize = clamp(aData.z * uHeight * projectionMatrix[1][1] * 0.5 / max(vDist, 0.3), 0.0, 48.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor; varying float vFade; varying float vDist;
        ${FX_DEPTH_GLSL}
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          if (r > 1.0) discard;
          gl_FragColor = vec4(vColor, (1.0 - r*r) * vFade * fxVisibility(vDist, 0.2));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.layers.set(LAYER_FX);
  }

  setHeight(h: number) {
    this.mat.uniforms.uHeight.value = h;
  }

  emit(p: THREE.Vector3, o: BurstOpts) {
    const { count, color, speed = 2, up = 1, life = 0.8, size = 0.04, gravity = 6, spread = 0.1 } = o;
    const now = fxUniforms.uTime.value;
    for (let i = 0; i < count; i++) {
      const k = this.head;
      this.head = (this.head + 1) % this.max;
      const th = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const s = Math.sqrt(1 - u * u);
      const v = speed * (0.35 + Math.random() * 0.65);
      this.pos.setXYZ(k, p.x + (Math.random() - 0.5) * spread, p.y + (Math.random() - 0.5) * spread, p.z + (Math.random() - 0.5) * spread);
      this.vel.setXYZ(k, Math.cos(th) * s * v, u * v * 0.6 + up * Math.random() * speed, Math.sin(th) * s * v);
      this.data.setXYZW(k, now, life * (0.5 + Math.random() * 0.5), size * (0.5 + Math.random()), gravity);
      this.col.setXYZ(k, color.r, color.g, color.b);
    }
    this.pos.needsUpdate = this.vel.needsUpdate = this.data.needsUpdate = this.col.needsUpdate = true;
  }
}
