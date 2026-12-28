// Route gap / rise survey of the reference levels, used as evidence for the
// target's gap tiers (spec section "Gap tiers").
//
//   G6: reference-games/6/src/game/sim/layout.ts  (PLATFORMS + ROUTE, read from source)
//   G3: reference-games/3/src/game/reels/stubble.ts (Reel One pillar chains, transcribed)
//
// Gap = horizontal edge-to-edge distance between consecutive route platforms
// (centre-line distance minus both support radii, sampled on footprints).
// Rise = top-surface height of the next platform minus the current one.

import { readFileSync } from "node:fs";

const DEG = Math.PI / 180;
const polar = (r, deg, y = 0) => [r * Math.sin(deg * DEG), y, r * Math.cos(deg * DEG)];

/* ------------------------------------------------------------------ G6 */
const src = readFileSync(new URL("../../../reference-games/6/src/game/sim/layout.ts", import.meta.url), "utf8");
const arrStart = src.indexOf("export const PLATFORMS");
const arrOpen = src.indexOf("= [", arrStart) + 2;
let depth = 0, arrEnd = -1;
for (let i = arrOpen; i < src.length; i++) {
  if (src[i] === "[") depth++;
  else if (src[i] === "]") { depth--; if (depth === 0) { arrEnd = i; break; } }
}
const literal = src.slice(arrOpen, arrEnd + 1);
function at(id, style, stage, r, deg, y, w, d, h, extra = {}) {
  const [x, , z] = polar(r, deg);
  return { id, style, stage, x, y, z, w, d, h, yaw: deg * DEG, ...extra };
}
function ribbon(id, style, stage, pts, w, h) {
  const m = pts[Math.floor(pts.length / 2)];
  return { id, style, stage, x: m[0], y: m[1], z: m[2], w, d: w, h, spline: pts };
}
const PLATFORMS = new Function("at", "ribbon", "polar", `return ${literal};`)(at, ribbon, polar);
const byId = new Map(PLATFORMS.map((p) => [p.id, p]));
const routeStart = src.indexOf("export const ROUTE");
const ROUTE = new Function(`return ${src.slice(src.indexOf("[", routeStart), src.indexOf("];", routeStart) + 1)};`)();

function splinePoint(pts, t) {
  const n = pts.length - 1;
  const f = Math.min(n - 1e-6, Math.max(0, t * n));
  const i = Math.floor(f);
  const u = f - i;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] = 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u * u * u);
  }
  return out;
}

// sample footprint boundary points with a support radius
function samples(p) {
  const out = [];
  if (p.spline) {
    for (let i = 0; i <= 60; i++) {
      const s = splinePoint(p.spline, i / 60);
      out.push({ x: s[0], y: s[1], z: s[2], r: p.w / 2 });
    }
    return out;
  }
  if (p.r !== undefined) {
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      out.push({ x: p.x + Math.cos(a) * p.r, y: p.y, z: p.z + Math.sin(a) * p.r, r: 0 });
    }
    return out;
  }
  const c = Math.cos(p.yaw ?? 0), s = Math.sin(p.yaw ?? 0);
  const hx = p.w / 2, hz = p.d / 2;
  const step = 0.1;
  const push = (lx, lz) => out.push({ x: p.x + lx * c + lz * s, y: p.y, z: p.z - lx * s + lz * c, r: 0 });
  for (let lx = -hx; lx <= hx + 1e-9; lx += step) { push(lx, -hz); push(lx, hz); }
  for (let lz = -hz; lz <= hz + 1e-9; lz += step) { push(-hx, lz); push(hx, lz); }
  return out;
}

function gap(a, b) {
  const A = samples(a), B = samples(b);
  let best = Infinity, rise = 0;
  for (const p of A) for (const q of B) {
    const d = Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r;
    if (d < best) { best = d; rise = q.y - p.y; }
  }
  return { gap: best, rise };
}

