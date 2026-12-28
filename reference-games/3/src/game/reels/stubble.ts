/**
 * Reel One. A harvested field that the bees have hollowed out: turf pillars
 * standing in a pit, a dead pear tree, a door with no house. Low 3100 K sun
 * under a 9000 K storm.
 */
import * as THREE from "three";
import { clamp, fbm3, kelvin, lerp, noise3, rng, smooth, TAU, v3 } from "../core/math";
import type { Builder } from "../world/builder";
import { Bridge, Door, Hive, smoker } from "../world/entities";
import { chunk, type G, mat4, merge, type P3, paint, place, prism, spline, stack, tube, turf } from "../world/geo";
import { bale, combField, crepeStrips, drystone, fence, headstone, twigs } from "../world/props";
import type { Reel, Set, Stage } from "./types";

const PIT: [number, number] = [-1, -17];
const RIM = 36;
const SUN: P3 = [-0.79, 0.27, -0.55];

/** where the Suit has got to after each knock */
const STATIONS: { p: P3; yaw: number }[] = [
  { p: [-9.5, 1.3, -53.6], yaw: 0.15 },
  { p: [-15.5, 1.3, -51.4], yaw: 0.3 },
  { p: [-27, 1.3, -43.6], yaw: 0.6 },
  { p: [-36, 1.3, -29.6], yaw: 0.95 },
  { p: [-1.4, 0, 1.2], yaw: 2.4 },
  { p: [11.6, 1.25, -4.3], yaw: 2.65 },
  { p: [13.5, 2.1, -8.4], yaw: 2.8 },
  { p: [13.4, 2.75, -14.2], yaw: -1.8 },
  { p: [2.7, 6.6, -18.8], yaw: -1.7 },
  { p: [-3.4, 9.45, -17.9], yaw: -1.9 },
];

function cyclorama(tex: THREE.Texture) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { t: { value: tex }, uSun: { value: v3(...SUN).normalize() }, uGlow: { value: kelvin(3000) } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vD; uniform sampler2D t; uniform vec3 uSun, uGlow;
      void main(){
        vec3 d = normalize(vD); float az = atan(d.x, -d.z), h = d.y / max(length(d.xz), 0.02);
        float u = 0.3 + (az + 0.968) / 3.14159, v = 0.118 + h / 1.02;
        vec3 c = texture2D(t, vec2(u, clamp(v, 0.004, 0.985))).rgb; c = pow(c, vec3(2.2));
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.25) * (0.85 + 3.6 * l);
        c = mix(c, vec3(0.018, 0.019, 0.027), smoothstep(0.8, 1.25, v));
        float s = max(dot(d, uSun), 0.0);
        c += uGlow * (0.42 * pow(s, 7.0) + 1.5 * pow(s, 60.0)) * smoothstep(-0.12, 0.05, h) * smoothstep(1.1, 0.1, h);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), m);
  s.frustumCulled = false;
  s.renderOrder = -10;
  return s;
}

