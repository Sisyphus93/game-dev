// Derived movement-envelope numbers for the core-loop study.
// Re-implements only the vertical/horizontal integration of each reference controller
// (constants cited from source) so the spec's comparison table contains measured values.
//
// Sources:
//   G1 reference-games/1/src/game/physics/character.ts        (TUNE)
//   G3 reference-games/3/src/game/actors/player.ts            (RUN, JUMP_V, G_*, DASH_*)
//   G6 reference-games/6/src/game/sim/controller.ts           (PHYS)
//   target: proposed constants in .scratch/parkour-core-loop/spec.md

const DT = 1 / 240;

const MODELS = {
  G1: {
    label: "Game 1 (Deciduous)",
    run: 6.4, accelAir: 29,
    jumpV: 11.4, gUp: 27, gDown: 41, cutMul: 0.42, hangBand: 1.7, hangMul: 0.55, terminal: 25,
    dashV: 18, dashTime: 0.17, dashExit: 0.46, dashDy: 0.1, dashKeepsVy: false,
  },
  G3: {
    label: "Game 3 (Nobody Told the Bees)",
    run: 5.2, accelAir: 25,
    jumpV: 8.55, gUp: 18.5, gCut: 46, gDown: 28, gApex: 10.5, apexBand: 1.5, apexFallMul: 1.5, terminal: 21,
    dashV: 13, dashTime: 0.19, dashExit: 0.5, dashDy: 0, dashKeepsVy: false,
  },
  G6: {
    label: "Game 6 (NEEDLEDARK)",
    run: 4.7, accelAir: 22,
    jumpV: 7.8, gUp: 22, gCut: 52, gDown: 29, apexBand: 1.4, apexMul: 0.62, terminal: 17,
    dashV: 12, dashTime: 0.18, dashExit: 0.42, dashDy: 0.07, dashKeepsVy: false,
  },
  TARGET: {
    label: "Target (Highline, proposed)",
    run: 5.6, accelAir: 26,
    jumpV: 8.6, gUp: 19.5, gCut: 46, gDown: 30, apexBand: 1.5, apexMul: 0.55, terminal: 22,
    dashV: 13.5, dashTime: 0.18, dashExit: 0.5, dashDy: 0, dashKeepsVy: false,
  },
};

// gravity while airborne, per model
function gravity(m, vy, held, jumping) {
  if (m === MODELS.G1) {
    const hang = Math.abs(vy) < m.hangBand && held ? m.hangMul : 1;
    return (vy > 0 ? m.gUp : m.gDown) * hang;
  }
  if (m === MODELS.G3) {
    if (vy > 0) return held ? (vy < m.apexBand ? m.gApex : m.gUp) : m.gCut;
    return vy > -m.apexBand && held ? m.gApex * m.apexFallMul : m.gDown;
  }
  // G6 and TARGET share the "cut gravity + apex band" shape
  if (vy > 0) {
    let g = jumping && held ? m.gUp : m.gCut;
    if (jumping && held && Math.abs(vy) < m.apexBand) g *= m.apexMul;
    if (!jumping && vy > 0) g = m.gUp;
    return g;
  }
  let g = m.gDown;
  if (jumping && held && Math.abs(vy) < m.apexBand) g *= m.apexMul;
  return g;
}

/**
 * Simulate one jump from a running start on flat ground.
 * opts.releaseAt: seconds after takeoff when jump is released (Infinity = held)
 * opts.dashAt:    seconds after takeoff when the air dash fires (null = none)
 * Returns apex, airtime back to launch height, horizontal distance, and distance
 * at which the player has descended back to each rise in `rises`.
 */
