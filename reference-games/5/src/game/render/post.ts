import { ClampToEdgeWrapping, DepthTexture, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, type IUniform, type PerspectiveCamera, type Points, type Texture, type WebGLRenderer, type Mesh as M } from 'three';
import { LUT_MAX, LUT_MIN, LUT_N } from './lut';
import { PU } from './particles';
import { U } from './scan';

const VS = /* glsl */ `out vec2 q; void main(){ q = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
const HEAD = /* glsl */ `precision highp float; precision highp sampler3D; in vec2 q; layout(location=0) out vec4 o;
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
float lum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
`;

export interface VolLight { p: Vector4; c: Vector3 }
export const OMNI = 6;

interface Tier { ao: number; vol: number; dof: number; volScale: number; samples: number }
export const TIERS: Tier[] = [
  { ao: 0, vol: 9, dof: 14, volScale: 4, samples: 0 },
  { ao: 7, vol: 14, dof: 26, volScale: 3, samples: 0 },
  { ao: 10, vol: 20, dof: 42, volScale: 2, samples: 0 },
  { ao: 14, vol: 28, dof: 60, volScale: 2, samples: 4 },
];

/**
 * The camera back. Scene light -> obscurance -> raymarched air -> thin-lens bokeh -> sprites -> halation -> film LUT -> print grain.
 */
export class Film {
  private readonly scene = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh;
  private w = 0;
  private h = 0;
  rtScene!: WebGLRenderTarget;
  private rtLin!: WebGLRenderTarget;
  private rtAo!: WebGLRenderTarget;
  private rtAo2!: WebGLRenderTarget;
  private rtVol!: WebGLRenderTarget;
  private rtVol2!: WebGLRenderTarget;
  private rtComp!: WebGLRenderTarget;
  private rtHalf!: WebGLRenderTarget;
  private rtTile!: WebGLRenderTarget;
  private rtDof!: WebGLRenderTarget;
  private rtPost!: WebGLRenderTarget;
  private rtLdr!: WebGLRenderTarget;
  private bloom: WebGLRenderTarget[] = [];
  private bloomUp: WebGLRenderTarget[] = [];
  private readonly sprites = new Scene();
  private readonly m: Record<string, ShaderMaterial>;
  tier = 2;
  private readonly prevVP = new Matrix4();
  private readonly dbs = new Vector2();
  private frame = 0;

  readonly u = {
    lens: new Vector4(6, 0.02, 14, 1),
    fog: new Vector4(0.02, 0, 0.1, 0.5),
    fogTint: new Vector3(1, 1, 1),
    glow: new Vector4(0, -99, 0, 0),
    keyDir: new Vector3(0, -1, 0), keyCos: new Vector2(0.5, 0.7),
    omP: Array.from({ length: OMNI }, () => new Vector4()), omC: Array.from({ length: OMNI }, () => new Vector3()),
    keyMap: null as Texture | null, cookie: null as Texture | null, lut: null as Texture | null,
    exposure: 1, flicker: 1, heat: 0, vignette: 1, grain: 1, drained: 0, fade: 0, hurt: 0, letter: 0, weave: 1, bloom: 1,
  };

  constructor(private readonly r: WebGLRenderer, private readonly float: boolean) {
    this.quad = new Mesh(new PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    const mk = (fs: string, uniforms: Record<string, IUniform>, defines: Record<string, unknown> = {}) => new ShaderMaterial({ glslVersion: GLSL3, vertexShader: VS, fragmentShader: HEAD + fs, uniforms, defines, depthTest: false, depthWrite: false });
    const V = (v: unknown): IUniform => ({ value: v });
    this.m = {
      lin: mk(`uniform sampler2D tD; uniform vec2 uNF; uniform vec2 uTan; uniform vec2 uPx;
        float L( vec2 p ) { float d = texelFetch( tD, ivec2( p ), 0 ).r; return uNF.x * uNF.y / ( uNF.y - d * ( uNF.y - uNF.x ) ); }
        void main() { vec2 p = q / uPx; float z = L( p ), a = L( p + vec2( 2, 0 ) ), b = L( p - vec2( 2, 0 ) ), c = L( p + vec2( 0, 2 ) ), d = L( p - vec2( 0, 2 ) );
          vec2 n = q * 2.0 - 1.0; vec3 P = vec3( n * uTan * z, - z ); vec2 s = uPx * 4.0 * uTan;
          vec3 X = abs( a - z ) < abs( z - b ) ? vec3( ( n.x * uTan.x + s.x ) * a, n.y * uTan.y * a, - a ) - P : P - vec3( ( n.x * uTan.x - s.x ) * b, n.y * uTan.y * b, - b );
          vec3 Y = abs( c - z ) < abs( z - d ) ? vec3( n.x * uTan.x * c, ( n.y * uTan.y + s.y ) * c, - c ) - P : P - vec3( n.x * uTan.x * d, ( n.y * uTan.y - s.y ) * d, - d );
          o = vec4( z, normalize( cross( X, Y ) ) ); }`, { tD: V(null), uNF: V(new Vector2()), uTan: V(new Vector2()), uPx: V(new Vector2()) }),
      ao: mk(`uniform sampler2D tL; uniform vec2 uTan, uPx; uniform float uF;
        void main() { vec4 c = texture( tL, q ); float z = c.r; if ( z > 90.0 ) { o = vec4( 1.0 ); return; } vec3 P = vec3( ( q * 2.0 - 1.0 ) * uTan * z, - z ), N = c.gba; float R = 1.15, s = 0.0;
          float rp = clamp( R / ( z * uTan.y ) * 0.5, uPx.y * 3.0, 0.16 ), a = ( ign( gl_FragCoord.xy ) + uF ) * 6.2832;
          for ( int i = 0; i < AO_N; i ++ ) { float f = ( float( i ) + 0.6 ) / float( AO_N ); a += 2.39996; vec2 k = q + vec2( cos( a ) * uTan.y / uTan.x, sin( a ) ) * rp * f; float d = textureLod( tL, k, 0.0 ).r; vec3 v = vec3( ( k * 2.0 - 1.0 ) * uTan * d, - d ) - P; float l2 = dot( v, v ); s += max( 0.0, dot( v, N ) - 0.012 * z * 0.4 ) / ( l2 + 0.05 ) * smoothstep( R * R * 1.4, 0.0, l2 ); }
          float A = max( 0.0, 1.0 - s * 1.35 / float( AO_N ) ); o = vec4( pow( A, 1.25 ), z, 0.0, 1.0 ); }`, { tL: V(null), uTan: V(new Vector2()), uPx: V(new Vector2()), uF: V(0) }, { AO_N: 10 }),
      aoBlur: mk(`uniform sampler2D tA; uniform vec2 uPx; void main() { vec2 c = texture( tA, q ).rg; float s = 0.0, w = 0.0; for ( int y = - 2; y < 2; y ++ ) for ( int x = - 2; x < 2; x ++ ) { vec2 a = texture( tA, q + ( vec2( x, y ) + 0.5 ) * uPx ).rg; float k = max( 0.0, 1.0 - abs( a.g - c.g ) / ( 0.04 * c.g + 0.05 ) ) + 1e-4; s += a.r * k; w += k; } o = vec4( s / w, c.g, 0.0, 1.0 ); }`, { tA: V(null), uPx: V(new Vector2()) }),
      vol: mk(`uniform sampler2D tL, tShadow, tCookie; uniform sampler3D uGi0; uniform vec3 uGiMin, uGiInv, uGiOff, uCam, uFwd, uRight, uUp, uKeyPos, uKeyCol, uKeyDir, uTint; uniform vec2 uKeyCos, uTan; uniform float uGiK, uF, uTime; uniform mat4 uKeyM; uniform vec4 uFog, uGlow; uniform vec4 uOmP[ ${OMNI} ]; uniform vec3 uOmC[ ${OMNI} ];
        float upk( vec4 v ) { return dot( v, vec4( 1.0, 1.0 / 256.0, 1.0 / 65536.0, 1.0 / 16777216.0 ) * ( 255.0 / 256.0 ) ); }
        float hg( float c, float g ) { float g2 = g * g; return ( 1.0 - g2 ) / ( 12.566 * pow( max( 1e-3, 1.0 + g2 - 2.0 * g * c ), 1.5 ) ); }
        float ns( vec3 p ) { return sin( p.x * 0.71 + sin( p.y * 0.53 + uTime * 0.13 ) * 1.4 ) * sin( p.z * 0.63 - uTime * 0.09 + sin( p.x * 0.31 ) * 1.7 ) * 0.5 + 0.5; }
        void main() { float z = texture( tL, q ).r; vec2 n = ( q * 2.0 - 1.0 ) * uTan; vec3 rd = uFwd + uRight * n.x + uUp * n.y; float len = length( rd ); rd /= len; float far = min( z * len, 95.0 ); float j = fract( ign( gl_FragCoord.xy ) + uF ); vec3 acc = vec3( 0.0 ); float T = 1.0, t0 = 0.0; float c = dot( rd, - uKeyDir );
          float pk = hg( - c, uFog.w ) * 0.75 + 0.02;
          for ( int i = 0; i < VOL_N; i ++ ) { float f = ( float( i ) + j ) / float( VOL_N ), f1 = float( i + 1 ) / float( VOL_N ); float t = far * pow( f, 1.55 ), t1 = far * pow( f1, 1.55 ), dt = t1 - t0; t0 = t1; vec3 p = uCam + rd * t;
            float den = uFog.x * exp( - max( 0.0, p.y - uFog.y ) * uFog.z ) * ( 0.55 + 0.9 * ns( p ) ); vec3 S = texture( uGi0, ( p - uGiMin ) * uGiInv + uGiOff ).rgb * uGiK * 0.28;
            vec4 s = uKeyM * vec4( p, 1.0 ); vec3 kl = uKeyPos - p; float d2 = dot( kl, kl ); float cs = dot( - kl, uKeyDir ) / sqrt( d2 );
            if ( cs > uKeyCos.x && s.w > 0.0 ) { s.xyz /= s.w; if ( s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 ) { float dp = upk( textureLod( tShadow, s.xy, 0.0 ) ); if ( s.z - 0.0012 < dp ) S += uKeyCol / d2 * smoothstep( uKeyCos.x, uKeyCos.y, cs ) * textureLod( tCookie, s.xy, 1.0 ).r * pk * 3.4; } }
            for ( int k = 0; k < ${OMNI}; k ++ ) { vec3 v = uOmP[ k ].xyz - p; float q2 = dot( v, v ), r = uOmP[ k ].w; S += uOmC[ k ] / ( q2 + 0.18 ) * 0.075 * max( 0.0, 1.0 - q2 / ( r * r ) ); }
            if ( uGlow.x > 0.0 ) { float gh = p.y - uGlow.y; float g = exp( - max( 0.0, gh ) * uGlow.z ) * uGlow.x * ( 0.5 + ns( p * 1.7 + vec3( 0.0, - uTime * 2.6, 0.0 ) ) ); S += vec3( 1.0, 0.27, 0.045 ) * g; den += 0.02 * g; }
            S *= uTint; float tr = exp( - den * dt ); acc += T * S * ( 1.0 - tr ); T *= tr; }
          o = vec4( min( acc, vec3( 60.0 ) ), T ); }`, { tL: V(null), tShadow: V(null), tCookie: V(null), uGi0: U.uGi0, uGiMin: U.uGiMin, uGiInv: U.uGiInv, uGiOff: U.uGiOff, uGiK: U.uGiK, uCam: V(new Vector3()), uFwd: V(new Vector3()), uRight: V(new Vector3()), uUp: V(new Vector3()), uTan: V(new Vector2()), uKeyPos: PU.uKeyPos, uKeyCol: PU.uKeyCol, uKeyDir: V(this.u.keyDir), uKeyCos: V(this.u.keyCos), uKeyM: PU.uKeyM, uFog: V(this.u.fog), uTint: V(this.u.fogTint), uGlow: V(this.u.glow), uOmP: V(this.u.omP), uOmC: V(this.u.omC), uF: V(0), uTime: U.uTime }, { VOL_N: 20 }),
      volBlur: mk(`uniform sampler2D tV, tL; uniform vec2 uPx; void main() { float z = texture( tL, q ).r; vec4 s = vec4( 0.0 ); float w = 0.0; for ( int y = - 2; y <= 2; y ++ ) for ( int x = - 2; x <= 2; x ++ ) { vec2 k = q + vec2( x, y ) * uPx * 1.35; float d = texture( tL, k ).r, a = exp( - float( x * x + y * y ) * 0.22 ) * ( max( 0.0, 1.0 - abs( d - z ) / ( 0.12 * z + 0.3 ) ) + 1e-3 ); s += texture( tV, k ) * a; w += a; } o = s / w; }`, { tV: V(null), tL: V(null), uPx: V(new Vector2()) }),
      comp: mk(`uniform sampler2D tC, tD, tA, tV, tL; uniform vec2 uNF; uniform vec4 uLens; uniform float uAo; uniform vec2 uHp;
        void main() { vec3 c = min( texture( tC, q ).rgb, vec3( 80.0 ) ); float d = texture( tD, q ).r, z = uNF.x * uNF.y / ( uNF.y - d * ( uNF.y - uNF.x ) );
          // depth-aware upsample of the half-res air and obscurance
          float bw = 0.0, a = 0.0; vec4 v = vec4( 0.0 ); for ( int i = 0; i < 4; i ++ ) { vec2 k = q + ( vec2( i & 1, i >> 1 ) - 0.5 ) * uHp; float w = 1.0 / ( 0.02 + abs( texture( tL, k ).r - z ) / z ); a += texture( tA, k ).r * w; v += texture( tV, k ) * w; bw += w; } a /= bw; v /= bw;
          float A = mix( 1.0, a, uAo * ( 1.0 - 0.55 * smoothstep( 0.4, 2.5, lum( c ) ) ) ); c *= mix( vec3( A ), vec3( 1.0 ), 0.0 ) * mix( vec3( 1.0 ), vec3( 1.05, 0.97, 0.92 ), 1.0 - A );
          c = c * v.a + v.rgb; float coc = clamp( uLens.y * ( z - uLens.x ) / z * uLens.w, - uLens.z * 2.0, uLens.z * 2.0 ); o = vec4( c, coc ); }`, { tC: V(null), tD: V(null), tA: V(null), tV: V(null), tL: V(null), uNF: V(new Vector2()), uLens: V(this.u.lens), uAo: V(1), uHp: V(new Vector2()) }),
      half: mk(`uniform sampler2D tC; uniform vec2 uPx; void main() { vec4 s = vec4( 0.0 ); float w = 0.0, m = 1e3, near = 0.0; for ( int i = 0; i < 4; i ++ ) { vec4 c = texture( tC, q + ( vec2( i & 1, i >> 1 ) - 0.5 ) * uPx ); float k = 1.0 / ( 1.0 + lum( c.rgb ) * 0.4 ); s.rgb += c.rgb * k; w += k; m = abs( c.a ) < abs( m ) ? c.a : m; near = min( near, c.a ); } o = vec4( s.rgb / w, ( near < - 1.0 ? near : m ) * 0.5 ); }`, { tC: V(null), uPx: V(new Vector2()) }),
      tile: mk(`uniform sampler2D tH; uniform vec2 uPx; void main() { float m = 0.0; for ( int y = - 3; y <= 3; y ++ ) for ( int x = - 3; x <= 3; x ++ ) m = max( m, - texture( tH, q + vec2( x, y ) * uPx * 2.6 ).a ); o = vec4( m ); }`, { tH: V(null), uPx: V(new Vector2()) }),
      dof: mk(`uniform sampler2D tH, tT; uniform vec2 uPx; uniform float uMax, uF, uAsp;
        void main() { vec4 c = texture( tH, q ); float cs = abs( c.a ), R = clamp( max( cs, texture( tT, q ).r ), 0.0, uMax ); if ( R < 0.7 ) { o = vec4( c.rgb, 0.0 ); return; }
          vec3 s = c.rgb; float tot = 1.0, near = 0.0, a = ign( gl_FragCoord.xy + uF * 7.0 ) * 6.2832; vec2 e = ( q - 0.5 ) * vec2( uAsp, 1.0 );
          for ( int i = 0; i < DOF_N; i ++ ) { float r = sqrt( ( float( i ) + 0.5 ) / float( DOF_N ) ); a += 2.39996323; vec2 k = vec2( cos( a ), sin( a ) );
            // eleven-blade iris, and the barrel clipping it toward the corners
            float bl = cos( 3.14159 / 11.0 ) / cos( mod( a, 6.2832 / 11.0 ) - 3.14159 / 11.0 ); vec2 u = k * r * bl; if ( length( u + e * 0.62 ) > 1.06 ) { tot += 0.0; continue; }
            float rr = r * R; vec4 g = texture( tH, q + u * R * uPx ); float gs = abs( g.a ); if ( g.a > c.a ) gs = min( gs, cs * 2.0 ); float m = smoothstep( rr - 1.0, rr + 1.0, gs ), w = 1.0 + 0.6 * min( 6.0, lum( g.rgb ) ) * m * ( 0.7 + 0.5 * r ); s += mix( s / tot, g.rgb, m ) * w; tot += w; near += m * step( g.a, - 0.5 ); }
          o = vec4( s / tot, clamp( near / float( DOF_N ) * 2.0, 0.0, 1.0 ) ); }`, { tH: V(null), tT: V(null), uPx: V(new Vector2()), uMax: V(14), uF: V(0), uAsp: V(1.7) }, { DOF_N: 42 }),
      post: mk(`uniform sampler2D tC, tB; uniform vec2 uHp; void main() { vec4 c = texture( tC, q ); vec4 b = vec4( 0.0 ); for ( int i = 0; i < 4; i ++ ) b += texture( tB, q + ( vec2( i & 1, i >> 1 ) - 0.5 ) * uHp * 1.2 ) * 0.25; float f = max( smoothstep( 0.8, 2.6, abs( c.a ) ), b.a ); o = vec4( mix( c.rgb, b.rgb, f ), 1.0 ); }`, { tC: V(null), tB: V(null), uHp: V(new Vector2()) }),
      down: mk(`uniform sampler2D tC; uniform vec2 uPx; uniform float uFirst; void main() { vec3 a = texture( tC, q ).rgb * 0.25; for ( int i = 0; i < 4; i ++ ) { vec2 d = vec2( i & 1, i >> 1 ) * 2.0 - 1.0; a += texture( tC, q + d * uPx ).rgb * 0.125 + texture( tC, q + d.yx * vec2( 1.0, - 1.0 ) * uPx * 2.0 ).rgb * 0.0625; } if ( uFirst > 0.5 ) { float l = lum( a ); a *= smoothstep( 0.55, 2.4, l ); a = min( a, vec3( 24.0 ) ); } o = vec4( a, 1.0 ); }`, { tC: V(null), uPx: V(new Vector2()), uFirst: V(0) }),
      up: mk(`uniform sampler2D tC, tS; uniform vec2 uPx; void main() { vec3 a = texture( tC, q ).rgb * 4.0; for ( int i = 0; i < 4; i ++ ) { vec2 d = vec2( i & 1, i >> 1 ) * 2.0 - 1.0; a += texture( tC, q + d * uPx ).rgb + texture( tC, q + ( i < 2 ? vec2( d.x, 0.0 ) : vec2( 0.0, d.x ) ) * uPx ).rgb * 2.0; } o = vec4( a / 16.0 * 0.86 + texture( tS, q ).rgb * 0.55, 1.0 ); }`, { tC: V(null), tS: V(null), uPx: V(new Vector2()) }),
      grade: mk(`uniform sampler2D tC, tB, tW; uniform sampler3D tLut; uniform float uExp, uDrain, uFade, uHurt, uHeat, uTime, uBloom; uniform vec2 uPx;
        void main() { vec2 p = q; if ( uHeat > 0.001 ) p += vec2( sin( q.y * 46.0 + uTime * 6.0 ), cos( q.x * 38.0 - uTime * 7.0 ) ) * 0.0011 * uHeat * ( 1.2 - q.y );
          vec3 c = texture( tC, p ).rgb, b = texture( tB, p ).rgb, w = texture( tW, p ).rgb;
          // halation: red light that got through the emulsion and bounced off the film base
          c += b * 0.052 * uBloom + w * vec3( 0.12, 0.026, 0.008 ) * uBloom; c *= uExp; float l = lum( c ); c = mix( c, vec3( l ) * vec3( 1.04, 1.0, 0.95 ), uDrain ); c = mix( c, vec3( l * 1.6, l * 0.25, l * 0.1 ), uHurt * 0.55 ); c *= 1.0 - uFade;
          vec3 k = clamp( ( log2( max( c, vec3( 1e-6 ) ) ) - (${LUT_MIN.toFixed(6)}) ) / ${(LUT_MAX - LUT_MIN).toFixed(6)}, 0.0, 1.0 ); k = texture( tLut, ( k * ${(LUT_N - 1).toFixed(1)} + 0.5 ) / ${LUT_N.toFixed(1)} ).rgb; o = vec4( k, lum( k ) ); }`, { tC: V(null), tB: V(null), tW: V(null), tLut: V(null), uExp: V(1), uDrain: V(0), uFade: V(0), uHurt: V(0), uHeat: V(0), uTime: U.uTime, uBloom: V(1), uPx: V(new Vector2()) }),
      print: mk(`uniform sampler2D tC; uniform vec2 uPx, uOut, uWeave; uniform float uT, uVig, uGrain, uAsp, uFade, uLetter;
        float h( vec2 p ) { vec3 a = fract( vec3( p.xyx ) * 0.1031 ); a += dot( a, a.yzx + 33.33 ); return fract( ( a.x + a.y ) * a.z ); }
        float gr( vec2 p, float s ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); i += s * 37.17; return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ) - 0.5; }
        vec3 fx( vec2 p ) { vec4 m = texture( tC, p ); float a = texture( tC, p + vec2( - uPx.x, - uPx.y ) ).a, b = texture( tC, p + vec2( uPx.x, - uPx.y ) ).a, c = texture( tC, p + vec2( - uPx.x, uPx.y ) ).a, d = texture( tC, p + uPx ).a; float lo = min( m.a, min( min( a, b ), min( c, d ) ) ), hi = max( m.a, max( max( a, b ), max( c, d ) ) ); if ( hi - lo < max( 0.03, hi * 0.11 ) ) return m.rgb; vec2 g = vec2( - ( ( a + b ) - ( c + d ) ), ( a + c ) - ( b + d ) ); float r = max( ( a + b + c + d ) * 0.03, 0.008 ), n = 1.0 / ( min( abs( g.x ), abs( g.y ) ) + r ); g = clamp( g * n, - 6.0, 6.0 ) * uPx; vec3 A = 0.5 * ( texture( tC, p + g * - 0.1667 ).rgb + texture( tC, p + g * 0.1667 ).rgb ), B = A * 0.5 + 0.25 * ( texture( tC, p - g * 0.5 ).rgb + texture( tC, p + g * 0.5 ).rgb ); float l = lum( B ); return l < lo || l > hi ? A : B; }
        void main() { vec2 p = q + uWeave; vec2 e = p - 0.5; float r2 = dot( e * vec2( uAsp, 1.0 ), e * vec2( uAsp, 1.0 ) ) / ( 0.25 * uAsp * uAsp + 0.25 ); vec3 c = fx( p ); vec2 ca = e * r2 * 0.0022; c.r = mix( c.r, texture( tC, p + ca ).r, 0.8 ); c.b = mix( c.b, texture( tC, p - ca ).b, 0.8 );
          float v = 1.0 - uVig * ( 0.62 * smoothstep( 0.18, 1.15, r2 ) ); c *= v; vec2 gp = gl_FragCoord.xy * ( 1080.0 / uOut.y ) * 0.72; float l = lum( c ), amp = uGrain * 0.105 * ( 0.35 + 1.6 * sqrt( max( l, 0.0 ) ) * ( 1.0 - l ) ); vec3 g = vec3( gr( gp, uT ), gr( gp + 31.7, uT + 3.0 ), gr( gp + 71.3, uT + 7.0 ) ); g = mix( vec3( gr( gp * 0.62, uT + 1.0 ) ), g, 0.45 ); c += g * amp; float bar = step( uLetter, q.y ) * step( uLetter, 1.0 - q.y ); o = vec4( c * bar + ( h( gl_FragCoord.xy + uT ) - 0.5 ) / 255.0, 1.0 ); }`, { tC: V(null), uPx: V(new Vector2()), uOut: V(new Vector2()), uWeave: V(new Vector2()), uT: V(0), uVig: V(1), uGrain: V(1), uAsp: V(1.7), uFade: V(0), uLetter: V(0) }),
    };
  }

  addSprites(...p: (Points | M)[]) { this.sprites.add(...p); }

  setTier(t: number) {
    this.tier = t;
    const k = TIERS[t];
    this.m.ao.defines.AO_N = Math.max(1, k.ao); this.m.vol.defines.VOL_N = k.vol; this.m.dof.defines.DOF_N = k.dof;
    for (const m of [this.m.ao, this.m.vol, this.m.dof]) m.needsUpdate = true;
    if (this.w) { const [w, h] = [this.w, this.h]; this.w = 0; this.resize(w, h); }
  }

  resize(w: number, h: number) {
    w = Math.max(64, Math.round(w)); h = Math.max(64, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.dispose();
    this.w = w; this.h = h;
    const hdr = { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, depthBuffer: false } as const;
    const T = TIERS[this.tier], H = (n: number) => [Math.max(8, Math.round(w / n)), Math.max(8, Math.round(h / n))] as const;
    const depth = new DepthTexture(w, h, UnsignedIntType);
    this.rtScene = new WebGLRenderTarget(w, h, { ...hdr, depthBuffer: true, depthTexture: depth, samples: T.samples });
    const lin = { ...hdr, type: this.float ? FloatType : HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter };
    this.rtLin = new WebGLRenderTarget(...H(2), lin);
    this.rtAo = new WebGLRenderTarget(...H(2), hdr); this.rtAo2 = new WebGLRenderTarget(...H(2), hdr);
    this.rtVol = new WebGLRenderTarget(...H(T.volScale), hdr); this.rtVol2 = new WebGLRenderTarget(...H(T.volScale), hdr);
    this.rtComp = new WebGLRenderTarget(w, h, hdr); this.rtHalf = new WebGLRenderTarget(...H(2), hdr); this.rtTile = new WebGLRenderTarget(...H(8), hdr); this.rtDof = new WebGLRenderTarget(...H(2), hdr);
    this.rtPost = new WebGLRenderTarget(w, h, hdr);
    this.rtLdr = new WebGLRenderTarget(w, h, { ...hdr, type: UnsignedByteType });
    this.bloom = [2, 4, 8, 16, 32].map((n) => new WebGLRenderTarget(...H(n), hdr));
    this.bloomUp = [2, 4, 8, 16].map((n) => new WebGLRenderTarget(...H(n), hdr));
    U.uPrevCol.value = this.rtHalf.texture; U.uPrevLin.value = this.rtLin.texture;
    PU.uLin.value = this.rtLin.texture; PU.uRes.value.set(w, h);
  }
  private dispose() {
    if (!this.w) return;
    this.rtScene.depthTexture?.dispose();
    for (const t of [this.rtScene, this.rtLin, this.rtAo, this.rtAo2, this.rtVol, this.rtVol2, this.rtComp, this.rtHalf, this.rtTile, this.rtDof, this.rtPost, this.rtLdr, ...this.bloom, ...this.bloomUp]) t.dispose();
  }

  private pass(m: ShaderMaterial, to: WebGLRenderTarget | null, set: Record<string, unknown>) {
    for (const k in set) m.uniforms[k].value = set[k];
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.scene, this.cam);
  }

  /** everything after the scene has been exposed into rtScene */
  develop(cam: PerspectiveCamera, tick: number) {
    const { r, m, u, w, h } = this, T = TIERS[this.tier];
    const auto = r.autoClear; r.autoClear = false;
    const ty = Math.tan((cam.fov * Math.PI) / 360), tan = new Vector2(ty * cam.aspect, ty), nf = new Vector2(cam.near, cam.far);
    const px = new Vector2(1 / w, 1 / h), hp = new Vector2(1 / this.rtLin.width, 1 / this.rtLin.height), fr = (this.frame++ % 8) * 0.618;
    PU.uTanY.value = ty; PU.uLens.value.copy(u.lens);
    const e = cam.matrixWorld.elements;
    this.pass(m.lin, this.rtLin, { tD: this.rtScene.depthTexture, uNF: nf, uTan: tan, uPx: px });
    if (T.ao) { this.pass(m.ao, this.rtAo, { tL: this.rtLin.texture, uTan: tan, uPx: hp, uF: fr }); this.pass(m.aoBlur, this.rtAo2, { tA: this.rtAo.texture, uPx: hp }); }
    const v = m.vol.uniforms; v.uCam.value.set(e[12], e[13], e[14]); v.uRight.value.set(e[0], e[1], e[2]); v.uUp.value.set(e[4], e[5], e[6]); v.uFwd.value.set(-e[8], -e[9], -e[10]);
    this.pass(m.vol, this.rtVol, { tL: this.rtLin.texture, tShadow: u.keyMap, tCookie: u.cookie, uTan: tan, uF: fr });
    this.pass(m.volBlur, this.rtVol2, { tV: this.rtVol.texture, tL: this.rtLin.texture, uPx: new Vector2(1 / this.rtVol.width, 1 / this.rtVol.height) });
    this.pass(m.comp, this.rtComp, { tC: this.rtScene.texture, tD: this.rtScene.depthTexture, tA: this.rtAo2.texture, tV: this.rtVol2.texture, tL: this.rtLin.texture, uNF: nf, uAo: T.ao ? 1 : 0, uHp: hp });
    this.pass(m.half, this.rtHalf, { tC: this.rtComp.texture, uPx: px });
    this.pass(m.tile, this.rtTile, { tH: this.rtHalf.texture, uPx: hp });
    this.pass(m.dof, this.rtDof, { tH: this.rtHalf.texture, tT: this.rtTile.texture, uPx: hp, uMax: u.lens.z * 0.5, uF: tick % 5, uAsp: cam.aspect });
    this.pass(m.post, this.rtPost, { tC: this.rtComp.texture, tB: this.rtDof.texture, uHp: hp });
    r.render(this.sprites, cam);
    let src = this.rtPost;
    this.bloom.forEach((b, i) => { this.pass(m.down, b, { tC: src.texture, uPx: new Vector2(1 / src.width, 1 / src.height), uFirst: i ? 0 : 1 }); src = b; });
    for (let i = this.bloomUp.length - 1; i >= 0; i--) { const lo = i === this.bloomUp.length - 1 ? this.bloom[i + 1] : this.bloomUp[i + 1]; this.pass(m.up, this.bloomUp[i], { tC: lo.texture, tS: this.bloom[i].texture, uPx: new Vector2(1 / lo.width, 1 / lo.height) }); }
    this.pass(m.grade, this.rtLdr, { tC: this.rtPost.texture, tB: this.bloomUp[0].texture, tW: this.bloomUp[2].texture, tLut: u.lut, uExp: u.exposure * u.flicker, uDrain: u.drained, uFade: u.fade, uHurt: u.hurt, uHeat: u.heat, uBloom: u.bloom, uPx: px });
    r.getDrawingBufferSize(this.dbs);
    const g = Math.floor(tick * 2);
    this.pass(m.print, null, { tC: this.rtLdr.texture, uPx: px, uOut: this.dbs, uT: g % 97, uVig: u.vignette, uGrain: u.grain, uAsp: cam.aspect, uLetter: u.letter, uWeave: new Vector2(Math.sin(tick * 1.7) * 0.0005, Math.cos(tick * 2.3) * 0.0006).multiplyScalar(u.weave) });
    r.autoClear = auto;
    this.prevVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    U.uPrevVP.value.copy(this.prevVP);
  }
}
