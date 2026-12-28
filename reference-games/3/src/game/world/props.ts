import * as THREE from "three";
import { clamp, fbm3, lerp, noise3, rng, TAU, v3 } from "../core/math";
import type { MatKey } from "../render/materials";
import type { Builder } from "./builder";
import { plank, post } from "./builder";
import { Cloth } from "./cloth";
import { cell, chunk, type G, line, mat4, merge, type P3, paint, place, prism, type RGB, sphere, spline, stack, torus, tube } from "./geo";

/* ---------- furniture, authored with the walkable surface at y = 0 ---------- */

/** ladder-back chair with a rush seat */
export function chairParts(seed = 0, wood: MatKey = "darkwood", seat: MatKey = "straw", size = 1): [MatKey, G][] {
  const s = 0.55,
    w: G[] = [];
  for (const [x, z] of [
    [-1, 1],
    [1, 1],
  ])
    w.push(place(stack([[0.045, -0.95], [0.055, -0.5], [0.05, 0.02]], 7, { amp: 0.12, seed: seed + x }), [x * (s - 0.05), 0, z * (s - 0.05)]));
  for (const x of [-1, 1]) w.push(place(stack([[0.045, -0.95], [0.055, 0], [0.05, 0.9], [0.055, 1.18], [0.025, 1.28]], 7, { amp: 0.12, seed: seed + x }), [x * (s - 0.05), 0, -s + 0.05], [0.06, 0, 0]));
  for (const y of [0.4, 0.72, 1.02]) w.push(place(chunk(0.95, 0.14, 0.035, { seed: seed + y, amp: 0.02, axis: 0.5 }), [0, y, -s + 0.07 + y * 0.06]));
  for (const y of [-0.62, -0.34]) {
    for (const z of [-1, 1]) w.push(place(tube(line([-s + 0.05, 0, 0], [s - 0.05, 0, 0]), 0.024, 3, 6), [0, y, z * (s - 0.05)]));
    for (const x of [-1, 1]) w.push(place(tube(line([0, 0, -s + 0.05], [0, 0, s - 0.05]), 0.024, 3, 6), [x * (s - 0.05), y + 0.08, 0]));
  }
  const parts: [MatKey, G][] = [
    [wood, merge(w)],
    [seat, merge([place(chunk(1.12, 0.09, 1.1, { seed, amp: 0.03, r: 0.04 }), [0, -0.045, 0]), place(prism([[-0.5, -0.5], [0, -0.06], [0.5, -0.5]], 0.03, { sub: 2, bevel: 0.01 }), [0, 0.0, 0]), place(prism([[0.5, 0.5], [0, 0.06], [-0.5, 0.5]], 0.03, { sub: 2, bevel: 0.01 }), [0, 0.0, 0])])],
  ];
  if (size !== 1) parts.forEach(([, g]) => g.scale(size, size, size));
  return parts;
}

export function tableParts(w: number, d: number, h: number, seed = 0): [MatKey, G][] {
  const g: G[] = [];
  const n = Math.max(2, Math.round(d / 0.42));
  for (let i = 0; i < n; i++) g.push(place(chunk(w, 0.08, d / n - 0.015, { seed: seed + i, axis: 0.5, amp: 0.014 }), [0, -0.04, -d / 2 + (i + 0.5) * (d / n)]));
  g.push(place(chunk(w - 0.24, 0.16, d - 0.24, { seed, axis: 0.5 }), [0, -0.16, 0]));
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.push(place(stack([[0.05, -h], [0.075, -h * 0.82], [0.055, -h * 0.7], [0.085, -h * 0.35], [0.08, -0.1]], 8, { amp: 0.06, seed: x + z }), [x * (w / 2 - 0.16), 0, z * (d / 2 - 0.16)]));
  return [["darkwood", merge(g)]];
}

