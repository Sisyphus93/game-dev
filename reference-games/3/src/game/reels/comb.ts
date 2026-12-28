/**
 * Reel Three. The cavity behind the wallpaper, floor to rafters full of comb,
 * and the bees coming up it like water. Light arrives through wax: 2200 K
 * from inside the cells, one 7000 K crack at the top.
 */
import * as THREE from "three";
import { clamp, damp, kelvin, lerp, noise3, rng, smooth, TAU, v3 } from "../core/math";
import { RAPIER } from "../core/physics";
import { GI_GLSL, shared } from "../render/materials";
import type { BeeGroup } from "../actors/swarm";
import type { Builder } from "../world/builder";
import { Crumble, Door, Hive, Mover } from "../world/entities";
import { chunk, type G, line, merge, ngon, type P3, paint, place, prism, spline, stack, tube } from "../world/geo";
import { combField, drips } from "../world/props";
import type { Reel, Set } from "./types";

const TOP = 44,
  BOT = -15;
const wallR = (a: number, y: number) => 11.5 + 1.15 * noise3(Math.cos(a) * 1.7, y * 0.13, Math.sin(a) * 1.7) + 0.35 * noise3(Math.cos(a) * 5, y * 0.4, Math.sin(a) * 5);
const SUN: P3 = [0.16, 0.97, 0.13];

let carpet: THREE.Mesh | null = null;
let tideBees: BeeGroup | null = null;
let hold = 0;

