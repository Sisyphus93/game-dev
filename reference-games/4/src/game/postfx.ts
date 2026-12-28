import * as THREE from "three";
import { LAYER_FX, LAYER_STATIC, NOISE_GLSL, fxUniforms } from "./materials";

export type Quality = "low" | "medium" | "high";

export const QUALITY = {
  low: { pixel: 0.85, maxPixel: 1, samples: 0, rays: 0, steps: 0, vol: 16, dof: 22, bloom: 5 },
  medium: { pixel: 1, maxPixel: 1.1, samples: 2, rays: 4, steps: 5, vol: 26, dof: 34, bloom: 6 },
  high: { pixel: 1, maxPixel: 1.35, samples: 4, rays: 7, steps: 6, vol: 40, dof: 52, bloom: 6 },
};

/** World unit → millimetres for the miniature-scale depth-of-field. */
export const UNIT_MM = 150;
export const MAX_LIGHTS = 6;

export interface FrameParams {
  time: number;
  stopTime: number;
  moonDir: THREE.Vector3;
  moonColor: THREE.Color;
  fogColor: THREE.Color;
  density: number;
  heightBase: number;
  heightFalloff: number;
  lights: { pos: THREE.Vector3; color: THREE.Color; radius: number }[];
  spotPos: THREE.Vector3;
  spotDir: THREE.Vector3;
  spotColor: THREE.Color;
  focus: number;
  focal: number;
  aperture: number;
  nearExempt: number;
  exposure: number;
  damage: number;
  fade: number;
  lowFlame: number;
}

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform float uNear; uniform float uFar;
float linDist(float d){ return (uNear*uFar)/(uFar - d*(uFar-uNear)); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }
`;

function pass(frag: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, defines, depthTest: false, depthWrite: false });
}

function target(w: number, h: number, opts: Partial<THREE.RenderTargetOptions> = {}) {
  return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    ...opts,
  });
}

export class PostFX {
  private renderer: THREE.WebGLRenderer;
  private quality: Quality = "high";
  private w = 1;
  private h = 1;
  private quad: THREE.Mesh;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private rtScene!: THREE.WebGLRenderTarget;
  private rtAO!: THREE.WebGLRenderTarget;
  private rtAOb!: THREE.WebGLRenderTarget;
  private rtVol!: THREE.WebGLRenderTarget;
  private rtHDR!: THREE.WebGLRenderTarget;
  private rtHalf!: THREE.WebGLRenderTarget;
  private rtNear!: THREE.WebGLRenderTarget;
  private rtNearB!: THREE.WebGLRenderTarget;
  private rtGather!: THREE.WebGLRenderTarget;
  private rtDof!: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private shadowRT: THREE.WebGLRenderTarget;
  private shadowMatrix = new THREE.Matrix4();
  private shadowCam = new THREE.OrthographicCamera(-60, 60, 60, -60, 1, 260);
  private depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });

  private mSSRT!: THREE.ShaderMaterial;
  private mBlur: THREE.ShaderMaterial;
  private mVol!: THREE.ShaderMaterial;
  private mComp: THREE.ShaderMaterial;
  private mPre: THREE.ShaderMaterial;
  private mNear: THREE.ShaderMaterial;
  private mNearB: THREE.ShaderMaterial;
  private mGather!: THREE.ShaderMaterial;
  private mDof: THREE.ShaderMaterial;
  private mDown: THREE.ShaderMaterial;
  private mUp: THREE.ShaderMaterial;
  private mFinal: THREE.ShaderMaterial;
  private dofUniforms: Record<string, THREE.IUniform>;

  constructor(renderer: THREE.WebGLRenderer, lut: THREE.Data3DTexture) {
    this.renderer = renderer;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(tri);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.shadowRT = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: true });
    this.shadowRT.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType);

    this.mBlur = pass(
      /* glsl */ `
      uniform sampler2D tInput; uniform vec2 uTexel; varying vec2 vUv;
      ${DEPTH}
      void main(){
        float c = linDist(texture2D(tDepth, vUv).r);
        vec4 sum = vec4(0.0); float w = 0.0;
        for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){
          vec2 uv = vUv + vec2(float(x),float(y))*uTexel;
          float d = linDist(texture2D(tDepth, uv).r);
          float k = exp(-abs(d-c)*14.0/max(c,1.0)) * exp(-float(x*x+y*y)*0.16);
          sum += texture2D(tInput, uv)*k; w += k;
        }
        gl_FragColor = sum / max(w, 1e-4);
      }`,
      { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, tDepth: { value: null }, uNear: fxUniforms.uNear, uFar: fxUniforms.uFar },
    );

    this.mComp = pass(
      /* glsl */ `
      uniform sampler2D tScene; uniform sampler2D tAO; uniform sampler2D tVol;
      uniform vec2 uHalfTexel; uniform float uUseAO; varying vec2 vUv;
      ${DEPTH}
      vec4 upsample(sampler2D tex, float c){
        vec4 sum = vec4(0.0); float w = 0.0;
        for(int i=0;i<4;i++){
          vec2 o = vec2(i==0||i==2 ? -0.5 : 0.5, i<2 ? -0.5 : 0.5) * uHalfTexel;
          float d = linDist(texture2D(tDepth, vUv+o).r);
          float k = 1.0/(0.02 + abs(d-c)/max(c,1.0)*12.0);
          sum += texture2D(tex, vUv+o)*k; w += k;
        }
        return sum / w;
      }
      void main(){
        vec3 col = texture2D(tScene, vUv).rgb;
        float c = linDist(texture2D(tDepth, vUv).r);
        float lum = dot(col, vec3(0.2126,0.7152,0.0722));
        if (uUseAO > 0.5) {
          vec4 ao = upsample(tAO, c);
          float a = mix(ao.a, 1.0, clamp(lum - 0.7, 0.0, 1.0));
          vec3 albedo = clamp(col / (lum + 0.12) * 0.32, 0.0, 1.0);
          col = col * a + ao.rgb * albedo * 0.9;
        }
        vec4 v = upsample(tVol, c);
        col = col * v.a + v.rgb;
        gl_FragColor = vec4(col, 1.0);
      }`,
      {
        tScene: { value: null },
        tAO: { value: null },
        tVol: { value: null },
        tDepth: { value: null },
        uHalfTexel: { value: new THREE.Vector2() },
        uUseAO: { value: 1 },
        uNear: fxUniforms.uNear,
        uFar: fxUniforms.uFar,
      },
    );

    // ---------- depth of field ----------
    this.dofUniforms = {
      uFocus: { value: 5 },
      uFocal: { value: 40 },
      uCocK: { value: 1 },
      uMaxCoc: { value: 12 },
      uNearExempt: { value: 0 },
      uNear: fxUniforms.uNear,
      uFar: fxUniforms.uFar,
    };
    const COC = /* glsl */ `
      uniform float uFocus; uniform float uFocal; uniform float uCocK; uniform float uMaxCoc; uniform float uNearExempt;
      float cocAt(float dist){
        float D = max(dist*${UNIT_MM.toFixed(1)}, 1.0);
        float S = max(uFocus*${UNIT_MM.toFixed(1)}, uFocal*2.0);
        float c = uCocK / (S - uFocal) * (D - S) / D;
        if (c > 0.0) c *= 0.62;
        if (uNearExempt > 0.0 && dist < uNearExempt) c *= 0.12;
        return clamp(c, -uMaxCoc, uMaxCoc);
      }
    `;
    this.mPre = pass(
      /* glsl */ `
      uniform sampler2D tColor; uniform vec2 uTexel; varying vec2 vUv;
      ${DEPTH}
      ${COC}
      void main(){
        vec3 c = vec3(0.0);
        c += texture2D(tColor, vUv + uTexel*vec2(-0.5,-0.5)).rgb;
        c += texture2D(tColor, vUv + uTexel*vec2( 0.5,-0.5)).rgb;
        c += texture2D(tColor, vUv + uTexel*vec2(-0.5, 0.5)).rgb;
        c += texture2D(tColor, vUv + uTexel*vec2( 0.5, 0.5)).rgb;
        float coc = cocAt(linDist(texture2D(tDepth, vUv).r));
        gl_FragColor = vec4(min(c*0.25, vec3(40.0)), coc);
      }`,
      { tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, ...this.dofUniforms },
    );
    this.mNear = pass(
      /* glsl */ `
      uniform sampler2D tHalf; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        float m = 0.0;
        for(int x=0;x<4;x++) for(int y=0;y<4;y++){
          m = max(m, -texture2D(tHalf, vUv + (vec2(float(x),float(y))-1.5)*uTexel).a);
        }
        gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
      }`,
      { tHalf: { value: null }, uTexel: { value: new THREE.Vector2() } },
    );
    this.mNearB = pass(
      /* glsl */ `
      uniform sampler2D tNear; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        float m = 0.0; float s = 0.0; float w = 0.0;
        for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){
          float v = texture2D(tNear, vUv + vec2(float(x),float(y))*uTexel).r;
          float k = exp(-float(x*x+y*y)*0.3);
          s += v*k; w += k; m = max(m, v*k);
        }
        gl_FragColor = vec4(max(s/w, m*0.8), 0.0, 0.0, 1.0);
      }`,
      { tNear: { value: null }, uTexel: { value: new THREE.Vector2() } },
    );
    this.mDof = pass(
      /* glsl */ `
      uniform sampler2D tColor; uniform sampler2D tBlur; varying vec2 vUv;
      ${DEPTH}
      ${COC}
      void main(){
        vec3 sharp = texture2D(tColor, vUv).rgb;
        vec4 blur = texture2D(tBlur, vUv);
        float c = abs(cocAt(linDist(texture2D(tDepth, vUv).r)));
        float m = max(smoothstep(0.6, 1.9, c), blur.a);
        gl_FragColor = vec4(mix(sharp, blur.rgb, m), 1.0);
      }`,
      { tColor: { value: null }, tBlur: { value: null }, tDepth: { value: null }, ...this.dofUniforms },
    );

    // ---------- bloom ----------
    this.mDown = pass(
      /* glsl */ `
      uniform sampler2D tInput; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
      vec3 s(float x, float y){ return texture2D(tInput, vUv + vec2(x,y)*uTexel).rgb; }
      void main(){
        vec3 a=s(-2.0,2.0), b=s(0.0,2.0), c=s(2.0,2.0), d=s(-2.0,0.0), e=s(0.0,0.0), f=s(2.0,0.0),
             g=s(-2.0,-2.0), h=s(0.0,-2.0), i=s(2.0,-2.0), j=s(-1.0,1.0), k=s(1.0,1.0), l=s(-1.0,-1.0), m=s(1.0,-1.0);
        vec3 col = e*0.125 + (a+c+g+i)*0.03125 + (b+d+f+h)*0.0625 + (j+k+l+m)*0.125;
        if (uThreshold > 0.0) {
          float br = max(col.r, max(col.g, col.b));
          float knee = 0.5;
          float soft = clamp(br - uThreshold + knee, 0.0, 2.0*knee);
          soft = soft*soft/(4.0*knee+1e-4);
          col *= max(soft, br - uThreshold) / max(br, 1e-4);
          col = min(col, vec3(18.0));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
      { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } },
    );
    this.mUp = pass(
      /* glsl */ `
      uniform sampler2D tLow; uniform sampler2D tHigh; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec3 s = texture2D(tLow, vUv).rgb*4.0;
        s += (texture2D(tLow, vUv+vec2(uTexel.x,0.0)).rgb + texture2D(tLow, vUv-vec2(uTexel.x,0.0)).rgb + texture2D(tLow, vUv+vec2(0.0,uTexel.y)).rgb + texture2D(tLow, vUv-vec2(0.0,uTexel.y)).rgb)*2.0;
        s += texture2D(tLow, vUv+uTexel).rgb + texture2D(tLow, vUv-uTexel).rgb + texture2D(tLow, vUv+vec2(uTexel.x,-uTexel.y)).rgb + texture2D(tLow, vUv+vec2(-uTexel.x,uTexel.y)).rgb;
        gl_FragColor = vec4(texture2D(tHigh, vUv).rgb + s/16.0*0.85, 1.0);
      }`,
      { tLow: { value: null }, tHigh: { value: null }, uTexel: { value: new THREE.Vector2() } },
    );

    // ---------- grade ----------
    this.mFinal = pass(
      /* glsl */ `
      precision highp sampler3D;
      uniform sampler2D tColor; uniform sampler2D tBloom; uniform sampler3D tLUT;
      uniform float uExposure; uniform float uTime; uniform float uStop; uniform float uDamage; uniform float uFade; uniform float uLowFlame; uniform float uAspect;
      varying vec2 vUv;
      float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
      vec3 aces(vec3 v){
        const mat3 IN = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
        const mat3 OUT = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
        v = IN*v;
        vec3 a = v*(v+0.0245786)-0.000090537;
        vec3 b = v*(0.983729*v+0.4329510)+0.238081;
        return clamp(OUT*(a/b), 0.0, 1.0);
      }
      vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,0.0), vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
      void main(){
        // film gate weave at the puppet frame rate
        vec2 uv = vUv + (vec2(h21(vec2(uStop*7.1, 1.0)), h21(vec2(uStop*3.3, 9.0))) - 0.5) * 0.0011;
        vec2 d = uv - 0.5;
        vec2 ca = d * dot(d,d) * 0.011;
        vec3 col = vec3(texture2D(tColor, uv-ca).r, texture2D(tColor, uv).g, texture2D(tColor, uv+ca).b);
        vec3 bloom = texture2D(tBloom, uv).rgb;
        col += bloom * 0.085;
        col += vec3(1.0,0.2,0.05) * dot(bloom, vec3(0.3333)) * 0.04;   // halation
        col *= uExposure;
        vec2 vd = d * vec2(uAspect, 1.0) / max(uAspect, 1.0);
        float cos2 = 1.0 / (1.0 + dot(vd,vd)*1.35);
        col *= mix(1.0, cos2*cos2, 0.8);                                // cos^4 falloff
        float l = dot(col, vec3(0.2126,0.7152,0.0722));
        col = mix(col, vec3(l)*vec3(0.82,0.94,1.16), uLowFlame*0.8);
        col = toSRGB(aces(col));
        col = texture(tLUT, col*(31.0/32.0) + 0.5/32.0).rgb;
        col *= 1.0 - smoothstep(0.55, 1.1, length(d*vec2(1.0,1.1))*1.38) * 0.5; // matte box
        col = mix(col, vec3(0.42,0.02,0.0), uDamage * smoothstep(0.12, 0.72, length(d)));
        float g = h21(gl_FragCoord.xy*0.71 + fract(floor(uTime*24.0)*0.1373)*173.0) + h21(gl_FragCoord.xy*1.37 + floor(uTime*24.0)*3.1) - 1.0;
        float lum = dot(col, vec3(0.3333));
        col += g * 0.034 * (1.0 - lum*0.75);
        col *= 1.0 - uFade;
        gl_FragColor = vec4(col, 1.0);
      }`,
      {
        tColor: { value: null },
        tBloom: { value: null },
        tLUT: { value: lut },
        uExposure: { value: 1 },
        uTime: { value: 0 },
        uStop: { value: 0 },
        uDamage: { value: 0 },
        uFade: { value: 0 },
        uLowFlame: { value: 0 },
        uAspect: { value: 1 },
      },
    );
    this.buildQualityMaterials();
  }

  private buildQualityMaterials() {
    const q = QUALITY[this.quality];
    this.mSSRT?.dispose();
    this.mVol?.dispose();
    this.mGather?.dispose();
    this.mSSRT = pass(
      /* glsl */ `
      uniform sampler2D tColor; uniform mat4 uProj; uniform mat4 uInvProj; uniform vec2 uTexel; uniform float uTime; varying vec2 vUv;
      ${DEPTH}
      vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = uInvProj*vec4(uv*2.0-1.0, d*2.0-1.0, 1.0); return p.xyz/p.w; }
      void main(){
        float depth = texture2D(tDepth, vUv).r;
        if (depth >= 0.99999) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
        vec3 P = viewPos(vUv);
        vec3 r = viewPos(vUv+vec2(uTexel.x,0.0))-P, l = P-viewPos(vUv-vec2(uTexel.x,0.0));
        vec3 u = viewPos(vUv+vec2(0.0,uTexel.y))-P, b = P-viewPos(vUv-vec2(0.0,uTexel.y));
        vec3 N = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(u.z)<abs(b.z)?u:b));
        vec3 T = normalize(cross(abs(N.z)<0.9?vec3(0,0,1):vec3(1,0,0), N));
        vec3 B = cross(N, T);
        float noise = ign(gl_FragCoord.xy);
        float radius = 0.9;
        float occ = 0.0; vec3 gi = vec3(0.0);
        for(int i=0;i<RAYS;i++){
          float fi = (float(i)+noise)/float(RAYS);
          float phi = 6.2831853*fract(float(i)*0.618034 + noise);
          float ct = sqrt(1.0 - fi*0.88), st = sqrt(1.0-ct*ct);
          vec3 dir = T*cos(phi)*st + B*sin(phi)*st + N*ct;
          float jit = fract(noise*7.13 + float(i)*0.37);
          for(int s=0;s<STEPS;s++){
            float k = (float(s)+0.35+jit*0.65)/float(STEPS);
            float t = radius*k*k + 0.02;
            vec3 Q = P + N*(0.015 - P.z*0.0015) + dir*t;
            vec4 clip = uProj*vec4(Q,1.0);
            vec2 suv = clip.xy/clip.w*0.5+0.5;
            if (suv.x<0.0||suv.x>1.0||suv.y<0.0||suv.y>1.0) break;
            vec3 S = viewPos(suv);
            float diff = S.z - Q.z;
            if (diff > 0.012 && diff < 0.55) {
              float att = 1.0 - k*0.7;
              occ += att;
              vec3 hc = min(texture2D(tColor, suv).rgb, vec3(3.0));
              gi += hc * att * clamp(dot(N, normalize(S-P))*1.4, 0.0, 1.0);
              break;
            }
          }
        }
        occ /= float(RAYS); gi /= float(RAYS);
        gl_FragColor = vec4(gi, 1.0 - clamp(occ*1.15, 0.0, 0.82));
      }`,
      {
        tColor: { value: null },
        tDepth: { value: null },
        uProj: { value: new THREE.Matrix4() },
        uInvProj: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uNear: fxUniforms.uNear,
        uFar: fxUniforms.uFar,
      },
      { RAYS: Math.max(1, q.rays), STEPS: Math.max(1, q.steps) },
    );

    this.mVol = pass(
      /* glsl */ `
      uniform sampler2D tShadow; uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform mat4 uShadowMatrix; uniform vec3 uCamPos;
      uniform vec3 uMoonDir; uniform vec3 uMoonColor; uniform vec3 uFogColor; uniform float uDensity; uniform float uBase; uniform float uFalloff; uniform float uTime;
      uniform vec4 uLPos[${MAX_LIGHTS}]; uniform vec3 uLCol[${MAX_LIGHTS}];
      uniform vec3 uSpotPos; uniform vec3 uSpotDir; uniform vec3 uSpotColor;
      varying vec2 vUv;
      ${DEPTH}
      ${NOISE_GLSL}
      float density(vec3 p){
        float h = exp(-max(p.y - uBase, 0.0)*uFalloff);
        float n = vnoise(p*0.42 + vec3(uTime*0.14, -uTime*0.04, uTime*0.09))*0.68 + vnoise(p*1.25 - vec3(uTime*0.22, 0.0, uTime*0.11))*0.32;
        return uDensity * (0.16 + h) * (0.2 + 2.0*n*n);
      }
      float moonVis(vec3 p){
        vec4 sc = uShadowMatrix*vec4(p,1.0);
        if (sc.x<0.0||sc.x>1.0||sc.y<0.0||sc.y>1.0||sc.z>1.0) return 1.0;
        return sc.z - 0.0012 > texture2D(tShadow, sc.xy).r ? 0.0 : 1.0;
      }
      void main(){
        float d = texture2D(tDepth, vUv).r;
        vec4 v = uInvProj*vec4(vUv*2.0-1.0, d*2.0-1.0, 1.0); v /= v.w;
        vec3 wp = (uCamWorld*v).xyz;
        vec3 rd = wp - uCamPos; float dist = length(rd); rd /= dist;
        float maxD = min(dist, 70.0);
        float jitter = ign(gl_FragCoord.xy + floor(mod(uTime*30.0, 8.0))*5.3);
        float mu = dot(rd, uMoonDir);
        float g = 0.62;
        float phase = 0.12 + (1.0-g*g)/pow(1.0+g*g-2.0*g*mu, 1.5)*0.22;
        float T = 1.0; vec3 L = vec3(0.0);
        float prev = 0.0;
        for(int i=0;i<VOL_STEPS;i++){
          float k = (float(i)+jitter)/float(VOL_STEPS);
          float t = maxD * pow(k, 1.6);
          float stepLen = t - prev; prev = t;
          vec3 p = uCamPos + rd*t;
          float dens = density(p);
          vec3 S = uFogColor;
          S += uMoonColor * phase * moonVis(p);
          for(int j=0;j<${MAX_LIGHTS};j++){
            vec3 lv = uLPos[j].xyz - p; float r2 = dot(lv,lv); float rad2 = uLPos[j].w*uLPos[j].w;
            if (r2 < rad2) { float f = 1.0 - r2/rad2; S += uLCol[j] * f*f / (1.0 + r2*2.2) * 0.9; }
          }
          vec3 sv = p - uSpotPos; float sd = length(sv);
          if (sd < 20.0) {
            float c = dot(sv/max(sd,1e-3), uSpotDir);
            float cone = smoothstep(0.905, 0.975, c);
            S += uSpotColor * cone * (1.0 - sd/20.0) / (0.35 + sd*0.12) * 3.2;
          }
          float st = exp(-dens*stepLen);
          L += T * S * (1.0 - st);
          T *= st;
        }
        gl_FragColor = vec4(L, T);
      }`,
      {
        tDepth: { value: null },
        tShadow: { value: this.shadowRT.depthTexture },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uShadowMatrix: { value: this.shadowMatrix },
        uCamPos: { value: new THREE.Vector3() },
        uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonColor: { value: new THREE.Color() },
        uFogColor: { value: new THREE.Color() },
        uDensity: { value: 0.03 },
        uBase: { value: 0 },
        uFalloff: { value: 0.4 },
        uTime: { value: 0 },
        uLPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, -100, 0, 0.1)) },
        uLCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color(0, 0, 0)) },
        uSpotPos: { value: new THREE.Vector3() },
        uSpotDir: { value: new THREE.Vector3(0, -1, 0) },
        uSpotColor: { value: new THREE.Color(0, 0, 0) },
        uNear: fxUniforms.uNear,
        uFar: fxUniforms.uFar,
      },
      { VOL_STEPS: q.vol },
    );

    this.mGather = pass(
      /* glsl */ `
      uniform sampler2D tHalf; uniform sampler2D tNear; uniform vec2 uTexel; varying vec2 vUv;
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }
      void main(){
        vec4 center = texture2D(tHalf, vUv);
        float coc = center.a;
        float near = texture2D(tNear, vUv).r;
        float radius = max(abs(coc), near);
        if (radius < 0.55) { gl_FragColor = vec4(center.rgb, 0.0); return; }
        vec3 acc = center.rgb; float wsum = 1.0; float fgW = 0.0;
        float rot = ign(gl_FragCoord.xy)*1.6;
        vec2 fromC = vUv - 0.5;
        for(int i=0;i<DOF_N;i++){
          float r = sqrt((float(i)+0.5)/float(DOF_N));
          float th = float(i)*2.39996323 + rot;
          vec2 disc = vec2(cos(th), sin(th))*r;
          if (length(disc + fromC*0.85) > 1.18) continue;           // cat's-eye at frame edges
          vec4 s = texture2D(tHalf, vUv + disc*vec2(0.84,1.04)*radius*uTexel); // oval, faintly anamorphic
          float sc = abs(s.a);
          if (s.a > coc) sc = min(sc, max(abs(coc), 0.4)*2.0);
          float dist = r*radius;
          float w = smoothstep(dist-1.0, dist+1.0, sc);
          float lum = dot(s.rgb, vec3(0.299,0.587,0.114));
          w *= 1.0 + min(lum*lum*0.35, 3.0);                          // bright bokeh discs
          acc += s.rgb*w; wsum += w;
          if (s.a < -0.5) fgW += smoothstep(dist-1.0, dist+1.0, sc);
        }
        float nearAlpha = clamp(fgW/float(DOF_N)*3.5, 0.0, 1.0) * smoothstep(0.5, 1.5, near);
        float alpha = max(smoothstep(0.55, 1.7, abs(coc)), nearAlpha);
        gl_FragColor = vec4(acc/wsum, alpha);
      }`,
      { tHalf: { value: null }, tNear: { value: null }, uTexel: { value: new THREE.Vector2() } },
      { DOF_N: q.dof },
    );
  }

  setQuality(q: Quality) {
    if (q === this.quality && this.rtScene) return;
    this.quality = q;
    this.buildQualityMaterials();
    this.setSize(this.w, this.h, true);
  }

  setSize(w: number, h: number, force = false) {
    if (!force && w === this.w && h === this.h && this.rtScene) return;
    this.w = w;
    this.h = h;
    const q = QUALITY[this.quality];
    this.disposeTargets();
    this.rtScene = target(w, h, { depthBuffer: true, samples: q.samples });
    this.rtScene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    const hw = w >> 1;
    const hh = h >> 1;
    this.rtAO = target(hw, hh);
    this.rtAOb = target(hw, hh);
    this.rtVol = target(hw, hh);
    this.rtHDR = target(w, h);
    this.rtHalf = target(hw, hh);
    this.rtNear = target(w >> 3, h >> 3);
    this.rtNearB = target(w >> 3, h >> 3);
    this.rtGather = target(hw, hh);
    this.rtDof = target(w, h);
    let bw = hw;
    let bh = hh;
    for (let i = 0; i < q.bloom; i++) {
      this.down.push(target(bw, bh));
      this.up.push(target(bw, bh));
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
  }

  private disposeTargets() {
    if (!this.rtScene) return;
    this.rtScene.depthTexture?.dispose();
    [this.rtScene, this.rtAO, this.rtAOb, this.rtVol, this.rtHDR, this.rtHalf, this.rtNear, this.rtNearB, this.rtGather, this.rtDof, ...this.down, ...this.up].forEach((t) => t.dispose());
    this.down = [];
    this.up = [];
  }

  /** Renders static geometry from the moon once; the fog raymarcher samples it for god rays. */
  renderStaticShadow(scene: THREE.Scene, moonDir: THREE.Vector3, center: THREE.Vector3) {
    const cam = this.shadowCam;
    cam.position.copy(center).addScaledVector(moonDir, 120);
    cam.up.set(0, 1, 0);
    cam.lookAt(center);
    cam.layers.set(LAYER_STATIC);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    const prev = scene.overrideMaterial;
    scene.overrideMaterial = this.depthOnly;
    this.renderer.setRenderTarget(this.shadowRT);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    this.renderer.setRenderTarget(null);
    scene.overrideMaterial = prev;
    this.shadowMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.shadowMatrix.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  }

  private blit(mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, p: FrameParams) {
    const r = this.renderer;
    const q = QUALITY[this.quality];
    const { w, h } = this;
    const hw = w >> 1;
    const hh = h >> 1;
    fxUniforms.uResolution.value.set(w, h);
    fxUniforms.uNear.value = camera.near;
    fxUniforms.uFar.value = camera.far;

    // 1. opaque world (shadows update here only)
    r.shadowMap.needsUpdate = true;
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);
    const depth = this.rtScene.depthTexture!;
    fxUniforms.uSceneDepth.value = depth;

    // 2. screen-space ray traced AO + one bounce
    const useAO = q.rays > 0;
    if (useAO) {
      const u = this.mSSRT.uniforms;
      u.tColor.value = this.rtScene.texture;
      u.tDepth.value = depth;
      u.uProj.value.copy(camera.projectionMatrix);
      u.uInvProj.value.copy(camera.projectionMatrixInverse);
      u.uTexel.value.set(2 / w, 2 / h);
      this.blit(this.mSSRT, this.rtAO);
      this.mBlur.uniforms.tInput.value = this.rtAO.texture;
      this.mBlur.uniforms.tDepth.value = depth;
      this.mBlur.uniforms.uTexel.value.set(1 / hw, 1 / hh);
      this.blit(this.mBlur, this.rtAOb);
    }

    // 3. volumetric raymarch
    const v = this.mVol.uniforms;
    v.tDepth.value = depth;
    v.uInvProj.value.copy(camera.projectionMatrixInverse);
    v.uCamWorld.value.copy(camera.matrixWorld);
    camera.getWorldPosition(v.uCamPos.value);
    v.uMoonDir.value.copy(p.moonDir);
    v.uMoonColor.value.copy(p.moonColor);
    v.uFogColor.value.copy(p.fogColor);
    v.uDensity.value = p.density;
    v.uBase.value = p.heightBase;
    v.uFalloff.value = p.heightFalloff;
    v.uTime.value = p.time % 1000;
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const l = p.lights[i];
      if (l) {
        v.uLPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.radius);
        v.uLCol.value[i].copy(l.color);
      } else {
        v.uLPos.value[i].set(0, -100, 0, 0.1);
        v.uLCol.value[i].setRGB(0, 0, 0);
      }
    }
    v.uSpotPos.value.copy(p.spotPos);
    v.uSpotDir.value.copy(p.spotDir);
    v.uSpotColor.value.copy(p.spotColor);
    this.blit(this.mVol, this.rtVol);

    // 4. composite
    const c = this.mComp.uniforms;
    c.tScene.value = this.rtScene.texture;
    c.tAO.value = this.rtAOb.texture;
    c.tVol.value = this.rtVol.texture;
    c.tDepth.value = depth;
    c.uHalfTexel.value.set(1 / hw, 1 / hh);
    c.uUseAO.value = useAO ? 1 : 0;
    this.blit(this.mComp, this.rtHDR);

    // 5. emissive FX (flames, glows, particles) over the fog, depth-tested in shader
    const layers = camera.layers.mask;
    camera.layers.set(LAYER_FX);
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.rtHDR);
    r.render(scene, camera);
    r.autoClear = auto;
    camera.layers.mask = layers;

    // 6. bokeh depth of field
    const d = this.dofUniforms;
    d.uFocus.value = p.focus;
    d.uFocal.value = p.focal;
    d.uCocK.value = ((p.focal * p.focal) / p.aperture) * (hh / camera.getFilmHeight()) * 0.5;
    d.uMaxCoc.value = Math.max(4, hh * 0.022);
    d.uNearExempt.value = p.nearExempt;
    this.mPre.uniforms.tColor.value = this.rtHDR.texture;
    this.mPre.uniforms.tDepth.value = depth;
    this.mPre.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.blit(this.mPre, this.rtHalf);
    this.mNear.uniforms.tHalf.value = this.rtHalf.texture;
    this.mNear.uniforms.uTexel.value.set(1 / hw, 1 / hh);
    this.blit(this.mNear, this.rtNear);
    this.mNearB.uniforms.tNear.value = this.rtNear.texture;
    this.mNearB.uniforms.uTexel.value.set(8 / w, 8 / h);
    this.blit(this.mNearB, this.rtNearB);
    this.mGather.uniforms.tHalf.value = this.rtHalf.texture;
    this.mGather.uniforms.tNear.value = this.rtNearB.texture;
    this.mGather.uniforms.uTexel.value.set(1 / hw, 1 / hh);
    this.blit(this.mGather, this.rtGather);
    this.mDof.uniforms.tColor.value = this.rtHDR.texture;
    this.mDof.uniforms.tBlur.value = this.rtGather.texture;
    this.mDof.uniforms.tDepth.value = depth;
    this.blit(this.mDof, this.rtDof);

    // 7. bloom pyramid
    let src: THREE.Texture = this.rtDof.texture;
    let sw = w;
    let sh = h;
    for (let i = 0; i < this.down.length; i++) {
      this.mDown.uniforms.tInput.value = src;
      this.mDown.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      this.mDown.uniforms.uThreshold.value = i === 0 ? 1.05 : 0;
      this.blit(this.mDown, this.down[i]);
      src = this.down[i].texture;
      sw = this.down[i].width;
      sh = this.down[i].height;
    }
    let low = this.down[this.down.length - 1];
    for (let i = this.down.length - 2; i >= 0; i--) {
      this.mUp.uniforms.tLow.value = low.texture;
      this.mUp.uniforms.tHigh.value = this.down[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / low.width, 1 / low.height);
      this.blit(this.mUp, this.up[i]);
      low = this.up[i];
    }

    // 8. film grade to screen
    const f = this.mFinal.uniforms;
    f.tColor.value = this.rtDof.texture;
    f.tBloom.value = this.up[0].texture;
    f.uExposure.value = p.exposure;
    f.uTime.value = p.time % 1000;
    f.uStop.value = p.stopTime % 1000;
    f.uDamage.value = p.damage;
    f.uFade.value = p.fade;
    f.uLowFlame.value = p.lowFlame;
    f.uAspect.value = w / h;
    this.blit(this.mFinal, null);
  }

  dispose() {
    this.disposeTargets();
    this.shadowRT.dispose();
    this.shadowRT.depthTexture?.dispose();
  }
}
