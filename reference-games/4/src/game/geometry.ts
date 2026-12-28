import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Rng, TAU, clamp, fbm3, noise3 } from "./math";

export interface BakeOpts {
  ao?: number;
  aoHeight?: number;
  tint?: number;
  seed?: number;
}

/** Bakes contact darkening + colour variation into vertex colours (photogrammetry-style). */
export function bakeAO(g: THREE.BufferGeometry, o: BakeOpts = {}) {
  const { ao = 0.45, aoHeight = 0.55, tint = 0.14, seed = 1 } = o;
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  g.computeBoundingBox();
  const minY = g.boundingBox!.min.y;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const h = clamp((y - minY) / aoHeight);
    let a = 1 - ao * (1 - h) * (1 - h);
    a *= 1 + noise3(x * 2.3 + seed, y * 2.3, z * 2.3) * tint;
    a *= 0.9 + 0.1 * (nrm ? nrm.getY(i) : 1);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = a;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Welds, recomputes normals and bakes AO. Output is always indexed with position/normal/color. */
export function finalize(geo: THREE.BufferGeometry, o: BakeOpts & { smooth?: boolean } = {}) {
  let g = geo;
  if (g.getAttribute("uv")) g.deleteAttribute("uv");
  if (g.getAttribute("uv1")) g.deleteAttribute("uv1");
  g.clearGroups();
  if (o.smooth !== false) {
    if (g.getAttribute("normal")) g.deleteAttribute("normal");
    g = mergeVertices(g, 1e-3);
  } else if (!g.index) {
    g = mergeVertices(g);
  }
  g.computeVertexNormals();
  return bakeAO(g, o);
}

export function displace(g: THREE.BufferGeometry, amp: number, freq: number, seed = 0) {
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setXYZ(
      i,
      x + fbm3(x * freq + seed, y * freq, z * freq) * amp,
      y + fbm3(x * freq, y * freq + seed + 11.3, z * freq) * amp,
      z + fbm3(x * freq, y * freq, z * freq + seed + 27.7) * amp,
    );
  }
  return g;
}

export function sculptBox(
  w: number,
  h: number,
  d: number,
  o: { seg?: number; bevel?: number; noise?: number; freq?: number; seed?: number; ao?: number } = {},
) {
  const { seg = 4, bevel = 0.06, noise = 0.05, freq = 2.1, seed = 1 } = o;
  const s = (len: number) => Math.round(clamp(len * seg, 2, 36));
  const g = new THREE.BoxGeometry(w, h, d, s(w), s(h), s(d));
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    c.set(
      clamp(v.x, -w / 2 + b, w / 2 - b),
      clamp(v.y, -h / 2 + b, h / 2 - b),
      clamp(v.z, -d / 2 + b, d / 2 - b),
    );
    v.sub(c);
    if (v.lengthSq() > 1e-8) v.setLength(b);
    v.add(c);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  displace(g, noise, freq, seed);
  return finalize(g, { seed, ao: o.ao ?? 0.35, aoHeight: Math.min(h, 0.6) });
}

export function rock(r: number, seed: number, squash = 0.7, detail = 3) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  g = mergeVertices(g);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = 1 + fbm3((v.x / r) * 1.6 + seed, (v.y / r) * 1.6, (v.z / r) * 1.6, 4) * 0.75;
    v.multiplyScalar(n);
    v.y *= squash;
    if (v.y < -r * squash * 0.6) v.y = -r * squash * 0.6 + (v.y + r * squash * 0.6) * 0.15;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return finalize(g, { seed, ao: 0.5, aoHeight: r });
}