function build(b: Builder): Set {
  const { ctx } = b,
    r = rng(909);

  /* ---- the wall ---- */
  {
    const P: number[] = [],
      I: number[] = [],
      N = 60,
      M = 52;
    for (let j = 0; j <= M; j++) {
      const y = lerp(BOT, TOP, j / M);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU,
          R = wallR(a, y) + 0.35;
        P.push(Math.cos(a) * R, y, Math.sin(a) * R);
        if (j < M) {
          const q = j * N,
            n = (i + 1) % N;
          I.push(q + i, q + n, q + N + i, q + n, q + N + n, q + N + i);
        }
      }
    }
    const g = new THREE.BufferGeometry() as G;
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    paint(g, (_x, y) => {
      const k = lerp(0.35, 1, smooth(-6, 22, y));
      return [k, k * 0.86, k * 0.7];
    });
    b.put("comb", g, { solid: "mesh", shadow: false });
    // cells, set in a true hexagonal lattice around the bore
    const s = 1.36,
      dy = 0.84 * s,
      pts: { p: THREE.Vector3; n: THREE.Vector3; s: number }[] = [];
    for (let j = 0, y = BOT + 5; y < TOP - 1; j++, y += dy) {
      const n = Math.round((TAU * 11.5) / (0.97 * s));
      for (let i = 0; i < n; i++) {
        const a = ((i + (j % 2) * 0.5) / n) * TAU;
        if (noise3(Math.cos(a) * 2.4 + 8, y * 0.16, Math.sin(a) * 2.4) > 0.42) continue;
        const R = wallR(a, y);
        pts.push({ p: v3(Math.cos(a) * R, y, Math.sin(a) * R), n: v3(-Math.cos(a), 0.06, -Math.sin(a)).normalize(), s });
      }
    }
    combField(b, pts, 0.13, 0.95);
    // studs and lath where the comb has let go of the house
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.4,
        R = 10.75;
      b.put("wood", chunk(0.5, TOP - BOT, 0.34, { seed: i, amp: 0.04, cell: 2.6, tint: [0.72, 0.56, 0.42] }), { at: [Math.cos(a) * R, (TOP + BOT) / 2, Math.sin(a) * R], rot: [0, -a + Math.PI / 2, 0], solid: "hull" });
      for (let k = 0; k < 9; k++) b.put("wood", chunk(2.6 + r() * 1.6, 0.17, 0.06, { seed: k + i * 9, axis: 0.5, amp: 0.02, tint: [0.8, 0.64, 0.48] }), { at: [Math.cos(a + 0.12) * 10.95, -2 + r() * 42, Math.sin(a + 0.12) * 10.95], rot: [0, -a + Math.PI / 2, (r() - 0.5) * 0.2] });
    }
    // the ceiling, split
    b.put("comb", place(prism(ngon(18, 13.4, 0, 0.1), 0.6, { amp: 0.2 }), [-7.5, TOP, 0]), { solid: "hull" });
    b.put("comb", place(prism(ngon(18, 13.4, 0, 0.1), 0.6, { amp: 0.2 }), [8.9, TOP + 0.4, 1]), { solid: "hull" });
  }

  /* ---- hanging lobes ---- */
  const lobe = (at: P3, w: number, h: number, yaw: number, bend: number) => {
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(v3(...at));
    const surf = (u: number, t: number) => v3(u, -t, bend * Math.cos((u / w) * 2.4) + 0.4 * Math.sin(t * 0.5 + u * 0.4));
    const half = (t: number) => (w / 2) * Math.sqrt(Math.max(0, 1 - (t / h) ** 2)) * (1 + 0.08 * noise3(t, at[0], 2));
    const pts: { p: THREE.Vector3; n: THREE.Vector3; s: number }[] = [],
      sz = 0.82;
    for (let j = 0, t = 0.5; t < h - 0.2; j++, t += 0.84 * sz)
      for (let u = -w / 2 + (j % 2) * 0.485 * sz; u < w / 2; u += 0.97 * sz) {
        if (Math.abs(u) > half(t) - 0.35) continue;
        const p = surf(u, t),
          n = surf(u + 0.1, t).sub(p).cross(surf(u, t + 0.1).sub(p)).normalize();
        for (const s of [1, -1]) pts.push({ p: p.clone().addScaledVector(n, s * 0.52).applyMatrix4(m), n: n.clone().multiplyScalar(s).transformDirection(m), s: sz });
      }
    combField(b, pts, 0.05, 1);
    // solid heart of the lobe: the collider and the rim you see in silhouette
    const seg = 26,
      P: number[] = [],
      I: number[] = [],
      out: [number, number][] = [];
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * h;
      out.push([half(t), t]);
    }
    const ring = [...out, ...out.slice(0, -1).reverse().map(([x, t]) => [-x, t] as [number, number])];
    ring.forEach(([x, t]) => {
      const p = surf(x, t);
      for (const [k, d] of [
        [0.93, 0.5],
        [1.02, 0],
        [0.93, -0.5],
      ]) P.push(p.x * k, p.y, p.z + d);
    });
    const n = ring.length;
    const cF = P.length / 3;
    const c = surf(0, h * 0.4);
    P.push(c.x, c.y, c.z + 0.5, c.x, c.y, c.z - 0.5);
    for (let i = 0; i < n; i++) {
      const q = i * 3,
        e = ((i + 1) % n) * 3;
      I.push(q, q + 1, e, e, q + 1, e + 1, q + 1, q + 2, e + 1, e + 1, q + 2, e + 2, cF, q, e, cF + 1, e + 2, q + 2);
    }
    const g = new THREE.BufferGeometry() as G;
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    paint(g, [1.1, 0.95, 0.75]);
    g.applyMatrix4(m);
    b.put("comb", g, { solid: "mesh" });
    for (const s of [-0.3, 0.05, 0.35]) b.put("wax", tube(spline([[at[0] + Math.cos(yaw) * w * s, at[1] - 0.6, at[2] - Math.sin(yaw) * w * s], [at[0] + Math.cos(yaw) * w * s * 1.5, at[1] + 4, at[2] - Math.sin(yaw) * w * s * 1.5], [at[0] + Math.cos(yaw) * w * s * 2.2, TOP, at[2] - Math.sin(yaw) * w * s * 2.2]]), (t) => 0.34 - 0.16 * Math.sin(t * Math.PI), 14, 8, { amp: 0.25 }));
  };
  lobe([-1.2, 18.2, 0.4], 9.6, 9.4, 0.55, 1.1);
  lobe([1.0, 30.6, -0.6], 9.8, 9.6, -0.75, -1.2);
  lobe([7.6, 9.6, 7.2], 4.2, 6.4, 0.9, 0.5);
  lobe([-8.6, 27.8, 5.2], 4.4, 6.0, -0.6, 0.4);

  /* ---- footing ---- */
  const strut = (x: number, y: number, z: number, rad: number) => {
    const a = Math.atan2(z, x),
      R = wallR(a, y) + 0.2;
    for (const s of [-0.5, 0.5]) {
      const ox = -Math.sin(a) * rad * s,
        oz = Math.cos(a) * rad * s;
      b.put("wax", tube(spline([[x + ox * 0.6, y - 0.34, z + oz * 0.6], [lerp(x, Math.cos(a) * R, 0.55) + ox, y - 1.0 - rad * 0.3, lerp(z, Math.sin(a) * R, 0.55) + oz], [Math.cos(a) * R + ox * 1.8, y - 1.5 - rad * 0.5, Math.sin(a) * R + oz * 1.8]]), (t) => lerp(0.3, 0.5, t) * (0.6 + rad * 0.2), 12, 8, { amp: 0.25, seed: s + x }));
    }
  };
  const hangers: P3[] = [];
  const slab = (x: number, y: number, z: number, rad: number, n = 6) => {
    b.put("wax", prism(ngon(n, rad * 1.06, x, 0.05, y), 0.46, { bevel: 0.1, amp: 0.05, seed: x + y, tint: [1.12, 1.08, 1] }), { at: [x, y - 0.23, z], solid: "hull" });
    b.put("comb", stack([[0.16, -1.5], [rad * 0.42, -1.0], [rad * 0.84, -0.42], [rad * 0.94, -0.2]], n * 2, { amp: 0.16, seed: x }), { at: [x, y, z] });
    strut(x, y, z, rad);
    for (let i = 0; i < 6; i++) {
      const a = r() * TAU;
      hangers.push([x + Math.cos(a) * rad * 0.84, y - 0.42, z + Math.sin(a) * rad * 0.84]);
    }
  };
  const brittle = (x: number, y: number, z: number, rad = 1.22) => {
    new Crumble(ctx, b, { at: [x, y - 0.13, z], outline: ngon(6, rad * 1.05, x * 0.7, 0.03, y), h: 0.26, key: "wax", tint: [1.35, 1.42, 1.5], inner: [1.6, 1.5, 1.2], shards: 12, delay: 0.78 });
    // a pale ring of old comb it was built on, so the spot stays readable when it is gone
    const a = Math.atan2(z, x),
      R = wallR(a, y);
    b.put("comb", tube(line([x + Math.cos(a) * rad * 0.8, y - 0.5, z + Math.sin(a) * rad * 0.8], [Math.cos(a) * R, y - 0.9, Math.sin(a) * R]), 0.16, 6, 7, { amp: 0.2 }));
  };
  slab(0, 0, 7.3, 3.3, 11);
  slab(4.9, 0.9, 4.6, 1.28);
  brittle(7.4, 1.8, 1.5);
  brittle(7.9, 2.7, -2.3);
  slab(5.6, 3.6, -5.7, 1.4);
  const rib = (pts: P3[], r0: number, r1: number, seg = 60) => {
    const c = spline(pts);
    b.put("wax", tube(c, (t) => lerp(r0, r1, t) * (1 + 0.24 * (Math.abs(2 * t - 1) ** 6)), seg, 10, { amp: 0.1, freq: 1.8, seed: pts[0][0], tint: [1.1, 1.05, 0.96] }), { solid: "mesh" });
    for (let i = 1; i < 16; i++) {
      const p = c.getPointAt(i / 16);
      hangers.push([p.x + (r() - 0.5) * 0.3, p.y - r0 * 0.85, p.z + (r() - 0.5) * 0.3]);
    }
  };
  rib([[4.7, 3.36, -5.2], [2.2, 4.3, -3.5], [-1.0, 5.15, -1.0], [-4.2, 6.0, 1.7], [-6.4, 6.6, 3.7]], 0.42, 0.46);
  slab(-7.5, 7.2, 4.5, 1.4);
  brittle(-8.6, 8.1, 0.8);
  slab(-8.0, 9, -3.9, 2.6, 9);
  const h7 = new Hive(ctx, b, { at: [-8.2, 9, -4.2], yaw: 0.9, plinth: null, line: "Then it wasn't him. Somebody went up inside the wall, after the honey." });
  // fanning bees: a hot draught straight up the bore
  slab(-4.0, 8.9, -7.7, 1.35);
  b.put("wax", stack([[0.42, 0], [0.4, 0.3], [0.26, 0.42], [0.3, 0.5], [0.22, 0.52]], 12, { amp: 0.1 }), { at: [-4.0, 8.9, -7.7], solid: "hull" });
  b.put("combglow", stack([[0.2, 0.44], [0.19, 0.45]], 12), { at: [-4.0, 8.9, -7.7], shadow: false });
  b.updrafts.push({ p: v3(-4.0, 8.9, -7.7), r: 1.3, h: 7.2, v: 7.6 });
  b.smoke([-4.0, 9.1, -7.7], 1.2, 9.2, 0.5);
  b.lamp([-4.0, 9.9, -7.7], 2100, 4, 7);
  slab(0, 15.1, -8.3, 1.45);
  brittle(3.9, 16, -7.1);
  {
    const g = prism(ngon(6, 1.3, 0.2, 0.04), 0.34, { bevel: 0.08, amp: 0.04, tint: [1.1, 1.0, 0.85] });
    const shell = merge([place(chunk(0.24, 0.5, 0.24, { taper: 2.4, amp: 0.05 }), [0, -0.4, 0])]);
    new Mover(ctx, b, [["wax", g], ["comb", shell]], [RAPIER.ColliderDesc.cylinder(0.17, 1.2)], (t, p) => p.set(7.6 + 0.35 * Math.sin(t * 0.9), 16.7 + 0.12 * Math.sin(t * 1.8), lerp(-4.0, 2.1, 0.5 - 0.5 * Math.cos((t / 7.5) * TAU))), 0);
    for (const x of [-0.6, 0.6]) b.strings.add(() => v3(7.6 + x, 16.7, -4.6), () => v3(7.6 + x, 16.7, 2.7));
  }
  slab(6.0, 17.6, 5.7, 1.4);
  brittle(2.3, 18.5, 8.1);
  slab(-2.3, 19.4, 7.9, 2.6, 9);
  const h8 = new Hive(ctx, b, { at: [-2.4, 19.4, 8.2], yaw: Math.PI + 0.4, plinth: null, line: "They were small enough to fit. They wore the straw face so you wouldn't know them." });
  // the long rib, half a turn round the bore
  rib(Array.from({ length: 9 }, (_, i) => {
    const t = i / 8,
      a = lerp(2.16, 4.4, t);
    return [Math.cos(a) * 8.5, 19.14 + 4.9 * t, Math.sin(a) * 8.5] as P3;
  }), 0.36, 0.36, 90);
  brittle(0.5, 25, -8.3);
  brittle(4.2, 25.9, -6.9);
  brittle(7.2, 26.8, -3.7);
  slab(8.0, 27.6, 1.3, 1.36);
  brittle(5.6, 28.5, 5.2);
  slab(1.3, 29.4, 7.9, 2.6, 9);
  const h9 = new Hive(ctx, b, { at: [1.1, 29.4, 8.2], yaw: Math.PI, plinth: null, line: "You stung them, bees. The straw didn't help. Nobody has told you what you did." });
  rib([[-0.9, 29.14, 6.5], [-4.4, 30.3, 4.8], [-5.9, 31.7, 0.4], [-4.0, 32.9, -3.2], [-0.6, 33.64, -3.9]], 0.38, 0.4, 70);
  slab(1.7, 34.0, -3.4, 2.5, 9);
  const door = new Door(ctx, b, [2.7, 34.0, -3.9], -1.25);
  drips(b, hangers, 1.1);
  // honey pooled where the ledges dip
  for (const [x, y, z, k] of [
    [-6.4, 9.012, -2.6, 0.7],
    [-0.9, 19.412, 7.1, 0.6],
    [2.6, 29.412, 6.6, 0.75],
    [1.6, 0.012, 6.0, 0.9],
  ])
    b.put("honey", prism(ngon(16, k, x, 0.5, y), 0.03, { bevel: 0.012, amp: 0.02 }), { at: [x, y, z], shadow: false });
  for (const [x, y, z, I] of [
    [8.2, 4.4, 8.4, 5],
    [-9.4, 13.2, 6.0, 5],
    [9.2, 21.4, -5.6, 5],
    [-8.9, 24.6, -5.4, 5],
    [-9.0, 34, 4.2, 5],
    [-6, -2, -7, 4],
    [5.5, 12.4, -8.8, 5],
  ])
    b.lamp([x, y, z], 2050, I, 9);

  /* ---- the tide ---- */
  const g = new THREE.CircleGeometry(12.6, 96, 0, TAU);
  const ring = new THREE.RingGeometry(0.4, 12.8, 72, 30);
  g.dispose();
  ring.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uT: { value: 0 } },
    vertexShader: /* glsl */ `uniform float uT; varying vec3 vW; varying float vH;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); float r = length(w.xz);
        vH = n(w.xz * 0.42 + vec2(uT * 0.9, -uT * 0.6)) * 1.1 + n(w.xz * 1.5 - uT * 1.6) * 0.42 + smoothstep(8.0, 12.0, r) * 1.3;
        w.y += vH; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform float uT; varying vec3 vW; varying float vH;
      ${GI_GLSL}
      vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
      void main(){
        vec2 p = vW.xz * 7.5; vec3 c = vec3(0.012, 0.008, 0.005); float best = 9.0;
        vec2 i = floor(p), f = fract(p);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y)), o = h2(i + g + floor(uT * 12.0) * 0.013), q = g + o - f;
          float a = 6.283 * fract(o.x * 7.0 + o.y * 3.0 + floor(uT * 12.0) * 0.21); q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
          float d = length(q * vec2(2.3, 1.15));
          if (d < 0.62 && d < best) { best = d; float s = step(0.0, sin(q.y * 17.0)); c = mix(vec3(0.02, 0.012, 0.006), vec3(0.6, 0.29, 0.035), s) * (1.25 - d); }
        }
        giFetch(vW + vec3(0.0, 0.8, 0.0));
        gl_FragColor = vec4(c * (giIrr(vec3(0.0, 1.0, 0.0)) * 0.31831 + 0.02) * (0.35 + vH * 0.7), 1.0);
      }`,
  });
  carpet = new THREE.Mesh(ring, mat);
  carpet.frustumCulled = false;
  carpet.position.y = -60;
  b.group.add(carpet);
  b.entities.push({
    frame: () => {
      if (ctx.clocks.twos.fresh) mat.uniforms.uT.value = ctx.clocks.twos.t % 400;
    },
    dispose: () => {
      ring.dispose();
      mat.dispose();
    },
  });
  tideBees = ctx.swarm.group(0.42);
  void kelvin;

  return { hives: [h7, h8, h9], door };
}