function build(b: Builder, skyTex: THREE.Texture): Set {
  const { ctx } = b,
    r = rng(301);

  const core = (x: number, y: number, z: number, rad: number, seed: number, o: { flats?: [number, number, number][]; clear?: [number, number, number][]; dens?: number; tall?: number; bump?: number } = {}) => {
    const t = turf({ r: rad, seed, depth: 14 + y, bump: o.bump ?? (rad > 3 ? 0.17 : 0.09), flats: o.flats });
    b.put("turf", t.geo, { at: [x, y, z], solid: "mesh" });
    b.stubble(t, [x, y, z], rad * 1.05, o.dens ?? 1, 0.42, [...(o.flats ?? []).map(([a, c, k]) => [a, c, k * 0.98] as [number, number, number]), ...(o.clear ?? [])]);
    // uncut stalks where the reaper could not turn
    const n = Math.round(rad * (o.tall ?? 13));
    for (let i = 0; i < n; i++) {
      const a = noise3(i * 0.31, seed, 2) * 5 + i * 0.21,
        k = t.radius(a) * (0.86 + 0.13 * r()),
        sx = Math.cos(a) * k,
        sz = Math.sin(a) * k;
      if ((o.clear ?? []).some(([cx, cz, cr]) => Math.hypot(sx - cx, sz - cz) < cr)) continue;
      b.stalk(x + sx, y + t.height(sx, sz), z + sz, 0.75 + 0.45 * r());
    }
    // where the core has sheared you can see what is living in it
    const pts: { p: THREE.Vector3; n: THREE.Vector3; s: number }[] = [];
    for (let i = 0; i < rad * 26; i++) {
      const a = r() * TAU,
        d = 2.6 + r() * 6.5;
      if (noise3(Math.cos(a) * 2 + seed, d * 0.4, Math.sin(a) * 2) < 0.08) continue;
      const k = t.radius(a) * (0.9 - 0.012 * d);
      const n2 = v3(Math.cos(a), -0.12, Math.sin(a)).normalize();
      pts.push({ p: v3(x + Math.cos(a) * k, y - d, z + Math.sin(a) * k), n: n2, s: 0.3 + r() * 0.12 });
    }
    return { t, pts };
  };

  const comb: { p: THREE.Vector3; n: THREE.Vector3; s: number }[] = [];
  const C = (...a: Parameters<typeof core>) => {
    const c = core(...a);
    comb.push(...c.pts);
    return c.t;
  };

  C(0, 0, 0, 6.4, 1.3, { flats: [[-2.9, -1.9, 2.1]], clear: [[0, 3.4, 1.2], [6, -0.9, 1.6], [-5.6, -3.7, 1.4]] });
  C(8.5, 0.45, -1.2, 1.45, 4.1, { tall: 6 });
  C(11.6, 1.25, -4.3, 1.28, 5.7, { tall: 6 });
  C(13.5, 2.1, -8.4, 1.22, 7.2, { tall: 6 });
  C(15.4, 2.75, -14.6, 4.1, 9.9, { flats: [[1.5, -1.4, 2.1]], clear: [[-3.4, -2, 1.4], [-1.4, 3.6, 1.3]] });
  C(-8.9, 0.75, -5.9, 1.28, 12.4, { tall: 6 });
  C(-12.6, 1.7, -10.6, 1.24, 14.1, { tall: 6 });
  C(-15.6, 2.5, -15.9, 1.24, 16.8, { tall: 6 });
  C(-17.4, 3.0, -20.6, 1.18, 18.3, { tall: 6 });
  C(-16.2, 3.4, -26.5, 3.8, 21.5, { flats: [[1.6, 2.2, 0.8]], clear: [[2.7, -2.2, 1.3], [1.6, 2.2, 1.4]] });
  C(-5.2, 4.2, -35, 3.5, 24.2, { flats: [[1.0, -1.0, 1.3]], clear: [[-2.4, 2, 1.4]] });
  // pillars nobody can reach, for depth all the way round
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4 + r() * 0.4,
      k = 16 + r() * 17,
      x = PIT[0] + Math.cos(a) * k,
      z = PIT[1] + Math.sin(a) * k;
    if (Math.hypot(x, z) < 9.5 || Math.hypot(x - 15, z + 14) < 7.5 || Math.hypot(x + 16, z + 26) < 7 || Math.hypot(x + 5, z + 35) < 7 || Math.hypot(x + 12, z + 10) < 5 || Math.hypot(x - 10, z + 4) < 5.5) continue;
    C(x, -3.4 + r() * 3.6, z, 0.9 + r() * 1.6, 40 + i, { tall: 9, dens: 0.8 });
  }

  /* ---- the pit wall and the field beyond ---- */
  {
    const P: number[] = [],
      Cc: number[] = [],
      I: number[] = [],
      N = 128;
    const rows: { k: number; y: number }[] = [
      { k: 0.86, y: -13 },
      { k: 0.92, y: -8 },
      { k: 0.965, y: -4.2 },
      { k: 0.985, y: -1.6 },
      { k: 1.0, y: 0.5 },
      { k: 1.006, y: 1.18 },
      { k: 1.05, y: 1.32 },
      { k: 1.2, y: 1.3 },
      { k: 1.6, y: 1.25 },
      { k: 2.4, y: 1.3 },
      { k: 4.2, y: 1.6 },
      { k: 7, y: 0.4 },
    ];
    rows.forEach(({ k, y }, i) => {
      for (let j = 0; j < N; j++) {
        const a = (j / N) * TAU,
          w = 1 + (i < 7 ? 0.05 : 0.02) * noise3(Math.cos(a) * 3, i * 0.4, Math.sin(a) * 3) + (i < 6 ? 0.016 * noise3(Math.cos(a) * 14, i, Math.sin(a) * 14) : 0);
        const R = RIM * k * w,
          x = PIT[0] + Math.cos(a) * R,
          z = PIT[1] + Math.sin(a) * R;
        P.push(x, y + (i > 6 ? fbm3(x * 0.03, 2, z * 0.03, 3) * (i - 5) * 0.55 : 0.12 * noise3(a * 9, i, 1)), z);
        const c: [number, number, number] = i === 0 ? [0.3, 0.2, 0.12] : i === 1 ? [0.42, 0.28, 0.17] : i === 2 ? [1.45, 1.3, 1.08] : i === 3 ? [0.98, 0.58, 0.32] : i === 4 ? [0.4, 0.3, 0.22] : i === 5 ? [0.7, 0.58, 0.42] : [1.35, 1.12, 0.74];
        Cc.push(...c, 0);
        if (i < rows.length - 1) {
          const q = i * N,
            n = (j + 1) % N;
          I.push(q + j, q + N + j, q + n, q + n, q + N + j, q + N + n);
        }
      }
    });
    const g = new THREE.BufferGeometry() as G;
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(Cc, 4));
    g.setIndex(I);
    g.computeVertexNormals();
    if (g.getAttribute("normal").getY(8 * N) < 0) {
      for (let k = 0; k < I.length; k += 3) [I[k], I[k + 1]] = [I[k + 1], I[k]];
      g.setIndex(I);
      g.computeVertexNormals();
    }
    b.put("turf", g, { solid: "mesh", shadow: false });
    for (let i = 0; i < 1500; i++) {
      const a = r() * TAU,
        k = RIM * (1.04 + r() ** 2 * 0.55);
      b.stalk(PIT[0] + Math.cos(a) * k, 1.25, PIT[1] + Math.sin(a) * k, 1 + r() * 0.5);
    }
    for (let i = 0; i < 520; i++) {
      const a = r() * TAU,
        y = -8.5 + r() * 7;
      if (noise3(Math.cos(a) * 4, y * 0.3, Math.sin(a) * 4) < 0) continue;
      const k = RIM * lerp(0.915, 0.972, (y + 8.5) / 7);
      comb.push({ p: v3(PIT[0] + Math.cos(a) * k, y, PIT[1] + Math.sin(a) * k), n: v3(-Math.cos(a), 0.05, -Math.sin(a)), s: 0.9 + r() * 0.4 });
    }
  }
  combField(b, comb, 0.42, 0.85);

  /* ---- the pear tree ---- */
  const trunk = spline([[0.7, -11, -17.9], [1.4, -4, -17.4], [0.9, 2, -17.7], [1.5, 7, -17.3], [0.7, 11.5, -17.9], [1.3, 15, -17.2]]);
  b.put("bark", tube(trunk, (t) => lerp(2.3, 0.24, t ** 0.72) * (1 + 0.5 * Math.max(0, 0.16 - t)), 46, 16, { amp: 0.32, freq: 0.9, seed: 3 }), { solid: "mesh" });
  const boughs: [P3[], number, number][] = [
    [[[1.9, 5.15, -17.4], [4.6, 5.0, -18.6], [8.0, 4.05, -18.1], [11.0, 3.2, -16.7]], 0.64, 0.3],
    [[[0.7, 8.6, -17.2], [-2.0, 9.0, -17.2], [-5.0, 9.45, -18.9], [-8.2, 9.66, -20.2]], 0.55, 0.34],
    [[[1.2, 10, -17.6], [3.2, 12.6, -15.4], [5.4, 13.8, -12], [6.2, 16, -9.6]], 0.42, 0.1],
    [[[1.0, 11, -17.8], [-2.4, 14, -19.6], [-7.2, 15.6, -21.4], [-11.6, 16.6, -22.6]], 0.44, 0.12],
    [[[0.9, 9, -18.2], [2.6, 11.2, -21.6], [3.2, 12.4, -25], [6.2, 14, -28.4]], 0.4, 0.1],
    [[[1.3, 3.4, -16.4], [2.2, 4.6, -13.8], [0.6, 6, -11.6], [1.6, 7.6, -9.4]], 0.34, 0.08],
  ];
  const tw: G[] = [],
    ties: P3[] = [];
  boughs.forEach(([pts, r0, r1], i) => {
    const c = spline(pts);
    b.put("bark", tube(c, (t) => lerp(r0, r1, t), 34, 10, { amp: 0.13, freq: 1.6, seed: i * 4 }), { solid: i < 2 ? "mesh" : undefined });
    const n = i < 2 ? 5 : 9;
    for (let k = 0; k < n; k++) {
      const t = 0.3 + 0.7 * (k / (n - 1)),
        p = c.getPointAt(t),
        d = c.getTangentAt(t);
      d.add(v3((r() - 0.5) * 1.6, i < 2 ? -0.7 - r() * 0.6 : r() * 1.4 - 0.2, (r() - 0.5) * 1.6));
      twigs(b, p, d, 1.5 + r() * 1.6, 0.075, i < 2 ? 1 : 2, tw);
      if (i > 1 || k % 2) ties.push([p.x, p.y - 0.1, p.z]);
    }
  });
  b.put("bark", merge(tw));
  crepeStrips(b, ties.concat([[-0.9, 8.3, -16.2], [2.9, 6.4, -19.6], [-10.9, 9.9, -19.2], [-12.2, 9.9, -20.4]]), 1.5);

  // orchard planks nailed round the trunk
  for (const [x, y, z, yaw] of [
    [2.75, 6.6, -18.85, 0.7],
    [0.2, 7.55, -19.45, -0.15],
    [-0.98, 8.5, -17.0, -1.35],
  ] as const) {
    for (let i = 0; i < 3; i++) b.put("wood", chunk(1.7, 0.09, 0.44, { seed: x * 3 + i, axis: 0.5, amp: 0.02 }), { at: [x + Math.sin(yaw) * (i - 1) * 0.46, y - 0.045, z + Math.cos(yaw) * (i - 1) * 0.46], rot: [0, yaw, (i - 1) * 0.012] });
    b.solid(place(chunk(1.7, 0.16, 1.4, { r: 0.03, amp: 0 }), [x, y - 0.08, z], [0, yaw, 0]), "hull", ctx.mats.albedo("wood"));
    b.put("wood", tube(spline([[x, y - 0.1, z], [lerp(x, 1.1, 0.5), y - 0.7, lerp(z, -17.5, 0.5)], [1.1, y - 1.3, -17.5]]), 0.06, 8, 6));
  }
  // the lookout deck, slung from the bough above
  const deck: P3 = [-10.2, 10.05, -21.1];
  b.put("wood", merge(Array.from({ length: 12 }, (_, i) => {
    const z = -2.42 + i * 0.44,
      l = 2 * Math.sqrt(Math.max(0.3, 2.62 ** 2 - z * z));
    return place(chunk(l, 0.09, 0.42, { seed: i * 2.2, axis: 0.5, amp: 0.02, tint: [0.85 + r() * 0.3, 0.85 + r() * 0.28, 0.82 + r() * 0.25] }), [0, -0.045, z]);
  })), { at: deck });
  b.put("bark", tube(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => v3(deck[0] + Math.cos((i / 8) * TAU) * 2.5, deck[1] - 0.17, deck[2] + Math.sin((i / 8) * TAU) * 2.5))), 0.11, 40, 7, { amp: 0.2 }));
  b.solid(place(prism(Array.from({ length: 14 }, (_, i) => [Math.cos((i / 14) * TAU) * 2.6, Math.sin((i / 14) * TAU) * 2.6] as [number, number]), 0.24, { bevel: 0.03, amp: 0, sub: 1 }), [deck[0], deck[1] - 0.12, deck[2]]), "hull", ctx.mats.albedo("wood"));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3,
      p = v3(deck[0] + Math.cos(a) * 2.45, deck[1], deck[2] + Math.sin(a) * 2.45),
      q = v3(deck[0] + Math.cos(a) * 0.8, 16.2, deck[2] - 0.8 + Math.sin(a) * 0.6);
    b.strings.add(() => p, () => q);
  }

  /* ---- hives ---- */
  const hives = [
    new Hive(ctx, b, { at: [-2.9, 0, -1.9], yaw: 0.5, line: "Bees, bees. The master is dead." }),
    new Hive(ctx, b, { at: [16.9, 2.75, -16.0], yaw: -0.6, line: "I saw his black suit standing out in the field, and there was nobody in it." }),
    new Hive(ctx, b, { at: [-10.5, 10.05, -21.4], yaw: 0.9, line: "So I took the house key and came to tell you. Nobody else had." }),
  ];
  const door = new Door(ctx, b, [-4.2, 4.2, -36.0], -0.92);
  smoker(b, [-14.6, 3.4, -24.3], 8.4, 7.6);
  new Bridge(ctx, b, [-13.45, 3.44, -28.6], [-7.8, 4.24, -33.05], 1.6);

  /* ---- things people left ---- */
  bale(b, [3.6, 0.0, 1.6], 0.5);
  bale(b, [4.3, 0.02, 0.2], 0.1);
  bale(b, [3.8, 0.86, 0.95], 0.72, [1.4, 0.85, 0.9]);
  bale(b, [-17.9, 3.4, -28.2], 1.2);
  fence(b, [[-6.0, 0, 1.8], [-5.0, 0, 3.6], [-3.4, 0, 5.1], [-1.4, 0, 5.9]]);
  fence(b, [[4.6, 0, 4.2], [5.7, 0, 2.5], [6.1, 0, 0.6]]);
  drystone(b, [13.4, 2.72, -17.9], [18.3, 2.72, -17.3], 0.85);
  headstone(b, [13.6, 2.75, -12.6], 0.4, 1.15, 0.09, 1);
  headstone(b, [15.0, 2.75, -12.2], 0.1, 1.35, -0.05, 4);
  headstone(b, [18.5, 2.75, -13.2], -0.5, 1.0, 0.16, 7);
  headstone(b, [17.4, 2.75, -11.9], -0.2, 0.8, 0.1, 9);
  headstone(b, [-7.0, 4.2, -36.6], 0.7, 1.1, 0.08, 3);
  // a hay fork left standing, tines down
  b.put("wood", tube(spline([[-4.6, -0.1, 0.4], [-4.52, 0.9, 0.36], [-4.36, 1.95, 0.42]]), 0.035, 10, 7), {});
  // crows: felt, on wire
  const crow = merge([place(chunk(0.17, 0.17, 0.36, { r: 0.08, amp: 0.02, freq: 6 }), [0, 0.2, 0], [0.4, 0, 0]), place(chunk(0.13, 0.13, 0.15, { r: 0.06 }), [0, 0.36, 0.17]), place(chunk(0.035, 0.035, 0.14, { r: 0.012, taper: 0.8 }), [0, 0.35, 0.3]), place(chunk(0.1, 0.03, 0.3, { r: 0.012 }), [0, 0.09, -0.26], [0.5, 0, 0]), place(stack([[0.01, 0], [0.012, 0.12]], 4), [0.04, 0, 0]), place(stack([[0.01, 0], [0.012, 0.12]], 4), [-0.04, 0, 0])]);
  for (const [x, y, z, yaw] of [
    [4.0, 1.7, 0.9, 2.4],
    [-5.05, 0.98, 3.6, 2.2],
    [15.0, 3.92, -12.2, 0.4],
    [7.9, 4.38, -18.1, 0.8],
    [-3.6, 7.16, -36, 0.2],
    [18.3, 3.55, -17.3, -1],
  ] as const) {
    const g = b.prop([["crepe", crow.clone()]]);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    let gone = -1;
    const home = g.position.clone();
    b.entities.push({
      frame: (dt) => {
        if (gone < 0) {
          if (ctx.clocks.fours.fresh) g.rotation.set(0, yaw + (r() < 0.16 ? (r() - 0.5) * 1.3 : 0), 0);
          if (home.distanceToSquared(ctx.player.pos) < 5.5) gone = 0;
        } else if (gone < 4) {
          gone += dt;
          if (ctx.clocks.twos.fresh) {
            const t = Math.floor(gone * 12) / 12;
            g.position.set(home.x + Math.sin(yaw) * t * 4.6, home.y + t * 2.2 + t * t * 0.8 + 0.2 * Math.sin(t * 26), home.z + Math.cos(yaw) * t * 4.6);
            g.scale.set(1 + 1.5 * Math.abs(Math.sin(t * 13)), 1, 1);
            g.rotation.set(-0.35, yaw, 0);
          }
        } else g.visible = false;
      },
    });
  }
  // telegraph poles walking away to the horizon
  for (let i = 0; i < 7; i++) {
    const x = 34 + i * 13,
      z = -46 - i * 11;
    b.put("bark", merge([stack([[0.22, 0], [0.16, 9.5]], 7, { amp: 0.1 }), place(chunk(2.6, 0.2, 0.2, { axis: 0.5 }), [0, 8.7, 0])]), { at: [x, 1.2, z], rot: [0.03, 0.7, 0.05 * Math.sin(i * 4)], shadow: false });
  }
  paint(b.put("bark", place(chunk(0.5, 0.5, 0.5), [0, -30, 0]), { shadow: false }));
  b.inst("bark", stack([[0.5, 0], [0.9, 1.4], [1.3, 2.6], [1.1, 3.8], [0.4, 4.8]], 9, { amp: 0.5, seed: 4, tint: [0.32, 0.34, 0.26] }), Array.from({ length: 60 }, () => {
    const a = r() * TAU,
      k = 74 + r() * 70;
    return mat4([PIT[0] + Math.cos(a) * k, 0.7, PIT[1] + Math.sin(a) * k], [0, r() * 6, 0], [1 + r() * 2.2, 0.55 + r() * 0.7, 1 + r()]);
  }), { shadow: false });

  return { hives, door, sky: cyclorama(skyTex) };
}