export function cup(b: Builder, at: P3, tip = 0) {
  b.put("plate", stack([[0.05, 0], [0.09, 0.03], [0.115, 0.1], [0.12, 0.15], [0.105, 0.148], [0.09, 0.09], [0.02, 0.05]], 14), { at, rot: [0, b.rnd() * 6, tip] });
  b.put("plate", place(torus(0.04, 0.012, 6, 10, Math.PI), [0.12, 0.085, 0], [0, 0, -Math.PI / 2]), { at, rot: [0, b.rnd() * 6, tip] });
}
export function dish(b: Builder, at: P3, r = 0.3) {
  b.put("plate", stack([[r * 0.5, 0], [r * 0.62, 0.012], [r, 0.06], [r * 0.98, 0.072], [r * 0.6, 0.026], [0.02, 0.022]], 22), { at });
  b.put("ink", stack([[r * 0.965, 0.07], [r * 0.9, 0.0645]], 22, { caps: false }), { at: [at[0], at[1] + 0.004, at[2]], shadow: false });
}

/** longcase clock, hands stopped */
export function clock(b: Builder, at: P3, yaw: number, lean = 0) {
  const m = mat4(at, [0, yaw, lean]);
  const put = (k: MatKey, g: G, solid = false) => {
    g.applyMatrix4(m);
    b.put(k, g, { solid: solid ? "hull" : undefined });
  };
  put("darkwood", place(chunk(0.86, 0.72, 0.56, { seed: 2 }), [0, 0.36, 0]), true);
  put("darkwood", place(chunk(0.6, 1.7, 0.42, { seed: 3 }), [0, 1.5, 0]), true);
  put("darkwood", place(chunk(0.88, 0.86, 0.54, { seed: 4 }), [0, 2.74, 0]), true);
  put("darkwood", place(chunk(1.02, 0.1, 0.64, { seed: 5, axis: 0.5 }), [0, 3.2, 0]));
  put("darkwood", place(chunk(0.7, 0.26, 0.4, { seed: 6, arch: 0.2, axis: 0.5 }), [0, 3.36, 0]));
  put("plate", place(place(stack([[0.33, 0], [0.33, 0.025], [0.3, 0.03]], 28), [0, 0, 0], [Math.PI / 2, 0, 0]), [0, 2.76, 0.27]));
  put("brass", place(torus(0.335, 0.022, 6, 30), [0, 2.76, 0.295]));
  const ink: G[] = [place(chunk(0.026, 0.19, 0.008, { r: 0.003, amp: 0 }), [0.055, 2.83, 0.31], [0, 0, -0.62]), place(chunk(0.02, 0.27, 0.008, { r: 0.003, amp: 0 }), [-0.09, 2.85, 0.314], [0, 0, 0.8])];
  for (let i = 0; i < 12; i++) ink.push(place(chunk(0.018, 0.05, 0.006, { r: 0.002, amp: 0 }), [Math.sin((i / 12) * TAU) * 0.26, 2.76 + Math.cos((i / 12) * TAU) * 0.26, 0.302], [0, 0, (-i / 12) * TAU]));
  put("ink", merge(ink));
  put("hole", place(chunk(0.36, 1.1, 0.02, { r: 0.01, amp: 0 }), [0, 1.55, 0.212]));
  put("brass", merge([place(sphere(0.1, 14, 10), [0.06, 1.25, 0.2], [0, 0, 0], [1, 1, 0.3]), tube(line([0.02, 2.05, 0.215], [0.06, 1.3, 0.215]), 0.01, 2, 5)]));
}

