// Raytraced irradiance volume: per-probe hemisphere rays against the collision scene (grid accelerated),
// with one diffuse bounce (moon + candles, shadow rays) and sky visibility. Baked once at load.
import * as THREE from "three";
import { boundRadius, footprint, rayCollider, topAt, type Collider, type CollisionWorld, type Normal2 } from "../sim/collision";
import { TABLE, TOWER } from "../sim/layout";

export interface BakeLight {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  range: number;
}

const CELL = 2;
const BMIN = [-28, -2, -28];
const BDIM = [28, 20, 30];

class Tracer {
  private cells: Collider[][] = [];
  private stamp = new Map<Collider, number>();
  private ray = 0;
  hitCollider: Collider | null = null;

  constructor(world: CollisionWorld) {
    for (let i = 0; i < BDIM[0] * BDIM[1] * BDIM[2]; i++) this.cells.push([]);
    for (const c of world.colliders) {
      if (c.tag === "mover" || c.id === "table" || c.tag === "tower") continue;
      const r = boundRadius(c);
      const slack = c.type === "box" ? Math.abs(c.sx) * c.hx + Math.abs(c.sz) * c.hz : 0;
      const x0 = this.ci(c.cx - r, 0);
      const x1 = this.ci(c.cx + r, 0);
      const y0 = this.ci(c.top - c.thick - slack, 1);
      const y1 = this.ci(c.top + slack, 1);
      const z0 = this.ci(c.cz - r, 2);
      const z1 = this.ci(c.cz + r, 2);
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.cells[x + BDIM[0] * (y + BDIM[1] * z)].push(c);
      this.stamp.set(c, 0);
    }
  }

  private ci(v: number, a: number) {
    return Math.max(0, Math.min(BDIM[a] - 1, Math.floor((v - BMIN[a]) / CELL)));
  }

  nearby(x: number, y: number, z: number, radius: number) {
    for (let i = this.ci(x - radius, 0); i <= this.ci(x + radius, 0); i++)
      for (let j = this.ci(y - radius, 1); j <= this.ci(y + radius, 1); j++)
        for (let k = this.ci(z - radius, 2); k <= this.ci(z + radius, 2); k++) if (this.cells[i + BDIM[0] * (j + BDIM[1] * k)].length) return true;
    return false;
  }

  /** Nearest hit distance or Infinity. Sets hitCollider (null = table or tower). */
  trace(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number) {
    let best = maxT;
    let hit = false;
    this.hitCollider = null;
    // table top
    if (dy < -1e-5 && oy > TABLE.top) {
      const t = (TABLE.top - oy) / dy;
      if (t < best) {
        const px = ox + dx * t;
        const pz = oz + dz * t;
        if (px * px + pz * pz < TABLE.r * TABLE.r) {
          best = t;
          hit = true;
        }
      }
    }
    // tower shaft
    const a = dx * dx + dz * dz;
    if (a > 1e-9) {
      const b = ox * dx + oz * dz;
      const c = ox * ox + oz * oz - TOWER.r * TOWER.r;
      const disc = b * b - a * c;
      if (disc >= 0) {
        const t = (-b - Math.sqrt(disc)) / a;
        const y = oy + dy * t;
        if (t > 0 && t < best && y < TOWER.top && y > TOWER.bottom) {
          best = t;
          hit = true;
        }
      }
    }
    // grid DDA
    const ray = ++this.ray;
    let ix = this.ci(ox, 0);
    let iy = this.ci(oy, 1);
    let iz = this.ci(oz, 2);
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? CELL / Math.abs(dx) : Infinity;
    const tdy = Math.abs(dy) > 1e-9 ? CELL / Math.abs(dy) : Infinity;
    const tdz = Math.abs(dz) > 1e-9 ? CELL / Math.abs(dz) : Infinity;
    let tx = tdx === Infinity ? Infinity : ((BMIN[0] + (ix + (dx > 0 ? 1 : 0)) * CELL - ox) / dx);
    let ty = tdy === Infinity ? Infinity : ((BMIN[1] + (iy + (dy > 0 ? 1 : 0)) * CELL - oy) / dy);
    let tz = tdz === Infinity ? Infinity : ((BMIN[2] + (iz + (dz > 0 ? 1 : 0)) * CELL - oz) / dz);
    let tEnter = 0;
    while (tEnter < best) {
      const list = this.cells[ix + BDIM[0] * (iy + BDIM[1] * iz)];
      for (let n = 0; n < list.length; n++) {
        const c = list[n];
        if (this.stamp.get(c) === ray) continue;
        this.stamp.set(c, ray);
        const t = rayCollider(c, ox, oy, oz, dx, dy, dz, best);
        if (t < best) {
          best = t;
          hit = true;
          this.hitCollider = c;
        }
      }
      if (tx < ty && tx < tz) {
        tEnter = tx;
        tx += tdx;
        ix += sx;
        if (ix < 0 || ix >= BDIM[0]) break;
      } else if (ty < tz) {
        tEnter = ty;
        ty += tdy;
        iy += sy;
        if (iy < 0 || iy >= BDIM[1]) break;
      } else {
        tEnter = tz;
        tz += tdz;
        iz += sz;
        if (iz < 0 || iz >= BDIM[2]) break;
      }
    }
    return hit ? best : Infinity;
  }
}

