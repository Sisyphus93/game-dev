import * as THREE from 'three';
import type { SharedUniforms } from './materials';

export const createParticleUniforms = () => ({
  uTime: { value: 0 },
  uScale: { value: 600 },
  uFocus: { value: 6 },
  uCocK: { value: 8 },
  uTol: { value: 0.8 },
  uMaxCoc: { value: 24 },
  uDepth: { value: null as THREE.Texture | null },
  uRes: { value: new THREE.Vector2(1, 1) },
  uNear: { value: 0.05 },
  uFar: { value: 200 },
});
export type ParticleUniforms = ReturnType<typeof createParticleUniforms>;

interface PoolOptions {
  additive: boolean;
  gravity: number;
  drag: number;
  turbulence: number;
  opacity?: number;
  loop?: boolean;
}

const VERT = /* glsl */ `
uniform float uTime, uScale, uFocus, uCocK, uTol, uMaxCoc, uGravity, uDrag, uTurb, uLoop;
attribute vec3 aVel; attribute vec3 aColor; attribute vec4 aData;
varying float vAlpha; varying vec3 vColor; varying float vDist; varying float vCoc;
void main(){
  float age = uTime - aData.x;
  if (uLoop > 0.5) age = mod(age, aData.y);
  float k = age / max(aData.y, 0.001);
  if (age < 0.0 || k > 1.0 || aData.y <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float d = max(uDrag, 0.001);
  vec3 p = position + aVel * (1.0 - exp(-d * age)) / d;
  p.y -= uGravity * age * age * 0.5;
  float s = aData.w * 57.0;
  p.x += sin(s + uTime * 1.7 + p.y * 2.3) * uTurb * min(age, 1.5);
  p.z += cos(s * 1.3 + uTime * 1.3 + p.y * 1.9) * uTurb * min(age, 1.5);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 0.05);
  float size = aData.z * uScale / dist;
  float dd = max(abs(dist - uFocus) - uTol, 0.0);
  float coc = min(uCocK * dd / dist, uMaxCoc);
  float finalSize = max(size + coc, 1.0);
  vDist = dist; vCoc = coc; vColor = aColor;
  vAlpha = smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.55, 1.0, k)) * clamp((size * size + 1.0) / (finalSize * finalSize + 1.0), 0.06, 1.0);
  vAlpha *= smoothstep(0.1, 0.6, dist);
  gl_PointSize = min(finalSize, 110.0);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uDepth; uniform vec2 uRes; uniform float uNear, uFar, uOpacity, uSoftCore, uHex;
varying float vAlpha; varying vec3 vColor; varying float vDist; varying float vCoc;
void main(){
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = length(c);
  float shape = smoothstep(1.0, uSoftCore, r);
  if (uHex > 0.5 && vCoc > 4.0) {
    vec2 a = abs(c);
    float hex = max(a.x * 0.866 + a.y * 0.5, a.y);
    shape = smoothstep(0.98, 0.82, hex) * (0.75 + 0.35 * smoothstep(0.55, 0.85, hex));
  }
  float sd = texture2D(uDepth, gl_FragCoord.xy / uRes).x;
  float sceneDist = -(uNear * uFar) / ((uFar - uNear) * sd - uFar);
  float soft = clamp((sceneDist - vDist) * 5.0, 0.0, 1.0);
  float a = vAlpha * shape * soft * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}`;

export class ParticlePool {
  readonly points: THREE.Points;
  private pos: THREE.BufferAttribute;
  private vel: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private data: THREE.BufferAttribute;
  private head = 0;
  private dirty = false;
  readonly capacity: number;
  private uniforms: ParticleUniforms;