/** a looking-glass with its face covered, simulated once and left hanging */
export function coveredMirror(b: Builder, at: P3, yaw: number, w = 1.5, h = 2.3, settle = 90) {
  const m = mat4(at, [0, yaw, 0]);
  const f = place(chunk(w, h, 0.12, { seed: at[0], arch: 0.24 }), [0, h / 2, 0]).applyMatrix4(m);
  b.put("darkwood", f, { solid: "hull" });
  const N = 13,
    M = 17,
    q = v3();
  const c = new Cloth(
    {
      cols: N,
      rows: M,
      at: (i, j, o) => {
        const u = i / (N - 1) - 0.5,
          t = (j / (M - 1)) * (h + 0.75);
        const fold = t < 0.35 ? 0.09 - t * 0.5 : -0.085 + 0.02;
        o.set(u * (w + 0.36), h + 0.05 - Math.max(0, t - 0.35), -fold + 0.045 * Math.sin(u * 19 + j * 0.12) * clamp(t)).applyMatrix4(m);
      },
      pinned: (_i, j) => j <= 2,
      gravity: 9,
      damping: 0.95,
      bend: 0.08,
      wind: 9,
    },
    b.ctx.mats.get("crepe", "cloth"),
  );
  const inv = m.clone().invert();
  c.collide = (p) => {
    q.copy(p).applyMatrix4(inv);
    if (Math.abs(q.x) < w / 2 + 0.02 && q.y < h && q.z < 0.085) {
      q.z = 0.085;
      p.copy(q.applyMatrix4(m));
    }
    if (p.y < at[1] + 0.02) p.y = at[1] + 0.02;
  };
  for (let i = 0; i < settle; i++) c.step(1 / 60);
  c.expose();
  b.group.add(c.mesh);
  // keeps breathing, slowly, as if someone behind it were
  let t = 0;
  b.entities.push({
    fixed: (dt) => {
      if (b.ctx.player.pos.distanceToSquared(v3(...at)) > 170) return;
      t += dt;
      c.step(dt);
    },
    frame: () => {
      if (b.ctx.clocks.threes.fresh && t > 0) c.expose();
    },
    dispose: () => c.dispose(),
  });
}

export function headstone(b: Builder, at: P3, yaw: number, h = 1.2, lean = 0.06, seed = 0) {
  b.put("stone", chunk(0.78 + 0.1 * Math.sin(seed), h, 0.17, { seed, arch: 0.24, amp: 0.03, r: 0.035 }), { at: [at[0], at[1] + h / 2 - 0.14, at[2]], rot: [lean, yaw, lean * 0.7], solid: "hull" });
}

export function bale(b: Builder, at: P3, yaw: number, s: P3 = [1.55, 0.95, 0.95]) {
  const g = chunk(s[0], s[1], s[2], { seed: at[0] + at[2], amp: 0.05, freq: 3.2, r: 0.09, cell: 0.24 });
  b.put("straw", g, { at: [at[0], at[1] + s[1] / 2 - 0.03, at[2]], rot: [0, yaw, 0], solid: "hull" });
  const m = mat4([at[0], at[1] + s[1] / 2 - 0.03, at[2]], [0, yaw, 0]);
  for (const x of [-0.32, 0.32])
    b.put("ink", tube(spline([[x * s[0], s[1] / 2 + 0.012, s[2] / 2 + 0.012], [x * s[0], -s[1] / 2, s[2] / 2 + 0.012], [x * s[0], -s[1] / 2, -s[2] / 2 - 0.012], [x * s[0], s[1] / 2 + 0.012, -s[2] / 2 - 0.012], [x * s[0], s[1] / 2 + 0.012, s[2] / 2 + 0.01]], 0.02), 0.012, 24, 5, { tint: [30, 22, 12] }).applyMatrix4(m));
  const r = rng(Math.floor(at[0] * 31 + at[2] * 7) + 3),
    st: G[] = [];
  for (let i = 0; i < 46; i++) {
    const f = Math.floor(r() * 3),
      a = r() - 0.5,
      c = r() - 0.5,
      e = r() < 0.5 ? -1 : 1;
    const p: P3 = f === 0 ? [a * s[0], (e * s[1]) / 2, c * s[2]] : f === 1 ? [(e * s[0]) / 2, a * s[1], c * s[2]] : [a * s[0], c * s[1], (e * s[2]) / 2];
    st.push(place(tube(line([0, 0, 0], [0.05, 0.2 + r() * 0.16, 0]), 0.008, 1, 3, { tint: [1.2, 1.1, 0.95] }), p, [r() * 6, r() * 6, r() * 6]));
  }
  b.put("straw", merge(st).applyMatrix4(m), { shadow: false });
}

