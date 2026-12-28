// Cross-check for the core-loop study: spec.md <-> issues/*.md <-> analysis scripts.
// Run:  node .scratch/parkour-core-loop/analysis/crosscheck.mjs
// Exit code 0 = no discrepancies.

import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const spec = readFileSync(join(root, "spec.md"), "utf8");
const issuesDir = join(root, "issues");
const fails = [];
const notes = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const floats = (s) => (s.match(/-?\d+\.\d+|-?\d+/g) ?? []).map(Number);

/* ------------------------------------------------------------ 1. roadmap vs tickets */
const roadmap = [];
for (const line of spec.split("\n")) {
  const m = line.match(/^\| (\d\d) \| \[([a-z0-9-]+)\]\(issues\/([a-z0-9-]+)\.md\) \| (P\d) \| ([^|]+) \|/);
  if (m) roadmap.push({ num: m[1], name: m[2], link: m[3], phase: m[4], deps: m[5].trim() === "—" ? [] : m[5].split(",").map((s) => s.trim()) });
}
const files = readdirSync(issuesDir).filter((f) => /^\d\d-[a-z0-9-]+\.md$/.test(f)).sort();
ok(roadmap.length === 18, `roadmap has ${roadmap.length} rows, expected 18`);
ok(files.length === 18, `issues/ has ${files.length} ticket files, expected 18`);
ok(/Eighteen tickets/.test(spec), "spec does not say 'Eighteen tickets'");

