import * as THREE from 'three';
import { clamp, lerp } from './core';

export type Surface = 'stone' | 'wood' | 'wax' | 'porcelain' | 'brass' | 'mud';

export abstract class Collider {
  enabled = true;
  solid = true;
  camera = true;
  surface: Surface = 'stone';
  readonly delta = new THREE.Vector3();
  deltaYaw = 0;
  readonly center = new THREE.Vector3();
  boundR = 1;
  abstract get top(): number;
  abstract get bottom(): number;
  abstract topAt(x: number, z: number, r: number, maxY: number): number;
  abstract pushOut(pos: THREE.Vector3, r: number, y0: number, y1: number): boolean;
  abstract overlapsXZ(x: number, z: number, r: number): boolean;
  abstract raycast(o: THREE.Vector3, d: THREE.Vector3, max: number): number;
  near(x: number, z: number, r: number) {
    return Math.abs(x - this.center.x) <= this.boundR + r && Math.abs(z - this.center.z) <= this.boundR + r;
  }
}

export class BoxCollider extends Collider {
  half = new THREE.Vector3();
  yaw = 0;
  private c = 1;
  private s = 0;
  constructor(center: THREE.Vector3, half: THREE.Vector3, yaw = 0) {
    super();
    this.half.copy(half);
    this.center.copy(center);
    this.setYaw(yaw);
    this.boundR = Math.hypot(half.x, half.z);
  }
  private setYaw(yaw: number) {
    this.yaw = yaw;
    this.c = Math.cos(yaw);
    this.s = Math.sin(yaw);
  }
  moveTo(center: THREE.Vector3, yaw = this.yaw) {
    this.delta.subVectors(center, this.center);
    this.deltaYaw = yaw - this.yaw;
    this.center.copy(center);
    this.setYaw(yaw);
  }
  get top() { return this.center.y + this.half.y; }
  get bottom() { return this.center.y - this.half.y; }
  private local(x: number, z: number): [number, number] {
    const dx = x - this.center.x, dz = z - this.center.z;
    return [dx * this.c - dz * this.s, dx * this.s + dz * this.c];
  }
  overlapsXZ(x: number, z: number, r: number) {
    const [lx, lz] = this.local(x, z);
    const ex = lx - clamp(lx, -this.half.x, this.half.x);
    const ez = lz - clamp(lz, -this.half.z, this.half.z);
    return ex * ex + ez * ez <= r * r + 1e-9;
  }
  topAt(x: number, z: number, r: number, maxY: number) {
    const t = this.top;
    if (t > maxY || !this.overlapsXZ(x, z, r * 0.6)) return -Infinity;
    return t;
  }
  pushOut(pos: THREE.Vector3, r: number, y0: number, y1: number) {
    if (y1 <= this.bottom || y0 >= this.top) return false;
    let [lx, lz] = this.local(pos.x, pos.z);
    const hx = this.half.x, hz = this.half.z;
    const ex = lx - clamp(lx, -hx, hx), ez = lz - clamp(lz, -hz, hz);
    const d2 = ex * ex + ez * ez;
    if (d2 >= r * r) return false;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      lx += (ex / d) * (r - d);
      lz += (ez / d) * (r - d);
    } else if (hx + r - Math.abs(lx) < hz + r - Math.abs(lz)) {
      lx = Math.sign(lx || 1) * (hx + r);
    } else {
      lz = Math.sign(lz || 1) * (hz + r);
    }
    pos.x = this.center.x + lx * this.c + lz * this.s;
    pos.z = this.center.z - lx * this.s + lz * this.c;
    return true;
  }
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    const [ox, oz] = this.local(o.x, o.z);
    const oy = o.y - this.center.y;
    const dx = d.x * this.c - d.z * this.s;
    const dz = d.x * this.s + d.z * this.c;
    let t0 = 0, t1 = max;
    const slab = (p: number, v: number, h: number) => {
      if (Math.abs(v) < 1e-8) return Math.abs(p) <= h;
      let a = (-h - p) / v, b = (h - p) / v;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      return t0 <= t1;
    };
    if (!slab(ox, dx, this.half.x) || !slab(oy, d.y, this.half.y) || !slab(oz, dz, this.half.z)) return Infinity;
    return t0;
  }
}