export function fence(b: Builder, pts: P3[], h = 1.05, wires = 2) {
  pts.forEach((p, i) => b.put("wood", post(h + 0.16 * Math.sin(i * 7), 0.06, i * 3.3), { at: [p[0], p[1] - 0.1, p[2]], rot: [0.09 * Math.sin(i * 5), i, 0.1 * Math.cos(i * 3)] }));
  for (let i = 0; i < pts.length - 1; i++)
    for (let w = 0; w < wires; w++) {
      const a = pts[i],
        z = pts[i + 1],
        y = 0.42 + w * 0.42;
      b.put("ink", tube(spline([[a[0], a[1] + y, a[2]], [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2 + y - 0.09, (a[2] + z[2]) / 2], [z[0], z[1] + y, z[2]]]), 0.009, 10, 4, { tint: [6, 5, 4.5] }), { shadow: false });
    }
}

export function drystone(b: Builder, a: P3, z: P3, h = 0.8) {
  const len = Math.hypot(z[0] - a[0], z[2] - a[2]),
    yaw = Math.atan2(-(z[2] - a[2]), z[0] - a[0]),
    r = rng(Math.floor(len * 97));
  const gs: G[] = [];
  for (let y = 0, row = 0; y < h; row++) {
    const rh = 0.15 + r() * 0.07;
    for (let x = row % 2 ? 0.12 : 0; x < len; ) {
      const w = 0.26 + r() * 0.3;
      gs.push(place(chunk(w, rh * 0.96, 0.4 - row * 0.025, { seed: r() * 90, amp: 0.05, freq: 3, r: 0.05, cell: 0.3, tint: [0.72 + r() * 0.4, 0.72 + r() * 0.36, 0.7 + r() * 0.34] }), [x + w / 2, y + rh / 2, (r() - 0.5) * 0.05], [(r() - 0.5) * 0.1, (r() - 0.5) * 0.16, (r() - 0.5) * 0.06]));
      x += w + 0.02;
    }
    y += rh;
  }
  const g = merge(gs);
  b.put("stone", g, { at: a, rot: [0, yaw, 0] });
  const box = place(chunk(len, h, 0.42, { r: 0.02, amp: 0 }), [len / 2, h / 2, 0]).applyMatrix4(mat4(a, [0, yaw, 0]));
  b.solid(box, "hull", b.ctx.mats.albedo("stone"));
}

/** recursive twigs: bare pear wood */
export function twigs(b: Builder, base: THREE.Vector3, dir: THREE.Vector3, len: number, r0: number, depth: number, out: G[]) {
  const r = b.rnd,
    p = [base.clone()],
    d = dir.clone().normalize();
  let q = base.clone();
  for (let i = 0; i < 3; i++) {
    d.add(v3((r() - 0.5) * 0.65, (r() - 0.32) * 0.6, (r() - 0.5) * 0.65)).normalize();
    q = q.clone().addScaledVector(d, len / 3);
    p.push(q);
  }
  out.push(tube(new THREE.CatmullRomCurve3(p), (t) => r0 * lerp(1, 0.42, t), depth > 1 ? 7 : 4, depth > 1 ? 6 : 4, { amp: 0.12 }));
  if (depth <= 0) return;
  const n = 2 + (r() < 0.45 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const k = 1 + Math.floor(r() * 3);
    const nd = d.clone().add(v3((r() - 0.5) * 1.8, (r() - 0.25) * 1.2, (r() - 0.5) * 1.8)).normalize();
    twigs(b, p[k], nd, len * (0.52 + r() * 0.25), r0 * 0.5, depth - 1, out);
  }
}