/** Headstone variants, origin at base centre, front facing +Z. */
export function gravestone(variant: number, seed: number) {
  if (variant === 0) {
    const w = 0.66;
    const h = 1.08;
    const g = new THREE.BoxGeometry(w, h, 0.17, 12, 20, 3);
    g.translate(0, h / 2 - 0.05, 0);
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const shoulder = h - 0.05 - w / 2;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      const y = pos.getY(i);
      if (y > shoulder) {
        const dy = y - shoulder;
        const maxX = Math.sqrt(Math.max((w / 2) * (w / 2) - dy * dy, 0.002));
        x *= maxX / (w / 2);
      }
      pos.setX(i, x);
    }
    displace(g, 0.04, 3.1, seed);
    const out = finalize(g, { seed, ao: 0.5, aoHeight: 0.5 });
    engrave(out, seed);
    return out;
  }
  if (variant === 1) {
    const up = sculptBox(0.2, 1.3, 0.15, { seed, noise: 0.035 });
    up.translate(0, 0.62, 0);
    const arm = sculptBox(0.74, 0.18, 0.15, { seed: seed + 1, noise: 0.035 });
    arm.translate(0, 0.9, 0);
    const base = sculptBox(0.55, 0.2, 0.4, { seed: seed + 2, noise: 0.04 });
    base.translate(0, 0.07, 0);
    return mergeGeometries([up, arm, base])!;
  }
  if (variant === 2) {
    const h = 1.45;
    const shaft = new THREE.BoxGeometry(0.42, h, 0.42, 5, 14, 5);
    shaft.translate(0, h / 2, 0);
    const pos = shaft.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / h;
      pos.setX(i, pos.getX(i) * (1 - t * 0.42));
      pos.setZ(i, pos.getZ(i) * (1 - t * 0.42));
    }
    displace(shaft, 0.035, 3, seed);
    const tip = new THREE.ConeGeometry(0.18, 0.32, 4, 3);
    tip.rotateY(Math.PI / 4);
    tip.translate(0, h + 0.15, 0);
    const base = sculptBox(0.64, 0.26, 0.64, { seed: seed + 4 });
    base.translate(0, 0.1, 0);
    return mergeGeometries([finalize(shaft, { seed }), finalize(tip, { seed, smooth: false }), base])!;
  }
  // celtic ring cross
  const up = sculptBox(0.19, 1.35, 0.15, { seed, noise: 0.03 });
  up.translate(0, 0.66, 0);
  const arm = sculptBox(0.7, 0.17, 0.14, { seed: seed + 1, noise: 0.03 });
  arm.translate(0, 1.0, 0);
  const ring = new THREE.TorusGeometry(0.23, 0.048, 8, 28);
  ring.translate(0, 1.0, 0);
  displace(ring, 0.02, 4, seed);
  return mergeGeometries([up, arm, finalize(ring, { seed })])!;
}

/** Darkens vertex colours in rows on the front face to read as a weathered epitaph. */
function engrave(g: THREE.BufferGeometry, seed: number) {
  const pos = g.getAttribute("position");
  const col = g.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    if (pos.getZ(i) > 0.05 && Math.abs(x) < 0.22 && y > 0.3 && y < 0.78) {
      const row = Math.abs(Math.sin(y * 34)) > 0.8 && noise3(x * 30 + seed, y * 8, 1) > -0.3;
      if (row) col.setXYZ(i, col.getX(i) * 0.35, col.getY(i) * 0.35, col.getZ(i) * 0.35);
    }
  }
}

export function taperedTube(
  points: THREE.Vector3[],
  r0: number,
  r1: number,
  radial = 7,
  tubular = 24,
  seed = 0,
  rough = 0.18,
) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubular, false);
  const verts: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, p);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      const n = frames.normals[i];
      const b = frames.binormals[i];
      const rr = r * (1 + noise3(Math.cos(a) * 2 + seed, Math.sin(a) * 2, t * 9) * rough);
      verts.push(
        p.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * rr,
        p.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * rr,
        p.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * rr,
      );
    }
  }
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = a + radial;
      const d = b + radial;
      idx.push(a, b, c, b, d, c);
    }
  }
  // end caps
  const s = verts.length / 3;
  const start = curve.getPointAt(0);
  const end = curve.getPointAt(1);
  verts.push(start.x, start.y, start.z, end.x, end.y, end.z);
  for (let j = 0; j < radial; j++) {
    idx.push(s, (j + 1) % radial, j);
    const base = tubular * radial;
    idx.push(s + 1, base + j, base + ((j + 1) % radial));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return bakeAO(g, { seed, ao: 0.35, aoHeight: 0.6 });
}

