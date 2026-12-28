import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, IcosahedronGeometry, LatheGeometry, Matrix4,
  PlaneGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3, type Curve,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, noise3, rng, TAU, V, xf } from '../core/math';

/** Normalise any geometry to the shared vertex layout: position, normal, bake (+ uv for printed matter). */
export function fin(g: BufferGeometry, o: { uv?: boolean; ao?: number; thick?: number; curv?: number } = {}) {
  const n = g.getAttribute('position').count;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'bake' && !(o.uv && k === 'uv')) g.deleteAttribute(k);
  if (!g.index) g.setIndex(new BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
  else if (!(g.index.array instanceof Uint32Array)) g.setIndex(new BufferAttribute(new Uint32Array(g.index.array), 1));
  if (!g.getAttribute('bake')) {
    const b = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      b[i * 4] = (o.ao ?? 1) * 255; b[i * 4 + 1] = (o.thick ?? 1) * 255; b[i * 4 + 2] = (o.curv ?? 0.5) * 255; b[i * 4 + 3] = 255;
    }
    g.setAttribute('bake', new BufferAttribute(b, 4, true));
  }
  g.clearGroups();
  return g;
}

export function merge(list: BufferGeometry[]): BufferGeometry {
  if (list.length === 1) return list[0];
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('merge: mismatched attributes');
  return g;
}

export const placed = (g: BufferGeometry, m: Matrix4) => g.clone().applyMatrix4(m);

/** Bevelled block with optional hand-made wobble. Bevels carry an edge-wear bake. */
export function block(w: number, h: number, d: number, r = 0.08, wob = 0, sub = 2.4) {
  const H = [w / 2, h / 2, d / 2];
  r = Math.min(r, H[0] * 0.98, H[1] * 0.98, H[2] * 0.98);
  const coords = (half: number) => {
    const out = [-half, -half + r * 0.586, -half + r];
    const span = 2 * (half - r), n = wob > 0 ? Math.max(1, Math.round(span / sub)) : 1;
    for (let i = 1; i < n; i++) out.push(-half + r + (span * i) / n);
    out.push(half - r, half - r * 0.586, half);
    return out;
  };
  const C = H.map(coords);
  const pos: number[] = [], nor: number[] = [], bake: number[] = [], idx: number[] = [];
  const p = [0, 0, 0], q = [0, 0, 0], n = [0, 0, 0];
  for (let a = 0; a < 3; a++)
    for (const s of [-1, 1]) {
      const u = (a + 1) % 3, v = (a + 2) % 3, base = pos.length / 3;
      for (const cv of C[v]) for (const cu of C[u]) {
        p[a] = s * H[a]; p[u] = cu; p[v] = cv;
        let l = 0;
        for (let i = 0; i < 3; i++) { q[i] = clamp(p[i], -(H[i] - r), H[i] - r); n[i] = p[i] - q[i]; l += n[i] * n[i]; }
        l = Math.sqrt(l) || 1;
        let k = r;
        if (wob > 0) k += noise3(p[0] * 0.7 + 3, p[1] * 0.7, p[2] * 0.7) * wob + noise3(p[0] * 2.3, p[1] * 2.3 + 9, p[2] * 2.3) * wob * 0.35;
        const edge = Math.max(Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])) / l;
        for (let i = 0; i < 3; i++) { pos.push(q[i] + (n[i] / l) * k); nor.push(n[i] / l); }
        bake.push(255, 255, edge < 0.97 ? 214 : 128, 255);
      }
      const nu = C[u].length, nv = C[v].length;
      for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
        const A = base + j * nu + i, B = A + 1, D = A + nu, E = D + 1;
        if (s > 0) idx.push(A, B, E, A, E, D); else idx.push(A, E, B, A, D, E);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('bake', new BufferAttribute(new Uint8Array(bake), 4, true));
  g.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
  return g;
}

/** Turned profile around y. Repeat a point to keep a crisp shoulder. */
export function turned(profile: [number, number][], seg = 28) {
  const pts: Vector2[] = [];
  profile.forEach(([r, y], i) => {
    const prev = profile[i - 1];
    pts.push(new Vector2(prev && prev[0] === r && prev[1] === y ? r + 1e-3 : r, y));
  });
  return fin(new LatheGeometry(pts, seg));
}