/** strips of crepe tied to things; sways with the field's wind in the vertex shader */
export function crepeStrips(b: Builder, at: P3[], len = 1.3) {
  const g = new THREE.PlaneGeometry(0.13, 1, 1, 7);
  g.translate(0, 0.5, 0);
  paint(g as G, [0.028, 0.026, 0.03]);
  const ms = at.map((p, i) => mat4([p[0], p[1], p[2]], [Math.PI + 0.06 * Math.sin(i), i * 1.7, 0], [1, len * (0.7 + 0.5 * Math.abs(Math.sin(i * 3.7))), 1]));
  b.inst("stalk", g as G, ms, { fl: { wind: true, fade: true }, rest: false });
}

/* ---------- house ---------- */

/** ragged-ended floorboards over joists; top surface at `y` */
export function floor(b: Builder, cx: number, y: number, cz: number, w: number, d: number, along: "x" | "z" = "x", seed = 0) {
  const L = along === "x" ? w : d,
    W = along === "x" ? d : w,
    n = Math.max(3, Math.round(W / 0.5)),
    r = rng(Math.floor(seed * 97 + cx * 13 + cz * 7 + 501)),
    gs: G[] = [];
  for (let i = 0; i < n; i++) {
    const e0 = r() * 0.42,
      e1 = r() * 0.42,
      l = L - e0 * 0.6 - e1 * 0.6 + 0.3,
      off = (e0 - e1) * 0.3,
      z = -W / 2 + (i + 0.5) * (W / n);
    const t = 0.72 + r() * 0.5;
    gs.push(place(chunk(l, 0.1, W / n - 0.022, { seed: i + seed, axis: 0.5, amp: 0.012, freq: 1.1, cell: 0.8, tint: [t, t * 0.97, t * 0.93] }), [off, -0.05 + (r() - 0.5) * 0.012, z]));
  }
  const joists: G[] = [];
  for (let x = -L / 2 + 0.4; x < L / 2; x += 1.25) joists.push(place(chunk(0.16, 0.3, W + 0.2, { seed: x, axis: 1, tint: [0.6, 0.55, 0.5] }), [x, -0.26, 0]));
  const yaw = along === "x" ? 0 : Math.PI / 2;
  const fix = (g: G) => {
    if (yaw) {
      const c = g.getAttribute("color");
      for (let i = 0; i < c.count; i++) c.setW(i, c.getW(i) === 0.5 ? 1 : c.getW(i) === 1 ? 0.5 : 0);
    }
    return g;
  };
  b.put("wood", fix(merge(gs)), { at: [cx, y, cz], rot: [0, yaw, 0] });
  b.put("wood", fix(merge(joists)), { at: [cx, y, cz], rot: [0, yaw, 0] });
  b.solid(place(chunk(w, 0.4, d, { r: 0.05, amp: 0 }), [cx, y - 0.2, cz]), "hull", b.ctx.mats.albedo("wood"));
}

