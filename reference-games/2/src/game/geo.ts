import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3, noise3, rng, smoothstep } from './core';

const UP = new THREE.Vector3(0, 1, 0);

/** Box-projected UVs in world units so textures keep a consistent texel density. */
export function worldUV<T extends THREE.BufferGeometry>(geo: T, scale: number): T {
  const p = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u: number, v: number;
    if (ay >= ax && ay >= az) { u = x; v = z; }
    else if (ax >= az) { u = z; v = y; }
    else { u = x; v = y; }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Position-keyed jitter so duplicated seam vertices stay welded. */
export function jitter<T extends THREE.BufferGeometry>(geo: T, amp: number, freq: number, seed: number): T {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(
      i,
      x + (noise3(x * freq + seed, y * freq, z * freq) - 0.5) * amp,
      y + (noise3(x * freq, y * freq + seed + 17, z * freq) - 0.5) * amp,
      z + (noise3(x * freq, y * freq, z * freq + seed + 41) - 0.5) * amp,
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/** A hand-sculpted looking stone/wood block with chipped, rounded edges. */
export function chippedBox(w: number, h: number, d: number, seed: number, chip = 0.08, uvScale = 0.45) {
  const seg = (s: number) => Math.min(14, Math.max(2, Math.round(s / 0.28)));
  const g = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d));
  const p = g.attributes.position;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const ex = hw - Math.abs(v.x), ey = hh - Math.abs(v.y), ez = hd - Math.abs(v.z);
    const sorted = [ex, ey, ez].sort((a, b) => a - b);
    const edge = 1 - smoothstep(0, chip * 2.5, sorted[1]);
    const n = fbm3(v.x * 2.7 + seed, v.y * 2.7, v.z * 2.7, 3);
    const pull = edge * chip * (0.35 + n * 1.4);
    if (ex < chip * 2.5) v.x -= Math.sign(v.x) * pull;
    if (ez < chip * 2.5) v.z -= Math.sign(v.z) * pull;
    if (ey < chip * 2.5) v.y -= Math.sign(v.y) * pull * 0.6;
    const bump = chip * 0.5;
    v.x += (noise3(v.x * 4 + seed, v.y * 4, v.z * 4) - 0.5) * bump;
    v.z += (noise3(v.x * 4, v.y * 4, v.z * 4 + seed) - 0.5) * bump;
    if (v.y < hh - 0.02) v.y += (noise3(v.x * 4, v.y * 4 + seed, v.z * 4) - 0.5) * bump;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return worldUV(g, uvScale);
}

export function rockGeo(radius: number, seed: number, detail = 3, squash = 1, rough = 0.45) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm3((v.x / radius) * 1.6 + seed, (v.y / radius) * 1.6, (v.z / radius) * 1.6, 4);
    v.multiplyScalar(1 + (n - 0.5) * rough * 2);
    v.y *= squash;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return worldUV(g, 0.6);
}

/** Vertex-baked ambient occlusion gradient (photogrammetry-style contact darkening). */
export function vertexAO<T extends THREE.BufferGeometry>(geo: T, y0: number, y1: number, dark = 0.45, tint = 0xffffff): T {
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const t = new THREE.Color(tint);
  for (let i = 0; i < p.count; i++) {
    const k = dark + (1 - dark) * smoothstep(y0, y1, p.getY(i));
    const n = 0.88 + noise3(p.getX(i) * 3, p.getY(i) * 3, p.getZ(i) * 3) * 0.24;
    col[i * 3] = t.r * k * n;
    col[i * 3 + 1] = t.g * k * n;
    col[i * 3 + 2] = t.b * k * n;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function merge(list: THREE.BufferGeometry[]) {
  const prepared = list.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    for (const key of Object.keys(x.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(key)) x.deleteAttribute(key);
    }
    if (!x.attributes.normal) x.computeVertexNormals();
    if (!x.attributes.uv) x.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2));
    return x;
  });
  const hasColor = prepared.some((g) => g.attributes.color);
  if (hasColor) {
    for (const g of prepared) {
      if (!g.attributes.color)
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    }
  }
  const merged = mergeGeometries(prepared, false)!;
  merged.computeBoundingSphere();
  return merged;
}

export function place(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s = 1) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(s, s, s),
  );
  return g.applyMatrix4(m);
}

