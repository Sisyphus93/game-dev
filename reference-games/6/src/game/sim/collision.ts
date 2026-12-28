// Analytic collision world: oriented (yaw) boxes with tilted top planes, and vertical cylinders.
// Curved spline walkways are decomposed into overlapping ramp boxes.

export type ColliderTag = "solid" | "tower" | "plank" | "mover";

interface ColliderBase {
  cx: number;
  cz: number;
  top: number;
  thick: number;
  enabled: boolean;
  tag: ColliderTag;
  id: string;
}

export interface BoxCollider extends ColliderBase {
  type: "box";
  hx: number;
  hz: number;
  cos: number;
  sin: number;
  /** world-space gradient of the top plane */
  sx: number;
  sz: number;
}

export interface CylCollider extends ColliderBase {
  type: "cyl";
  r: number;
}

export type Collider = BoxCollider | CylCollider;

export interface Normal2 {
  x: number;
  z: number;
}

export function makeBox(o: {
  id: string;
  cx: number;
  cz: number;
  w: number;
  d: number;
  yaw?: number;
  top: number;
  thick: number;
  sx?: number;
  sz?: number;
  tag?: ColliderTag;
}): BoxCollider {
  const yaw = o.yaw ?? 0;
  return {
    type: "box",
    id: o.id,
    cx: o.cx,
    cz: o.cz,
    hx: o.w / 2,
    hz: o.d / 2,
    cos: Math.cos(yaw),
    sin: Math.sin(yaw),
    top: o.top,
    thick: o.thick,
    sx: o.sx ?? 0,
    sz: o.sz ?? 0,
    enabled: true,
    tag: o.tag ?? "solid",
  };
}

export function makeCyl(o: { id: string; cx: number; cz: number; r: number; top: number; thick: number; tag?: ColliderTag }): CylCollider {
  return { type: "cyl", id: o.id, cx: o.cx, cz: o.cz, r: o.r, top: o.top, thick: o.thick, enabled: true, tag: o.tag ?? "solid" };
}

/** Signed distance from (x,z) to the footprint (negative inside). Writes outward normal. */
export function footprint(c: Collider, x: number, z: number, n: Normal2): number {
  const dx = x - c.cx;
  const dz = z - c.cz;
  if (c.type === "cyl") {
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) {
      n.x = dx / d;
      n.z = dz / d;
    } else {
      n.x = 1;
      n.z = 0;
    }
    return d - c.r;
  }
  const lx = dx * c.cos - dz * c.sin;
  const lz = dx * c.sin + dz * c.cos;
  const qx = Math.abs(lx) - c.hx;
  const qz = Math.abs(lz) - c.hz;
  let nx = 0;
  let nz = 0;
  let d: number;
  if (qx <= 0 && qz <= 0) {
    if (qx > qz) {
      d = qx;
      nx = lx >= 0 ? 1 : -1;
    } else {
      d = qz;
      nz = lz >= 0 ? 1 : -1;
    }
  } else {
    const ex = Math.max(qx, 0);
    const ez = Math.max(qz, 0);
    d = Math.hypot(ex, ez);
    nx = ((lx >= 0 ? 1 : -1) * ex) / d;
    nz = ((lz >= 0 ? 1 : -1) * ez) / d;
  }
  n.x = nx * c.cos + nz * c.sin;
  n.z = -nx * c.sin + nz * c.cos;
  return d;
}

/** Height of the top surface at (x,z), with the point clamped into the footprint. */
export function topAt(c: Collider, x: number, z: number): number {
  if (c.type === "cyl" || (c.sx === 0 && c.sz === 0)) return c.top;
  const dx = x - c.cx;
  const dz = z - c.cz;
  let lx = dx * c.cos - dz * c.sin;
  let lz = dx * c.sin + dz * c.cos;
  lx = Math.max(-c.hx, Math.min(c.hx, lx));
  lz = Math.max(-c.hz, Math.min(c.hz, lz));
  const wx = lx * c.cos + lz * c.sin;
  const wz = -lx * c.sin + lz * c.cos;
  return c.top + c.sx * wx + c.sz * wz;
}

export function boundRadius(c: Collider) {
  return c.type === "cyl" ? c.r : Math.hypot(c.hx, c.hz);
}

