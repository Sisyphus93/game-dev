// Handmade-looking geometry helpers and a material/sector batcher for static scenery.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, noise3, smoothstep } from "../math";
import { splinePoint, type Vec3Tuple } from "../sim/layout";

const _v = new THREE.Vector3();
const _c = new THREE.Color();

/** Rounded, noise-displaced box (watertight, smooth normals). */
export function lumpyBox(w: number, h: number, d: number, amp = 0.05, seed = 0, round = 0.06, res = 2.2) {
  const seg = (s: number) => clamp(Math.ceil(s * res), 1, 16);
  const raw = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d));
  raw.deleteAttribute("normal");
  raw.deleteAttribute("uv");
  const g = mergeVertices(raw, 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const r = Math.min(round, w * 0.45, h * 0.45, d * 0.45);
  const inner = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  const q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    q.set(clamp(_v.x, -inner.x, inner.x), clamp(_v.y, -inner.y, inner.y), clamp(_v.z, -inner.z, inner.z));
    const delta = _v.clone().sub(q);
    if (delta.lengthSq() > 0) _v.copy(q).add(delta.setLength(r));
    const f = 1.8;
    const sx = _v.x * f + seed * 1.37;
    const sy = _v.y * f + seed * 0.71;
    const sz = _v.z * f + seed * 2.11;
    _v.x += (noise3(sx, sy, sz) - 0.5) * amp * 2;
    _v.y += (noise3(sx + 31, sy + 17, sz + 5) - 0.5) * amp;
    _v.z += (noise3(sx + 57, sy + 41, sz + 23) - 0.5) * amp * 2;
    p.setXYZ(i, _v.x, _v.y, _v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function lumpyCylinder(rTop: number, rBot: number, h: number, radial = 24, amp = 0.03, seed = 0, hseg = 3) {
  const raw = new THREE.CylinderGeometry(rTop, rBot, h, radial, hseg, false);
  raw.deleteAttribute("normal");
  raw.deleteAttribute("uv");
  const g = mergeVertices(raw, 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const rad = Math.hypot(_v.x, _v.z);
    if (rad > 1e-3) {
      const n = (noise3(_v.x * 2.3 + seed, _v.y * 2.3, _v.z * 2.3) - 0.5) * amp * 2;
      _v.x *= 1 + n / rad;
      _v.z *= 1 + n / rad;
    }
    p.setXYZ(i, _v.x, _v.y, _v.z);
  }
  // keep hard rims: compute normals on a non-merged copy
  const out = g.toNonIndexed();
  creaseNormals(out, 0.6);
  return out;
}

/** Average normals only between faces whose angle is below the threshold. */
export function creaseNormals(g: THREE.BufferGeometry, threshold: number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  const faces: THREE.Vector3[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    faces.push(c.clone().sub(b).cross(a.clone().sub(b)).normalize());
  }
  const buckets = new Map<string, number[]>();
  const key = (i: number) => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    let l = buckets.get(k);
    if (!l) buckets.set(k, (l = []));
    l.push(Math.floor(i / 3));
  }
  const n = new Float32Array(p.count * 3);
  const cos = Math.cos(threshold);
  const acc = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const f = faces[Math.floor(i / 3)];
    acc.set(0, 0, 0);
    for (const j of buckets.get(key(i))!) if (faces[j].dot(f) > cos) acc.add(faces[j]);
    acc.normalize();
    n[i * 3] = acc.x;
    n[i * 3 + 1] = acc.y;
    n[i * 3 + 2] = acc.z;
  }
  g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
}

