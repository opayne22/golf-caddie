// Self-checks for Raintree (North + South), green reading and walk-your-putt.
import * as geo from '../js/geo.js';
import { makeSurface, slopeField, readPutt, aimWords, ballFromWalk, decelFromStimp, edgeDistanceM, FT, IN } from '../js/greenread.js';
import { createStepDetector, stepsToFeet, strideFromCalibration } from '../js/putt.js';
import { holeModel } from '../js/round.js';
import { DEFAULT_BAG } from '../js/caddie.js';

const results = [];
let group = 'misc';
const section = (n) => { group = n; };
const check = (name, cond, detail = '') => results.push({ group, name, pass: !!cond, detail });
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const near = (name, got, want, tol) => check(name, typeof got === 'number' && Math.abs(got - want) <= tol, `got ${got}, want ${want} ± ${tol}`);
async function safe(name, fn) { try { await fn(); } catch (e) { check(`${name} (threw)`, false, String(e && e.stack || e)); } }

const data = await (await fetch('../data/raintree.json')).json();
const NORTH_PARS = [5, 4, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 5, 3, 4, 4, 3, 4];
const SOUTH_PARS = [4, 3, 5, 5, 3, 4, 5, 3, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4];

// ---------------- Course data: all 36 holes ----------------
section('Raintree data: both courses, all 36 holes');
await safe('data', async () => {
  const cs = data.club.courses;
  eq('two courses, North and South', cs.map((c) => c.short), ['North', 'South']);
  eq('separate ids', cs.map((c) => c.id), ['raintree-north', 'raintree-south']);
  eq('North pars match the scorecard', cs[0].holes.map((h) => h.par), NORTH_PARS);
  eq('South pars match the scorecard', cs[1].holes.map((h) => h.par), SOUTH_PARS);
  for (const c of cs) {
    eq(`${c.short}: 18 holes numbered 1–18`, c.holes.map((h) => h.n), Array.from({ length: 18 }, (_, i) => i + 1));
    eq(`${c.short}: par 72`, c.par, 72);
    eq(`${c.short}: stroke index uses 1–18 once each`, [...c.holes.map((h) => h.si)].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));
    eq(`${c.short}: four tee sets`, c.teeSets.map((t) => t.name), ['Blue', 'White', 'Gold', 'Red']);
    const bad = [];
    const used = new Set();
    for (const h of c.holes) {
      const g = h.green;
      if (!g || !g.outline || g.outline.length < 3) { bad.push(`${h.n}: no green outline`); continue; }
      if (!geo.pointInPolygon(g.center, g.outline)) bad.push(`${h.n}: green center outside the green`);
      if (used.has(g.id)) bad.push(`${h.n}: green shared with another hole`);
      used.add(g.id);
      for (const t of ['Blue', 'White', 'Gold', 'Red']) {
        const spot = h.tees?.[t];
        if (!spot) { bad.push(`${h.n}: no ${t} tee`); continue; }
        const straight = geo.distanceYd(spot, g.center);
        // Straight-line distance can be shorter than the card on doglegs, but never longer by much.
        if (straight > h.yards[t] * 1.08 + 10) bad.push(`${h.n}: ${t} tee ${Math.round(straight)} yd straight vs card ${h.yards[t]}`);
        if (straight < h.yards[t] * 0.75) bad.push(`${h.n}: ${t} tee only ${Math.round(straight)} yd straight vs card ${h.yards[t]}`);
      }
      const d = geo.distanceYd(h.tee, g.center);
      if (d < 80 || d > 600) bad.push(`${h.n}: tee-to-green ${Math.round(d)} yd looks wrong`);
      if (!data.greens[g.id]) bad.push(`${h.n}: no slope map`);
    }
    eq(`${c.short}: every hole has a green, all four tees, a sensible length and a slope map`, bad, []);
  }
  const allGreens = new Set(cs.flatMap((c) => c.holes.map((h) => h.green.id)));
  eq('36 different greens', allGreens.size, 36);
});