/** papered wall with openings, wainscot, dado and picture rails, and real reveals so shafts have edges */
export function wall(b: Builder, a: [number, number], z: [number, number], y0: number, y1: number, holes: { u: number; y: number; w: number; h: number }[]) {
  const len = Math.hypot(z[0] - a[0], z[1] - a[1]),
    yaw = Math.atan2(-(z[1] - a[1]), z[0] - a[0]);
  const m = mat4([a[0], 0, a[1]], [0, yaw, 0]);
  const T = 0.42;
  const panel = (u0: number, u1: number, v0: number, v1: number) => {
    if (u1 - u0 < 0.02 || v1 - v0 < 0.02) return;
    const nx = clamp(Math.ceil((u1 - u0) / 0.9), 1, 26),
      ny = clamp(Math.ceil((v1 - v0) / 0.9), 1, 26);
    const g = new THREE.BoxGeometry(u1 - u0, v1 - v0, T, nx, ny, 1) as unknown as G;
    g.translate((u0 + u1) / 2, (v0 + v1) / 2, -T / 2);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) > -0.01) {
        // blown plaster behind the paper
        const s = Math.min(p.getX(i) - u0, u1 - p.getX(i), p.getY(i) - v0, v1 - p.getY(i));
        p.setZ(i, p.getZ(i) + 0.07 * clamp(s * 2) * fbm3(p.getX(i) * 0.7 + a[0], p.getY(i) * 0.7, a[1], 2));
      }
    }
    g.computeVertexNormals();
    paint(g, (x, y) => {
      const soot = 0.62 + 0.38 * clamp((y - y0) / 18) + 0.16 * noise3(x * 0.5 + a[0], y * 0.33, a[1]);
      const damp = clamp(0.95 + 0.5 * noise3(x * 0.22, y * 0.8 + 3, a[1] + 9));
      return [soot * damp, soot * damp, soot * damp * 0.96];
    });
    g.applyMatrix4(m);
    b.put("wallpaper", g, { solid: "mesh" });
  };
  // split into rows around the holes
  const ys = [...new Set([y0, y1, ...holes.flatMap((h) => [h.y, h.y + h.h])])].sort((p, q) => p - q);
  for (let i = 0; i < ys.length - 1; i++) {
    const v0 = ys[i],
      v1 = ys[i + 1];
    const cut = holes.filter((h) => h.y < v1 - 0.01 && h.y + h.h > v0 + 0.01).sort((p, q) => p.u - q.u);
    let u = 0;
    for (const h of cut) {
      panel(u, h.u, v0, v1);
      u = h.u + h.w;
    }
    panel(u, len, v0, v1);
  }
  for (const h of holes) {
    const W: G[] = [];
    for (const s of [0, 1]) W.push(place(chunk(0.15, h.h + 0.3, 0.2, { seed: h.u + s }), [h.u + s * h.w, h.y + h.h / 2, 0.04]));
    for (const s of [0, 1]) W.push(place(chunk(h.w + 0.42, 0.15, 0.24, { seed: h.y + s, axis: 0.5 }), [h.u + h.w / 2, h.y + s * h.h, 0.05]));
    W.push(place(chunk(h.w, 0.06, 0.06, { axis: 0.5 }), [h.u + h.w / 2, h.y + h.h * 0.52, -0.22]));
    for (const s of [0.33, 0.67]) W.push(place(chunk(0.045, h.h, 0.05, {}), [h.u + h.w * s, h.y + h.h / 2, -0.22]));
    b.put("darkwood", merge(W).applyMatrix4(m));
  }
  // skirting and rails, every three metres of storey
  for (let y = y0 + 8.9; y < y1; y += 5.6) {
    const rail: G[] = [];
    for (let u = 0; u < len; u += 3.2) {
      if (holes.some((h) => y + 1 > h.y - 0.2 && y + 1 < h.y + h.h + 0.2 && u + 3.2 > h.u - 0.2 && u < h.u + h.w + 0.2)) continue;
      rail.push(place(chunk(Math.min(3.24, len - u), 0.11, 0.09, { seed: u + y, axis: 0.5 }), [u + Math.min(3.24, len - u) / 2, y + 1, 0.05], [0, 0, (noise3(u, y, 1) * 0.02)]));
    }
    if (rail.length) b.put("darkwood", merge(rail).applyMatrix4(m));
  }
}