const go = (s: Stage, i: number) => {
  const t = STATIONS[clamp(i, 0, STATIONS.length - 1)];
  s.suit.goto(v3(...t.p), t.yaw);
};

export const stubble: Reel = {
  name: "Stubble",
  card: "When somebody in the house dies, somebody has to go out and tell the bees.",
  start: [0.2, 0.15, 3.5],
  yaw: Math.PI,
  killY: -8,
  surface: "straw",
  gi: { min: [-24, -7, -44], max: [24, 17, 14], res: [20, 10, 24], gain: 1 },
  sun: { dir: SUN, K: 3150, I: 6.4, span: 21 },
  sky: (d, o) => {
    const h = d.y / Math.max(0.05, Math.hypot(d.x, d.z)),
      s = Math.max(0, d.x * -0.79 + d.z * -0.55 + d.y * 0.2);
    const band = smooth(0.42, 0.04, Math.abs(h - 0.06));
    if (h < -0.04) o.setRGB(0.1, 0.085, 0.06);
    else o.setRGB(0.085 + band * (0.34 + 1.5 * s ** 5), 0.09 + band * (0.29 + 0.92 * s ** 5), 0.125 + band * (0.14 + 0.26 * s ** 5));
  },
  clear: 0x0c0c12,
  look: {
    exposure: 0.92,
    bloom: 0.07,
    halation: 0.16,
    vignette: 0.55,
    grain: 0.075,
    ao: 0.85,
    grade: { gamma: [1.42, 1.36, 1.3], gain: [1.05, 1.0, 0.93], sat: 1.16, toe: [0.86, 0.96, 1.16], shoulder: [1.03, 1.0, 0.9], base: [0.012, 0.012, 0.018] },
    fog: { air: 0.0065, ground: 0.045, base: -4.6, falloff: 0.42, noise: 0.8, g: 0.68, far: 95, sky: 0.45, ambient: 1, sun: 0.62, albedo: [1, 0.95, 0.86] },
  },
  wind: [0.42, 0.2],
  windSound: 1,
  motes: { count: 900, box: [17, 9, 17], drift: [0.9, -0.05, 0.42], size: 0.017, albedo: [1, 0.86, 0.55], sun: 0.5 },
  build,
  open: (s) => {
    s.suit.put(v3(...STATIONS[0].p), STATIONS[0].yaw);
  },
  onKnock: (s) => go(s, s.knocks),
  onRespawn: (s) => {
    if (s.told >= 3) s.suit.put(v3(-3.4, 9.45, -17.9), -1.9);
  },
  script: (s) => {
    if (s.told < 3 || s.suit.form < 0.6) return;
    s.suit.mode = "hunt";
    s.suit.target.copy(s.player.pos);
    s.suit.speed = 1.5 + s.hum * 2;
  },
};