const _n: Normal2 = { x: 0, z: 0 };

export class CollisionWorld {
  readonly colliders: Collider[] = [];

  add<T extends Collider>(c: T): T {
    this.colliders.push(c);
    return c;
  }

  /** Highest walkable top within [lo, hi] whose footprint (grown by tol) contains (x,z). */
  ground(x: number, z: number, hi: number, lo: number, tol: number): { y: number; c: Collider } | null {
    let best: Collider | null = null;
    let bestY = -Infinity;
    for (const c of this.colliders) {
      if (!c.enabled) continue;
      const br = boundRadius(c) + tol;
      const dx = x - c.cx;
      const dz = z - c.cz;
      if (dx * dx + dz * dz > br * br) continue;
      if (footprint(c, x, z, _n) > tol) continue;
      const t = topAt(c, x, z);
      if (t <= hi && t >= lo && t > bestY) {
        bestY = t;
        best = c;
      }
    }
    return best ? { y: bestY, c: best } : null;
  }

  /** Lowest underside crossed by a head moving from prevHead to newHead. */
  ceiling(x: number, z: number, prevHead: number, newHead: number, tol: number): number | null {
    let best = Infinity;
    for (const c of this.colliders) {
      if (!c.enabled) continue;
      const br = boundRadius(c) + tol;
      const dx = x - c.cx;
      const dz = z - c.cz;
      if (dx * dx + dz * dz > br * br) continue;
      if (footprint(c, x, z, _n) > tol) continue;
      const b = topAt(c, x, z) - c.thick;
      if (b >= prevHead - 0.08 && b <= newHead && b < best) best = b;
    }
    return best === Infinity ? null : best;
  }

  /** Ray test; returns hit distance or Infinity. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number {
    let best = maxT;
    let hit = false;
    for (const c of this.colliders) {
      if (!c.enabled) continue;
      const t = rayCollider(c, ox, oy, oz, dx, dy, dz, best);
      if (t < best) {
        best = t;
        hit = true;
      }
    }
    return hit ? best : Infinity;
  }
}

export function rayCollider(
  c: Collider,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
): number {
  const top = c.top;
  const bottom = c.top - c.thick;
  if (c.type === "box") {
    const rx = ox - c.cx;
    const rz = oz - c.cz;
    const lox = rx * c.cos - rz * c.sin;
    const loz = rx * c.sin + rz * c.cos;
    const ldx = dx * c.cos - dz * c.sin;
    const ldz = dx * c.sin + dz * c.cos;
    let t0 = 0;
    let t1 = maxT;
    // x slab
    if (Math.abs(ldx) < 1e-9) {
      if (Math.abs(lox) > c.hx) return Infinity;
    } else {
      let a = (-c.hx - lox) / ldx;
      let b = (c.hx - lox) / ldx;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return Infinity;
    }
    if (Math.abs(dy) < 1e-9) {
      if (oy < bottom || oy > top) return Infinity;
    } else {
      let a = (bottom - oy) / dy;
      let b = (top - oy) / dy;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return Infinity;
    }
    if (Math.abs(ldz) < 1e-9) {
      if (Math.abs(loz) > c.hz) return Infinity;
    } else {
      let a = (-c.hz - loz) / ldz;
      let b = (c.hz - loz) / ldz;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return Infinity;
    }
    return t0 > 0 ? t0 : Infinity;
  }
  // vertical capped cylinder
  const rx = ox - c.cx;
  const rz = oz - c.cz;
  const a = dx * dx + dz * dz;
  let best = Infinity;
  if (a > 1e-9) {
    const b = rx * dx + rz * dz;
    const cc = rx * rx + rz * rz - c.r * c.r;
    const disc = b * b - a * cc;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      const y = oy + dy * t;
      if (t > 0 && t < maxT && y >= bottom && y <= top) best = t;
    }
  }
  if (Math.abs(dy) > 1e-9) {
    for (const h of [top, bottom]) {
      const t = (h - oy) / dy;
      if (t > 0 && t < best && t < maxT) {
        const px = rx + dx * t;
        const pz = rz + dz * t;
        if (px * px + pz * pz <= c.r * c.r) best = t;
      }
    }
  }
  return best;
}
