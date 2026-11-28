// Tiny test harness for Golf Caddie's pure logic. No libraries.
import * as geo from '../js/geo.js';
import * as cd from '../js/caddie.js';
import { normalizeCourse } from '../js/course.js';
import * as mod from '../js/course.js';
import * as round from '../js/round.js';

const results = [];
let group = 'misc';
const section = (name) => { group = name; };
function check(name, cond, detail = '') { results.push({ group, name, pass: !!cond, detail }); }
const eq = (name, got, want) => check(name, Object.is(got, want) || JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const near = (name, got, want, tol) => check(name, typeof got === 'number' && Math.abs(got - want) <= tol, `got ${got}, want ${want} ± ${tol}`);
function safe(name, fn) { try { fn(); } catch (e) { check(name + ' (threw)', false, String(e && e.stack || e)); } }

// ---------- geo.js ----------
section('geo.js');
safe('geo', () => {
  near('1° latitude at equator ≈ 111,195 m', geo.distanceM([0, 0], [1, 0]), 111195, 5);
  near('1° longitude at 60°N ≈ half of equator', geo.distanceM([60, 0], [60, 1]), 55597, 50);
  near('distanceYd = meters × 1.0936', geo.distanceYd([0, 0], [1, 0]), 111195 * 1.0936133, 6);
  eq('distance to self is 0', geo.distanceM([35, -80], [35, -80]), 0);
  near('bearing north = 0', geo.bearing([0, 0], [1, 0]), 0, 1e-9);
  near('bearing east = 90', geo.bearing([0, 0], [0, 1]), 90, 1e-9);
  near('bearing south = 180', geo.bearing([1, 0], [0, 0]), 180, 1e-9);
  near('bearing west = 270', geo.bearing([0, 1], [0, 0]), 270, 1e-9);
  const a = [35.045, -80.858];
  for (const b of [0, 45, 137, 270]) {
    const p = geo.destination(a, b, 150);
    near(`destination round trip: distance (bearing ${b})`, geo.distanceM(a, p), 150, 0.01);
    near(`destination round trip: bearing (bearing ${b})`, geo.angleDiff(b, geo.bearing(a, p)), 0, 0.01);
  }
  // A 20 m square green centered at C.
  const C = [35.045, -80.858];
  const sq = [[-10, -10], [10, -10], [10, 10], [-10, 10]].map((xy) => geo.fromLocal(C, xy));
  const c = geo.centroid(sq);
  near('centroid of square = its center (m)', geo.distanceM(c, C), 0, 0.01);
  const c2 = geo.centroid([...sq].reverse());
  near('centroid works for reversed winding', geo.distanceM(c2, C), 0, 0.01);
  eq('centroid of empty = null', geo.centroid([]), null);
  near('centroid of collinear points = vertex average', geo.distanceM(geo.centroid([geo.fromLocal(C, [0, 0]), geo.fromLocal(C, [10, 0])]), geo.fromLocal(C, [5, 0])), 0, 0.01);
  eq('pointInPolygon: center inside', geo.pointInPolygon(C, sq), true);
  eq('pointInPolygon: 15 m east outside', geo.pointInPolygon(geo.fromLocal(C, [15, 0]), sq), false);
  eq('pointInPolygon: 9 m NE corner inside', geo.pointInPolygon(geo.fromLocal(C, [9, 9]), sq), true);
  eq('pointInPolygon: <3 points false', geo.pointInPolygon(C, sq.slice(0, 2)), false);
  const player = geo.fromLocal(C, [0, -100]); // 100 m south
  const fb = geo.frontBackYd(player, C, sq);
  near('frontBackYd front ≈ 90 m', fb.front, 90 * geo.M_TO_YD, 0.3);
  near('frontBackYd back ≈ 110 m', fb.back, 110 * geo.M_TO_YD, 0.3);
  eq('frontBackYd no outline = null', geo.frontBackYd(player, C, null), null);
  near('depthYd of 20 m square along north', geo.depthYd(sq, 0), 20 * geo.M_TO_YD, 0.05);
  near('depthYd of 20 m square along 45° = diagonal', geo.depthYd(sq, 45), 20 * Math.SQRT2 * geo.M_TO_YD, 0.05);
  eq('depthYd no outline = null', geo.depthYd(null, 0), null);
});

// ---------- caddie.js ----------
section('caddie.js · windParts');
safe('windParts', () => {
  let w = cd.windParts(0, 10, 0);
  near('wind from ahead: head +10', w.head, 10, 1e-9); near('…fromRight 0', w.fromRight, 0, 1e-9);
  w = cd.windParts(180, 10, 0);
  near('wind from behind: head -10', w.head, -10, 1e-9);
  w = cd.windParts(90, 10, 0); // shooting north, wind from east = from the right
  near('wind from right: fromRight +10', w.fromRight, 10, 1e-9); near('…head 0', w.head, 0, 1e-9);
  w = cd.windParts(270, 10, 0);
  near('wind from left: fromRight -10', w.fromRight, -10, 1e-9);
  w = cd.windParts(0, 10, 90); // shooting east, wind from north = from the left
  near('shot east, wind from north: fromRight -10', w.fromRight, -10, 1e-9);
  near('speed capped at 40', cd.windParts(0, 99, 0).head, 40, 1e-9);
  near('missing speed = 0', cd.windParts(0, null, 0).head, 0, 1e-9);
});

section('caddie.js · playsLike');
safe('playsLike', () => {
  const sum = (r) => r.raw + r.parts.reduce((s, p) => s + p.yds, 0);
  let r = cd.playsLike({ raw: 150 });
  eq('no extras: total = raw', r.total, 150); eq('no extras: no parts', r.parts.length, 0);
  r = cd.playsLike({ raw: 150, head: 10 }); eq('headwind 10 mph adds 15', r.parts[0], { key: 'wind', label: 'Headwind', yds: 15 });
  r = cd.playsLike({ raw: 150, head: -10 }); eq('tailwind label', r.parts[0].label, 'Tailwind'); check('tailwind subtracts 7–8', r.parts[0].yds <= -7 && r.parts[0].yds >= -8, JSON.stringify(r.parts));
  r = cd.playsLike({ raw: 150, dzFt: 30 }); eq('uphill 30 ft adds 10', r.parts[0], { key: 'slope', label: 'Uphill', yds: 10 });
  r = cd.playsLike({ raw: 150, dzFt: -30 }); eq('downhill 30 ft subtracts 7', r.parts[0], { key: 'slope', label: 'Downhill', yds: -7 });
  r = cd.playsLike({ raw: 150, tempF: 50 }); eq('50°F adds 3', r.parts[0], { key: 'temp', label: 'Cold air', yds: 3 });
  r = cd.playsLike({ raw: 150, tempF: 90 }); eq('90°F subtracts 3', r.parts[0], { key: 'temp', label: 'Warm air', yds: -3 });
  r = cd.playsLike({ raw: 150, altFt: 5000 }); eq('5,000 ft subtracts 11', r.parts[0], { key: 'alt', label: 'Altitude', yds: -11 });
  r = cd.playsLike({ raw: 150, head: null, dzFt: undefined, tempF: null, altFt: null }); eq('null inputs skipped', r.parts.length, 0);
  r = cd.playsLike({ raw: 150, head: 0.2, dzFt: 0.5, tempF: 70, altFt: 0 }); eq('tiny inputs skipped', r.parts.length, 0);
  for (const inp of [{ raw: 163.4, head: 7.3, dzFt: -14, tempF: 47, altFt: 820 }, { raw: 98.6, head: -12, dzFt: 22, tempF: 88 }, { raw: 201, head: 3.3, altFt: 6200 }]) {
    r = cd.playsLike(inp); eq(`parts add up to total (raw ${inp.raw})`, sum(r), r.total);
  }
});

section('caddie.js · pickClub');
safe('pickClub', () => {
  const bag = cd.DEFAULT_BAG;
  let p = cd.pickClub(bag, 145);
  eq('145 → 7 Iron', p.club.name, '7 Iron'); eq('…kind normal', p.kind, 'normal'); eq('…no alt', p.alt, null); eq('…full swing', p.note, 'Full swing.');
  p = cd.pickClub(bag, 150);
  check('150 (between 6i and 7i) → one of them', ['6 Iron', '7 Iron'].includes(p.club.name), p.club.name);
  check('…alt is the other one', p.alt && ['6 Iron', '7 Iron'].includes(p.alt.name) && p.alt.name !== p.club.name, JSON.stringify(p.alt));
  p = cd.pickClub(bag, 240); eq('240 → out of reach', p.kind, 'long'); eq('…longest club', p.club.name, 'Driver');
  p = cd.pickClub(bag, 70); eq('70 → partial wedge', p.kind, 'short'); eq('…shortest club in bag (LW off)', p.club.name, 'Sand Wedge');
  check('…note says 80%', /80%/.test(p.note), p.note);
  eq('off clubs ignored (185 not 5 Wood)', cd.pickClub(bag, 185).club.name !== '5 Wood', true);
  eq('empty bag → null', cd.pickClub([], 150), null);
  eq('null bag → null', cd.pickClub(null, 150), null);
  eq('all clubs off → null', cd.pickClub(bag.map((c) => ({ ...c, on: false })), 150), null);
  eq('target 0 → null', cd.pickClub(bag, 0), null);
});

section('caddie.js · driftYd, aimTip, errorRange, shortName');
safe('rest', () => {
  near('drift 10 mph from right on 150 = 8 left', cd.driftYd(150, 10), 8, 1e-9);
  near('drift scales with distance', cd.driftYd(75, 10), 4, 1e-9);
  near('drift from left is negative', cd.driftYd(150, -10), -8, 1e-9);
  let t = cd.aimTip({ drift: 8, head: 0, shape: 'straight' });
  eq('straight shot: aim 8 right', t[0].title, 'Aim 8 yds right');
  t = cd.aimTip({ drift: 8, head: 0, shape: 'left' });
  eq('curves left with wind: aim 10 right', t[0].title, 'Aim 10 yds right');
  t = cd.aimTip({ drift: 8, head: 0, shape: 'right' });
  eq('curves right against wind: aim 4 right', t[0].title, 'Aim 4 yds right');
  t = cd.aimTip({ drift: -8, head: 0, shape: 'straight' });
  eq('drift right: aim left', t[0].title, 'Aim 8 yds left');
  t = cd.aimTip({ drift: 1, head: 0, shape: 'straight' });
  eq('small drift: aim at flag', t[0].title, 'Aim at the flag'); eq('…one tip only', t.length, 1);
  eq('strong headwind adds tip', cd.aimTip({ drift: 0, head: 12, shape: 'straight' })[1]?.title, 'Into the wind');
  eq('strong tailwind adds tip', cd.aimTip({ drift: 0, head: -12, shape: 'straight' })[1]?.title, 'Downwind');
  eq('errorRange: good GPS, pin set', cd.errorRange({ gpsM: 5, pinSet: true }), 6);
  eq('errorRange: nothing known', cd.errorRange({}), 10);
  eq('errorRange never under 2', cd.errorRange({ gpsM: 0, pinSet: true }) >= 2, true);
  check('errorRange grows with gusts', cd.errorRange({ gpsM: 5, pinSet: true, speedMph: 10, gustMph: 30 }) > cd.errorRange({ gpsM: 5, pinSet: true, speedMph: 10, gustMph: 10 }));
  eq('GPS capped at 30 m', cd.errorRange({ gpsM: 500, pinSet: true }), cd.errorRange({ gpsM: 30, pinSet: true }));
  for (const [a, b] of [['7 Iron', '7i'], ['3 Wood', '3W'], ['4 Hybrid', '4H'], ['Driver', 'Dr'], ['Pitching Wedge', 'PW'], ['Gap Wedge', 'GW'], ['Sand Wedge', 'SW'], ['Lob Wedge', 'LW'], ['Putter', 'Putter']])
    eq(`shortName ${a} → ${b}`, cd.shortName(a), b);
});

// ---------- course.js ----------
section('course.js · normalizeCourse');
async function courseTests() {
  try {
    const rp = await (await fetch('./osm-renaissance-park.json')).json();
    const c = normalizeCourse(rp.elements, { id: 'rp', name: 'Renaissance Park' });
    eq('Renaissance Park: 18 holes', c.holes.length, 18);
    eq('…every hole has a green', c.holes.every((h) => h.green), true);
    eq('…every green has an outline', c.holes.every((h) => h.green && h.green.outline), true);
    eq('…holes numbered 1–18 in order', c.holes.map((h) => h.n), Array.from({ length: 18 }, (_, i) => i + 1));
    eq('…no green used twice', new Set(c.holes.map((h) => h.green.id)).size, 18);
    eq('…no spare greens', c.spareGreens.length, 0);
    check('…each green within 80 m of hole end', c.holes.every((h) => geo.distanceM(h.line[h.line.length - 1], h.green.center) < 80));
    eq('…name kept', c.name, 'Renaissance Park');
  } catch (e) { check('Renaissance Park fixture (threw)', false, String(e)); }
  try {
    const go = await (await fetch('./osm-greens-only.json')).json();
    const c = normalizeCourse(go.elements, { id: 'g', name: '' });
    eq('Greens only: 18 empty holes', c.holes.length, 18);
    eq('…no hole has a green', c.holes.every((h) => h.green === null), true);
    eq('…20 spare greens', c.spareGreens.length, 20);
    eq('…every spare green has a center', c.spareGreens.every((g) => Array.isArray(g.center)), true);
    eq('…fallback name', c.name, 'Golf course');
    check('…center taken from a green', Array.isArray(c.center));
  } catch (e) { check('Greens-only fixture (threw)', false, String(e)); }
}

await courseTests();

// ---------- course.js · other data source + box clipping ----------
section('course.js · fromOsmApi, clipToBox');
safe('osm api', () => {
  const api = [
    { type: 'node', id: 1, lat: 35.0, lon: -80.0 }, { type: 'node', id: 2, lat: 35.001, lon: -80.0 },
    { type: 'node', id: 3, lat: 35.001, lon: -80.001 }, { type: 'node', id: 9, lat: 35.0005, lon: -80.0005, tags: { golf: 'pin' } },
    { type: 'way', id: 10, nodes: [1, 2, 3, 1], tags: { golf: 'green' } },
    { type: 'way', id: 11, nodes: [1, 2], tags: { golf: 'hole', ref: '1', par: '4' } },
    { type: 'way', id: 12, nodes: [1, 2], tags: { highway: 'path' } },
  ];
  const els = mod.fromOsmApi(api);
  eq('keeps green, hole and pin only', els.map((e) => e.tags.golf).sort(), ['green', 'hole', 'pin']);
  eq('green gets geometry from its nodes', els.find((e) => e.id === 10).geometry.length, 4);
  const box = [34.999, -80.002, 35.002, -79.999];
  eq('clipToBox keeps things inside', mod.clipToBox(els, box).length, 3);
  eq('clipToBox drops things outside', mod.clipToBox(els, [36, -81, 36.1, -80.9]).length, 0);
  const c = normalizeCourse(els, { id: 'x', name: 'X' });
  eq('normalizes API data into 1 hole with a green', [c.holes.length, !!c.holes[0].green], [1, true]);
});

// ---------- round.js ----------
section('round.js · holeModel, demoSpot');
async function roundTests() {
  try {
    const rp = await (await fetch('./osm-renaissance-park.json')).json();
    const c = normalizeCourse(rp.elements, { id: 'rp', name: 'RP' });
    const h = c.holes[0];
    const spot = round.demoSpot(h);
    near('demo spot is ~150 yds from the green on a par 5', geo.distanceYd(spot, h.green.center), 150, 1);
    const par3 = c.holes.find((x) => x.par === 3);
    eq('demo spot on a short par 3 is the tee', round.demoSpot(par3), par3.tee);
    const base = { hole: h, player: spot, pin: null, accM: 5, weather: null, dzFt: null, bag: cd.DEFAULT_BAG, settings: { shape: 'straight' } };
    let m = round.holeModel(base);
    eq('no weather/slope: plays like = raw', m.plays, m.raw);
    check('front < middle < back', m.front < m.center && m.center < m.back, JSON.stringify([m.front, m.center, m.back]));
    eq('club picked', !!m.pick, true);
    eq('wind unknown shows null', m.wind, null);
    m = round.holeModel({ ...base, settings: { tournament: true } });
    eq('tournament mode: no plays-like', m.plays, undefined);
    eq('tournament mode: no club', m.pick, undefined);
    eq('tournament mode: still has yards', typeof m.raw, 'number');
    const shot = geo.bearing(spot, h.green.center);
    m = round.holeModel({ ...base, weather: { speedMph: 10, fromDeg: shot, gustMph: 10, tempF: 70, altFt: 0 } });
    eq('straight headwind 10 mph adds ~10%', m.plays - m.raw, Math.round(m.raw * 0.1));
    eq('headwind arrow points at the golfer (180°)', Math.round(m.wind.arrowDeg), 180);
    m = round.holeModel({ ...base, dzFt: 30 });
    eq('30 ft uphill adds 10', m.plays - m.raw, 10);
    const pin = geo.destination(h.green.center, shot, 8);
    m = round.holeModel({ ...base, pin });
    eq('pin set: measured to the pin', m.pinSet, true);
    near('back pin is farther than the middle', m.raw - m.center, 9, 1);
    eq('unmapped hole', round.holeModel({ ...base, hole: { ...h, green: null } }).empty, 'unmapped');
    eq('no position', round.holeModel({ ...base, player: null }).empty, 'no-position');
  } catch (e) { check('round tests (threw)', false, String(e && e.stack || e)); }
}
await roundTests();

// ---------- report ----------
const pass = results.filter((r) => r.pass).length, fail = results.length - pass;
const s = document.getElementById('summary');
s.textContent = fail ? `${fail} FAILED, ${pass} passed (of ${results.length})` : `All ${pass} tests passed`;
s.className = fail ? 'bad' : 'ok';
const out = document.getElementById('out');
const groups = [...new Set(results.map((r) => r.group))];
out.innerHTML = groups.map((g) => `<h2>${g}</h2><ul>` + results.filter((r) => r.group === g).map((r) =>
  `<li class="${r.pass ? 'pass' : 'fail'}">${r.pass ? '✓' : '✗'} ${r.name}${r.pass ? '' : `<pre>${r.detail.replace(/</g, '&lt;')}</pre>`}</li>`).join('') + '</ul>').join('');
window.__results = { pass, fail, failures: results.filter((r) => !r.pass) };