function jump(m, opts = {}) {
  const releaseAt = opts.releaseAt ?? Infinity;
  const dashAt = opts.dashAt ?? null;
  const rises = opts.rises ?? [0];
  let t = 0, x = 0, y = 0, vy = m.jumpV, vx = opts.startVx ?? m.run;
  let jumping = true, dashT = 0, apex = 0, tApex = 0, cutDone = false;
  const atRise = {};
  let landed = false;
  for (let i = 0; i < 240 * 6; i++) {
    const held = t < releaseAt;
    if (dashAt !== null && t >= dashAt && dashT <= 0 && !opts._dashed) {
      opts._dashed = true;
      dashT = m.dashTime;
      const h = Math.sqrt(1 - m.dashDy * m.dashDy);
      vx = m.dashV * h;
      vy = m.dashV * m.dashDy;
      jumping = false;
    }
    if (dashT > 0) {
      dashT -= DT;
      if (dashT <= 0) {
        vx *= m.dashExit;
        vy = m === MODELS.G1 ? Math.min(vy, 5) : m === MODELS.G6 ? Math.min(vy, 2.5) * 0.6 : vy;
      }
    } else {
      // horizontal: accelerate toward run speed
      const dx = m.run - vx;
      const a = m.accelAir * DT;
      vx += Math.max(-a, Math.min(a, dx));
      // G1 applies its jump cut as a one-shot multiplier
      if (m === MODELS.G1 && !held && jumping && vy > 0 && !cutDone) { vy *= m.cutMul; cutDone = true; jumping = false; }
      if (vy <= 0) jumping = false;
      vy = Math.max(-m.terminal, vy - gravity(m, vy, held, jumping) * DT);
    }
    x += vx * DT;
    y += vy * DT;
    t += DT;
    if (y > apex) { apex = y; tApex = t; }
    for (const r of rises) {
      if (atRise[r] === undefined && vy <= 0 && y <= r) atRise[r] = x;
    }
    if (y <= 0 && vy <= 0) { landed = true; break; }
  }
  return { apex, tApex, airtime: t, dist: x, atRise, landed };
}

function fmt(n, d = 2) { return n.toFixed(d); }

const rows = [];
for (const key of Object.keys(MODELS)) {
  const m = MODELS[key];
  const held = jump(m, { rises: [0, 0.5, 1.0, 1.5] });
  const tap = jump(m, { releaseAt: 0.05 });
  const dashAtApex = jump(m, { dashAt: held.tApex });
  const dashDist = m.dashV * Math.sqrt(1 - m.dashDy * m.dashDy) * m.dashTime;
  rows.push({
    key, label: m.label,
    run: m.run,
    apex: held.apex,
    tApex: held.tApex,
    airtime: held.airtime,
    heldReach: held.dist,
    tapApex: tap.apex,
    tapReach: tap.dist,
    dashDist,
    jumpDashReach: dashAtApex.dist,
    r05: held.atRise[0.5],
    r10: held.atRise[1.0],
    r15: held.atRise[1.5],
  });
}

console.log("Derived envelope (running start, flat ground, dt = 1/240 s)\n");
console.log("model   run   apex   t_apex airtime held_reach tap_apex tap_reach dash_dist jump+dash  reach@+0.5 reach@+1.0 reach@+1.5");
for (const r of rows) {
  console.log(
    [
      r.key.padEnd(7),
      fmt(r.run, 1).padStart(4),
      fmt(r.apex).padStart(6),
      fmt(r.tApex).padStart(6),
      fmt(r.airtime).padStart(7),
      fmt(r.heldReach).padStart(10),
      fmt(r.tapApex).padStart(8),
      fmt(r.tapReach).padStart(9),
      fmt(r.dashDist).padStart(9),
      fmt(r.jumpDashReach).padStart(10),
      fmt(r.r05 ?? NaN).padStart(10),
      fmt(r.r10 ?? NaN).padStart(10),
      fmt(r.r15 ?? NaN).padStart(10),
    ].join(" "),
  );
}

// Target-only extras used by the level validator tiers.
const T = MODELS.TARGET;
const heldT = jump(T, { rises: [0, 0.6, 1.0, 1.2, 1.5, 1.6, 1.7, 1.8] });
const dashT = jump(T, { dashAt: heldT.tApex, rises: [0, 0.6, 1.0, 1.2, 1.5, 1.6] });
console.log("\nTarget reach at rise (held jump, no dash):");
for (const r of [0, 0.6, 1.0, 1.2, 1.5, 1.6, 1.7, 1.8]) console.log(`  +${r.toFixed(1)} m -> ${fmt(heldT.atRise[r] ?? NaN)} m`);
console.log("Target reach at rise (held jump + air dash at apex):");
for (const r of [0, 0.6, 1.0, 1.2, 1.5, 1.6]) console.log(`  +${r.toFixed(1)} m -> ${fmt(dashT.atRise[r] ?? NaN)} m`);

// Chain tech: ground dash, jump as the dash ends, air dash as soon as the cooldown allows.
function chain(m, dashCdTotal) {
  // phase 1: ground dash for dashTime (horizontal only)
  let x = m.dashV * m.dashTime;
  // phase 2: jump out of the dash keeping horizontal speed, air dash when cooldown clears
  const j = jump(m, { dashAt: Math.max(0, dashCdTotal - m.dashTime - 0.0001), _startVx: m.dashV });
  return x + j.dist;
}
console.log(`\nTarget expert chain (ground dash -> dash-jump -> air dash): ${fmt(chain(T, 0.65))} m total, of which dash-jump alone ${fmt(jump(T, { startVx: T.dashV }).dist)} m`);
