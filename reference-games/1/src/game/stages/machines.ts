import { CatmullRomCurve3, Group, Mesh, Vector3 } from 'three';
import { clamp, damp, noise3, V, xf } from '../core/math';
import { RopeSkin } from '../physics/verlet';
import { Surf } from '../physics/world';
import { Body, Tether, Upright } from '../physics/xpbd';
import { articulatorBow, block, merge, placed, turned } from '../scan/props';
import type { Builder, Stage } from './builder';

/** Baseplate wax over a flame: takes your weight for a moment, then does not. */
export function waxRaft(b: Builder, id: string, x: number, y: number, z: number, ry = 0, rate = 1.25) {
  const o = b.loose(id);
  let hot = 0, sink = 0, v = 0;
  const y0 = y - 0.275;
  o.position.set(x, y0, z); o.rotation.y = ry;
  b.mover(o, [{ geo: b.kit.p[id].col!, surf: Surf.Wax }], (m, t, dt) => {
    if (m.loaded) hot = Math.min(1, hot + dt * 2.6); else hot = Math.max(0, hot - dt * 0.8);
    v = damp(v, m.loaded && hot > 0.7 ? rate : hot > 0 ? 0 : -0.9, 5, dt);
    sink = clamp(sink + v * dt, 0, 6);
    o.position.y = y0 - sink - (m.loaded ? 0.05 : 0) + Math.sin(t * 0.9 + x) * 0.05;
    o.rotation.x = Math.sin(t * 0.7 + z) * 0.02 + sink * 0.03; o.rotation.z = Math.cos(t * 0.6 + x) * 0.02;
  });
}

/** A hinged pair of casts, biting on a timer. The gap is only a floor while it is open. */
export function articulator(b: Builder, s: Stage, x: number, y: number, z: number, ry: number, period: number, phase: number, low = 'l0', up = 'u0') {
  const base = xf(x, y, z, ry), hy = 3.4, hz = -4.34;
  b.add(articulatorBow(7.6, 7, false, hy), 'brass', base, Surf.Brass);
  b.use(low, base);
  const g = new Group(), hinge = V(0, hy, hz).applyMatrix4(base);
  g.position.copy(hinge); g.rotation.order = 'YXZ'; g.rotation.y = ry;
  g.add(b.mesh(placed(articulatorBow(7.6, 7, false, 0.01), xf(0, 4.75 - hy, -hz)), 'brass'));
  for (const p of b.kit.p[up].parts) { const m = new Mesh(p.geo, b.lib.get(p.mat)); m.castShadow = m.receiveShadow = true; m.position.set(0, 4.66 - hy, -hz); m.rotation.z = Math.PI; g.add(m); }
  b.root.add(g);
  const inv = base.clone().invert(), q = V(), mid = V(0, 2, 0).applyMatrix4(base), front = V(0, 1.4, 6).applyMatrix4(base);
  let shut = false, warned = false;
  s.ticks.push((w) => {
    const k = ((w.t / period + phase) % 1 + 1) % 1;
    // open 0–.62, tremble –.74, snap, hold –.82, ease open
    const open = k < 0.62 ? 1 : k < 0.74 ? 1 - 0.07 * Math.abs(Math.sin(k * 190)) : k < 0.765 ? 1 - (k - 0.74) / 0.025 : k < 0.83 ? 0 : (k - 0.83) / 0.17;
    const e = open * open * (3 - 2 * open);
    g.rotation.x = -0.6 * e;
    if (k > 0.62 && k < 0.7 && !warned) { warned = true; w.noise('creak', mid, 1); }
    if (k < 0.6) { warned = false; shut = false; }
    if (k > 0.755 && !shut) { shut = true; w.noise('jaw', mid, 1); w.boom(mid, 0.55); }
    if (k > 0.75 && k < 0.83) {
      q.copy(w.pos).applyMatrix4(inv);
      if (Math.abs(q.x) < 3.6 && q.z > -3 && q.z < 3.6 && q.y > 0.7 && q.y < 4.6) w.hurt(q.set(mid.x * 2 - front.x, mid.y, mid.z * 2 - front.z), 1.25);
    }
  });
}