export function chimney(b: Builder, half: number, y0: number, y1: number) {
  const proto = chunk(0.78, 0.29, 0.36, { seed: 5, amp: 0.028, freq: 4, r: 0.03, cell: 0.4 });
  const ms: THREE.Matrix4[] = [],
    tint: RGB[] = [],
    r = rng(88);
  const per = Math.floor((half * 2) / 0.81);
  for (let y = y0, row = 0; y < y1; y += 0.315, row++)
    for (let s = 0; s < 4; s++)
      for (let i = 0; i < per; i++) {
        const u = -half + 0.4 + i * 0.81 + (row % 2) * 0.4 - 0.2,
          k = half - 0.12 + (r() - 0.5) * 0.05;
        const [x, z] = s === 0 ? [u, k] : s === 1 ? [k, u] : s === 2 ? [u, -k] : [-k, u];
        ms.push(mat4([x, y + 0.15, z], [(r() - 0.5) * 0.05, (s % 2 ? Math.PI / 2 : 0) + (r() - 0.5) * 0.07, (r() - 0.5) * 0.04]));
        const t = 0.6 + r() * 0.75;
        tint.push([t, t * (0.88 + r() * 0.2), t * (0.85 + r() * 0.25)]);
      }
  b.inst("brick", proto, ms, { tints: tint });
  b.put("plaster", place(chunk(half * 2 - 0.42, y1 - y0, half * 2 - 0.42, { r: 0.02, amp: 0.02, cell: 3 }), [0, (y0 + y1) / 2, 0]), { tint: [0.35, 0.33, 0.31] });
  b.solid(place(chunk(half * 2, y1 - y0, half * 2, { r: 0.03, amp: 0 }), [0, (y0 + y1) / 2, 0]), "hull", b.ctx.mats.albedo("brick"));
}

/* ---------- comb ---------- */