const tickets = [];
for (const f of files) {
  const [, num, name] = f.match(/^(\d\d)-([a-z0-9-]+)\.md$/);
  const text = readFileSync(join(issuesDir, f), "utf8");
  const status = (text.match(/^Status: (.+)$/m) ?? [])[1];
  const phase = (text.match(/^Phase: (P\d)$/m) ?? [])[1];
  const depsRaw = (text.match(/^Depends on: (.+)$/m) ?? [])[1] ?? "";
  const deps = depsRaw.trim() === "—" ? [] : depsRaw.split(",").map((s) => s.trim());
  const aff = text.split("## Affected files")[1]?.split(/\n## /)[0] ?? "";
  const affected = aff.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim().replace(/`/g, ""));
  const criteria = (text.split("## Acceptance criteria")[1]?.split(/\n## /)[0] ?? "").split("\n").filter((l) => /^\d+\. /.test(l)).length;
  tickets.push({ num, name, status, phase, deps, affected, criteria, text });
}
for (const t of tickets) {
  const r = roadmap.find((x) => x.num === t.num);
  ok(!!r, `ticket ${t.num} missing from the roadmap`);
  if (!r) continue;
  ok(r.name === t.name && r.link === `${t.num}-${t.name}`, `ticket ${t.num}: file name '${t.name}' != roadmap '${r.name}' / link '${r.link}'`);
  ok(t.status === "open", `ticket ${t.num}: Status is '${t.status}', expected 'open'`);
  ok(t.phase === r.phase, `ticket ${t.num}: Phase ${t.phase} != roadmap ${r.phase}`);
  ok(t.deps.join(",") === r.deps.join(","), `ticket ${t.num}: Depends on '${t.deps.join(", ")}' != roadmap '${r.deps.join(", ")}'`);
  ok(t.criteria >= 4, `ticket ${t.num}: only ${t.criteria} acceptance criteria`);
  for (const d of t.deps) ok(Number(d) < Number(t.num), `ticket ${t.num}: depends on ${d}, which is not an earlier ticket`);
}
for (const r of roadmap) ok(files.includes(`${r.num}-${r.name}.md`), `roadmap row ${r.num} has no ticket file`);

/* ------------------------------------------------------------ 2. file layout vs ticket paths */
const arch = spec.split("### 6.8 Architecture")[1]?.split("```")[1] ?? "";
const specPaths = new Set();
const stack = [];
for (const raw of arch.split("\n")) {
  if (!raw.trim()) continue;
  const indent = raw.length - raw.trimStart().length;
  while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
  const first = raw.trim().split(/\s+/)[0];
  if (first.endsWith("/")) { stack.push({ indent, path: (stack.length ? stack[stack.length - 1].path : "") + first }); continue; }
  for (const tok of raw.trim().split(/\s+/)) if (/\.(ts|json|md)$/.test(tok)) specPaths.add((stack.length ? stack[stack.length - 1].path : "") + tok);
}
const ticketPaths = new Set(tickets.flatMap((t) => t.affected));
for (const p of ticketPaths) ok(specPaths.has(p), `path '${p}' is in a ticket but not in spec §6.8`);
for (const p of specPaths) ok(ticketPaths.has(p), `path '${p}' is in spec §6.8 but in no ticket`);

/* ------------------------------------------------------------ 3. constants vs envelope.mjs */
const env = readFileSync(join(here, "envelope.mjs"), "utf8");
const targetBlock = env.split("TARGET: {")[1].split("},")[0];
const model = {};
for (const m of targetBlock.matchAll(/(\w+): ([\d.]+)/g)) model[m[1]] = Number(m[2]);
const constTable = spec.split("**Archetype and rule constants**")[0].split("**Constants**")[1] ?? "";
const specConst = {};
for (const line of constTable.split("\n")) {
  const c = line.split("|").map((s) => s.trim());
  if (c.length >= 6 && /^`[A-Z_]+`$/.test(c[1])) {
    specConst[c[1].slice(1, -1)] = c[2];
    specConst[c[3].slice(1, -1)] = c[4];
  }
}
const parseVal = (s) => (s.startsWith("1/120") ? 1 / 120 : Number(floats(s)[0]));
const pairs = [["RUN", "run"], ["ACCEL_AIR", "accelAir"], ["JUMP_V", "jumpV"], ["GRAV_UP", "gUp"], ["GRAV_CUT", "gCut"], ["GRAV_DOWN", "gDown"], ["APEX_BAND", "apexBand"], ["APEX_MUL", "apexMul"], ["TERMINAL", "terminal"], ["DASH_V", "dashV"], ["DASH_TIME", "dashTime"], ["DASH_EXIT", "dashExit"]];
for (const [k, mk] of pairs) {
  ok(specConst[k] !== undefined, `constant ${k} missing from spec §6.5`);
  if (specConst[k] !== undefined) ok(near(parseVal(specConst[k]), model[mk], 1e-9), `constant ${k}: spec ${specConst[k]} != envelope.mjs ${model[mk]}`);
}
for (const k of ["TICK", "RADIUS", "HEIGHT", "ACCEL_GROUND", "ACCEL_AIR_IDLE", "COYOTE", "BUFFER", "DASH_CD", "AIR_DASHES", "STEP_UP", "LEDGE_ASSIST", "SNAP_DOWN", "EDGE_GRACE", "CARRY_LIFT_MAX", "SAFE_INSET", "SAFE_TIME", "LAND_PROBE", "RESPAWN_HOLD"]) ok(specConst[k] !== undefined, `constant ${k} missing from spec §6.5`);
ok(near(parseVal(specConst.TICK), 1 / 120, 1e-12), "TICK is not 1/120");
const archTable = spec.split("**Archetype and rule constants**")[1]?.split("**Derived values**")[0] ?? "";
for (const k of ["CRUMBLE_DELAY", "CRUMBLE_MEND", "CRUMBLE_CLEAR", "CRUMBLE_CLEAR_DY", "UPDRAFT_R", "UPDRAFT_V", "UPDRAFT_TAPER", "UPDRAFT_RATE", "UPDRAFT_LIFTED", "BEACON_R", "BEACON_DY", "GOAL_LOCKED_COOLDOWN", "MARK_R", "SEAL_GROW_XZ", "SEAL_GROW_Y", "TIDE_V_MIN", "TIDE_V_MAX", "TIDE_NEAR", "TIDE_FAR", "TIDE_CATCH", "TIDE_HOLD_BEACON", "TIDE_HOLD_RESPAWN", "TIDE_RESET_BELOW"]) ok(new RegExp("`" + k + "`").test(archTable), `archetype constant ${k} missing from spec §6.5`);

/* ------------------------------------------------------------ 4. derived values vs script output */
const out = execFileSync(process.execPath, [join(here, "envelope.mjs")], { encoding: "utf8" });
const row = out.split("\n").find((l) => l.startsWith("TARGET ")).trim().split(/\s+/);
const T = { run: +row[1], apex: +row[2], tApex: +row[3], airtime: +row[4], held: +row[5], tapApex: +row[6], tapReach: +row[7], dashDist: +row[8], jumpDash: +row[9] };
const holdAt = {}, dashAt = {};
let mode = "";
for (const line of out.split("\n")) {
  if (line.includes("(held jump, no dash)")) mode = "h";
  else if (line.includes("(held jump + air dash at apex)")) mode = "d";
  const m = line.match(/^\s+\+([\d.]+) m -> ([\d.]+) m/);
  if (m) (mode === "h" ? holdAt : dashAt)[m[1]] = Number(m[2]);
}
const chain = out.match(/chain \(ground dash -> dash-jump -> air dash\): ([\d.]+) m total, of which dash-jump alone ([\d.]+) m/);
const derived = spec.split("**Derived values**")[1]?.split("**Rules**")[0] ?? "";
const cell = (label) => (derived.split("\n").find((l) => l.startsWith("| " + label + " |")) ?? "").split("|")[2] ?? "";
const expectRow = (label, expected) => {
  const got = floats(cell(label));
  ok(got.length === expected.length && got.every((v, i) => near(v, expected[i], 0.006)), `derived '${label}': spec [${got}] != script [${expected}]`);
};
expectRow("Held-jump apex", [T.apex]);
expectRow("Time to apex / total air time", [T.tApex, T.airtime]);
expectRow("Held-jump flat reach", [T.held]);
expectRow("Tap-jump (release at 0.05 s) apex / reach", [T.tapApex, T.tapReach]);
expectRow("Dash distance", [T.dashDist]);
expectRow("Jump + air dash at apex, flat", [T.jumpDash]);
expectRow("Reach at rise +0.6 / +1.0 / +1.2 / +1.5 m (held, no dash)", [holdAt["0.6"], holdAt["1.0"], holdAt["1.2"], holdAt["1.5"]]);
expectRow("Reach at rise +0.6 / +1.0 / +1.2 / +1.5 m (jump + dash)", [dashAt["0.6"], dashAt["1.0"], dashAt["1.2"], dashAt["1.5"]]);
expectRow("Dash-jump (jump out of a ground dash), flat", [Number(chain[2])]);
expectRow("Expert chain (ground dash → dash-jump → air dash), flat", [Number(chain[1])]);

/* ------------------------------------------------------------ 5. gap tier table vs reach */
const tierSection = spec.split("**Gap tiers.**")[1]?.split("**Sequence breaks.**")[0] ?? "";
const rises = ["0.0", "0.6", "1.0", "1.2", "1.5"];
const G = 0.36;
const tierExpect = {
  A: (r) => [0.5 * holdAt[r]],
  B: (r) => [0.75 * holdAt[r]],
  C: (r) => [0.88 * holdAt[r]],
  "C*": (r) => [0.88 * holdAt[r], holdAt[r] + G],
  D: (r) => [holdAt[r] + G, 0.85 * (dashAt[r] + G)],
};
for (const [tier, fn] of Object.entries(tierExpect)) {
  const line = tierSection.split("\n").find((l) => l.startsWith("| " + tier + " —"));
  ok(!!line, `tier row '${tier}' not found`);
  if (!line) continue;
  const cells = line.split("|").map((s) => s.trim()).slice(3, 8);
  cells.forEach((c, i) => {
    const got = floats(c.replace(/,/g, ""));
    const exp = fn(rises[i]).map((v) => Number(v.toFixed(3)));
    ok(got.length === exp.length && got.every((v, k) => near(v, exp[k], 0.011)), `tier ${tier} at rise ${rises[i]}: spec [${got}] != expected [${exp}]`);
  });
}

/* ------------------------------------------------------------ 6. blueprint arithmetic */
const levels = {};
for (const line of spec.split("\n")) {
  const m = line.match(/^\| (L\d) \| `([a-z0-9-]+)` \| [^|]+ \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| ([+-][\d.]+) m \|/);
  if (m) levels[m[1]] = { id: m[2], platforms: +m[3], edges: +m[4], beacons: +m[5], marks: +m[6], climb: +m[7], segs: [], arch: null };
}
ok(Object.keys(levels).length === 4, `§6.2 lists ${Object.keys(levels).length} levels`);
let cur = null;
for (const line of spec.split("\n")) {
  const h = line.match(/^\*\*L(\d) `([a-z0-9-]+)`\*\* — (\d+) platforms, (\d+) edges, ([+-][\d.]+) m\./);
  if (h) {
    cur = "L" + h[1];
    const L = levels[cur];
    ok(L && L.id === h[2] && L.platforms === +h[3] && L.edges === +h[4] && near(L.climb, +h[5], 1e-9), `§6.3 heading for ${cur} disagrees with §6.2`);
    continue;
  }
  const s = line.match(/^\| (\d) \| (\d+) \((\d+)–(\d+)\) \| [^|]+ \| (\d+) \/ (\d+) \/ (\d+) \/ (\d+) \| ([+-][\d.]+) \| ([^|]+) \|/);
  if (s && cur) {
    levels[cur].segs.push({ n: +s[1], edges: +s[2], from: +s[3], to: +s[4], tiers: [+s[5], +s[6], +s[7], +s[8]], rise: +s[9], rest: s[10] });
    continue;
  }
  const t = line.match(/^\| \| \*\*(\d+)\*\* \| \| \*\*(\d+) \/ (\d+) \/ (\d+) \/ (\d+)\*\* \| \*\*([+-][\d.]+)\*\* \|/);
  if (t && cur) { levels[cur].totals = { edges: +t[1], tiers: [+t[2], +t[3], +t[4], +t[5]], rise: +t[6] }; cur = null; }
  const a = line.match(/^\| (L\d) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|$/);
  if (a) levels[a[1]].arch = a.slice(2).map(Number);
}
const tierSum = [0, 0, 0, 0];
const archSum = [0, 0, 0, 0, 0, 0, 0, 0, 0];
let pSum = 0, eSum = 0, bSum = 0, mSum = 0;
for (const [key, L] of Object.entries(levels)) {
  ok(L.edges === L.platforms - 1, `${key}: edges ${L.edges} != platforms - 1`);
  ok(!!L.totals, `${key}: no totals row in §6.3`);
  ok(L.segs.length >= 3, `${key}: ${L.segs.length} segments`);
  const e = L.segs.reduce((a, s) => a + s.edges, 0);
  const tr = [0, 1, 2, 3].map((i) => L.segs.reduce((a, s) => a + s.tiers[i], 0));
  const rise = L.segs.reduce((a, s) => a + s.rise, 0);
  ok(e === L.edges && L.totals.edges === L.edges, `${key}: segment edges ${e} / totals ${L.totals?.edges} != ${L.edges}`);
  ok(tr.every((v, i) => v === L.totals.tiers[i]) && tr.reduce((a, b) => a + b, 0) === L.edges, `${key}: tier sums ${tr} != totals ${L.totals?.tiers}`);
  ok(near(rise, L.totals.rise, 1e-9) && near(rise, L.climb, 1e-9), `${key}: rises sum ${rise}, totals ${L.totals?.rise}, §6.2 climb ${L.climb}`);
  let next = 0;
  for (const s of L.segs) { ok(s.from === next, `${key} seg ${s.n}: starts at ${s.from}, expected ${next}`); next = s.to; }
  ok(next === L.platforms - 1, `${key}: last segment ends at ${next}, expected ${L.platforms - 1}`);
  const rest = L.segs.flatMap((s) => s.rest.split(",").map((x) => x.trim()));
  const restIdx = rest.map((x) => Number(x.replace(/[*†]/g, "")));
  ok(restIdx[0] === 0 && restIdx[restIdx.length - 1] === L.platforms - 1, `${key}: rest list must start at 0 and end at the goal`);
  for (let i = 1; i < restIdx.length; i++) ok(restIdx[i] - restIdx[i - 1] <= 6, `${key}: ${restIdx[i] - restIdx[i - 1]} edges between rests ${restIdx[i - 1]} and ${restIdx[i]}`);
  const beaconIdx = [...new Set(rest.filter((x) => x.endsWith("*")).map((x) => Number(x.replace("*", ""))))];
  ok(beaconIdx.length === L.beacons, `${key}: ${beaconIdx.length} beacons in rest list, §6.2 says ${L.beacons}`);
  const stops = [0, ...beaconIdx.slice().sort((a, b) => a - b), L.platforms - 1];
  const stopGaps = stops.slice(1).map((v, i) => v - stops[i]);
  ok(stopGaps.slice(0, -1).every((g) => g >= 8 && g <= 10), `${key}: start/beacon spacing ${stopGaps.slice(0, -1)} outside 8–10 edges (§6.2)`);
  ok(stopGaps[stopGaps.length - 1] >= 7 && stopGaps[stopGaps.length - 1] <= 10, `${key}: last beacon to goal is ${stopGaps[stopGaps.length - 1]} edges, §6.2 says 7–10`);
  ok(L.segs.every((s) => s.tiers[3] <= 2), `${key}: more than 2 D edges in a beacon segment (§6.3 rule 4)`);
  ok(rest[rest.length - 1].endsWith("†"), `${key}: last rest entry is not the goal`);
  ok(!!L.arch, `${key}: no archetype budget row`);
  if (L.arch) {
    ok(L.arch.slice(0, 6).reduce((a, b) => a + b, 0) === L.platforms, `${key}: archetype budget sums to ${L.arch.slice(0, 6).reduce((a, b) => a + b, 0)}, platforms ${L.platforms}`);
    ok(L.arch[8] === L.marks, `${key}: archetype marks ${L.arch[8]} != §6.2 marks ${L.marks}`);
    L.arch.forEach((v, i) => (archSum[i] += v));
  }
  tr.forEach((v, i) => (tierSum[i] += v));
  pSum += L.platforms; eSum += L.edges; bSum += L.beacons; mSum += L.marks;
}
const totRow = spec.split("\n").find((l) => l.startsWith("| | | **Total** |"));
const tot = floats(totRow ?? "");
ok(tot[0] === pSum && tot[1] === eSum && tot[2] === bSum && tot[3] === mSum, `§6.2 total row [${tot}] != sums [${pSum}, ${eSum}, ${bSum}, ${mSum}]`);
const archTot = floats(spec.split("\n").find((l) => l.startsWith("| **Total** | **92**")) ?? "");
ok(archTot.length === 9 && archTot.every((v, i) => v === archSum[i]), `archetype totals [${archTot}] != sums [${archSum}]`);
const tierLine = spec.match(/\*\*Tier totals across the game:\*\* A (\d+), B (\d+), C (\d+), D (\d+) \((\d+) edges\)\./);
ok(!!tierLine && [+tierLine[1], +tierLine[2], +tierLine[3], +tierLine[4]].every((v, i) => v === tierSum[i]) && +tierLine[5] === eSum, `tier totals line disagrees with per-level sums [${tierSum}] over ${eSum} edges`);

/* ------------------------------------------------------------ 7. verification table ticket refs */
const verif = spec.split("### 6.9 Verification plan")[1]?.split("## 7.")[0] ?? "";
for (const line of verif.split("\n")) {
  const c = line.split("|").map((s) => s.trim());
  if (c.length >= 5 && /^[\d–, ]+$/.test(c[4] ?? "")) {
    for (const part of c[4].split(",")) {
      const [a, b] = part.trim().split("–").map(Number);
      for (let n = a; n <= (b ?? a); n++) ok(n >= 1 && n <= 18, `§6.9 references ticket ${n}`);
    }
  }
}

/* ------------------------------------------------------------ 6b. level tickets vs spec */
const levelTicket = { L1: "15", L2: "16", L3: "17", L4: "18" };
const segRe = /^\| (\d) \| (\d+) \((\d+)–(\d+)\) \| [^|]+ \| (\d+) \/ (\d+) \/ (\d+) \/ (\d+) \| ([+-][\d.]+) \| ([^|]+) \|/;
for (const [key, num] of Object.entries(levelTicket)) {
  const t = tickets.find((x) => x.num === num);
  const L = levels[key];
  const rows = t.text.split("\n").map((l) => l.match(segRe)).filter(Boolean).map((s) => ({ n: +s[1], edges: +s[2], from: +s[3], to: +s[4], tiers: [+s[5], +s[6], +s[7], +s[8]], rise: +s[9], rest: s[10] }));
  ok(rows.length === L.segs.length, `ticket ${num}: ${rows.length} segment rows, spec has ${L.segs.length}`);
  rows.forEach((r, i) => {
    const s = L.segs[i];
    if (!s) return;
    ok(r.n === s.n && r.edges === s.edges && r.from === s.from && r.to === s.to && r.tiers.join() === s.tiers.join() && near(r.rise, s.rise, 1e-9) && r.rest === s.rest,
      `ticket ${num} seg ${r.n} differs from spec §6.3: ${JSON.stringify(r)} vs ${JSON.stringify(s)}`);
  });
  const tm = t.text.match(/Totals: (\d+) platforms, (\d+) edges, (\d+) beacons \(idx ([\d, ]+)\), goal at idx (\d+), climb ([+-][\d.]+) m, (\d+) static \/ (\d+) beacon \/ (\d+) goal \/ (\d+) crumble \/ (\d+) mover \/ (\d+) ribbon, (\d+) updrafts?, (\d+) seals?, (\d+) marks/);
  ok(!!tm, `ticket ${num}: totals line not found or malformed`);
  if (tm) {
    const [p, e, b, , goal, climb, st, be, go, cr, mo, ri, up, se, ma] = tm.slice(1).map(Number);
    ok(p === L.platforms && e === L.edges && b === L.beacons && goal === L.platforms - 1 && near(climb, L.climb, 1e-9), `ticket ${num}: totals (${p}/${e}/${b}, goal ${goal}, ${climb} m) != spec (${L.platforms}/${L.edges}/${L.beacons}, goal ${L.platforms - 1}, ${L.climb} m)`);
    const arch = [st, be, go, cr, mo, ri, up, se, ma];
    ok(!!L.arch && arch.join() === L.arch.join(), `ticket ${num}: archetype counts [${arch}] != spec [${L.arch}]`);
    const idx = tm[4].split(",").map((s) => Number(s.trim()));
    const rest = [...new Set(L.segs.flatMap((s) => s.rest.split(",").map((x) => x.trim())).filter((x) => x.endsWith("*")).map((x) => Number(x.replace("*", ""))))].sort((a, b) => a - b);
    ok(idx.join() === rest.join(), `ticket ${num}: beacon idx [${idx}] != spec rest list [${rest}]`);
  }
  const tc = t.text.match(/tier counts (?:are )?A (\d+) \/ B (\d+) \/ C (\d+) \/ D (\d+)/);
  ok(!!tc && tc.slice(1).map(Number).join() === L.totals.tiers.join(), `ticket ${num}: acceptance tier counts ${tc ? tc.slice(1).map(Number) : "?"} != spec ${L.totals.tiers}`);
}
const grand = tickets.find((x) => x.num === "18").text.match(/(\d+) platforms, (\d+) edges, (\d+) beacons, (\d+) marks; tiers A (\d+) \/ B (\d+) \/ C (\d+) \/ D (\d+); archetypes (\d+) static, (\d+) beacon, (\d+) goal, (\d+) crumble, (\d+) mover, (\d+) ribbon, (\d+) updraft, (\d+) seal/);
ok(!!grand, "ticket 18: grand totals sentence not found");
if (grand) {
  const g = grand.slice(1).map(Number);
  // marks are stated in the first clause of the sentence, so compare the eight platform/updraft/seal counts
  const exp = [pSum, eSum, bSum, mSum, ...tierSum, ...archSum.slice(0, 8)];
  ok(g.length === exp.length && g.every((v, i) => v === exp[i]), `ticket 18: grand totals [${g}] != computed [${exp}]`);
}

/* ------------------------------------------------------------ 8. Appendix B is the scripts' verbatim output */
for (const [head, script] of [["### B.1", "envelope.mjs"], ["### B.2", "gaps.mjs"]]) {
  const block = spec.split(head)[1]?.split("```")[1]?.replace(/^\n/, "").replace(/\n$/, "") ?? "";
  const live = execFileSync(process.execPath, [join(here, script)], { encoding: "utf8" }).replace(/\n$/, "");
  ok(block === live, `Appendix ${head.slice(-3)} is not the verbatim output of ${script} (spec ${block.length} chars, script ${live.length} chars)`);
}

/* ------------------------------------------------------------ report */
console.log(`tickets: ${tickets.length}   roadmap rows: ${roadmap.length}   spec paths: ${specPaths.size}   ticket paths: ${ticketPaths.size}`);
console.log(`levels: ${Object.values(levels).map((L) => `${L.id} ${L.platforms}p/${L.edges}e/${L.beacons}b/${L.marks}m`).join("   ")}`);
console.log(`tiers: A ${tierSum[0]}  B ${tierSum[1]}  C ${tierSum[2]}  D ${tierSum[3]}  (${eSum} edges)   archetypes: ${archSum.join(" ")}`);
console.log(`target envelope (script): apex ${T.apex}  held ${T.held}  tap ${T.tapReach}  dash ${T.dashDist}  jump+dash ${T.jumpDash}  chain ${chain[1]}`);
for (const n of notes) console.log("note: " + n);
if (fails.length) {
  console.log(`\n${fails.length} DISCREPANCIES:`);
  for (const f of fails) console.log("  - " + f);
  process.exit(1);
}
console.log("\nOK: spec, tickets, constants, derived values, tier table and blueprint agree.");