/** Assay pan on three threads: an XPBD rigid body hung from a wandering anchor. */
export function pan(b: Builder, s: Stage, ax: number, ay: number, az: number, drop: number, r: number, sway: { x: number; z: number; period: number; phase: number }) {
  const dish = turned([[0, 0], [r * 0.6, 0.02], [r * 0.92, 0.14], [r, 0.32], [r * 1.03, 0.34], [r * 1.0, 0.4], [r * 0.9, 0.26], [r * 0.58, 0.13], [0, 0.11]], 36);
  const o = new Group(); o.add(b.mesh(dish, 'brass'));
  const body = new Body(7, V(r, 0.3, r));
  body.p.set(ax, ay - drop, az); body.drag = 0.3;
  const anchor = V(ax, ay, az), lines: { t: Tether; skin: RopeSkin }[] = [];
  for (let i = 0; i < 3; i++) {
    const w = (i / 3) * Math.PI * 2 + ax, l = V(Math.cos(w) * r * 0.96, 0.34, Math.sin(w) * r * 0.96);
    const t = new Tether(body, l, anchor, l.clone().add(body.p).distanceTo(anchor), true);
    const skin = new RopeSkin(2, 0.04, 5), m = b.mesh(skin.geometry, 'thread', { glow: 0.1 });
    m.frustumCulled = false; b.root.add(m);
    s.solver.joints.push(t); lines.push({ t, skin });
  }
  s.solver.joints.push(new Upright(body, V(0, 1, 0), V(0, 1, 0), 0.0006));
  s.solver.bodies.push(body);
  const p = V(), j = V();
  b.mover(o, [{ geo: dish, surf: Surf.Brass }], (m, t, dt) => {
    const w = (t / sway.period + sway.phase) * Math.PI * 2;
    anchor.set(ax + Math.sin(w) * sway.x, ay, az + Math.cos(w * 0.8) * sway.z);
    body.asleep = false; body.still = 0;
    if (m.loaded) body.impulse(p.copy(body.p).addScaledVector(j.set(Math.sin(t), 0, Math.cos(t)), 0.3), j.set(0, -9 * dt * 7 * 0.25, 0));
    o.position.copy(body.p); o.quaternion.copy(body.q);
    for (const l of lines) l.skin.update([body.toWorld(l.t.local, p).clone(), anchor]);
  });
  return body;
}

/** Shade tab on a sprung stem: leans with whoever is standing on it. */
export function shadeTab(b: Builder, s: Stage, x: number, y: number, z: number, ry = 0) {
  const o = new Group(), g = b.loose('shade'), L = 9.2;
  g.position.y = L; o.add(g); o.position.set(x, y - 1.22 - L, z); o.rotation.y = ry;
  let lx = 0, lz = 0, vx = 0, vz = 0;
  const p = V();
  let on = false;
  s.ticks.push((w) => p.copy(w.pos));
  b.mover(o, [{ geo: b.kit.p.shade.col!.clone().translate(0, L, 0), surf: Surf.Bone }], (m, t, dt) => {
    if (m.loaded && !on) { vx += 0.35; vz += 0.2; }
    on = m.loaded;
    const tx = on ? clamp((p.z - z) * 0.07, -0.1, 0.1) : 0, tz = on ? clamp(-(p.x - x) * 0.07, -0.1, 0.1) : 0;
    vx += ((tx - lx) * 60 - vx * 3.6) * dt; vz += ((tz - lz) * 60 - vz * 3.6) * dt;
    lx += vx * dt; lz += vz * dt;
    o.rotation.set(lx + Math.sin(t * 0.8 + x) * 0.008, ry, lz);
  });
}

/** Anything that turns: pulleys, carousels. */
export function spin(b: Builder, o: Group, geo: { geo: import('three').BufferGeometry; surf: Surf }[], speed: number, wobble = 0) {
  const r0 = o.rotation.y;
  return b.mover(o, geo, (_m, t) => { o.rotation.y = r0 + t * speed; if (wobble) o.rotation.x = Math.sin(t * 0.7) * wobble; });
}

/** Cabinet drawer breathing in and out of the wall. */
export function slidingDrawer(b: Builder, id: string, wall: Vector3, inward: Vector3, yaw: number, min: number, max: number, period: number, phase: number) {
  const o = b.loose(id);
  o.rotation.y = yaw;
  let was = 0;
  return b.mover(o, [{ geo: b.kit.p[id].col!, surf: Surf.Enamel }], (_m, t) => {
    const k = ((t / period + phase) % 1 + 1) % 1, e = k < 0.45 ? 1 : k < 0.6 ? 1 - (k - 0.45) / 0.15 : k < 0.8 ? 0 : (k - 0.8) / 0.2;
    const s = e * e * (3 - 2 * e);
    was = s;
    o.position.copy(wall).addScaledVector(inward, min + (max - min) * s + (k > 0.36 && k < 0.45 ? Math.sin(t * 60) * 0.03 : 0));
    void was;
  });
}