/** Swept tube with a varying radius: rails, hoses, wire, instrument shanks. */
export function sweep(curve: Curve<Vector3>, rad: number | ((t: number) => number), seg = 40, radial = 10) {
  const R = typeof rad === 'number' ? () => rad : rad;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const T = V(), N = V(), B = V(), P = V(), prev = V();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, P); curve.getTangentAt(t, T);
    if (i === 0) N.set(0, 1, 0).addScaledVector(T, -T.y).normalize();
    else N.addScaledVector(T, -N.dot(T));
    if (N.lengthSq() < 1e-6) N.set(1, 0, 0).addScaledVector(T, -T.x);
    N.normalize(); B.crossVectors(T, N); prev.copy(P);
    const r = R(t);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU, c = Math.cos(a), s = Math.sin(a);
      const nx = N.x * c + B.x * s, ny = N.y * c + B.y * s, nz = N.z * c + B.z * s;
      pos.push(P.x + nx * r, P.y + ny * r, P.z + nz * r); nor.push(nx, ny, nz);
    }
    if (i < seg) for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = a + radial, d = b + radial;
      idx.push(a, b, d, a, d, c);
    }
  }
  // end caps
  for (const e of [0, 1]) {
    curve.getPointAt(e, P); curve.getTangentAt(e, T);
    const c = pos.length / 3, sgn = e ? 1 : -1;
    pos.push(P.x, P.y, P.z); nor.push(T.x * sgn, T.y * sgn, T.z * sgn);
    const o = e * seg * radial;
    for (let j = 0; j < radial; j++) { const a = o + j, b = o + ((j + 1) % radial); if (e) idx.push(c, a, b); else idx.push(c, b, a); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return fin(g);
}

export const spline = (pts: [number, number, number][], tension = 0.5, closed = false) =>
  new CatmullRomCurve3(pts.map((p) => V(...p)), closed, 'catmullrom', tension);

/** Printed card. `uv` is an atlas rect [u0, v0, u1, v1]; `bend` wraps it round a bottle of that radius. */
export function card(w: number, h: number, uv: [number, number, number, number], bend = 0) {
  const g = new PlaneGeometry(w, h, bend ? 10 : 1, 1);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    t.setXY(i, uv[0] + (uv[2] - uv[0]) * t.getX(i), uv[1] + (uv[3] - uv[1]) * t.getY(i));
    if (bend) {
      const a = p.getX(i) / bend;
      n.setXYZ(i, Math.sin(a), 0, Math.cos(a));
      p.setXYZ(i, Math.sin(a) * bend, p.getY(i), Math.cos(a) * bend);
    }
  }
  return fin(g, { uv: true });
}

export const cyl = (r0: number, r1: number, h: number, seg = 20) => fin(new CylinderGeometry(r0, r1, h, seg));
export const orb = (r: number, seg = 20) => fin(new SphereGeometry(r, seg, Math.round(seg * 0.7)));
export const ring = (r: number, t: number, seg = 32, rad = 8) => fin(new TorusGeometry(r, t, rad, seg));