// ---------------- Every hole plays in the app ----------------
section('Every hole works on the Play screen');
await safe('holes', async () => {
  const problems = [];
  for (const c of data.club.courses) {
    for (const h of c.holes) {
      const m = holeModel({ hole: h, player: h.tees.White, pin: null, accM: 5, weather: null, dzFt: null, bag: DEFAULT_BAG, settings: { shape: 'straight' } });
      if (m.empty) { problems.push(`${c.short} ${h.n}: ${m.empty}`); continue; }
      if (!(m.front < m.center && m.center < m.back)) problems.push(`${c.short} ${h.n}: front/middle/back out of order`);
      if (Math.abs(m.center - h.yards.White) > h.yards.White * 0.25 + 10) problems.push(`${c.short} ${h.n}: ${m.center} yd from the White tee vs card ${h.yards.White}`);
      if (!m.pick) problems.push(`${c.short} ${h.n}: no club pick`);
    }
  }
  eq('all 36 holes give yardages and a club from the tee', problems, []);
});

// ---------------- Green reading on test greens ----------------
section('Green reading: test greens with known slopes');
// Builds a fake green height map: a plane falling `pct`% toward compass `toward`, 30 × 30 m, 1 m cells.
// Repeatable "random" noise, so the test gives the same answer every run.
let seed = 42;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function planeGreen(pct, toward, center = [35.08, -80.79], bumps = 0) {
  seed = 42;
  const rows = 30, cols = 30;
  const dLat = 15 / 111195, dLon = 15 / (111195 * Math.cos((center[0] * Math.PI) / 180));
  const s = center[0] - dLat, n = center[0] + dLat, w = center[1] - dLon, e = center[1] + dLon;
  const t = (toward * Math.PI) / 180;
  const cm = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const x = c + 0.5 - 15, y = 15 - (r + 0.5);
      const h = -(pct / 100) * (x * Math.sin(t) + y * Math.cos(t)); // falls toward `toward`
      row.push(Math.round((h + 2) * 100 + (bumps ? (rand() - 0.5) * bumps : 0)));
    }
    cm.push(row);
  }
  const outline = [[s + dLat * 0.2, w + dLon * 0.2], [s + dLat * 0.2, e - dLon * 0.2], [n - dLat * 0.2, e - dLon * 0.2], [n - dLat * 0.2, w + dLon * 0.2]];
  return { g: { s, w, n, e, rows, cols, cm }, outline, center };
}
await safe('surface', async () => {
  const { g, center } = planeGreen(2, 90);
  const sf = makeSurface(g);
  const sl = sf.slopeAt(center);
  near('2% slope is measured as 2%', sl.pct, 2, 0.05);
  near('…falling toward the east (90°)', sl.downhill, 90, 1);
  const west = geo.destination(center, 270, 5), east = geo.destination(center, 90, 5);
  near('west side is 20 cm higher than the east side', (sf.heightAt(west) - sf.heightAt(east)) * 100, 20, 0.6);
  const noisy = makeSurface(planeGreen(1.5, 200, center, 6).g); // ±3 cm noise per cell, like real data
  near('with 3 cm of noise per cell, smoothing still finds 1.5%', noisy.slopeAt(center).pct, 1.5, 0.35);
  check('off the map gives no height', sf.heightAt(geo.destination(center, 0, 60)) === null);
  const field = slopeField(sf, planeGreen(2, 90).outline, 3);
  check('slope arrows cover the green', field.length > 20, `${field.length} arrows`);
  check('…and all point east', field.every((a) => Math.abs(geo.angleDiff(a.downhill, 90)) < 3));
});