export function deadTree(seed: number) {
  const rng = new Rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = [
    new THREE.Vector3(0, -0.2, 0),
    new THREE.Vector3(rng.range(-0.25, 0.25), 0.9, rng.range(-0.25, 0.25)),
    new THREE.Vector3(rng.range(-0.5, 0.5), 1.9, rng.range(-0.5, 0.5)),
    new THREE.Vector3(rng.range(-0.7, 0.7), 2.9, rng.range(-0.7, 0.7)),
  ];
  parts.push(taperedTube(trunk, 0.26, 0.07, 8, 20, seed, 0.3));
  const curve = new THREE.CatmullRomCurve3(trunk);
  const branches = rng.int(4, 6);
  for (let i = 0; i < branches; i++) {
    const t = rng.range(0.35, 0.95);
    const s = curve.getPointAt(t);
    const a = (i / branches) * TAU + rng.range(-0.4, 0.4);
    const len = rng.range(0.8, 1.5) * (1.2 - t * 0.5);
    const mid = s.clone().add(new THREE.Vector3(Math.cos(a) * len * 0.55, rng.range(0.1, 0.5), Math.sin(a) * len * 0.55));
    const end = mid.clone().add(new THREE.Vector3(Math.cos(a + 0.5) * len * 0.45, rng.range(-0.1, 0.6), Math.sin(a + 0.5) * len * 0.45));
    parts.push(taperedTube([s, mid, end], 0.09 * (1.2 - t), 0.012, 6, 12, seed + i, 0.25));
    const tw = end.clone().add(new THREE.Vector3(rng.range(-0.35, 0.35), rng.range(0.1, 0.45), rng.range(-0.35, 0.35)));
    parts.push(taperedTube([mid, mid.clone().lerp(tw, 0.5).add(new THREE.Vector3(0, 0.15, 0)), tw], 0.028, 0.006, 4, 6, seed + 40 + i, 0.2));
  }
  // exposed roots
  for (let i = 0; i < 4; i++) {
    const a = rng.range(0, TAU);
    parts.push(
      taperedTube(
        [new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(Math.cos(a) * 0.35, 0.04, Math.sin(a) * 0.35), new THREE.Vector3(Math.cos(a) * 0.8, -0.08, Math.sin(a) * 0.8)],
        0.11,
        0.02,
        5,
        10,
        seed + i + 90,
      ),
    );
  }
  return mergeGeometries(parts)!;
}

/** Solid walkway extruded along a spline with flat top, so curved routes stay collidable. */
export function ribbon(points: THREE.Vector3[], width: number, thick: number, segments: number, seed = 3, noise = 0.04) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
  const up = new THREE.Vector3(0, 1, 0);
  const rings: THREE.Vector3[][] = [];
  const across = 3;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const side = new THREE.Vector3().crossVectors(tan, up).normalize();
    const wob = 1 + noise3(t * 14 + seed, 0, 0) * 0.14;
    const top: THREE.Vector3[] = [];
    const bot: THREE.Vector3[] = [];
    for (let k = 0; k <= across; k++) {
      const u = (k / across - 0.5) * width * wob;
      top.push(p.clone().addScaledVector(side, u));
      bot.push(
        p
          .clone()
          .addScaledVector(side, u * 0.72)
          .addScaledVector(up, -thick * (1 + noise3(t * 9, k * 1.7, seed) * 0.5)),
      );
    }
    rings.push([...top, ...bot]);
  }
  const verts: number[] = [];
  const idx: number[] = [];
  const strip = (a: number, b: number) => {
    const base = verts.length / 3;
    for (const r of rings) {
      verts.push(r[a].x, r[a].y, r[a].z, r[b].x, r[b].y, r[b].z);
    }
    for (let i = 0; i < segments; i++) {
      const o = base + i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  };
  const n = across + 1;
  for (let k = 0; k < across; k++) strip(k, k + 1); // top
  strip(across, 2 * n - 1); // right side
  for (let k = across; k > 0; k--) strip(n + k, n + k - 1); // bottom
  strip(n, 0); // left side
  const cap = (ri: number, flip: boolean) => {
    const base = verts.length / 3;
    const r = rings[ri];
    for (const v of r) verts.push(v.x, v.y, v.z);
    for (let k = 0; k < across; k++) {
      const a = base + k;
      const b = base + k + 1;
      const c = base + n + k;
      const d = base + n + k + 1;
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  };
  cap(0, false);
  cap(segments, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  // make winding consistent: top faces must point up
  g.computeVertexNormals();
  const nr = g.getAttribute("normal");
  if (nr.getY(1) < 0) {
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
    g.setIndex(idx);
  }
  displace(g, noise, 2.4, seed);
  g.computeVertexNormals();
  return bakeAO(g, { seed, ao: 0.3, aoHeight: thick });
}

/** Pointed gothic arch: two piers springing into a lancet. Origin at floor centre. */
export function gothicArch(halfW: number, spring: number, rise: number, r: number, seed = 5) {
  const side = (s: number) => {
    const pts = [new THREE.Vector3(s * halfW, 0, 0), new THREE.Vector3(s * halfW, spring * 0.5, 0), new THREE.Vector3(s * halfW, spring, 0)];
    for (let i = 1; i <= 6; i++) {
      const t = i / 6;
      const x = (1 - t) * (1 - t) * halfW + 2 * (1 - t) * t * halfW * 0.92;
      const y = (1 - t) * (1 - t) * spring + 2 * (1 - t) * t * (spring + rise * 0.72) + t * t * (spring + rise);
      pts.push(new THREE.Vector3(s * x, y, 0));
    }
    return taperedTube(pts, r, r * 0.8, 4, 22, seed + s, 0.12);
  };
  return mergeGeometries([side(-1), side(1)])!;
}

export function column(radius: number, height: number, seed: number, broken = true) {
  const g = new THREE.CylinderGeometry(radius, radius * 1.06, height, 24, Math.max(4, Math.round(height * 5)));
  g.translate(0, height / 2, 0);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const flute = 1 - 0.07 * Math.abs(Math.sin(a * 6));
    let yy = y;
    if (broken && y > height - 0.05 && x * x + z * z > 0.001) yy = y + noise3(x * 6 + seed, z * 6, 0) * 0.22;
    pos.setXYZ(i, x * flute, yy, z * flute);
  }
  displace(g, 0.035, 2.6, seed);
  const shaft = finalize(g, { seed, ao: 0.45 });
  const base = sculptBox(radius * 2.7, 0.22, radius * 2.7, { seed: seed + 2 });
  base.translate(0, 0.09, 0);
  return mergeGeometries([shaft, base])!;
}

/** Guttered wax stub with melt drips. */
export function candle(radius: number, height: number, seed: number) {
  const g = new THREE.CylinderGeometry(radius, radius * 1.12, height, 14, 10);
  g.translate(0, height / 2, 0);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const t = y / height;
    const drip = Math.max(0, noise3(a * 3 + seed, 0.5, 0)) * clamp((t - 0.35) * 2) * radius * 0.45;
    const r = Math.hypot(x, z);
    if (r > 0.001) {
      const s = (r + drip) / r;
      let yy = y;
      if (t > 0.98) yy += noise3(a * 2.3, seed, 0) * radius * 0.6;
      pos.setXYZ(i, x * s, yy, z * s);
    } else if (t > 0.9) pos.setY(i, y - radius * 0.35);
  }
  return finalize(g, { seed, ao: 0.35, aoHeight: 0.15 });
}