export class CylinderCollider extends Collider {
  radius: number;
  halfH: number;
  constructor(center: THREE.Vector3, radius: number, halfH: number) {
    super();
    this.center.copy(center);
    this.radius = radius;
    this.halfH = halfH;
    this.boundR = radius;
  }
  moveTo(center: THREE.Vector3, deltaYaw = 0) {
    this.delta.subVectors(center, this.center);
    this.deltaYaw = deltaYaw;
    this.center.copy(center);
  }
  get top() { return this.center.y + this.halfH; }
  get bottom() { return this.center.y - this.halfH; }
  overlapsXZ(x: number, z: number, r: number) {
    const dx = x - this.center.x, dz = z - this.center.z, R = this.radius + r;
    return dx * dx + dz * dz <= R * R;
  }
  topAt(x: number, z: number, r: number, maxY: number) {
    const t = this.top;
    if (t > maxY || !this.overlapsXZ(x, z, r * 0.5)) return -Infinity;
    return t;
  }
  pushOut(pos: THREE.Vector3, r: number, y0: number, y1: number) {
    if (y1 <= this.bottom || y0 >= this.top) return false;
    const dx = pos.x - this.center.x, dz = pos.z - this.center.z;
    const d = Math.hypot(dx, dz), R = this.radius + r;
    if (d >= R) return false;
    if (d < 1e-5) {
      pos.x += R;
      return true;
    }
    pos.x = this.center.x + (dx / d) * R;
    pos.z = this.center.z + (dz / d) * R;
    return true;
  }
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    const ox = o.x - this.center.x, oz = o.z - this.center.z;
    const a = d.x * d.x + d.z * d.z;
    const b = ox * d.x + oz * d.z;
    const cc = ox * ox + oz * oz - this.radius * this.radius;
    let best = Infinity;
    if (a > 1e-9) {
      const disc = b * b - a * cc;
      if (disc >= 0) {
        const t = (-b - Math.sqrt(disc)) / a;
        if (t >= 0 && t <= max) {
          const y = o.y + d.y * t;
          if (y >= this.bottom && y <= this.top) best = t;
        }
      }
    }
    if (Math.abs(d.y) > 1e-6) {
      for (const cap of [this.top, this.bottom]) {
        const t = (cap - o.y) / d.y;
        if (t >= 0 && t < best && t <= max) {
          const x = ox + d.x * t, z = oz + d.z * t;
          if (x * x + z * z <= this.radius * this.radius) best = t;
        }
      }
    }
    return best;
  }
}

/** Walkable curved ribbon sampled from a Catmull-Rom spline (one-way: land from above). */
export class RibbonCollider extends Collider {
  readonly samples: THREE.Vector3[];
  readonly halfW: number;
  active: number;
  private minY = Infinity;
  private maxY = -Infinity;
  constructor(samples: THREE.Vector3[], width: number) {
    super();
    this.samples = samples;
    this.halfW = width / 2;
    this.active = samples.length - 1;
    this.solid = false;
    this.camera = false;
    const box = new THREE.Box3().setFromPoints(samples);
    box.getCenter(this.center);
    this.boundR = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + this.halfW;
    this.minY = box.min.y;
    this.maxY = box.max.y;
  }
  get top() { return this.maxY; }
  get bottom() { return this.minY; }
  private nearest(x: number, z: number, maxDist: number, maxY: number) {
    let best = -Infinity;
    for (let i = 0; i < this.active; i++) {
      const a = this.samples[i], b = this.samples[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1);
      const ex = x - (a.x + dx * t), ez = z - (a.z + dz * t);
      if (ex * ex + ez * ez <= maxDist * maxDist) {
        const y = lerp(a.y, b.y, t);
        if (y <= maxY && y > best) best = y;
      }
    }
    return best;
  }
  overlapsXZ(x: number, z: number, r: number) {
    return this.nearest(x, z, this.halfW + r, Infinity) > -Infinity;
  }
  topAt(x: number, z: number, r: number, maxY: number) {
    return this.nearest(x, z, this.halfW + r * 0.35, maxY);
  }
  pushOut() {
    return false;
  }
  raycast() {
    return Infinity;
  }
}

export interface GroundHit {
  y: number;
  collider: Collider;
}

export class World {
  colliders: Collider[] = [];
  add<T extends Collider>(c: T, surface?: Surface): T {
    if (surface) c.surface = surface;
    this.colliders.push(c);
    return c;
  }
  groundAt(x: number, z: number, r: number, maxY: number): GroundHit | null {
    let best = -Infinity;
    let hit: Collider | null = null;
    for (const c of this.colliders) {
      if (!c.enabled || !c.near(x, z, r)) continue;
      const t = c.topAt(x, z, r, maxY);
      if (t > best) {
        best = t;
        hit = c;
      }
    }
    return hit ? { y: best, collider: hit } : null;
  }
  pushOut(pos: THREE.Vector3, r: number, y0: number, y1: number) {
    let any = false;
    for (const c of this.colliders) {
      if (!c.enabled || !c.solid || !c.near(pos.x, pos.z, r)) continue;
      if (c.pushOut(pos, r, y0, y1)) any = true;
    }
    return any;
  }
  ceilingAt(x: number, z: number, r: number, y0: number, y1: number) {
    let best = Infinity;
    for (const c of this.colliders) {
      if (!c.enabled || !c.solid || !c.near(x, z, r)) continue;
      const b = c.bottom;
      if (b >= y0 - 0.05 && b <= y1 && b < best && c.overlapsXZ(x, z, r * 0.8)) best = b;
    }
    return best;
  }
  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number, forCamera = false) {
    let best = max;
    for (const c of this.colliders) {
      if (!c.enabled || !c.solid || (forCamera && !c.camera)) continue;
      const t = c.raycast(o, d, best);
      if (t < best) best = t;
    }
    return best;
  }
}