  constructor(capacity: number, uniforms: ParticleUniforms, opts: PoolOptions) {
    this.capacity = capacity;
    this.uniforms = uniforms;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.vel = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.data = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4);
    g.setAttribute('position', this.pos);
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aColor', this.col);
    g.setAttribute('aData', this.data);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        uGravity: { value: opts.gravity },
        uDrag: { value: opts.drag },
        uTurb: { value: opts.turbulence },
        uOpacity: { value: opts.opacity ?? 1 },
        uLoop: { value: opts.loop ? 1 : 0 },
        uSoftCore: { value: opts.additive ? 0.1 : 0.0 },
        uHex: { value: opts.additive ? 1 : 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.Color, birthOffset = 0) {
    const i = this.head;
    this.head = (this.head + 1) % this.capacity;
    this.pos.setXYZ(i, x, y, z);
    this.vel.setXYZ(i, vx, vy, vz);
    this.col.setXYZ(i, color.r, color.g, color.b);
    this.data.setXYZW(i, this.uniforms.uTime.value - birthOffset, life, size, Math.random());
    this.dirty = true;
  }

  burst(p: THREE.Vector3, count: number, speed: number, spread: number, life: number, size: number, color: THREE.Color, up = 0) {
    for (let i = 0; i < count; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const v = speed * (0.35 + Math.random() * 0.65);
      this.emit(
        p.x + (Math.random() - 0.5) * spread, p.y + (Math.random() - 0.5) * spread, p.z + (Math.random() - 0.5) * spread,
        Math.cos(a) * s * v, u * v * 0.6 + up, Math.sin(a) * s * v,
        life * (0.6 + Math.random() * 0.7), size * (0.6 + Math.random() * 0.8), color,
      );
    }
  }

  clear() {
    (this.data.array as Float32Array).fill(0);
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    this.pos.needsUpdate = this.vel.needsUpdate = this.col.needsUpdate = this.data.needsUpdate = true;
    this.dirty = false;
  }
}

/* --------------------------------------- Moths --------------------------------------- */

export class Moths {
  readonly mesh: THREE.Mesh;
  private centers: THREE.InstancedBufferAttribute;
  private count: number;

  constructor(count: number, shared: SharedUniforms) {
    this.count = count;
    const g = new THREE.InstancedBufferGeometry();
    const wing = [
      0, 0, 0.012, 0.075, 0, 0.038, 0.06, 0, -0.03,
      0, 0, 0.012, 0.06, 0, -0.03, 0, 0, -0.018,
      0, 0, 0.012, -0.06, 0, -0.03, -0.075, 0, 0.038,
      0, 0, 0.012, 0, 0, -0.018, -0.06, 0, -0.03,
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(wing, 3));
    this.centers = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) seeds[i] = Math.random() * 100;
    g.setAttribute('aCenter', this.centers);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    g.instanceCount = count;
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime, uBoil: shared.uBoil },
      vertexShader: /* glsl */ `
        uniform float uTime, uBoil; attribute vec3 aCenter; attribute float aSeed; varying float vShade;
        void main(){
          float t = floor(uTime * 12.0) / 12.0;
          float s = aSeed;
          float a = t * (0.9 + fract(s * 0.37) * 1.4) + s;
          float rad = 0.35 + fract(s * 0.71) * 0.75;
          vec3 c = aCenter + vec3(cos(a) * rad, sin(t * 2.3 + s) * 0.3 + sin(a * 2.0) * 0.12, sin(a) * rad);
          float flap = sin(uTime * 38.0 + s * 5.0) * 1.1;
          vec3 p = position;
          float ax = abs(p.x);
          p.y += sin(flap) * ax;
          p.x *= cos(flap);
          float h = -a;
          mat3 rot = mat3(cos(h), 0.0, -sin(h), 0.0, 1.0, 0.0, sin(h), 0.0, cos(h));
          vec3 wp = c + rot * p;
          vShade = 0.5 + 0.5 * abs(cos(flap));
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: `varying float vShade; void main(){ gl_FragColor = vec4(vec3(0.34, 0.27, 0.2) * vShade, 1.0); }`,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }

  setCenter(start: number, end: number, p: THREE.Vector3) {
    for (let i = start; i < Math.min(end, this.count); i++) this.centers.setXYZ(i, p.x, p.y, p.z);
    this.centers.needsUpdate = true;
  }
}