export function tombstoneGeo(kind: number, seed: number) {
  const parts: THREE.BufferGeometry[] = [];
  const extrude = (shape: THREE.Shape, depth: number) =>
    new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2, curveSegments: 14 })
      .translate(0, 0, -depth / 2);
  if (kind === 0) {
    const s = new THREE.Shape();
    s.moveTo(-0.36, 0);
    s.lineTo(-0.36, 0.72);
    s.absarc(0, 0.72, 0.36, Math.PI, 0, true);
    s.lineTo(0.36, 0);
    s.closePath();
    parts.push(extrude(s, 0.16));
  } else if (kind === 1) {
    const s = new THREE.Shape();
    const pts = [[-0.1, 0], [-0.1, 0.7], [-0.36, 0.7], [-0.36, 0.9], [-0.1, 0.9], [-0.1, 1.18], [0.1, 1.18], [0.1, 0.9], [0.36, 0.9], [0.36, 0.7], [0.1, 0.7], [0.1, 0]];
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    s.closePath();
    parts.push(extrude(s, 0.13));
  } else {
    const s = new THREE.Shape();
    s.moveTo(-0.3, 0);
    s.lineTo(-0.34, 0.8);
    s.lineTo(-0.12, 0.98);
    s.lineTo(0.02, 0.82);
    s.lineTo(0.3, 0.92);
    s.lineTo(0.3, 0);
    s.closePath();
    parts.push(extrude(s, 0.18));
  }
  parts.push(new THREE.BoxGeometry(0.9, 0.12, 0.4, 4, 1, 2).translate(0, 0.04, 0));
  const g = merge(parts);
  jitter(g, 0.035, 7, seed);
  worldUV(g, 0.9);
  return vertexAO(g, 0, 0.45, 0.4);
}

/** Tapered tube through points with UVs (branches, roots, chains, limbs). */
export function taperedTube(points: THREE.Vector3[], r0: number, r1: number, radial = 7, segments = 12, noiseAmp = 0, seed = 0) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
  const frames = curve.computeFrenetFrames(segments, false);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const len = curve.getLength();
  const tmp = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const c = curve.getPointAt(t);
    let r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const n = noiseAmp ? 1 + (noise3(i * 0.7 + seed, Math.cos(a) * 2, Math.sin(a) * 2) - 0.5) * noiseAmp : 1;
      tmp.copy(c)
        .addScaledVector(frames.normals[i], Math.cos(a) * r * n)
        .addScaledVector(frames.binormals[i], Math.sin(a) * r * n);
      pos.push(tmp.x, tmp.y, tmp.z);
      uv.push((j / radial) * Math.max(1, Math.round(r0 * 4)), t * len * 0.7);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * row + j, b = a + row;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function deadTreeGeo(seed: number, height: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const branch = (start: THREE.Vector3, dir: THREE.Vector3, len: number, radius: number, depth: number) => {
    const mid = start.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(r() - 0.5, r() * 0.3, r() - 0.5).multiplyScalar(len * 0.35));
    const end = start.clone().addScaledVector(dir, len).add(new THREE.Vector3(r() - 0.5, r() - 0.3, r() - 0.5).multiplyScalar(len * 0.3));
    parts.push(taperedTube([start, mid, end], radius, radius * 0.45, depth > 1 ? 7 : 5, depth > 1 ? 10 : 6, 0.5, seed + depth));
    if (depth <= 0) return;
    const n = 2 + (r() > 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const t = 0.45 + r() * 0.55;
      const from = t < 0.75 ? mid.clone().lerp(start, (0.75 - t) * 1.2) : end.clone().lerp(mid, (1 - t) * 2);
      const d = dir.clone().add(new THREE.Vector3((r() - 0.5) * 2.2, r() * 0.9 - 0.15, (r() - 0.5) * 2.2)).normalize();
      branch(from, d, len * (0.52 + r() * 0.2), radius * 0.45, depth - 1);
    }
  };
  branch(new THREE.Vector3(), new THREE.Vector3((r() - 0.5) * 0.3, 1, (r() - 0.5) * 0.3).normalize(), height * 0.55, height * 0.055, 3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + r();
    parts.push(
      taperedTube(
        [new THREE.Vector3(0, height * 0.08, 0), new THREE.Vector3(Math.cos(a) * height * 0.1, 0.05, Math.sin(a) * height * 0.1), new THREE.Vector3(Math.cos(a) * height * 0.2, -0.05, Math.sin(a) * height * 0.2)],
        height * 0.04, 0.01, 5, 6, 0.4, i,
      ),
    );
  }
  return merge(parts);
}