await safe('putts', async () => {
  const flat = planeGreen(0, 0);
  const fs = makeSurface(flat.g);
  const hole = flat.center;
  const ball = geo.destination(hole, 180, 20 / FT); // 20 ft straight south of the hole
  let r = readPutt({ surface: fs, ball, hole, stimp: 10 });
  near('flat 20 ft putt: distance', r.distFt, 20, 0.05);
  near('flat: aim at the middle', r.aimIn, 0, 0.6);
  near('flat: plays its length', r.playsLikeFt, 20, 0.6);
  eq('flat: called straight', r.breakWord, 'Straight');
  check('flat: the line finds the hole', r.converged);

  const up = planeGreen(2, 180); // falls toward the south, so putting north from the south is uphill
  r = readPutt({ surface: makeSurface(up.g), ball, hole, stimp: 10 });
  near('2% uphill, 20 ft: about 4.8 in uphill', r.elevIn, 20 / FT * 0.02 * IN, 0.3);
  check('uphill plays longer than 20 ft', r.playsLikeFt > 22, `${r.playsLikeFt.toFixed(1)} ft`);
  const down = planeGreen(2, 0);
  r = readPutt({ surface: makeSurface(down.g), ball, hole, stimp: 10 });
  check('downhill plays shorter than 20 ft', r.playsLikeFt < 18, `${r.playsLikeFt.toFixed(1)} ft`);

  // Green falls to the east = to the golfer's right when putting north. The ball breaks right, so aim left.
  const side = planeGreen(1.5, 90);
  const rs = readPutt({ surface: makeSurface(side.g), ball, hole, stimp: 10 });
  check('side slope falling right: aim left', rs.aimIn < -2, `${rs.aimIn.toFixed(1)} in`);
  eq('…called "breaks left to right"', rs.breakWord, 'Breaks left to right');
  check('…the simulated line finds the hole', rs.converged);
  const fast = readPutt({ surface: makeSurface(side.g), ball, hole, stimp: 12 });
  check('faster greens break more', Math.abs(fast.aimIn) > Math.abs(rs.aimIn), `${fast.aimIn.toFixed(1)} vs ${rs.aimIn.toFixed(1)} in`);
  const left = readPutt({ surface: makeSurface(planeGreen(1.5, 270).g), ball, hole, stimp: 10 });
  check('falling left: aim right', left.aimIn > 2, `${left.aimIn.toFixed(1)} in`);
  near('…by the same amount (mirror image)', left.aimIn, -rs.aimIn, 1);
  const half = readPutt({ surface: makeSurface(side.g), ball, hole, stimp: 10, strength: 0.5 });
  check('break strength 50% roughly halves the break', Math.abs(half.aimIn) < Math.abs(rs.aimIn) * 0.6 && Math.abs(half.aimIn) > Math.abs(rs.aimIn) * 0.35, `${half.aimIn.toFixed(1)} vs ${rs.aimIn.toFixed(1)} in`);
  const edgeField = slopeField(makeSurface(planeGreen(2, 90).g), planeGreen(2, 90).outline, 1, 2);
  check('no slope arrows within 2 m of the edge', edgeField.length > 0 && edgeField.every((a) => edgeDistanceM(a.p, planeGreen(2, 90).outline) >= 2));
  eq('aim words: center', aimWords(0.5), 'Center of the cup');
  eq('aim words: 2 cups', aimWords(-8.5), '2 cups outside left');
  check('stimp 10 → about 0.55 m/s² of rolling friction', Math.abs(decelFromStimp(10) - 0.549) < 0.01);
  const b = ballFromWalk(hole, geo.destination(hole, 200, 30), 15);
  near('walked ball spot: 15 ft from the hole', geo.distanceM(b, hole) * FT, 15, 0.05);
  near('…on the side you walked from', geo.bearing(hole, b), 200, 0.5);
});

