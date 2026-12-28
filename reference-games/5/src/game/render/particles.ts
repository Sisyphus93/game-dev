import { BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DynamicDrawUsage, FloatType, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, Points, RGBAFormat, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import type { Fx } from '../types';
import { U } from './scan';

/** Uniforms every sprite needs: lens (for its own circle of confusion), depth (soft fade), and light. */
export const PU = {
  uLin: { value: null as Texture | null },
  uRes: { value: new Vector2(1, 1) },
  uLens: { value: new Vector4(6, 0.02, 24, 1) },
  uKeyM: { value: new Matrix4() },
  uKeyMap: { value: null as Texture | null },
  uKeyCol: { value: new Vector3() },
  uKeyPos: { value: new Vector3() },
  uLampP: { value: new Vector3() },
  uLampC: { value: new Vector3() },
  uTanY: { value: 0.5 },
};

const LIT = /* glsl */ `
uniform highp sampler3D uGi0; uniform vec3 uGiMin, uGiInv, uGiOff; uniform float uGiK;
uniform mat4 uKeyM; uniform sampler2D uKeyMap; uniform vec3 uKeyCol, uKeyPos, uLampP, uLampC;
float unpackD( vec4 v ) { return dot( v, vec4( 0.99609375, 0.0038909912109375, 0.000015199184, 0.0 ) ) ; }
vec3 litAt( vec3 p ) {
  vec3 q = ( p - uGiMin ) * uGiInv + uGiOff; vec3 L = texture( uGi0, q ).rgb * uGiK * 0.32;
  vec4 s = uKeyM * vec4( p, 1.0 ); s.xyz /= s.w;
  if ( s.w > 0.0 && s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 ) { float d = dot( texture2D( uKeyMap, s.xy ), vec4( 1.0, 1.0 / 256.0, 1.0 / 65536.0, 1.0 / 16777216.0 ) * ( 255.0 / 256.0 ) ); vec3 k = uKeyPos - p; if ( s.z - 0.002 < d || d < 0.0001 ) L += uKeyCol / dot( k, k ) * 0.16; }
  vec3 l = uLampP - p; L += uLampC / ( dot( l, l ) + 0.25 ) * 0.16;
  return L;
}
`;

const POINT_VS_TAIL = /* glsl */ `
void place( vec3 wp, float size, float alpha ) {
  vec4 mv = viewMatrix * vec4( wp, 1.0 ); float z = - mv.z; gl_Position = projectionMatrix * mv;
  float px = size / ( z * uTanY ) * uRes.y * 0.5;
  // out-of-focus motes become their own bokeh discs
  float coc = min( abs( uLens.y * ( z - uLens.x ) / z ) * uLens.w, uLens.z ) * 1.15;
  float s = sqrt( px * px + coc * coc );
  vBok = smoothstep( 1.0, 4.0, coc / max( px, 0.6 ) );
  vA = alpha * clamp( px * px / max( s * s, 1e-4 ), 0.0025, 1.0 ) * smoothstep( 0.12, 0.6, z );
  if ( s < 1.3 ) { vA *= s / 1.3; s = 1.3; }
  gl_PointSize = min( s, 90.0 ); vZ = z;
}
`;

const POINT_FS = /* glsl */ `
varying vec3 vC; varying float vA, vZ, vBok, vAdd; uniform sampler2D uLin; uniform vec2 uRes;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length( q ); if ( r > 1.0 ) discard;
  float soft = mix( exp( - r * r * 3.2 ), smoothstep( 1.0, 0.86, r ) * ( 0.72 + 0.4 * r * r ), vBok );
  float d = texture2D( uLin, gl_FragCoord.xy / uRes ).r; float k = clamp( ( d - vZ ) * 3.0 + 0.2, 0.0, 1.0 );
  float a = vA * soft * k; gl_FragColor = vec4( vC * a, a * vAdd );
}
`;

const blend = { transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/** Clay dust hanging in the room: positions live in a float texture, advected by curl noise, the player's wake and her hand. */
export class Motes {
  readonly points: Points;
  private readonly rt: WebGLRenderTarget[];
  private readonly sim: ShaderMaterial;
  private readonly scene = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private i = 0;
  private seeded = false;
  readonly wake = { p: new Vector3(), v: new Vector3(), hand: new Vector4(0, -999, 0, 0) };
  private readonly mat: ShaderMaterial;

  constructor(readonly side: number, float: boolean) {
    const n = side * side, init = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) init[i] = Math.random();
    const seed = new DataTexture(init, side, side, RGBAFormat, FloatType); seed.needsUpdate = true;
    this.rt = [0, 1].map(() => new WebGLRenderTarget(side, side, { type: float ? FloatType : HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false }));
    this.sim = new ShaderMaterial({
      uniforms: { tP: { value: seed }, uSeed: { value: 1 }, uDt: { value: 0.016 }, uTime: U.uTime, uC: { value: new Vector3() }, uP: { value: new Vector3() }, uV: { value: new Vector3() }, uH: { value: this.wake.hand } },
      vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: /* glsl */ `varying vec2 q; uniform sampler2D tP; uniform float uSeed, uDt, uTime; uniform vec3 uC, uP, uV; uniform vec4 uH;
        const vec3 BOX = vec3( 26.0, 15.0, 26.0 );
        vec3 pot( vec3 p ) { return vec3( sin( p.y * 0.61 + uTime * 0.11 ) + sin( p.z * 1.3 - uTime * 0.17 ), sin( p.z * 0.57 - uTime * 0.13 ) + sin( p.x * 1.1 + uTime * 0.09 ), sin( p.x * 0.67 + uTime * 0.1 ) + sin( p.y * 1.2 + uTime * 0.15 ) ); }
        void main() {
          vec4 s = texture2D( tP, q ); if ( uSeed > 0.5 ) { gl_FragColor = vec4( uC + ( s.xyz - 0.5 ) * BOX, s.w ); return; }
          vec3 p = s.xyz; const float e = 0.12; vec3 a = pot( p );
          vec3 dx = pot( p + vec3( e, 0, 0 ) ) - a, dy = pot( p + vec3( 0, e, 0 ) ) - a, dz = pot( p + vec3( 0, 0, e ) ) - a;
          vec3 v = vec3( dy.z - dz.y, dz.x - dx.z, dx.y - dy.x ) / e * 0.085; v.y -= 0.03 + 0.05 * s.w;
          vec3 d = p - uP; float r2 = dot( d, d ); v += ( uV * 0.42 + cross( vec3( 0, 1, 0 ), d ) * 0.5 * length( uV.xz ) * 0.2 ) * exp( - r2 * 1.1 );
          vec3 h = p - uH.xyz; float hr = length( h ); v += normalize( h + vec3( 0.0, 0.3, 0.0 ) ) * uH.w * 16.0 * exp( - hr * 0.55 );
          p += v * uDt; p = uC + ( fract( ( p - uC ) / BOX + 0.5 ) - 0.5 ) * BOX; gl_FragColor = vec4( p, s.w ); }`,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.sim); quad.frustumCulled = false; this.scene.add(quad);
    const g = new BufferGeometry(), ref = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ref[i * 3] = ((i % side) + 0.5) / side; ref[i * 3 + 1] = (Math.floor(i / side) + 0.5) / side; ref[i * 3 + 2] = Math.random(); }
    g.setAttribute('position', new BufferAttribute(ref, 3));
    this.mat = new ShaderMaterial({
      ...blend, uniforms: { ...PU, uGi0: U.uGi0, uGiMin: U.uGiMin, uGiInv: U.uGiInv, uGiOff: U.uGiOff, uGiK: U.uGiK, tP: { value: null }, uAmt: { value: 1 }, uTint: U.uDustTint },
      vertexShader: /* glsl */ `varying vec3 vC; varying float vA, vZ, vBok, vAdd; uniform sampler2D tP; uniform vec2 uRes; uniform vec4 uLens; uniform float uTanY, uAmt; uniform vec3 uTint; ${LIT} ${POINT_VS_TAIL}
        void main() { vec4 s = texture2D( tP, position.xy ); vC = litAt( s.xyz ) * mix( uTint, vec3( 0.75 ), 0.5 ) * 3.0; vAdd = 0.25; place( s.xyz, 0.014 + 0.026 * position.z * position.z, 0.75 * step( position.z, uAmt ) ); }`,
      fragmentShader: POINT_FS,
    });
    this.points = new Points(g, this.mat); this.points.frustumCulled = false;
  }
  update(r: WebGLRenderer, dt: number, cam: Vector3, amount: number) {
    const u = this.sim.uniforms, prev = this.rt[this.i], next = this.rt[1 - this.i];
    if (this.seeded) { u.tP.value = prev.texture; u.uSeed.value = 0; }
    u.uDt.value = Math.min(dt, 0.05); u.uC.value.copy(cam); u.uP.value.copy(this.wake.p); u.uV.value.copy(this.wake.v); u.uH.value = this.wake.hand;
    const old = r.getRenderTarget(); r.setRenderTarget(next); r.render(this.scene, this.cam); r.setRenderTarget(old);
    this.seeded = true; this.i = 1 - this.i; this.wake.hand.w *= Math.exp(-dt * 7);
    this.mat.uniforms.tP.value = next.texture; this.mat.uniforms.uAmt.value = amount;
  }
  reseed() { this.seeded = false; }
}

const MAX = 1400;
/** Event particles: CPU writes a birth certificate, the vertex shader integrates the rest, stepped at the shutter rate. */
export class Bursts implements Fx {
  readonly points: Points;
  private readonly a: Float32Array;
  private readonly b: Float32Array;
  private readonly c: Float32Array;
  private readonly at: BufferAttribute[];
  private n = 0;
  private dirty = false;
  time = 0;

  constructor() {
    this.a = new Float32Array(MAX * 4).fill(-99); this.b = new Float32Array(MAX * 4); this.c = new Float32Array(MAX * 4);
    const g = new BufferGeometry();
    this.at = [this.a, this.b, this.c].map((d) => { const x = new BufferAttribute(d, 4); x.setUsage(DynamicDrawUsage); return x; });
    g.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 3), 3));
    g.setAttribute('aA', this.at[0]); g.setAttribute('aB', this.at[1]); g.setAttribute('aC', this.at[2]);
    const m = new ShaderMaterial({
      ...blend, uniforms: { ...PU, uGi0: U.uGi0, uGiMin: U.uGiMin, uGiInv: U.uGiInv, uGiOff: U.uGiOff, uGiK: U.uGiK, uNow: { value: 0 } },
      vertexShader: /* glsl */ `attribute vec4 aA, aB, aC; varying vec3 vC; varying float vA, vZ, vBok, vAdd; uniform vec2 uRes; uniform vec4 uLens; uniform float uTanY, uNow; ${LIT} ${POINT_VS_TAIL}
        void main() { float t = uNow - aA.w; float kind = floor( aC.w ), life = aB.w; float f = t / life; if ( f < 0.0 || f > 1.0 ) { gl_Position = vec4( 9.0 ); gl_PointSize = 0.0; return; }
          float dr = kind < 0.5 ? 2.6 : kind < 1.5 ? 0.7 : 0.15, gr = kind < 0.5 ? - 0.35 : kind < 1.5 ? 0.9 : - 17.0;
          vec3 p = aA.xyz + aB.xyz * ( 1.0 - exp( - dr * t ) ) / dr + vec3( 0.0, 0.5 * gr * t * t, 0.0 ); float sz = fract( aC.w ) * 1.2;
          if ( kind < 0.5 ) { p.x += sin( t * 1.7 + aA.x * 9.0 ) * 0.12 * t; vC = litAt( p ) * aC.rgb * 2.4; vAdd = 1.0; place( p, sz * ( 0.7 + 1.9 * f ), 0.34 * ( 1.0 - f ) * smoothstep( 0.0, 0.08, f ) ); }
          else if ( kind < 1.5 ) { p.xz += vec2( sin( t * 3.1 + aA.x * 20.0 ), cos( t * 2.7 + aA.z * 20.0 ) ) * 0.13 * t; vC = mix( vec3( 9.0, 3.0, 0.5 ), vec3( 3.2, 0.35, 0.02 ), f ) * 1.4; vAdd = 0.0; place( p, sz * 0.16, ( 1.0 - f * f ) * step( 0.18, fract( uNow * 5.0 + aA.x * 7.0 ) + 0.4 ) ); }
          else { vC = litAt( p ) * aC.rgb * 2.6 + 0.004; vAdd = 1.0; place( p, sz * 0.4, 0.95 ); } }`,
      fragmentShader: POINT_FS,
    });
    this.mat = m;
    this.points = new Points(g, m); this.points.frustumCulled = false;
  }
  private readonly mat: ShaderMaterial;
  private put(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, kind: number, size: number) {
    const i = (this.n++ % MAX) * 4;
    this.a[i] = x; this.a[i + 1] = y; this.a[i + 2] = z; this.a[i + 3] = this.time;
    this.b[i] = vx; this.b[i + 1] = vy; this.b[i + 2] = vz; this.b[i + 3] = life;
    this.c[i] = r; this.c[i + 1] = g; this.c[i + 2] = b; this.c[i + 3] = kind + Math.min(0.99, size / 1.2);
    this.dirty = true;
  }
  dust(p: Vector3, count: number, power: number, t: [number, number, number], up = 0.6) {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, e = Math.random(), s = power * (0.3 + Math.random()); this.put(p.x + Math.cos(a) * 0.2, p.y + 0.05, p.z + Math.sin(a) * 0.2, Math.cos(a) * s, up * power * e, Math.sin(a) * s, 0.7 + Math.random() * 1.5, t[0], t[1], t[2], 0, 0.12 + Math.random() * 0.3); }
  }
  ring(p: Vector3, n: Vector3, r: number, t: [number, number, number]) {
    const u = new Vector3(0, 1, 0).cross(n); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize(); const v = new Vector3().crossVectors(n, u);
    for (let i = 0; i < 74; i++) { const a = (i / 74) * 6.283, c = Math.cos(a), s = Math.sin(a), k = 3 + Math.random() * 4.5, x = u.x * c + v.x * s, y = u.y * c + v.y * s, z = u.z * c + v.z * s, h = 0.4 + Math.random() * 1.8; this.put(p.x + x * r, p.y + y * r + 0.05, p.z + z * r, x * k + n.x * h, y * k + n.y * h, z * k + n.z * h, 0.8 + Math.random() * 1.3, t[0], t[1], t[2], 0, 0.2 + Math.random() * 0.5); }
  }
  ember(p: Vector3, count: number, power: number) {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, s = 0.7 * Math.random(); this.put(p.x + Math.cos(a) * 0.1, p.y, p.z + Math.sin(a) * 0.1, Math.cos(a) * s, power * (0.4 + Math.random() * 0.8), Math.sin(a) * s, 0.9 + Math.random() * 1.7, 1, 1, 1, 1, 0.25 + Math.random() * 0.5); }
  }
  splash(p: Vector3, count: number, power: number, t: [number, number, number]) {
    for (let i = 0; i < count; i++) { const a = Math.random() * 6.283, s = power * (0.2 + Math.random() * 0.7); this.put(p.x, p.y, p.z, Math.cos(a) * s, power * (0.6 + Math.random()), Math.sin(a) * s, power ? 0.5 + Math.random() * 0.7 : 1.6, t[0], t[1], t[2], 2, 0.12 + Math.random() * 0.3); }
  }
  update(now: number) {
    this.time = now; this.mat.uniforms.uNow.value = now;
    if (this.dirty) { this.at.forEach((x) => { x.needsUpdate = true; }); this.dirty = false; }
  }
  clear() { this.a.fill(-99); this.dirty = true; }
}