/** Melted candle with irregular rim and drips. */
export function candleGeo(radius: number, height: number, seed: number, drips = 8) {
  const r = rng(seed);
  const profile: THREE.Vector2[] = [];
  profile.push(new THREE.Vector2(radius * 1.12, 0));
  profile.push(new THREE.Vector2(radius * 1.02, height * 0.08));
  for (let i = 1; i <= 6; i++) profile.push(new THREE.Vector2(radius * (1 - 0.04 * Math.sin(i * 1.7)), height * (0.08 + (i / 6) * 0.86)));
  profile.push(new THREE.Vector2(radius * 1.04, height));
  profile.push(new THREE.Vector2(radius * 0.82, height * 0.985));
  profile.push(new THREE.Vector2(radius * 0.3, height * 0.96));
  profile.push(new THREE.Vector2(0.001, height * 0.955));
  const body = new THREE.LatheGeometry(profile, 22);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const rim = smoothstep(height * 0.82, height, y);
    const dy = rim * (noise3(Math.cos(a) * 2 + seed, Math.sin(a) * 2, 0) - 0.5) * height * 0.16;
    const s = 1 + (noise3(x * 3 + seed, y * 2, z * 3) - 0.5) * 0.09;
    p.setXYZ(i, x * s, y + dy, z * s);
  }
  body.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [body];
  for (let i = 0; i < drips; i++) {
    const a = r() * Math.PI * 2;
    const len = height * (0.15 + r() * 0.45);
    const dr = radius * (0.07 + r() * 0.08);
    const top = height * (0.99 - r() * 0.05);
    const cx = Math.cos(a) * radius * 1.0, cz = Math.sin(a) * radius * 1.0;
    parts.push(taperedTube([new THREE.Vector3(cx * 0.92, top, cz * 0.92), new THREE.Vector3(cx, top - len * 0.5, cz), new THREE.Vector3(cx * 1.02, top - len, cz * 1.02)], dr * 0.7, dr, 6, 6));
    parts.push(new THREE.SphereGeometry(dr * 1.15, 7, 6).scale(1, 1.4, 1).translate(cx * 1.02, top - len, cz * 1.02));
  }
  return worldUV(merge(parts), 0.35);
}

export function gableRoofGeo(w: number, h: number, d: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(w / 2, 0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 });
  g.translate(0, 0, -d / 2);
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  return worldUV(flat, 0.6);
}

export function grassTuftGeo(seed: number) {
  const r = rng(seed);
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const base = new THREE.Color('#1c2414'), tip = new THREE.Color('#6d7045');
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, d = r() * 0.09;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = 0.12 + r() * 0.22;
    const lean = new THREE.Vector3(Math.cos(a) * r() * 0.12, 0, Math.sin(a) * r() * 0.12);
    const w = 0.012 + r() * 0.01;
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(w);
    const mid = new THREE.Vector3(x, h * 0.6, z).addScaledVector(lean, 0.4);
    const top = new THREE.Vector3(x, h, z).add(lean);
    const tri = (p: THREE.Vector3[], c: THREE.Color[]) => {
      p.forEach((v, k) => {
        pos.push(v.x, v.y, v.z);
        col.push(c[k].r, c[k].g, c[k].b);
        nor.push(lean.x, 0.9, lean.z);
      });
    };
    const b0 = new THREE.Vector3(x, 0, z).sub(side), b1 = new THREE.Vector3(x, 0, z).add(side);
    const m0 = mid.clone().addScaledVector(side, -0.6), m1 = mid.clone().addScaledVector(side, 0.6);
    const mc = base.clone().lerp(tip, 0.55);
    tri([b0, b1, m1], [base, base, mc]);
    tri([b0, m1, m0], [base, mc, mc]);
    tri([m0, m1, top], [mc, mc, tip]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Orients a unit-height (Y axis, centred) object between two points. */
export function orientSegment(obj: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  obj.position.copy(a).addScaledVector(d, 0.5);
  if (len > 1e-5) obj.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
  obj.scale.y = len;
}

export function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: THREE.Matrix4[], cast = false, receive = true) {
  const m = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.computeBoundingSphere();
  return m;
}

export const trs = (p: THREE.Vector3, ry: number, s: number | THREE.Vector3, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(
    p,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    typeof s === 'number' ? new THREE.Vector3(s, s, s) : s,
  );