export const comb: Reel = {
  name: "The Comb",
  card: "Behind the paper there is a gap the width of a child, and it goes all the way up.",
  start: [0, 0.1, 7.0],
  yaw: Math.PI,
  killY: -30,
  surface: "wax",
  gi: { min: [-12.5, -9, -12.5], max: [12.5, 43, 12.5], res: [14, 24, 14], gain: 1.5 },
  sun: { dir: SUN, K: 6800, I: 17, span: 15 },
  sky: (_d, o) => {
    o.setRGB(1.0, 1.05, 1.18);
  },
  clear: 0x0a0603,
  look: {
    exposure: 1.9,
    bloom: 0.1,
    halation: 0.3,
    vignette: 0.65,
    grain: 0.085,
    ao: 0.95,
    grade: { gamma: [1.24, 1.3, 1.36], gain: [1.05, 1.0, 0.86], sat: 1.08, toe: [1.05, 0.95, 0.86], shoulder: [1.03, 1.0, 0.86], base: [0.016, 0.011, 0.009] },
    fog: { air: 0.016, ground: 0.3, base: -10, falloff: 0.5, noise: 0.7, g: 0.35, far: 48, sky: 0.6, ambient: 0.95, sun: 1, albedo: [1, 0.8, 0.52] },
  },
  wind: [0, 0],
  windSound: 0.15,
  motes: { count: 1200, box: [12, 11, 12], drift: [0.03, 0.12, 0.02], size: 0.013, albedo: [1, 0.76, 0.3], sun: 0.3 },
  build,
  open: (s) => {
    s.tide = -13;
    hold = 0;
    s.suit.vanish();
    s.suit.constrain = null;
  },
  onTold: () => {
    hold = 5.5;
  },
  onRespawn: (s, p) => {
    s.tide = Math.min(s.tide, p.y - 10);
    hold = 3;
  },
  script: (s, dt) => {
    const p = s.player.pos;
    hold = Math.max(0, hold - dt);
    if (hold <= 0 && (p.y > 2.4 || s.told > 0)) {
      const gap = p.y - s.tide;
      // the bees keep an appointment: never far behind, never quite on time
      const v = lerp(0.34, 1.9, smooth(6, 15, gap)) * (1 + 0.55 * s.hum) * (s.knocks % 3 ? 0.35 : 1);
      s.tide = Math.min(s.tide + v * dt, 32.4);
    }
    if (carpet) carpet.position.y = s.tide - 1.0;
    if (tideBees) s.swarm.each(tideBees, (i, o) => {
      const a = i * 2.39996 + s.time * 0.1,
        k = Math.sqrt((i + 0.5) / tideBees!.n) * 10.4;
      o.set(Math.cos(a) * k, s.tide + 0.2 + 0.7 * noise3(i, s.time * 0.3, 1), Math.sin(a) * k, 1.0);
    });
    // it climbs with them, from the waist up
    const near = p.y - s.tide;
    if (near < 6.5 && s.tide > -6) {
      const a = Math.atan2(p.z, p.x),
        R = Math.min(7.8, Math.max(2.5, Math.hypot(p.x, p.z) - 0.9));
      if (s.suit.mode !== "rise") s.suit.put(v3(Math.cos(a) * R, s.tide - 2, Math.sin(a) * R), 0);
      s.suit.mode = "rise";
      const q = s.suit.pos;
      q.x = damp(q.x, Math.cos(a) * R, 1.1, dt);
      q.z = damp(q.z, Math.sin(a) * R, 1.1, dt);
      q.y = damp(q.y, s.tide - 1.7, 3, dt);
      s.suit.yaw = Math.atan2(p.x - q.x, p.z - q.z);
      s.suit.target.copy(p);
      s.suit.reach = damp(s.suit.reach, smooth(6.2, 2.6, near), 3, dt);
    } else if (s.suit.mode === "rise" && near > 8) s.suit.vanish();
    if (s.tide + 0.1 > p.y) s.caught("tide");
  },
};
export { clamp };