export async function bakeGI(
  world: CollisionWorld,
  lights: BakeLight[],
  moonDir: THREE.Vector3,
  moonColor: THREE.Color,
  moonIntensity: number,
  onProgress: (p: number) => void,
) {
  const SP = 1.3;
  const origin = new THREE.Vector3(-23.4, -0.95, -23.4);
  const nx = 37;
  const ny = 28;
  const nz = 41;
  const tracer = new Tracer(world);
  const rgb = new Float32Array(nx * ny * nz * 4);
  const valid = new Uint8Array(nx * ny * nz);
  const RAYS = 30;
  const dirs: [number, number, number][] = [];
  for (let i = 0; i < RAYS; i++) {
    const y = 1 - (2 * (i + 0.5)) / RAYS;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  const sky = new THREE.Color().setRGB(0.16, 0.22, 0.42);
  const horizon = new THREE.Color().setRGB(0.1, 0.11, 0.2);
  const ground = new THREE.Color().setRGB(0.03, 0.022, 0.022);
  const n2: Normal2 = { x: 0, z: 0 };
  const M = moonColor.clone().multiplyScalar(moonIntensity);
  let last = performance.now();

  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const id = x + nx * (y + ny * z);
        const px = origin.x + x * SP;
        const py = origin.y + y * SP;
        const pz = origin.z + z * SP;
        const rad = Math.hypot(px, pz);
        if (rad < TOWER.r - 0.2 && py < TOWER.top) continue;
        const near = py < 1.2 || (rad < TOWER.r + 2 && py < TOWER.top + 2) || tracer.nearby(px, py, pz, 2.2);
        let r = 0;
        let g = 0;
        let b = 0;
        let skyVis = 0;
        if (!near) {
          r = (sky.r + horizon.r + ground.r) * 1.1;
          g = (sky.g + horizon.g + ground.g) * 1.1;
          b = (sky.b + horizon.b + ground.b) * 1.1;
          skyVis = 1;
        } else {
          for (const [dx, dy, dz] of dirs) {
            const t = tracer.trace(px, py, pz, dx, dy, dz, 24);
            if (t === Infinity) {
              const c = dy > 0.35 ? sky : dy > -0.2 ? horizon : ground;
              r += c.r;
              g += c.g;
              b += c.b;
              if (dy > 0) skyVis += 2 / RAYS;
              continue;
            }
            const hc = tracer.hitCollider;
            const hx = px + dx * (t - 0.02);
            const hy = py + dy * (t - 0.02);
            const hz = pz + dz * (t - 0.02);
            let hnx = 0;
            let hny = 1;
            let hnz = 0;
            let alb = 0.26;
            if (hc) {
              const top = topAt(hc, hx, hz);
              if (hy < top - 0.06) {
                if (hy <= top - hc.thick + 0.06) hny = -1;
                else {
                  footprint(hc, hx, hz, n2);
                  hnx = n2.x;
                  hny = 0;
                  hnz = n2.z;
                }
              }
              if (hc.tag === "plank") alb = 0.22;
            } else if (hy > TABLE.top + 0.1) {
              const l = Math.hypot(hx, hz) || 1;
              hnx = hx / l;
              hny = 0;
              hnz = hz / l;
              alb = 0.3;
            } else alb = 0.14;
            let er = sky.r * 0.9;
            let eg = sky.g * 0.9;
            let eb = sky.b * 0.9;
            const ndm = hnx * moonDir.x + hny * moonDir.y + hnz * moonDir.z;
            if (ndm > 0 && tracer.trace(hx, hy, hz, moonDir.x, moonDir.y, moonDir.z, 40) === Infinity) {
              er += M.r * ndm;
              eg += M.g * ndm;
              eb += M.b * ndm;
            }
            for (const L of lights) {
              const lx = L.pos.x - hx;
              const ly = L.pos.y - hy;
              const lz = L.pos.z - hz;
              const d2 = lx * lx + ly * ly + lz * lz;
              if (d2 > L.range * L.range * 0.5) continue;
              const d = Math.sqrt(d2);
              const ndl = (hnx * lx + hny * ly + hnz * lz) / d;
              if (ndl <= 0 || tracer.trace(hx, hy, hz, lx / d, ly / d, lz / d, d - 0.05) !== Infinity) continue;
              const k = (L.intensity * ndl) / (d2 + 0.25);
              er += L.color.r * k;
              eg += L.color.g * k;
              eb += L.color.b * k;
            }
            r += (alb * er) / Math.PI;
            g += (alb * eg) / Math.PI;
            b += (alb * eb) / Math.PI;
          }
          r = (r / RAYS) * Math.PI;
          g = (g / RAYS) * Math.PI;
          b = (b / RAYS) * Math.PI;
          // soft share of direct candle light (beyond the realtime light pool)
          for (const L of lights) {
            const lx = L.pos.x - px;
            const ly = L.pos.y - py;
            const lz = L.pos.z - pz;
            const d2 = lx * lx + ly * ly + lz * lz;
            if (d2 > L.range * L.range * 0.4) continue;
            const d = Math.sqrt(d2) || 1;
            if (tracer.trace(px, py, pz, lx / d, ly / d, lz / d, d - 0.08) !== Infinity) continue;
            const k = (L.intensity * 0.22) / (d2 + 0.5);
            r += L.color.r * k;
            g += L.color.g * k;
            b += L.color.b * k;
          }
        }
        // probes buried in geometry are refilled from neighbours
        let inside = false;
        if (near) {
          for (const c of world.colliders) {
            if (c.tag === "mover" || c.tag === "tower" || c.id === "table") continue;
            if (Math.abs(px - c.cx) > 6 || Math.abs(pz - c.cz) > 6) continue;
            const top = topAt(c, px, pz);
            if (py < top - 0.02 && py > top - c.thick + 0.02 && footprint(c, px, pz, n2) < -0.02) {
              inside = true;
              break;
            }
          }
        }
        rgb[id * 4] = r;
        rgb[id * 4 + 1] = g;
        rgb[id * 4 + 2] = b;
        rgb[id * 4 + 3] = skyVis;
        valid[id] = inside ? 0 : 1;
      }
    }
    if (performance.now() - last > 60) {
      onProgress((z + 1) / nz);
      await new Promise((res) => setTimeout(res, 0));
      last = performance.now();
    }
  }

  // dilate valid probes into invalid ones
  const neighbors = [1, -1, nx, -nx, nx * ny, -nx * ny];
  for (let pass = 0; pass < 2; pass++) {
    const next = valid.slice();
    for (let i = 0; i < valid.length; i++) {
      if (valid[i]) continue;
      let n = 0;
      const acc = [0, 0, 0, 0];
      for (const o of neighbors) {
        const j = i + o;
        if (j < 0 || j >= valid.length || !valid[j]) continue;
        for (let k = 0; k < 4; k++) acc[k] += rgb[j * 4 + k];
        n++;
      }
      if (n) {
        for (let k = 0; k < 4; k++) rgb[i * 4 + k] = acc[k] / n;
        next[i] = 1;
      }
    }
    valid.set(next);
  }

  const half = new Uint16Array(nx * ny * nz * 4);
  for (let i = 0; i < rgb.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(20, rgb[i]));
  const texture = new THREE.Data3DTexture(half, nx, ny, nz);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  const min = origin.clone().addScalar(-SP / 2);
  const invSize = new THREE.Vector3(1 / (nx * SP), 1 / (ny * SP), 1 / (nz * SP));
  return { texture, min, invSize };
}