/** A rod between two points. */
export function rod(a: Vector3, b: Vector3, r: number, seg = 10) {
  const l = a.distanceTo(b), g = cyl(r, r, l, seg);
  const m = new Matrix4().lookAt(b, a, Math.abs(b.y - a.y) / l > 0.98 ? V(1, 0, 0) : V(0, 1, 0));
  g.rotateX(Math.PI / 2);
  g.applyMatrix4(m);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/* ------------------------------------------------------------------ dental laboratory */

/** Brass doorknob on its spindle, facing +z. */
export const doorknob = () => {
  const g = turned([[0, 0], [0.34, 0], [0.34, 0], [0.36, 0.05], [0.2, 0.09], [0.13, 0.13], [0.12, 0.26], [0.17, 0.31], [0.33, 0.37], [0.41, 0.47], [0.4, 0.58], [0.3, 0.66], [0.12, 0.695], [0, 0.7]], 32);
  return g.rotateX(Math.PI / 2);
};

export const coin = (r = 1.5, h = 0.24) =>
  turned([[0, 0], [r - 0.02, 0], [r - 0.02, 0], [r, 0.03], [r, h - 0.03], [r - 0.02, h], [r - 0.12, h + 0.02], [r - 0.18, h - 0.03], [r - 0.18, h - 0.03], [0.62, h - 0.03], [0.55, h + 0.03], [0.2, h + 0.045], [0, h + 0.05]], 40);

export function apothecaryBottle(r: number, h: number) {
  const n = r * 0.36;
  return turned([[0, 0], [r * 0.93, 0], [r, 0.12], [r, 0.12], [r, h * 0.66], [r * 0.95, h * 0.71], [r * 0.6, h * 0.79], [n, h * 0.84], [n, h * 0.84], [n, h * 0.92], [n * 1.35, h * 0.925], [n * 1.38, h * 0.96], [n * 1.2, h * 0.985], [n * 0.8, h * 0.985]], 32);
}

/** Double-ended hand instrument along +y from the origin. */
export function instrument(kind: 0 | 1 | 2 | 3, len = 16) {
  const h = len * 0.62, parts: BufferGeometry[] = [];
  const grip: [number, number][] = [[0, 0], [0.18, 0.02], [0.34, 0.2], [0.34, 0.2]];
  for (let i = 0; i < 9; i++) { const y = 0.3 + (h - 0.6) * (i / 9), e = (h - 0.6) / 9; grip.push([0.36, y], [0.36, y + e * 0.72], [0.31, y + e * 0.8], [0.31, y + e * 0.94]); }
  grip.push([0.34, h - 0.2], [0.2, h], [0.13, h + 0.3]);
  parts.push(turned(grip, 12));
  if (kind === 0) {
    // explorer: shepherd's hook
    parts.push(sweep(spline([[0, h, 0], [0, len * 0.82, 0], [0.4, len * 0.93, 0], [1.2, len * 0.97, 0], [1.75, len * 0.9, 0], [1.9, len * 0.82, 0]]), (t) => 0.14 * (1 - t * 0.86) + 0.012, 28, 8));
  } else if (kind === 1) {
    // mouth mirror stem
    parts.push(sweep(spline([[0, h, 0], [0, len * 0.8, 0], [0.25, len * 0.9, 0]]), 0.12, 12, 8));
    parts.push(placed(turned([[0, -0.1], [1.25, -0.1], [1.4, 0], [1.4, 0.12], [1.25, 0.16], [1.25, 0.16], [0, 0.16]], 32), xf(0.75, len * 0.96, 0, 0, 0, -1.05)));
  } else if (kind === 2) {
    // scaler: offset sickle
    parts.push(sweep(spline([[0, h, 0], [0.1, len * 0.76, 0], [0.75, len * 0.84, 0], [0.55, len * 0.93, 0], [-0.4, len * 0.99, 0]]), (t) => 0.13 * (1 - t * 0.8) + 0.02, 26, 6));
  } else {
    // spatula blade
    parts.push(sweep(spline([[0, h, 0], [0, len * 0.72, 0]]), 0.12, 4, 8));
    parts.push(placed(block(0.95, len * 0.3, 0.09, 0.045), xf(0, len * 0.86, 0)));
  }
  return merge(parts);
}

/** Rotary bur: shank, neck and a fluted head, tip up. */
export function bur(kind: 0 | 1, h = 5) {
  const parts = [turned([[0, 0], [0.42, 0], [0.42, 0], [0.42, h * 0.55], [0.36, h * 0.58], [0.17, h * 0.7], [0.15, h * 0.76]], 16)];
  if (kind === 0) {
    const g = new SphereGeometry(0.62, 24, 16), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)) + p.getY(i) * 1.1, k = 0.84 + 0.16 * Math.abs(Math.sin(a * 4));
      p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
    }
    g.computeVertexNormals();
    parts.push(placed(fin(g), xf(0, h * 0.76 + 0.5, 0)));
  } else {
    const g = new CylinderGeometry(0.2, 0.55, h * 0.3, 24, 8), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)) + p.getY(i) * 0.9, k = 0.78 + 0.22 * Math.abs(Math.sin(a * 3));
      p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
    }
    g.computeVertexNormals();
    parts.push(placed(fin(g), xf(0, h * 0.9, 0)));
  }
  return merge(parts);
}

/** Flexible mixing bowl, open upward, with an inside you can stand in. */
export function mixingBowl(r = 4.6, h = 3) {
  const p: [number, number][] = [[0, 0], [r * 0.42, 0], [r * 0.46, 0.18]];
  for (let i = 1; i <= 8; i++) { const a = (i / 8) * 1.32; p.push([r * 0.4 + r * 0.6 * Math.sin(a) * 0.99, 0.18 + (h - 0.18) * (1 - Math.cos(a)) / (1 - Math.cos(1.32))]); }
  p.push([r * 1.02, h + 0.05], [r * 0.95, h + 0.04]);
  for (let i = 8; i >= 0; i--) { const a = (i / 8) * 1.3; p.push([r * 0.36 + r * 0.57 * Math.sin(a), 0.42 + (h - 0.42) * (1 - Math.cos(a)) / (1 - Math.cos(1.3))]); }
  p.push([0, 0.42]);
  return turned(p, 40);
}