export function skull(seed: number) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.16, 3);
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  g = mergeVertices(g);
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const eyeL = new THREE.Vector3(-0.055, -0.005, 0.15);
  const eyeR = new THREE.Vector3(0.055, -0.005, 0.15);
  const nose = new THREE.Vector3(0, -0.06, 0.155);
  const dark: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.z *= 1.08;
    if (v.y < -0.06) {
      v.x *= 0.72;
      v.y *= 1.1;
    }
    const d = Math.min(v.distanceTo(eyeL), v.distanceTo(eyeR), v.distanceTo(nose) * 1.7);
    if (d < 0.058) {
      v.z -= (0.058 - d) * 0.9;
      dark.push(i);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  const out = finalize(g, { seed, smooth: false, ao: 0.3, aoHeight: 0.2 });
  const col = out.getAttribute("color") as THREE.BufferAttribute;
  for (const i of dark) if (i < col.count) col.setXYZ(i, 0.06, 0.05, 0.04);
  return out;
}

export function grassTuft(seed: number) {
  const rng = new Rng(seed);
  const verts: number[] = [];
  const cols: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < 11; i++) {
    const a = rng.range(0, TAU);
    const r = rng.range(0, 0.12);
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const h = rng.range(0.14, 0.42);
    const lean = rng.range(0.02, 0.18);
    const wdt = 0.012;
    const base = verts.length / 3;
    const px = -Math.sin(a) * wdt;
    const pz = Math.cos(a) * wdt;
    verts.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz);
    verts.push(bx + Math.cos(a) * lean * 0.4 - px * 0.6, h * 0.6, bz + Math.sin(a) * lean * 0.4 - pz * 0.6);
    verts.push(bx + Math.cos(a) * lean * 0.4 + px * 0.6, h * 0.6, bz + Math.sin(a) * lean * 0.4 + pz * 0.6);
    verts.push(bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
    for (const c of [0.35, 0.35, 0.85, 0.85, 1.15]) cols.push(c, c, c);
    for (let k = 0; k < 5; k++) nrm.push(Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  return g;
}

export function fencePost(h: number) {
  const post = new THREE.CylinderGeometry(0.022, 0.026, h, 6, 1);
  post.translate(0, h / 2, 0);
  const tip = new THREE.ConeGeometry(0.05, 0.14, 4);
  tip.translate(0, h + 0.06, 0);
  return mergeGeometries([finalize(post, { smooth: false }), finalize(tip, { smooth: false })])!;
}

/** Lathe profile helper (bells, the Snuffer's cone, jars). Points are [radius, y]. */
export function lathe(profile: [number, number][], segments = 28, seed = 2, noise = 0.0) {
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  if (noise > 0) displace(g, noise, 3.5, seed);
  return finalize(g, { seed, ao: 0.25, aoHeight: 0.4 });
}

export function colored(g: THREE.BufferGeometry, v: number) {
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3).fill(v);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