/** cells glued mouth-outward over a curved sheet; some capped, some lit from behind */
export function combField(b: Builder, pts: { p: THREE.Vector3; n: THREE.Vector3; s: number }[], glow = 0.1, dark = 1) {
  const open: THREE.Matrix4[] = [],
    capped: THREE.Matrix4[] = [],
    lit: THREE.Matrix4[] = [],
    to: RGB[] = [],
    tc: RGB[] = [],
    tl: RGB[] = [],
    z = v3(0, 0, 1),
    r = rng(pts.length + 7);
  for (const { p, n, s } of pts) {
    const q = new THREE.Quaternion().setFromUnitVectors(z, n);
    const m = new THREE.Matrix4().compose(p, q, v3(s, s, s));
    const v = fbm3(p.x * 0.23 + 4, p.y * 0.23, p.z * 0.23, 3),
      t = (0.75 + 0.5 * r()) * dark;
    if (v > 0.12 && r() < 0.75) {
      capped.push(m);
      tc.push([t * 1.1, t * 0.95, t * 0.8]);
    } else {
      open.push(m);
      to.push([t, t * 0.9, t * 0.76]);
      if (r() < glow * (v < -0.05 ? 2.4 : 0.6)) {
        lit.push(new THREE.Matrix4().compose(p.clone().addScaledVector(n, -0.4 * s), q, v3(s, s, s)));
        const g = 0.3 + r() * 1.2;
        tl.push([g, g, g]);
      }
    }
  }
  b.inst("comb", cell(0.56, 0.72, 0.085), open, { tints: to });
  const cap = place(prism(Array.from({ length: 6 }, (_, i) => [Math.cos((i / 6) * TAU + Math.PI / 6) * 0.54, Math.sin((i / 6) * TAU + Math.PI / 6) * 0.54] as [number, number]), 0.3, { bevel: 0.1, amp: 0.05, sub: 2 }), [0, 0, -0.1], [Math.PI / 2, 0, 0]);
  b.inst("wax", cap, capped, { tints: tc });
  const g = place(prism(Array.from({ length: 6 }, (_, i) => [Math.cos((i / 6) * TAU + Math.PI / 6) * 0.43, Math.sin((i / 6) * TAU + Math.PI / 6) * 0.43] as [number, number]), 0.04, { bevel: 0.01, amp: 0, sub: 1 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
  b.inst("combglow", g, lit, { tints: tl, shadow: false });
}

export function drips(b: Builder, at: P3[], len = 0.8) {
  const g = stack([[0.003, -1], [0.045, -0.95], [0.052, -0.89], [0.02, -0.76], [0.012, -0.4], [0.02, -0.1], [0.06, 0]], 7);
  b.inst("honey", g, at.map((p, i) => mat4(p, [0, i, 0], [1, len * (0.45 + Math.abs(Math.sin(i * 2.7))), 1])), { shadow: false });
}

/* ---------- mourning stationery ---------- */

/** a black-bordered card, one of those sent out by the hundred */
export function cardParts(w: number, d: number, seed = 0, border = 0.2, h = 0.09): [MatKey, G][] {
  const e: G[] = [];
  const t = h + 0.012;
  e.push(place(chunk(w, t, border, { seed, amp: 0.006, r: 0.012, axis: 0.5 }), [0, -h / 2, -d / 2 + border / 2]));
  e.push(place(chunk(w, t, border, { seed: seed + 1, amp: 0.006, r: 0.012, axis: 0.5 }), [0, -h / 2, d / 2 - border / 2]));
  e.push(place(chunk(border, t, d - border * 2 + 0.01, { seed: seed + 2, amp: 0.006, r: 0.012 }), [-w / 2 + border / 2, -h / 2, 0]));
  e.push(place(chunk(border, t, d - border * 2 + 0.01, { seed: seed + 3, amp: 0.006, r: 0.012 }), [w / 2 - border / 2, -h / 2, 0]));
  return [
    ["paper", place(chunk(w - border * 1.6, h, d - border * 1.6, { seed, amp: 0.012, r: 0.012 }), [0, -h / 2, 0])],
    ["ink", merge(e)],
  ];
}
export function card(b: Builder, at: P3, w: number, d: number, yaw = 0, seed = 0) {
  const m = mat4(at, [0, yaw, 0]);
  for (const [k, g] of cardParts(w, d, seed, clamp(Math.min(w, d) * 0.07, 0.12, 0.34), 0.13)) b.put(k, g.applyMatrix4(m));
  // the stack underneath, so it reads as a pile and not a sheet
  for (let i = 1; i < 4; i++) for (const [k, g] of cardParts(w * 0.99, d * 0.99, seed + i * 5, 0.2, 0.08)) b.put(k, place(g, [0, -0.05 - i * 0.1, 0], [0, (noise3(seed, i, 3) * 0.09), 0]).applyMatrix4(m));
  b.solid(place(chunk(w, 0.42, d, { r: 0.03, amp: 0 }), [0, -0.21, 0]).applyMatrix4(m), "hull", b.ctx.mats.albedo("paper"));
}

export function lily(b: Builder, at: P3, h = 1.1, seed = 0) {
  const top = v3(at[0] + 0.14 * Math.sin(seed), at[1] + h, at[2] + 0.14 * Math.cos(seed * 1.7));
  b.put("leaf", tube(spline([at, [at[0] + 0.03, at[1] + h * 0.5, at[2]], [top.x, top.y, top.z]]), 0.022, 8, 5));
  const gs: G[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU,
      p = new THREE.PlaneGeometry(0.17, 0.42, 3, 5) as unknown as G,
      q = p.getAttribute("position");
    for (let k = 0; k < q.count; k++) {
      const t = q.getY(k) / 0.42 + 0.5,
        w = Math.sin(Math.PI * clamp(t * 0.92 + 0.04)) ** 0.7;
      q.setXYZ(k, q.getX(k) * w, t * 0.36 - 0.13 * t ** 4, 0.03 + 0.24 * t ** 2.2 + 0.1 * (q.getX(k) * w) ** 2);
    }
    p.computeVertexNormals();
    gs.push(place(p, [0, 0, 0], [0, a, 0]));
  }
  gs.push(place(stack([[0.01, 0], [0.012, 0.2], [0.03, 0.25], [0.01, 0.27]], 6, { tint: [1, 0.7, 0.16] }), [0, 0, 0]));
  b.put("petal", merge(gs), { at: top, rot: [0.7 * Math.sin(seed * 3), seed * 2, 0.7 * Math.cos(seed * 5)], s: 1.15 });
}

export { plank };