/** Rotating burs: contact takes enamel. */
export function burHazard(b: Builder, s: Stage, parent: Group | null, x: number, y: number, z: number, kind: 0 | 1, scale = 0.62, reach = 0.72) {
  const g = b.loose('bur' + kind);
  g.scale.setScalar(scale); g.position.set(x, y, z);
  (parent ?? b.root).add(g);
  const p = V();
  let hum = 0;
  s.ticks.push((w, dt) => {
    g.rotation.y += dt * 23;
    g.getWorldPosition(p);
    const d = Math.hypot(w.pos.x - p.x, w.pos.z - p.z);
    hum -= dt;
    if (d < 6 && Math.abs(w.pos.y - p.y) < 4 && hum <= 0) { hum = 0.4; w.noise('drill', p, 1); }
    if (d < reach && w.pos.y > p.y - 0.8 && w.pos.y < p.y + 5.4 * scale) w.hurt(p, 1);
  });
}

/** Open flame. */
export function flame(b: Builder, s: Stage, x: number, y: number, z: number, size: number) {
  b.flames.push({ p: V(x, y, z), s: size });
  const p = V(x, y + size, z);
  s.ticks.push((w) => { if (Math.hypot(w.pos.x - x, w.pos.z - z) < size * 0.42 + 0.3 && w.pos.y > y - 0.9 && w.pos.y < y + size * 2.4) w.hurt(p, 1.1); });
}

/** Leather drive belt: a sloped tread that carries you the wrong way. */
export function belt(b: Builder, s: Stage, from: Vector3, to: Vector3, width: number, speed: number) {
  const dir = to.clone().sub(from), len = dir.length(); dir.normalize();
  const o = new Group(), slats: Mesh[] = [], n = Math.round(len / 0.95), yaw = Math.atan2(dir.x, dir.z), pitch = -Math.asin(dir.y);
  o.position.copy(from).add(to).multiplyScalar(0.5); o.rotation.set(pitch, yaw, 0, 'YXZ');
  o.add(b.mesh(block(width - 0.1, 0.16, len, 0.05), 'rubber'));
  const bar = block(width, 0.1, 0.34, 0.04);
  for (let i = 0; i < n; i++) { const m = b.mesh(bar, 'brass'); o.add(m); slats.push(m); }
  for (const e of [-1, 1]) o.add(b.mesh(placed(turned([[0, 0], [0.55, 0], [0.55, width + 0.5], [0, width + 0.5]], 20), xf(-(width + 0.5) / 2, -0.5, e * len * 0.5, 0, 0, -Math.PI / 2)), 'brass'));
  const m = b.mover(o, [{ geo: block(width, 0.34, len, 0.05), surf: Surf.Rubber }]);
  m.belt = dir.clone().multiplyScalar(speed);
  s.ticks.push((w) => { const k = (w.t * speed) % (len / n); slats.forEach((q, i) => q.position.set(0, 0.11, (((i + 0.5) / n) * len + k + len * 4) % len - len / 2)); });
  return m;
}

/** Three-armed carousel on the mast. */
export function carousel(b: Builder, y: number, arms: number, len: number, speed: number, phase = 0) {
  const o = new Group(), parts = [placed(turned([[0, -0.4], [1.9, -0.4], [2, -0.2], [2, 0.18], [1.8, 0.3], [0, 0.3]], 30), xf())];
  for (let i = 0; i < arms; i++) { const a = (i / arms) * Math.PI * 2; parts.push(placed(block(1.7, 0.42, len, 0.12), xf(Math.sin(a) * (len / 2 + 1.4), 0, Math.cos(a) * (len / 2 + 1.4), a))); parts.push(placed(turned([[0, -0.3], [1.35, -0.3], [1.45, -0.1], [1.45, 0.24], [1.3, 0.32], [0, 0.32]], 26), xf(Math.sin(a) * (len + 1.1), 0, Math.cos(a) * (len + 1.1)))); }
  const g = merge(parts);
  o.add(b.mesh(g, 'brass')); o.position.y = y; o.rotation.y = phase;
  return spin(b, o, [{ geo: g, surf: Surf.Brass }], speed);
}

export const rail = (pts: [number, number, number][]) => new CatmullRomCurve3(pts.map((p) => V(...p)), false, 'catmullrom', 0.5);
export const polar = (r: number, deg: number, y = 0) => { const a = (deg * Math.PI) / 180; return V(Math.sin(a) * r, y, Math.cos(a) * r); };
export const wob = (i: number, k = 1) => noise3(i * 5.31, 2.7, 8.1) * k;