/** Rain: instanced streaks in a wrapped box around the lens, only above `floor`. */
export class Rain {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  constructor(count: number) {
    const g = new InstancedBufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(count * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random();
    g.setAttribute('aS', new InstancedBufferAttribute(s, 4)); g.instanceCount = count;
    this.mat = new ShaderMaterial({ ...blend, uniforms: { ...PU, uTime: U.uTime, uAmt: { value: 0 }, uFloor: { value: 20 }, uC: { value: new Vector3() } },
      vertexShader: /* glsl */ `attribute vec4 aS; uniform float uTime, uAmt, uFloor; uniform vec3 uC; varying float vA; varying float vZ; varying vec2 vQ;
        void main() { vec3 B = vec3( 22.0, 18.0, 22.0 ); vec3 v = vec3( 0.7, - 17.0 - 5.0 * aS.w, 0.3 ); vec3 p = uC + ( fract( aS.xyz + ( v * uTime - uC ) / B ) - 0.5 ) * B; float L = 0.5 + 0.5 * aS.w; vec3 d = normalize( v ); vec3 e = p + d * position.y * L;
          vec3 s = normalize( cross( d, normalize( cameraPosition - p ) ) ); e += s * position.x * 0.009; vA = step( aS.w, uAmt ) * smoothstep( uFloor, uFloor + 12.0, p.y ) * 0.3; vec4 mv = viewMatrix * vec4( e, 1.0 ); vZ = - mv.z; vA *= smoothstep( 0.5, 2.0, vZ ); vQ = position.xy; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `varying float vA, vZ; varying vec2 vQ; uniform sampler2D uLin; uniform vec2 uRes; void main() { float d = texture2D( uLin, gl_FragCoord.xy / uRes ).r; if ( d < vZ ) discard; float a = vA * ( 1.0 - vQ.x * vQ.x ) * smoothstep( 0.0, 0.3, vQ.y ) * smoothstep( 1.0, 0.6, vQ.y ); gl_FragColor = vec4( vec3( 0.55, 0.72, 1.0 ) * a, a * 0.2 ); }` });
    this.mesh = new Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  update(cam: Vector3, amount: number, floor: number) { this.mesh.visible = amount > 0.01; this.mat.uniforms.uC.value.copy(cam); this.mat.uniforms.uAmt.value = amount; this.mat.uniforms.uFloor.value = floor; }
}