// ---------------- Every real Raintree green ----------------
section('Green reading: every Raintree green');
await safe('real greens', async () => {
  const fails = [], unsure = [];
  let n = 0;
  const t0 = performance.now();
  for (const c of data.club.courses) {
    for (const h of c.holes) {
      const sf = makeSurface(data.greens[h.green.id]);
      if (!sf) { fails.push(`${c.short} ${h.n}: no surface`); continue; }
      const field = slopeField(sf, h.green.outline, 3);
      if (field.length < 5) fails.push(`${c.short} ${h.n}: only ${field.length} slope arrows`);
      const sl = sf.slopeAt(h.green.center);
      if (!sl || sl.pct > 12) fails.push(`${c.short} ${h.n}: slope at the middle ${sl ? sl.pct.toFixed(1) + '%' : 'missing'}`);
      // Three putts per green: from the front, left and right, ~25 ft, ending at the middle.
      for (const dir of [0, 120, 240]) {
        const from = geo.bearing(h.green.center, h.tee) + dir;
        const ball = geo.destination(h.green.center, from, 25 / FT);
        const r = readPutt({ surface: sf, ball, hole: h.green.center, stimp: 10 });
        n++;
        if (![r.distFt, r.aimIn, r.playsLikeFt, r.elevIn].every(Number.isFinite)) fails.push(`${c.short} ${h.n}: bad numbers`);
        // A confident read must be sensible; an unsure one is shown with a "tricky read" warning instead.
        // Even on the steepest greens, aiming more than ~70% of the putt's length sideways means something's off.
        if (r.converged && (Math.abs(r.aimIn) > r.distFt * 12 * 0.7 || r.playsLikeFt > 80)) fails.push(`${c.short} ${h.n}: wild read (aim ${r.aimIn.toFixed(0)} in, plays ${r.playsLikeFt.toFixed(0)} ft)`);
        if (!r.converged) unsure.push(`${c.short} ${h.n} (${dir}°)`);
      }
    }
  }
  eq(`${n} putts read on all 36 greens with sensible numbers`, fails, []);
  check(`…at most 1 in 10 flagged as a tricky read (${unsure.length}: ${unsure.join(', ') || 'none'})`, unsure.length <= n / 10, unsure.join(', '));
  check('…fast enough for a phone (under 2 s for all 108)', performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
});

// ---------------- Walk your putt ----------------
section('Walk your putt: step counting');
await safe('steps', async () => {
  // Simulated walking: 1.8 steps per second with a bounce of ±3 m/s² on top of gravity, plus sensor noise.
  function walk(seconds, hz = 1.8, amp = 3, noise = 0.4) {
    let count = 0;
    const det = createStepDetector({ onStep: (k) => { count = k; } });
    for (let t = 0; t < seconds * 1000; t += 16) {
      const bounce = amp * Math.max(0, Math.sin(2 * Math.PI * hz * (t / 1000))) ** 2;
      det.feed(t, 0.2, 9.81 + bounce + (Math.random() - 0.5) * noise, 0.3);
    }
    return count;
  }
  const s10 = walk(10);
  near('10 s of walking at 1.8 steps/s ≈ 18 steps', s10, 18, 1);
  near('a short putt walk (4 s) ≈ 7 steps', walk(4), 7, 1);
  eq('standing still with a shaky hand: 0 steps', walk(5, 1.8, 0, 0.6), 0);
  near('brisk walk (2.2 steps/s for 5 s) ≈ 11', walk(5, 2.2), 11, 1);
  eq('8 steps × 2.5 ft = 20 ft', stepsToFeet(8, 2.5).ft, 20);
  near('…about ±1 ft', stepsToFeet(8, 2.5).plusMinus, 1, 0.01);
  near('calibration: 12 steps over 30 ft = 2.5 ft/step', strideFromCalibration(12, 30), 2.5, 1e-9);
  eq('calibration with 2 steps is rejected', strideFromCalibration(2, 30), null);
  eq('calibration with a 6 ft "step" is rejected', strideFromCalibration(5, 30), null);
});

// ---------------- report ----------------
const pass = results.filter((r) => r.pass).length, fail = results.length - pass;
const s = document.getElementById('summary');
s.textContent = fail ? `${fail} FAILED, ${pass} passed (of ${results.length})` : `All ${pass} Raintree tests passed`;
s.className = fail ? 'bad' : 'ok';
const out = document.getElementById('out');
const groups = [...new Set(results.map((r) => r.group))];
out.innerHTML = groups.map((g) => `<h2>${g}</h2><ul>` + results.filter((r) => r.group === g).map((r) =>
  `<li class="${r.pass ? 'pass' : 'fail'}">${r.pass ? '✓' : '✗'} ${r.name}${r.pass ? '' : `<pre>${String(r.detail).replace(/</g, '&lt;')}</pre>`}</li>`).join('') + '</ul>').join('');
window.__results = { pass, fail, failures: results.filter((r) => !r.pass) };