function table(name, rows) {
  console.log(`\n${name}`);
  console.log("  from            to              gap(m)  rise(m)");
  for (const r of rows) {
    console.log(`  ${r.from.padEnd(15)} ${r.to.padEnd(15)} ${r.gap.toFixed(2).padStart(6)}  ${r.rise >= 0 ? "+" : ""}${r.rise.toFixed(2)}`);
  }
  const gaps = rows.map((r) => r.gap).sort((a, b) => a - b);
  const rises = rows.map((r) => r.rise);
  const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
  console.log(`  n=${rows.length}  gap min/med/p90/max = ${gaps[0].toFixed(2)} / ${q(gaps, 0.5).toFixed(2)} / ${q(gaps, 0.9).toFixed(2)} / ${gaps[gaps.length - 1].toFixed(2)}   rise max = ${Math.max(...rises).toFixed(2)}  rise min = ${Math.min(...rises).toFixed(2)}`);
}

const g6 = [];
for (let i = 0; i < ROUTE.length - 1; i++) {
  const a = byId.get(ROUTE[i]), b = byId.get(ROUTE[i + 1]);
  g6.push({ from: a.id, to: b.id, ...gap(a, b) });
}
table("G6 NEEDLEDARK — main route (layout.ts ROUTE)", g6);

/* ------------------------------------------------------------------ G3 */
// Reel One "Stubble": reachable turf pillars (x, topY, z, radius), transcribed from stubble.ts C(...) calls.
const G3 = {
  hub: [0, 0, 0, 6.4],
  east: [[8.5, 0.45, -1.2, 1.45], [11.6, 1.25, -4.3, 1.28], [13.5, 2.1, -8.4, 1.22], [15.4, 2.75, -14.6, 4.1]],
  west: [[-8.9, 0.75, -5.9, 1.28], [-12.6, 1.7, -10.6, 1.24], [-15.6, 2.5, -15.9, 1.24], [-17.4, 3.0, -20.6, 1.18], [-16.2, 3.4, -26.5, 3.8]],
};
const g3rows = [];
const chain = [G3.hub, ...G3.east];
for (let i = 0; i < chain.length - 1; i++) {
  const a = chain[i], b = chain[i + 1];
  g3rows.push({ from: i === 0 ? "hub" : `east${i}`, to: `east${i + 1}`, gap: Math.hypot(a[0] - b[0], a[2] - b[2]) - a[3] - b[3], rise: b[1] - a[1] });
}
const wchain = [G3.hub, ...G3.west];
for (let i = 0; i < wchain.length - 1; i++) {
  const a = wchain[i], b = wchain[i + 1];
  g3rows.push({ from: i === 0 ? "hub" : `west${i}`, to: `west${i + 1}`, gap: Math.hypot(a[0] - b[0], a[2] - b[2]) - a[3] - b[3], rise: b[1] - a[1] });
}
// bridge from the last west pillar to the door pillar
const bridgeA = [-13.45, 3.44, -28.6], bridgeB = [-7.8, 4.24, -33.05], doorPillar = [-5.2, 4.2, -35, 3.5];
g3rows.push({ from: "west5", to: "bridge(near)", gap: Math.hypot(-16.2 - bridgeA[0], -26.5 - bridgeA[2]) - 3.8, rise: bridgeA[1] - 3.4 });
g3rows.push({ from: "bridge(far)", to: "doorPillar", gap: Math.hypot(bridgeB[0] - doorPillar[0], bridgeB[2] - doorPillar[2]) - doorPillar[3], rise: doorPillar[1] - bridgeB[1] });
// smoker updraft (-14.6, 3.4, -24.3) h 8.4 v 7.6 -> tree deck (-10.2, 10.05, -21.1) r 2.6
const smoker = [-14.6, 3.4, -24.3], deck = [-10.2, 10.05, -21.1];
g3rows.push({ from: "smoker top", to: "tree deck", gap: Math.hypot(smoker[0] - deck[0], smoker[2] - deck[2]) - 2.6 - 1.15, rise: deck[1] - (smoker[1] + 8.4) });
table("G3 Nobody Told the Bees — Reel One chains (stubble.ts)", g3rows);