export function bunsen() {
  const iron = merge([
    turned([[0, 0], [1.75, 0], [1.75, 0], [1.8, 0.16], [1.6, 0.34], [0.95, 0.52], [0.6, 0.9], [0.52, 1.25], [0, 1.25]], 32),
    placed(cyl(0.2, 0.2, 1.7, 10), xf(1.1, 0.95, 0, 0, 0, Math.PI / 2)),
  ]);
  const brass = turned([[0.4, 1.2], [0.4, 1.2], [0.42, 2.1], [0.56, 2.12], [0.56, 2.12], [0.56, 2.8], [0.42, 2.82], [0.42, 2.82], [0.4, 6.1], [0.47, 6.14], [0.47, 6.35], [0.34, 6.35], [0.34, 5.6]], 20);
  return { iron, brass };
}

/** Grooved drive wheel lying flat, spokes pierced through. */
export function pulley(r: number, h = 0.9, holes = 5) {
  const parts = [
    turned([[r * 0.72, 0], [r * 0.98, 0], [r, 0.06], [r, h * 0.22], [r * 0.93, h * 0.42], [r * 0.93, h * 0.58], [r, h * 0.78], [r, h - 0.06], [r * 0.98, h], [r * 0.72, h], [r * 0.72, h], [r * 0.7, h * 0.9], [r * 0.7, h * 0.1], [r * 0.72, 0]], 44),
    turned([[0, 0], [r * 0.24, 0], [r * 0.26, 0.05], [r * 0.26, h + 0.12], [r * 0.2, h + 0.22], [0, h + 0.24]], 24),
  ];
  for (let i = 0; i < holes; i++) {
    const a = (i / holes) * TAU;
    parts.push(placed(block(r * 0.52, h * 0.52, r * 0.24, 0.06), xf(Math.cos(a) * r * 0.48, h * 0.5, -Math.sin(a) * r * 0.48, a)));
  }
  return merge(parts);
}

/** Armature frame that hinges two casts together. Lower bow only; the hinge axis is at (0, hy, hz). */
export function articulatorBow(w: number, d: number, up: boolean, hy: number) {
  const s = up ? -1 : 1, parts: BufferGeometry[] = [];
  const y = up ? 1.6 : 0;
  parts.push(sweep(spline([[-w * 0.5, y, -d * 0.62], [-w * 0.42, y, d * 0.1], [0, y, d * 0.5], [w * 0.42, y, d * 0.1], [w * 0.5, y, -d * 0.62]]), 0.2, 40, 8));
  parts.push(placed(cyl(0.16, 0.16, w + 0.7, 12), xf(0, y + (up ? 0 : 0), -d * 0.62, 0, 0, Math.PI / 2)));
  if (!up) for (const q of [-1, 1]) {
    parts.push(placed(cyl(0.2, 0.26, hy, 12), xf(q * w * 0.5, hy / 2, -d * 0.62)));
    parts.push(placed(orb(0.36, 16), xf(q * w * 0.5, hy, -d * 0.62)));
  }
  parts.push(placed(cyl(0.42, 0.42, 0.4, 16), xf(0, y + 0.1 * s, 0)));
  parts.push(placed(turned([[0, 0], [0.5, 0], [0.5, 0], [0.5, 0.16], [0.18, 0.2], [0.16, 0.7], [0, 0.7]], 14), xf(0, y + 0.1, d * 0.5, 0, up ? Math.PI : 0)));
  return merge(parts);
}

/** Crumpled plaster crumb. */
export function crumb(seed: number, r = 0.3) {
  const g = new IcosahedronGeometry(r, 1), p = g.getAttribute('position'), q = rng(seed), o = q() * 90;
  for (let i = 0; i < p.count; i++) {
    const k = 0.72 + 0.4 * noise3(p.getX(i) * 4 + o, p.getY(i) * 4, p.getZ(i) * 4);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return fin(g, { curv: 0.62 });
}

/** Warped sheet of baseplate wax. */
export function waxSheet(w: number, d: number, h = 0.5, seed = 1) {
  const g = block(w, h, d, 0.16, 0.05, 0.8), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + noise3(p.getX(i) * 0.4 + seed * 7, 0, p.getZ(i) * 0.4) * 0.14);
  g.computeVertexNormals();
  return g;
}

/** Bobbin body and the red thread wound on it. */
export function bobbin(r = 0.5, h = 0.9) {
  return {
    wood: turned([[0, 0], [r, 0], [r, 0], [r, 0.1], [r * 0.45, 0.2], [r * 0.45, h - 0.2], [r, h - 0.1], [r, h], [r, h], [0, h]], 20),
    thread: turned([[r * 0.5, 0.17], [r * 0.82, 0.2], ...Array.from({ length: 11 }, (_, i) => [r * (0.86 + (i % 2) * 0.05), 0.22 + ((h - 0.44) * i) / 10] as [number, number]), [r * 0.82, h - 0.2], [r * 0.5, h - 0.17]], 20),
  };
}
