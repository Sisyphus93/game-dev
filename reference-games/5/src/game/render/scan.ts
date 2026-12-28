import { AdditiveBlending, Color, DoubleSide, Matrix4, MeshStandardMaterial, NormalBlending, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from 'three';
import type { Mats } from '../types';

export const PRINTS = 24;
export const BLOBS = 4;

/** Uniforms shared by every surface in the set. */
export const U = {
  uAlb: { value: null as Texture | null },
  uNrm: { value: null as Texture | null },
  uThumb: { value: null as Texture | null },
  uGi0: { value: null as Texture | null },
  uGi1: { value: null as Texture | null },
  uGi2: { value: null as Texture | null },
  uGi3: { value: null as Texture | null },
  uGiMin: { value: new Vector3() },
  uGiInv: { value: new Vector3(1, 1, 1) },
  uGiOff: { value: new Vector3() },
  uGiK: { value: 1 },
  uTick: { value: 0 },
  uTime: { value: 0 },
  /** thumbprints pressed into the set: xyz + radius, normal + strength */
  uPrintP: { value: Array.from({ length: PRINTS }, () => new Vector4(0, -999, 0, 0.01)) },
  uPrintN: { value: Array.from({ length: PRINTS }, () => new Vector4(0, 1, 0, 0)) },
  /** gathering shadow before a press */
  uBlobP: { value: Array.from({ length: BLOBS }, () => new Vector4(0, -999, 0, 1)) },
  uBlobK: { value: new Float32Array(BLOBS) },
  uDust: { value: 0 },
  uDustTint: { value: new Color(0.6, 0.57, 0.5) },
  uWetY: { value: -99 },
  uFireY: { value: -99 },
  uDry: { value: 0 },
  uSmear: { value: new Vector4(0, 0, 0, 0) },
  uMelt: { value: new Vector4(0, 0, 0, 0) },
  uPrevCol: { value: null as Texture | null },
  uPrevLin: { value: null as Texture | null },
  uPrevVP: { value: new Matrix4() },
  uSsr: { value: 0 },
  uDetail: { value: 1 },
};

const NOISE = /* glsl */ `
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

const V_PARS = /* glsl */ `
attribute vec3 aTint; attribute vec4 aSurf;
varying vec3 vTint; varying vec4 vSurf; varying vec2 vScan; varying vec3 vW;
uniform vec4 uPrintP[${PRINTS}]; uniform vec4 uPrintN[${PRINTS}];
uniform float uTick, uTime;
#ifdef ACTOR
uniform vec4 uSmear; uniform vec4 uMelt;
#endif
${NOISE}
`;

const V_PROJECT = /* glsl */ `
vec4 wpos = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  wpos = instanceMatrix * wpos;
#endif
wpos = modelMatrix * wpos;
#ifdef ACTOR
  // boil: every exposure the clay has been handled again
  vec3 bq = transformed * 11.0 + uTick * 5.17;
  wpos.xyz += ( vec3( vn( bq ), vn( bq + 19.1 ), vn( bq + 37.7 ) ) - 0.5 ) * 0.017;
  // smear frame
  float sm = max( 0.0, dot( normalize( mat3( modelMatrix ) * objectNormal ), - uSmear.xyz ) );
  wpos.xyz -= uSmear.xyz * uSmear.w * sm * ( 0.25 + 1.1 * vn( wpos.xyz * 9.0 + uTick ) );
  if ( uMelt.w > 0.0 ) {
    float mh = max( 0.0, wpos.y - uMelt.y ), k = uMelt.w;
    wpos.y = uMelt.y + mh * mix( 1.0, 0.05, k ) + 0.02 * vn( vec3( wpos.xz * 9.0, uTick ) ) * k;
    wpos.xz = uMelt.xz + ( wpos.xz - uMelt.xz ) * ( 1.0 + k * ( 1.7 - 0.6 * mh ) * ( 0.7 + 0.6 * vn( vec3( wpos.xz * 4.0, 2.0 ) ) ) );
  }
#else
  for ( int i = 0; i < ${PRINTS}; i ++ ) {
    vec3 d = wpos.xyz - uPrintP[ i ].xyz; float r = uPrintP[ i ].w, q = dot( d, d );
    if ( q < r * r ) { float a = 1.0 - q / ( r * r ); wpos.xyz -= uPrintN[ i ].xyz * uPrintN[ i ].w * a * a * 0.17 * r; }
  }
#endif
#ifdef SLIP
  wpos.y += ( sin( wpos.x * 0.55 + uTime * 0.7 ) + sin( wpos.z * 0.43 - uTime * 0.55 + wpos.x * 0.2 ) ) * 0.035;
#endif
vW = wpos.xyz; vTint = aTint; vSurf = aSurf; vScan = uv;
vec4 mvPosition = viewMatrix * wpos;
gl_Position = projectionMatrix * mvPosition;
`;

const F_PARS = /* glsl */ `
varying vec3 vTint; varying vec4 vSurf; varying vec2 vScan; varying vec3 vW;
uniform highp sampler2DArray uAlb, uNrm; uniform sampler2D uThumb;
uniform highp sampler3D uGi0, uGi1, uGi2, uGi3;
uniform vec3 uGiMin, uGiInv, uGiOff; uniform float uGiK, uTick, uTime, uDust, uWetY, uFireY, uDetail;
uniform vec3 uDustTint;
uniform vec4 uPrintP[${PRINTS}]; uniform vec4 uPrintN[${PRINTS}];
uniform vec4 uBlobP[${BLOBS}]; uniform float uBlobK[${BLOBS}];
#ifdef ACTOR
uniform float uDry;
#endif
#ifdef SLIP
uniform sampler2D uPrevCol, uPrevLin; uniform mat4 uPrevVP; uniform float uSsr;
#endif
${NOISE}
float gThin = 0.0, gWet = 0.0, gCav = 1.0; vec3 gSss = vec3( 1.0, 0.62, 0.42 ); vec3 gPN = vec3( 0.0 ); vec3 gGlow = vec3( 0.0 );
vec3 gE0, gEx, gEy, gEz;
void giFetch( vec3 p ) {
  vec3 q = ( p - uGiMin ) * uGiInv + uGiOff;
  gE0 = texture( uGi0, q ).rgb; gEx = texture( uGi1, q ).rgb; gEy = texture( uGi2, q ).rgb; gEz = texture( uGi3, q ).rgb;
}
vec3 giE( vec3 n ) { return max( gE0 + gEx * n.x + gEy * n.y + gEz * n.z, gE0 * 0.12 ); }
mat3 cotangent( vec3 N, vec3 p, vec2 uv ) {
  vec3 dp1 = dFdx( p ), dp2 = dFdy( p ); vec2 d1 = dFdx( uv ), d2 = dFdy( uv );
  vec3 a = cross( dp2, N ), b = cross( N, dp1 );
  vec3 T = a * d1.x + b * d2.x, B = a * d1.y + b * d2.y;
  float m = inversesqrt( max( max( dot( T, T ), dot( B, B ) ), 1e-20 ) );
  return mat3( T * m, B * m, N );
}
#ifdef SLIP
vec4 march( vec3 p, vec3 rd ) {
  float st = 0.22, t = 0.12 + 0.2 * h31( vec3( gl_FragCoord.xy, uTick ) );
  for ( int i = 0; i < 26; i ++ ) {
    vec3 q = p + rd * t; vec4 c = uPrevVP * vec4( q, 1.0 );
    if ( c.w <= 0.0 ) break;
    vec2 s = c.xy / c.w * 0.5 + 0.5;
    if ( s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 ) break;
    float d = textureLod( uPrevLin, s, 0.0 ).r;
    if ( c.w > d + 0.03 && c.w < d + 0.5 + st * 1.6 ) {
      vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.12 ), s ) * smoothstep( vec2( 0.0 ), vec2( 0.12 ), 1.0 - s );
      return vec4( min( textureLod( uPrevCol, s, 0.0 ).rgb, vec3( 40.0 ) ), e.x * e.y * ( 1.0 - smoothstep( 18.0, 30.0, t ) ) );
    }
    t += st; st *= 1.2;
  }
  return vec4( 0.0 );
}
#endif
`;

/** Wrapped diffuse and thin-shell transmission layered on three's GGX. */
const F_LIGHT = /* glsl */ `
void RE_Direct_Clay( const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 cN, const in PhysicalMaterial m, inout ReflectedLight r ) {
  RE_Direct_Physical( L, P, N, V, cN, m, r );
  if ( gThin > 0.001 ) {
    float nl = dot( N, L.direction ), w = 0.55 * gThin;
    float wrap = max( 0.0, ( nl + w ) / ( ( 1.0 + w ) * ( 1.0 + w ) ) ) - max( 0.0, nl );
    r.directDiffuse += L.color * max( 0.0, wrap ) * gSss * BRDF_Lambert( m.diffuseColor );
    #ifdef CLOTHY
      r.directDiffuse += L.color * max( 0.0, - nl ) * 0.62 * BRDF_Lambert( m.diffuseColor ) * vec3( 1.0, 0.93, 0.82 );
    #else
      vec3 H = normalize( L.direction + N * 0.4 );
      r.directDiffuse += L.color * pow( saturate( dot( V, - H ) ), 3.0 ) * gThin * 0.34 * gSss * m.diffuseColor;
    #endif
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Clay
`;

const F_MAP = /* glsl */ `
vec3 geoN = inverseTransformDirection( normalize( vNormal ), viewMatrix ) * ( gl_FrontFacing ? 1.0 : - 1.0 );
float layer = floor( vSurf.x + 0.5 ), dist = length( vViewPosition );
vec2 suv = vScan;
#ifdef SLIP
  float hr = length( vW.xz ), ha = atan( vW.z, vW.x );
  suv = vW.xz * 0.055 + vec2( cos( uTime * 0.05 ), sin( uTime * 0.04 ) ) * 0.06;
  float sw = 5.0 / ( hr + 4.0 ); suv = mat2( cos( sw ), - sin( sw ), sin( sw ), cos( sw ) ) * suv;
#endif
vec4 tA = texture( uAlb, vec3( suv, layer ) ), tN = texture( uNrm, vec3( suv, layer ) );
vec2 det = vec2( 0.0 ); float micro = 0.5;
if ( uDetail > 0.5 ) { vec4 tD = texture( uNrm, vec3( suv * 4.7 + 0.31, layer ) ); float dk = 1.0 - smoothstep( 5.0, 16.0, dist ); det = ( tD.rg * 2.0 - 1.0 ) * dk; micro = mix( 0.62, tD.a, dk ); }
float mac = texture( uNrm, vec3( suv * 0.13 + 0.17, layer ) ).a;
vec3 alb = tA.rgb * vTint * mix( 0.78, 1.2, mac ) * mix( 0.9, 1.06, micro );
vec2 nxy = ( tN.rg * 2.0 - 1.0 ) + det * 0.55;
float rgh = tN.b;
gCav = mix( 0.42, 1.0, tN.a ) * mix( 0.8, 1.0, micro );
gThin = vSurf.y; gWet = vSurf.z;
#ifdef ACTOR
  // she touched it: the relief changes on every exposure
  vec2 bo = vec2( h31( vec3( uTick, 1.0, 2.0 ) ), h31( vec3( uTick, 5.0, 3.0 ) ) );
  nxy = nxy * 0.6 + ( texture( uNrm, vec3( suv * 1.3 + bo, layer ) ).rg * 2.0 - 1.0 ) * 0.5;
  // moisture: slate and glossy, drying in patches to chalk with crazing
  vec4 dA = texture( uAlb, vec3( suv * 1.2, 1.0 ) ), dN = texture( uNrm, vec3( suv * 1.2, 1.0 ) );
  float craze = 1.0 - smoothstep( 0.18, 0.5, texture( uAlb, vec3( suv * 1.9, 8.0 ) ).a );
  float dk = smoothstep( 0.0, 0.3, uDry * 1.32 - ( 1.0 - tA.a ) * 0.32 );
  alb = mix( alb, dA.rgb * vec3( 1.04, 1.0, 0.94 ), dk * step( vSurf.x, 0.5 ) );
  rgh = mix( mix( 0.3, 0.5, tN.b ), dN.b, dk );
  gWet = ( 1.0 - dk ) * 0.5;
  float cz = craze * smoothstep( 0.55, 1.0, uDry );
  alb *= 1.0 - 0.72 * cz; gCav *= 1.0 - 0.5 * cz;
#endif
float tide = smoothstep( uWetY + 1.0, uWetY - 0.1, vW.y + ( tA.a - 0.5 ) * 0.9 );
alb = mix( alb, vec3( 0.13, 0.15, 0.17 ) * ( 0.6 + tA.a ), tide * 0.72 );
gWet = max( gWet, tide );
#ifndef ACTOR
#ifndef SLIP
  float du = smoothstep( 0.55, 0.95, geoN.y ) * uDust * ( 0.35 + 0.65 * mac ) * ( 1.0 - gWet ) * ( 0.6 + 0.4 * tA.a );
  alb = mix( alb, uDustTint, du * 0.7 ); nxy *= 1.0 - du * 0.45; rgh = mix( rgh, 0.98, du );
#endif
  for ( int i = 0; i < ${PRINTS}; i ++ ) {
    vec4 pp = uPrintP[ i ], pn = uPrintN[ i ]; vec3 d = vW - pp.xyz;
    if ( pn.w > 0.01 && dot( d, d ) < pp.w * pp.w * 1.3 && dot( geoN, pn.xyz ) > 0.25 ) {
      float a = fract( pp.x * 3.7 + pp.z * 1.9 ) * 6.28;
      vec3 T = normalize( cross( pn.xyz, vec3( sin( a ), 0.13, cos( a ) ) ) ), B = cross( pn.xyz, T );
      vec2 q = vec2( dot( d, T ), dot( d, B ) ) / pp.w * 0.5 + 0.5;
      if ( q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 ) {
        vec4 th = textureLod( uThumb, q, clamp( log2( dist * 0.35 ), 0.0, 5.0 ) );
        vec2 g = ( th.rg * 2.0 - 1.0 ) * pn.w;
        gPN += ( T * g.x + B * g.y ) * 1.5;
        alb *= mix( 1.0, 0.56 + 0.44 * th.a, th.b * pn.w ); rgh = mix( rgh, 0.42, th.b * pn.w * 0.7 );
      }
    }
  }
#endif
#ifdef SLIP
  float rp = sin( hr * 1.9 - uTime * 1.7 ) * exp( - max( 0.0, hr - 6.0 ) * 0.09 ) * smoothstep( 4.5, 6.5, hr );
  vec2 rd2 = vW.xz / max( hr, 0.01 );
  nxy = nxy * 0.32 + rd2 * rp * 0.05 + vec2( cos( vW.x * 1.7 + uTime * 0.8 + vW.z * 0.6 ), cos( vW.z * 1.4 - uTime * 0.65 + vW.x * 0.8 ) ) * 0.022;
  alb = mix( alb * 0.86, vec3( 0.2, 0.225, 0.25 ), 0.4 ); rgh = 0.12 + 0.14 * tN.b; gWet = 0.0; gCav = 1.0;
#endif
#ifdef WATER
  alb = vec3( 0.05, 0.13, 0.11 ); nxy = vec2( vn( vec3( vW.xz * 5.0, uTime * 0.7 ) ) - 0.5, vn( vec3( vW.zx * 5.0 + 9.0, uTime * 0.7 ) ) - 0.5 ) * 0.22; rgh = 0.06; gWet = 0.0; gCav = 1.0;
#endif
alb *= mix( 1.0, 0.56, gWet ); rgh = mix( rgh, 0.17 + 0.2 * rgh, gWet * 0.9 ); nxy *= mix( 1.0, 0.7, gWet );
// brick near the fire glows from its joints
float hot = smoothstep( uFireY + 9.0, uFireY - 1.0, vW.y ) * step( - 50.0, uFireY );
gGlow = vec3( 1.0, 0.2, 0.025 ) * hot * hot * ( pow( 1.0 - tA.a, 3.0 ) * 5.0 + 0.12 ) + alb * vSurf.w;
diffuseColor.rgb *= alb;
`;

const F_NORMAL = /* glsl */ `
{
  mat3 tb = cotangent( normal, - vViewPosition, suv );
  normal = normalize( tb * vec3( nxy, 1.0 ) );
  if ( dot( gPN, gPN ) > 0.0 ) normal = normalize( normal + mat3( viewMatrix ) * gPN );
}
`;

const F_GI = /* glsl */ `
{
  vec3 wn = inverseTransformDirection( geometryNormal, viewMatrix );
  giFetch( vW + geoN * 0.75 );
  vec3 e = giE( wn ) * uGiK * gCav;
  irradiance += e;
  if ( gThin > 0.0 ) irradiance += giE( - wn ) * uGiK * gThin * 0.4 * gSss;
  vec3 rv = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
  vec3 rr = giE( rv ) * uGiK * 0.318 * mix( 1.0, gCav, 0.8 );
  #ifdef SLIP
    if ( uSsr > 0.5 ) { vec4 hit = march( vW, normalize( rv + vec3( 0.0, 0.02, 0.0 ) ) ); rr = mix( rr, hit.rgb, hit.a ); }
  #endif
  radiance += rr;
}
`;

const F_OUT = /* glsl */ `
outgoingLight += gGlow;
{
  float sh = 1.0;
  for ( int i = 0; i < ${BLOBS}; i ++ ) { vec3 d = vW - uBlobP[ i ].xyz; d.y *= 0.45; sh *= 1.0 - uBlobK[ i ] * smoothstep( uBlobP[ i ].w, uBlobP[ i ].w * 0.3, length( d ) ); }
  outgoingLight *= sh;
}
`;

function scanMaterial(defs: Record<string, string>, base: { color?: number; transparent?: boolean; opacity?: number; double?: boolean } = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: base.color ?? 0xffffff, metalness: 0, roughness: 1, transparent: base.transparent, opacity: base.opacity ?? 1, side: base.double ? DoubleSide : undefined });
  m.defines = { ...m.defines, ...defs };
  if (base.double) m.shadowSide = DoubleSide;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${V_PARS}`).replace('#include <project_vertex>', V_PROJECT);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${F_PARS}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${F_LIGHT}`)
      .replace('#include <map_fragment>', F_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( rgh, 0.05, 1.0 );')
      .replace('#include <normal_fragment_maps>', F_NORMAL)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${F_GI}`)
      .replace('#include <opaque_fragment>', `${F_OUT}\n#include <opaque_fragment>`);
  };
  const key = Object.keys(defs).join('_') || 'scan';
  m.customProgramCacheKey = () => key;
  return m;
}