/** World-space box-projected UVs (consistent texel density). */
export function boxUV(geometry: THREE.BufferGeometry, scale = 0.5) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const n = c.clone().sub(b).cross(a.clone().sub(b));
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    [a, b, c].forEach((v, k) => {
      let u: number;
      let w: number;
      if (ax >= ay && ax >= az) {
        u = v.z * Math.sign(n.x || 1) * -1;
        w = v.y;
      } else if (ay >= az) {
        u = v.x;
        w = -v.z * Math.sign(n.y || 1);
      } else {
        u = v.x * Math.sign(n.z || 1);
        w = v.y;
      }
      uv[(i + k) * 2] = u * scale;
      uv[(i + k) * 2 + 1] = w * scale;
    });
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Vertex colour tint with noise variation and a baked contact-shadow gradient toward the bottom. */
export function tint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, jitter = 0.14, ao = 0.35, aoHeight = 0.5, seed = 1) {
  const p = g.attributes.position as THREE.BufferAttribute;
  g.computeBoundingBox();
  const minY = g.boundingBox!.min.y;
  const col = new Float32Array(p.count * 3);
  _c.set(color);
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    const n = noise3(_v.x * 1.3 + seed, _v.y * 1.3, _v.z * 1.3);
    const shade = (1 + (n - 0.5) * jitter * 2) * (1 - ao + ao * smoothstep(minY, minY + aoHeight, _v.y));
    col[i * 3] = _c.r * shade;
    col[i * 3 + 1] = _c.g * shade;
    col[i * 3 + 2] = _c.b * shade;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

export function place(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _q.setFromEuler(_e.set(rx, ry, rz, "YXZ"));
  _m.compose(_v.set(x, y, z), _q, new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(_m);
  return g;
}

/** Walkway ribbon following a Catmull-Rom path; top surface sits on the curve. */
export function ribbonGeometry(pts: Vec3Tuple[], width: number, thick: number, seed = 0, amp = 0.04) {
  const SEG = 48;
  const RING = 14;
  const pos: number[] = [];
  const idx: number[] = [];
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const p = splinePoint(pts, t);
    const a = splinePoint(pts, Math.max(0, t - 0.02));
    const b = splinePoint(pts, Math.min(1, t + 0.02));
    dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    side.set(dir.z, 0, -dir.x).normalize();
    const taper = 1 - 0.18 * (smoothstep(0.08, 0, t) + smoothstep(0.92, 1, t));
    for (let j = 0; j < RING; j++) {
      const an = (j / RING) * Math.PI * 2;
      let cx = Math.cos(an);
      let cy = Math.sin(an);
      cx = Math.sign(cx) * Math.pow(Math.abs(cx), 0.6);
      cy = cy > 0 ? Math.pow(cy, 0.3) * 0.16 : cy * 0.84;
      const n = (noise3(t * 14 + seed, j * 0.7, seed * 3.1) - 0.5) * amp * 2;
      const x = cx * (width / 2 + 0.04) * taper + n;
      const y = cy * thick - thick * 0.14 + n * 0.4;
      pos.push(p[0] + side.x * x, p[1] + y, p[2] + side.z * x);
    }
  }
  for (let i = 0; i < SEG; i++) {
    for (let j = 0; j < RING; j++) {
      const a = i * RING + j;
      const b = i * RING + ((j + 1) % RING);
      const c = a + RING;
      const d = b + RING;
      idx.push(a, b, c, b, d, c);
    }
  }
  // end caps
  for (const [ring, flip] of [
    [0, true],
    [SEG, false],
  ] as const) {
    const center = pos.length / 3;
    const p = splinePoint(pts, ring / SEG);
    pos.push(p[0], p[1] - thick * 0.45, p[2]);
    for (let j = 0; j < RING; j++) {
      const a = ring * RING + j;
      const b = ring * RING + ((j + 1) % RING);
      if (flip) idx.push(center, b, a);
      else idx.push(center, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Tapered, gnarled tube along points (branches, roots, rods). */
export function taperTube(points: THREE.Vector3[], r0: number, r1: number, radial = 8, seg = 16, gnarl = 0, seed = 0) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(seg, false);
  const pos: number[] = [];
  const idx: number[] = [];
  const P = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, P);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const rr = r * (1 + (noise3(t * 9 + seed, j * 1.3, seed) - 0.5) * gnarl);
      const nx = Math.cos(a) * frames.normals[i].x + Math.sin(a) * frames.binormals[i].x;
      const ny = Math.cos(a) * frames.normals[i].y + Math.sin(a) * frames.binormals[i].y;
      const nz = Math.cos(a) * frames.normals[i].z + Math.sin(a) * frames.binormals[i].z;
      pos.push(P.x + nx * rr, P.y + ny * rr, P.z + nz * rr);
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      idx.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  const end = pos.length / 3;
  curve.getPointAt(1, P);
  pos.push(P.x, P.y, P.z);
  for (let j = 0; j < radial; j++) idx.push(seg * radial + j, seg * radial + ((j + 1) % radial), end);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function gearGeometry(r: number, teeth: number, thick: number) {
  const s = new THREE.Shape();
  const n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = i % 4 < 2 ? r * 1.08 : r * 0.93;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  for (let k = 0; k < 5; k++) {
    const h = new THREE.Path();
    const a0 = (k / 5) * Math.PI * 2 + 0.16;
    const a1 = ((k + 1) / 5) * Math.PI * 2 - 0.16;
    h.absarc(0, 0, r * 0.7, a0, a1, false);
    h.absarc(0, 0, r * 0.3, a1, a0, true);
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick * 0.8, bevelEnabled: true, bevelSize: 0.03, bevelThickness: thick * 0.1, bevelSegments: 1, curveSegments: 8 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -thick * 0.4, 0);
  return g;
}

export function headstoneGeometry(w: number, h: number, d: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, h - w / 2);
  s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true);
  s.lineTo(w / 2, 0);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -(d - 0.06) / 2);
  return g;
}

/** Collects static geometry per (material, spatial sector) and merges it into few meshes. */
export class Batch {
  private map = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean }>();

  add(mat: THREE.Material, geo: THREE.BufferGeometry, opts: { uv?: number | false; cast?: boolean } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (opts.uv !== false) g = boxUV(g, opts.uv ?? 0.55);
    if (!g.attributes.uv) g = boxUV(g, 0.55);
    if (!g.attributes.color) tint(g, 0xffffff, 0, 0);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(name)) g.deleteAttribute(name);
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(_v);
    const sector = Math.floor(((Math.atan2(c.x, c.z) + Math.PI) / (Math.PI * 2)) * 4) % 4;
    const band = Math.floor(Math.max(0, c.y + 2) / 12);
    const cast = opts.cast ?? true;
    const key = `${mat.uuid}|${sector}|${band}|${cast}`;
    let e = this.map.get(key);
    if (!e) this.map.set(key, (e = { mat, geos: [], cast }));
    e.geos.push(g);
  }

  build(parent: THREE.Object3D) {
    for (const e of this.map.values()) {
      const merged = mergeGeometries(e.geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, e.mat);
      mesh.castShadow = e.cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      for (const g of e.geos) g.dispose();
    }
    this.map.clear();
  }
}