/** Floor of fire: domain-warped turbulence through a blackbody ramp, well into HDR. */
const fire = () => new ShaderMaterial({
  uniforms: { uTime: U.uTime, uTick: U.uTick },
  vertexShader: /* glsl */ `varying vec3 vP; uniform float uTime; ${NOISE}
    void main(){ vec4 w = modelMatrix * vec4( position, 1.0 ); w.y += ( vn( vec3( w.xz * 0.5, uTime * 1.3 ) ) - 0.4 ) * 1.5; vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `varying vec3 vP; uniform float uTime; ${NOISE}
    void main(){ vec3 p = vec3( vP.xz * 0.55, uTime * 0.9 ); vec2 w = vec2( vn( p * 1.3 ), vn( p * 1.3 + 9.0 ) ) - 0.5;
      float n = vn( vec3( vP.xz * 0.8 + w * 2.4, uTime * 1.7 ) ) * 0.6 + vn( vec3( vP.xz * 2.3 + w * 4.0, uTime * 2.9 ) ) * 0.4; float k = smoothstep( 0.22, 0.86, n );
      vec3 c = mix( vec3( 0.35, 0.018, 0.002 ), vec3( 4.2, 0.72, 0.05 ), k ); c = mix( c, vec3( 11.0, 4.4, 0.9 ), k * k * k );
      gl_FragColor = vec4( c, 1.0 ); }`,
});

/** Lamp flame: a teardrop on a camera-facing card. uLean bends it toward whatever is displacing the air. */
export const FLAME = { uLean: { value: new Vector2() }, uGut: { value: 0 } };
const flame = () => new ShaderMaterial({
  uniforms: { uTick: U.uTick, uLean: FLAME.uLean, uGut: FLAME.uGut },
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  vertexShader: /* glsl */ `varying vec2 vQ; uniform vec2 uLean;
    void main(){ vQ = position.xy; float t = max( 0.0, position.y ); vec4 c = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); float s = length( modelMatrix[ 0 ].xyz );
      vec3 r = normalize( vec3( viewMatrix[ 0 ][ 0 ], 0.0, viewMatrix[ 2 ][ 0 ] ) );
      vec3 w = c.xyz + ( r * position.x + vec3( 0.0, position.y, 0.0 ) + vec3( uLean.x, 0.0, uLean.y ) * t * t ) * s; gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 ); }`,
  fragmentShader: /* glsl */ `varying vec2 vQ; uniform float uTick, uGut; ${NOISE}
    void main(){ vec2 q = vQ; q.x += ( vn( vec3( q.y * 6.0, uTick * 1.7, 0.0 ) ) - 0.5 ) * 0.14 * q.y; float h = 1.0 - uGut * 0.6;
      float w = 0.2 * sqrt( max( 0.0, q.y + 0.1 ) ) * max( 0.0, 1.0 - q.y / h ); float d = 1.0 - smoothstep( w * 0.35, w + 0.02, abs( q.x ) ); d *= smoothstep( - 0.1, 0.05, q.y );
      vec3 c = mix( vec3( 7.5, 2.0, 0.28 ), vec3( 13.0, 7.5, 2.8 ), smoothstep( 0.55, 0.12, q.y ) * d ); c = mix( c, vec3( 0.3, 0.6, 2.4 ), smoothstep( 0.14, 0.0, q.y ) * 0.75 );
      gl_FragColor = vec4( c * d, 0.0 ); }`,
});

export function makeMats(): Mats {
  const water = scanMaterial({ SLIP: '', WATER: '' }, { transparent: true, opacity: 0.72 });
  water.blending = NormalBlending;
  const lits: MeshStandardMaterial[] = [];
  return {
    scan: scanMaterial({}),
    actor: scanMaterial({ ACTOR: '' }),
    cloth: scanMaterial({ CLOTHY: '' }, { double: true }),
    slip: scanMaterial({ SLIP: '' }),
    water,
    fire: fire(),
    flame: flame(),
    lit(rgb, gain) { const m = scanMaterial({}); m.emissive.setRGB(rgb[0], rgb[1], rgb[2]); m.emissiveIntensity = gain; lits.push(m); return m; },
  };
}
