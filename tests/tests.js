// Tiny test harness for Golf Caddie's pure logic. No libraries.
import * as geo from '../js/geo.js';
import * as cd from '../js/caddie.js';
import { normalizeCourse } from '../js/course.js';
import * as mod from '../js/course.js';
import * as round from '../js/round.js';
import { store } from '../js/store.js';
import { makeSurface, slopeField } from '../js/greenread.js';
import { greenMapSvg } from '../js/greenmap.js';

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

section('caddie.js · 3 Iron and 4 Iron, bag migration');
safe('3i/4i', () => {
  const ids = cd.DEFAULT_BAG.map((c) => c.id);
  const get = (bag, id) => bag.find((c) => c.id === id);
  eq('default bag has 15 clubs', ids.length, 15);
  eq('3i sits between 5w and 4h; 4i between 4h and 5i', ids.join(','), 'dr,3w,5w,3i,4h,4i,5i,6i,7i,8i,9i,pw,gw,sw,lw');
  const carries = cd.DEFAULT_BAG.map((c) => c.carry);
  check('default carries run longest to shortest, no ties', carries.every((v, i) => i === 0 || v < carries[i - 1]), carries.join(','));
  eq('3 Iron default: 180, off', [get(cd.DEFAULT_BAG, '3i').carry, get(cd.DEFAULT_BAG, '3i').on], [180, false]);
  eq('4 Iron default: 170, off', [get(cd.DEFAULT_BAG, '4i').carry, get(cd.DEFAULT_BAG, '4i').on], [170, false]);
  eq('shortName 3 Iron → 3i, 4 Iron → 4i', [cd.shortName('3 Iron'), cd.shortName('4 Iron')], ['3i', '4i']);

  // Before/after for club pick. "Before" = the bag as it was (same list without 3i/4i).
  // With 3i/4i off, every target from 20 to 260 gives exactly the same pick, alt and note.
  const before = cd.DEFAULT_BAG.filter((c) => c.id !== '3i' && c.id !== '4i');
  let diffs = 0;
  for (let t = 20; t <= 260; t++) {
    const a = cd.pickClub(before, t), b = cd.pickClub(cd.DEFAULT_BAG, t);
    if (JSON.stringify([a.club.id, a.alt && a.alt.id, a.kind, a.note]) !== JSON.stringify([b.club.id, b.alt && b.alt.id, b.kind, b.note])) diffs++;
  }
  eq('3i/4i off: club picks for 20-260 yds are unchanged', diffs, 0);
  // Hand check, 170 yds. Before: 4 Hybrid (175) and 5 Iron (165) are both 5 away, the longer one wins the tie:
  // "4 Hybrid, or 5 Iron", gap 5 so "Smooth swing". After turning 4 Iron on (170): exact, full swing, no alternative.
  const on = (id) => cd.DEFAULT_BAG.map((c) => (c.id === id ? { ...c, on: true } : { ...c }));
  let p = cd.pickClub(before, 170);
  eq('170 before: 4 Hybrid or 5 Iron', [p.club.name, p.alt && p.alt.name, p.note], ['4 Hybrid', '5 Iron', 'Smooth swing, it goes a little past.']);
  p = cd.pickClub(on('4i'), 170);
  eq('170 with 4 Iron on: 4 Iron, full swing', [p.club.name, p.alt, p.note], ['4 Iron', null, 'Full swing.']);
  // 180 yds. Before: 4 Hybrid (175) is 5 short, 3 Wood is 20 away so no alternative. After 3 Iron on (180): exact.
  p = cd.pickClub(before, 180);
  eq('180 before: 4 Hybrid, may come up short', [p.club.name, p.alt, p.note], ['4 Hybrid', null, 'Full swing, it may come up a touch short.']);
  p = cd.pickClub(on('3i'), 180);
  eq('180 with 3 Iron on: 3 Iron, full swing', [p.club.name, p.alt, p.note], ['3 Iron', null, 'Full swing.']);

  // Migration: a bag saved before 3i/4i existed, with the player's own settings.
  const old = before.map((c) => ({ ...c }));
  get(old, 'dr').carry = 250; get(old, '7i').on = false; get(old, '5w').on = true; get(old, '5w').carry = 190; get(old, 'sw').carry = 91;
  const m = cd.mergeBag(old);
  eq('migrated bag: all 15 clubs in default order', m.map((c) => c.id).join(','), ids.join(','));
  eq('migrated: 3i and 4i added OFF with default carries', [get(m, '3i').on, get(m, '3i').carry, get(m, '4i').on, get(m, '4i').carry], [false, 180, false, 170]);
  eq('migrated: custom Driver 250 kept', get(m, 'dr').carry, 250);
  eq('migrated: 7 Iron stays off', get(m, '7i').on, false);
  eq('migrated: 5 Wood on at 190 kept', [get(m, '5w').on, get(m, '5w').carry], [true, 190]);
  eq('migrated: Sand Wedge 91 kept', get(m, 'sw').carry, 91);
  eq('migrated: every other club unchanged', m.filter((c) => !['3i', '4i'].includes(c.id)).map((c) => [c.id, c.carry, c.on]), old.map((c) => [c.id, c.carry, c.on]));
  eq('migration is repeatable (merge of a merge = same)', cd.mergeBag(m), m);
  eq('a new bag that already has 3i on keeps it on', get(cd.mergeBag(m.map((c) => (c.id === '3i' ? { ...c, on: true, carry: 184 } : c))), '3i'), { id: '3i', name: '3 Iron', carry: 184, on: true });
  eq('mergeBag does not touch the default list', get(cd.DEFAULT_BAG, '7i').on, true);

  // Corrupt or partial saved data never crashes and never leaves a hole.
  for (const [label, bad] of [['null', null], ['text', 'junk'], ['number', 7], ['object', { a: 1 }], ['empty list', []], ['junk entries', [null, 5, 'x', {}, { id: 3 }, [1]]]]) {
    eq(`saved bag ${label} → plain defaults`, cd.mergeBag(bad), cd.DEFAULT_BAG);
  }
  const part = cd.mergeBag([null, { id: '7i', carry: 150, on: true }, 'x']);
  eq('partial bag: 7 Iron kept at 150', [get(part, '7i').carry, get(part, '7i').on], [150, true]);
  eq('partial bag: still 15 clubs', part.length, 15);
  eq('partial bag: clubs it never had come in off', part.filter((c) => c.on).map((c) => c.id), ['7i']);
  for (const [label, v] of [['blank', ''], ['zero', 0], ['negative', -20], ['null', null], ['missing', undefined], ['text', 'far'], ['NaN', NaN], ['Infinity', Infinity]]) {
    const r = cd.mergeBag([{ id: '7i', carry: v, on: true }]);
    eq(`7 Iron carry ${label} → typical 145, still on`, [get(r, '7i').carry, get(r, '7i').on], [145, true]);
  }
  // A carry over 400 yds is junk (the bag screen's own limit): back to the typical 145. 400 itself is kept.
  for (const [label, v] of [['1,000,000,000', 1e9], ['401', 401], ['"1e9" as text', '1e9']]) {
    const r = cd.mergeBag([{ id: '7i', carry: v, on: true }]);
    eq(`7 Iron carry ${label} → typical 145, still on`, [get(r, '7i').carry, get(r, '7i').on], [145, true]);
  }
  eq('7 Iron carry 400 is kept (the limit itself)', get(cd.mergeBag([{ id: '7i', carry: 400, on: true }]), '7i').carry, 400);
  eq('carry "152" as text → 152', get(cd.mergeBag([{ id: '7i', carry: '152', on: true }]), '7i').carry, 152);
  eq('on/off that is not true/false → default for that club', get(cd.mergeBag([{ id: '7i', carry: 150, on: 'yes' }]), '7i').on, true);

  // Club pick never crashes, never picks an off club or one with no distance.
  const odd = [null, { id: 'a', name: 'Zero', carry: 0, on: true }, { id: 'b', name: 'Blank', carry: '', on: true }, { id: 'c', name: 'Nope', carry: null, on: true },
    { id: 'd', name: 'Text', carry: 'abc', on: true }, { id: 'e', name: 'NaN', carry: NaN, on: true }, { id: 'f', name: 'Off', carry: 150, on: false },
    { id: 'g', name: 'Good', carry: '150', on: true }, { id: 'h', name: 'Neg', carry: -5, on: true }];
  p = cd.pickClub(odd, 150);
  eq('only the club that is on and has a distance is picked', [p.club.name, p.club.carry, p.kind], ['Good', 150, 'normal']);
  eq('all clubs without a distance → null', cd.pickClub(odd.filter((c) => c && c.id !== 'g'), 150), null);
  eq('not-a-list bag → null', [cd.pickClub('x', 150), cd.pickClub({}, 150), cd.pickClub(undefined, 150)], [null, null, null]);
  eq('bad targets → null, no crash', [cd.pickClub(cd.DEFAULT_BAG, NaN), cd.pickClub(cd.DEFAULT_BAG, -5), cd.pickClub(cd.DEFAULT_BAG, undefined), cd.pickClub(cd.DEFAULT_BAG, null)], [null, null, null, null]);
  p = cd.pickClub(cd.DEFAULT_BAG.map((c) => (c.id === '3i' || c.id === '4i' ? { ...c, on: true } : c)), 250);
  eq('nothing reaches (250): says out of reach with the longest club', [p.kind, p.club.name, p.note], ['long', 'Driver', 'Out of reach. Your longest club carries 220.']);
  // 30 yds, shortest on club is Sand Wedge 85: 30/85 = 35.3% → nearest 5 = 35%.
  p = cd.pickClub(cd.DEFAULT_BAG, 30);
  eq('nothing short enough (30): partial swing of the shortest club', [p.kind, p.club.name, p.note], ['short', 'Sand Wedge', 'Partial swing, about 35% of a full Sand Wedge.']);
  eq('1 club on: still picks it', cd.pickClub(cd.DEFAULT_BAG.map((c) => ({ ...c, on: c.id === '4i' })), 168).club.name, '4 Iron');

  // The saved bag on the phone (real localStorage): old bag in, merged bag out; broken text in, defaults out.
  const KEY = 'gc.bag'; let keep = null;
  try { keep = localStorage.getItem(KEY); } catch { keep = null; }
  try {
    localStorage.setItem(KEY, JSON.stringify(old));
    let sb = store.bag();
    eq('store: old saved bag gets 3i/4i off, custom kept', [sb.length, get(sb, '3i').on, get(sb, '4i').on, get(sb, 'dr').carry, get(sb, '5w').on], [15, false, false, 250, true]);
    localStorage.setItem(KEY, '{not json');
    eq('store: broken saved text → defaults', store.bag(), cd.DEFAULT_BAG);
    localStorage.setItem(KEY, JSON.stringify([{ id: '7i', carry: 'x', on: true }, null]));
    eq('store: partial saved bag → repaired', get(store.bag(), '7i').carry, 145);
    store.saveBag(on('3i')); sb = store.bag();
    eq('store: 3 Iron switched on is saved and comes back on', [get(sb, '3i').on, get(sb, '3i').carry], [true, 180]);
    eq('store: reset gives defaults (3i/4i off)', store.resetBag(), cd.DEFAULT_BAG);
  } finally {
    try { if (keep == null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, keep); } catch { /* ignore */ }
  }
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
    // The saved pin only changes WHERE we measure to. Front / middle / back stay on the green; the same pin always gives the same numbers.
    const withPin = round.holeModel({ ...base, pin });
    const noPin = round.holeModel(base);
    eq('pin set: front / middle / back are the same as with no pin', [withPin.front, withPin.center, withPin.back], [noPin.front, noPin.center, noPin.back]);
    eq('pin set: yards to the pin are the straight GPS yards to that spot', withPin.raw, Math.round(geo.distanceYd(spot, pin)));
    eq('pin set: plays-like is built on the pin yards (no weather → equal)', withPin.plays, withPin.raw);
    eq('saved pin handed back later gives the identical model', round.holeModel({ ...base, pin: [...pin] }), withPin);
    eq('unmapped hole', round.holeModel({ ...base, hole: { ...h, green: null } }).empty, 'unmapped');
    eq('no position', round.holeModel({ ...base, player: null }).empty, 'no-position');
  } catch (e) { check('round tests (threw)', false, String(e && e.stack || e)); }
}
await roundTests();

// ---------- Learn my club distances, and the pin saved per hole ----------
function learnTests() {
  section('Learn my club distances');
  try {
    const A = [35.17, -80.91];
    const out = (y, b = 90) => geo.destination(A, b, y / 1.0936); // a spot y yards from A (1 yd = 1/1.0936 m)
    const J = (y, a = 5, b = 5, extra = {}) => cd.judgeShot({ from: A, to: out(y), fromAccM: a, toAccM: b, ...extra });

    // --- judging one shot ---
    let j = J(150);
    eq('150 yds, good GPS → counted as 150', [j.ok, j.yd], [true, 150]);
    eq('judgeShot rounds to whole yards (150.4 → 150)', J(150.4).yd, 150);
    eq('straight-line, any direction: 150 yds north → 150', cd.judgeShot({ from: A, to: out(150, 0), fromAccM: 5, toAccM: 5 }).yd, 150);
    eq('under 20 yds → ignored (too-short)', [J(15).ok, J(15).why], [false, 'too-short']);
    eq('exactly ~20 yds is kept', J(21).ok, true);
    eq('over 350 yds → ignored (too-long)', [J(360).ok, J(360).why], [false, 'too-long']);
    eq('345 yds is kept', J(345).ok, true);
    eq('GPS 15 m on both ends is fine', J(150, 15, 15).ok, true);
    eq('GPS 15.5 m at the start → ignored (gps)', [J(150, 15.5, 5).ok, J(150, 15.5, 5).why], [false, 'gps']);
    eq('GPS 20 m at the end → ignored (gps)', J(150, 5, 20).why, 'gps');
    eq('unknown GPS accuracy (null / NaN / missing) → ignored', [J(150, null, 5).why, J(150, 5, NaN).why, cd.judgeShot({ from: A, to: out(150), toAccM: 5 }).why], ['gps', 'gps', 'gps']);
    eq('no end GPS → ignored (no-gps)', cd.judgeShot({ from: A, to: null, fromAccM: 5, toAccM: 5 }).why, 'no-gps');
    eq('no start GPS → ignored (no-gps)', cd.judgeShot({ from: null, to: A, fromAccM: 5, toAccM: 5 }).why, 'no-gps');
    eq('junk points → ignored, no crash', [cd.judgeShot({ from: [NaN, 1], to: A }).why, cd.judgeShot({ from: 'x', to: 5 }).why, cd.judgeShot({}).why], ['no-gps', 'no-gps', 'no-gps']);
    eq('a mark 39 min old still counts', J(150, 5, 5, { fromAt: 0, toAt: 39 * 60000 }).ok, true);
    eq('a mark 41 min old is forgotten (stale)', J(150, 5, 5, { fromAt: 0, toAt: 41 * 60000 }).why, 'stale');
    eq('every ignored shot has a plain-words reason', ['too-short', 'too-long', 'gps', 'stale'].every((w) => typeof [J(15), J(360), J(150, 20), J(150, 5, 5, { fromAt: 0, toAt: 9e6 })].find((x) => x.why === w).say === 'string'), true);

    // --- which clubs can be learned ---
    eq('7 Iron is learnable', cd.isLearnable({ id: '7i', name: '7 Iron' }), true);
    eq('putter (by id) is not', cd.isLearnable({ id: 'pt', name: 'Whatever' }), false);
    eq('putter (by name) is not', cd.isLearnable({ id: 'x1', name: 'Putter' }), false);
    eq('junk clubs are not', [cd.isLearnable(null), cd.isLearnable({}), cd.isLearnable({ id: 5 }), cd.isLearnable('7i')], [false, false, false, false]);

    // --- keeping the last 10 ---
    let list = [];
    for (let i = 0; i < 12; i++) list = cd.addShot(list, 100 + i, 1000 + i); // 100..111
    eq('12 shots added → only the newest 10 kept', [list.length, list[0].yd, list[9].yd], [10, 102, 111]);
    eq('addShot does not change the list it was given', (() => { const l = [{ yd: 100, at: 1 }]; cd.addShot(l, 110, 2); return l.length; })(), 1);
    eq('addShot on junk starts a fresh list', cd.addShot('junk', 120, 5), [{ yd: 120, at: 5 }]);
    eq('addShot ignores an out-of-range yardage', cd.addShot([], 500, 5), []);
    eq('cleanShots drops junk, keeps good', cd.cleanShots({ '7i': [{ yd: 150, at: 1 }, { yd: 'x' }, null, { yd: 9 }, 148], dr: 'no', pw: [] }), { '7i': [{ yd: 150, at: 1 }, { yd: 148, at: 0 }] });
    eq('cleanShots on junk → {}', [cd.cleanShots(null), cd.cleanShots([]), cd.cleanShots('x'), cd.cleanShots(7)], [{}, {}, {}, {}]);

    // --- the learned carry (trimmed average) ---
    const yds = (...v) => v.map((y) => ({ yd: y, at: 0 }));
    eq('0, 1 and 2 shots → nothing to show', [cd.learnedCarry([]), cd.learnedCarry(yds(150)), cd.learnedCarry(yds(150, 160))], [null, null, null]);
    // 3 shots: no trimming. (140 + 150 + 160) / 3 = 150
    eq('3 shots → plain average 150', cd.learnedCarry(yds(140, 150, 160)), { carry: 150, n: 3, used: 3 });
    // 5 shots: still no trimming. (100 + 140 + 150 + 160 + 200) / 5 = 150
    eq('5 shots → plain average 150 (no trimming below 6)', cd.learnedCarry(yds(100, 140, 150, 160, 200)), { carry: 150, n: 5, used: 5 });
    // 6 shots sorted 140,148,150,151,152,160 → drop 2 lowest + 2 highest → 150,151 → 150.5 → rounds to 151
    eq('6 shots → drop 2 highest + 2 lowest → 151', cd.learnedCarry(yds(150, 152, 148, 160, 140, 151)), { carry: 151, n: 6, used: 2 });
    // 10 shots sorted 100,140,142,145,148,150,152,155,158,200 → keep 142..155 → (142+145+148+150+152+155)/6 = 892/6 = 148.67 → 149
    eq('10 shots with a mishit 100 and a flyer 200 → 149', cd.learnedCarry(yds(100, 140, 142, 145, 148, 150, 152, 155, 158, 200)), { carry: 149, n: 10, used: 6 });
    eq('order of the shots does not matter', cd.learnedCarry(yds(200, 158, 100, 155, 140, 152, 142, 150, 145, 148)).carry, 149);
    eq('11+ shots: only the newest 10 count', cd.learnedCarry([...yds(300, 300), ...yds(100, 140, 142, 145, 148, 150, 152, 155, 158, 200)].slice(0)).n, 10);
    eq('numbers saved as plain numbers (old format) still work', cd.learnedCarry([140, 150, 160]).carry, 150);
    eq('junk list → null, no crash', [cd.learnedCarry(null), cd.learnedCarry('x'), cd.learnedCarry([null, 'a', {}])], [null, null, null]);

    // --- the My Bag rows ---
    const bag = cd.DEFAULT_BAG.map((c) => ({ ...c }));
    const bagBefore = JSON.stringify(bag);
    const pickBefore = cd.pickClub(bag, 150);
    const shots = { '7i': yds(150, 152, 148), pw: yds(110, 112), zz: yds(100, 100, 100, 100) /* club not in the bag */, '5w': yds(190, 190, 190) /* switched off */ };
    const rows = cd.learnSummary(bag, shots);
    const row = (id) => rows.find((r) => r.id === id);
    eq('one row per club in the bag (15), unknown club ignored', [rows.length, !!row('zz')], [15, false]);
    // 7 Iron typed 145; shots 150,152,148 → 150; 150 - 145 = +5
    eq('7 Iron: learned 150, typed 145, +5, can use', [row('7i').learned, row('7i').typed, row('7i').diff, row('7i').canUse, row('7i').n], [150, 145, 5, true, 3]);
    eq('shots listed newest first', row('7i').shots.map((s) => s.yd), [148, 152, 150]);
    eq('PW: only 2 shots → no learned value, cannot use', [row('pw').learned, row('pw').diff, row('pw').canUse, row('pw').n], [null, null, false, 2]);
    eq('club with no shots: empty row', [row('dr').n, row('dr').learned, row('dr').canUse], [0, null, false]);
    eq('a club that is switched off still shows its shots', [row('5w').on, row('5w').learned], [false, 190]);
    eq('learned equal to typed → nothing to apply', cd.learnSummary(bag.map((c) => (c.id === '7i' ? { ...c, carry: 150 } : c)), shots).find((r) => r.id === '7i').canUse, false);
    eq('junk bag → no rows, no crash', [cd.learnSummary(null, shots), cd.learnSummary('x', null), cd.learnSummary([null, { id: 'pt', name: 'Putter' }], shots)], [[], [], []]);
    eq('learning never touches the bag', JSON.stringify(bag), bagBefore);
    eq('learning never changes the club pick (the caddie ignores your shots)', cd.pickClub(bag, 150), pickBefore);
    eq('tournament mode still has no club pick', round.holeModel({ hole: { green: { center: [35.1, -80.9], outline: null } }, player: [35.1, -80.91], pin: null, accM: 5, weather: null, dzFt: null, bag, settings: { tournament: true } }).pick, undefined);
  } catch (e) { check('learn tests (threw)', false, String(e && e.stack || e)); }

  // --- what is saved on the phone (real localStorage) ---
  section('Saved shots, marks and pins');
  const keys = ['gc.shots', 'gc.mark', 'gc.pins.t1'];
  const kept = keys.map((k) => { try { return localStorage.getItem(k); } catch { return null; } });
  const origSet = Storage.prototype.setItem, origGet = Storage.prototype.getItem;
  try {
    const ls = localStorage;
    const day = (() => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; })();
    keys.forEach((k) => ls.removeItem(k));
    eq('fresh phone: no shots, no mark, no pins', [store.shots(), store.mark(), store.pins('t1')], [{}, null, {}]);

    // shots
    const many = Array.from({ length: 12 }, (_, i) => ({ yd: 100 + i, at: i }));
    eq('saving shots reports success', store.saveShots({ '7i': many }), true);
    eq('12 saved → newest 10 come back', [store.shots()['7i'].length, store.shots()['7i'][0].yd], [10, 102]);
    ls.setItem('gc.shots', '{broken');
    eq('broken saved shots text → {}', store.shots(), {});
    ls.setItem('gc.shots', JSON.stringify({ '7i': [{ yd: 150, at: 1 }, { yd: -5 }, 'x'], dr: 'no' }));
    eq('half-broken saved shots → good ones kept', store.shots(), { '7i': [{ yd: 150, at: 1 }] });
    ls.setItem('gc.shots', JSON.stringify([1, 2, 3]));
    eq('saved shots in the wrong shape (a list) → {}', store.shots(), {});

    // the open mark
    const mk = { clubId: '7i', courseId: 'c1', holeIdx: 3, from: [35.1, -80.9], accM: 6, at: 1234 };
    eq('mark saves and comes back', [store.saveMark(mk), store.mark()], [true, mk]);
    store.saveMark(null);
    eq('mark cleared', store.mark(), null);
    for (const [label, bad] of [['text', 'x'], ['missing spot', { ...mk, from: null }], ['no club', { ...mk, clubId: 5 }], ['NaN accuracy', { ...mk, accM: 'a' }], ['broken hole', { ...mk, holeIdx: 1.5 }]]) {
      ls.setItem('gc.mark', JSON.stringify(bad));
      eq(`saved mark with ${label} → null`, store.mark(), null);
    }

    // pins (kept for today only)
    eq('save a pin → comes back today', [store.savePin('t1', 4, [35.1, -80.9]), store.pins('t1')], [true, { 4: [35.1, -80.9] }]);
    store.savePin('t1', 7, [35.2, -80.8]);
    store.savePin('t1', 4, null);
    eq('reset one pin leaves the others', store.pins('t1'), { 7: [35.2, -80.8] });
    ls.setItem('gc.pins.t1', JSON.stringify({ day: '2001-1-1', spots: { 4: [35.1, -80.9] } }));
    eq('pins from another day are gone', store.pins('t1'), {});
    ls.setItem('gc.pins.t1', JSON.stringify({ day, spots: { 1: [35.1, -80.9], 2: 'x', 3: [1], 4: [NaN, 1], 5: null } }));
    eq('junk pin entries skipped, the good one kept', store.pins('t1'), { 1: [35.1, -80.9] });
    for (const [label, bad] of [['a list', { day, spots: [1] }], ['no spots', { day }], ['text', 'x'], ['null', null]]) {
      ls.setItem('gc.pins.t1', JSON.stringify(bad));
      eq(`saved pins as ${label} → {}`, store.pins('t1'), {});
    }
    store.savePin('t1', 2, [35.1, -80.9]); store.clearPins('t1');
    eq('clearPins (new round) empties the course', store.pins('t1'), {});

    // full storage / private browsing: nothing throws, saves say "no", reads give empty
    Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); };
    eq('storage full: saveShots / saveMark / savePin return false, no crash', [store.saveShots({ '7i': many }), store.saveMark(mk), store.savePin('t1', 1, [35.1, -80.9])], [false, false, false]);
    Storage.prototype.setItem = origSet;
    Storage.prototype.getItem = () => { throw new Error('SecurityError'); };
    eq('storage blocked: reads give empty answers', [store.shots(), store.mark(), store.pins('t1')], [{}, null, {}]);
  } catch (e) { check('saved-data tests (threw)', false, String(e && e.stack || e)); }
  finally {
    Storage.prototype.setItem = origSet; Storage.prototype.getItem = origGet;
    keys.forEach((k, i) => { try { if (kept[i] == null) localStorage.removeItem(k); else localStorage.setItem(k, kept[i]); } catch { /* ignore */ } });
  }

  section('Pin saved per hole');
  try {
    const holes = [{ green: { center: [35.1, -80.9] } }, { green: null }, { green: { center: [35.2, -80.8] } }];
    const near10 = geo.destination([35.1, -80.9], 0, 10), far100 = geo.destination([35.2, -80.8], 0, 100);
    eq('pin 10 m from its green is kept', round.keepPinsOnGreens(holes, { 0: near10 }), { 0: near10 });
    eq('pin 100 m from its green is dropped (green was re-mapped)', round.keepPinsOnGreens(holes, { 2: far100 }), {});
    eq('pin on a hole with no green / no such hole is dropped', round.keepPinsOnGreens(holes, { 1: near10, 9: near10 }), {});
    eq('junk pins and junk input → {}, no crash', [round.keepPinsOnGreens(holes, { 0: 'x', 2: [NaN, 1] }), round.keepPinsOnGreens(null, { 0: near10 }), round.keepPinsOnGreens(holes, null)], [{}, {}, {}]);
  } catch (e) { check('pin tests (threw)', false, String(e && e.stack || e)); }

  // pinCount: what the Play screen uses to show "Clear every pin I set today"
  section('Pin count');
  safe('pin count', () => {
    const a = [35.1, -80.9];
    eq('no pins -> 0', [round.countPins({}), round.countPins(null), round.countPins(undefined)], [0, 0, 0]);
    eq('two pins on two holes -> 2', round.countPins({ 0: a, 5: a }), 2);
    eq('junk entries are not counted', round.countPins({ 0: a, 1: 'x', 2: [NaN, 1], 3: [1], 4: null }), 1);
  });

  // Green & putt in Tournament mode is distance only (Rule 4.3).
  // Fixture: a 20 m x 20 m green, 1 m cells, tilted 3% (3 cm per meter) rising to the east. Pin in the middle, ball 6 m south.
  // By hand: a 3% cross slope on a 6 m putt makes the ball break a lot more than 1.5 in, so aimIn is far from 0 with slope on.
  section('Green & putt: Tournament mode is distance only');
  safe('tournament green', () => {
    const C = [35.045, -80.858];
    const cm = Array.from({ length: 20 }, () => Array.from({ length: 20 }, (_, c) => c * 3));
    const mk = (dx, dy) => geo.fromLocal(C, [dx, dy]);
    const sw = mk(-10, -10), ne = mk(10, 10);
    const surf = makeSurface({ s: sw[0], w: sw[1], n: ne[0], e: ne[1], rows: 20, cols: 20, cm });
    const outline = [[-10, -10], [10, -10], [10, 10], [-10, 10]].map(([x, y]) => mk(x, y));
    const sf = { s: surf, field: slopeField(surf, outline, 3) };
    const green = { center: C, outline };
    const pin = C, ball = mk(0, -6);
    const draw = (gr) => greenMapSvg({ green, surface: gr.surface, field: gr.field, viewFrom: mk(0, -40), pin, ball, path: gr.path, aim: gr.aim, mode: 'pin' });

    const on = round.greenReading({ tournament: false, sf, ball, pin, stimp: 10, breakPct: 100 });
    check('control (tournament off): slope is on', on.hasSlope && on.field.length > 0 && Math.abs(on.read.aimIn) > 3 && on.aim && on.path.length > 1, `aimIn ${on.read && on.read.aimIn}, field ${on.field && on.field.length}`);
    const onSvg = draw(on);
    check('control: map has shading, arrows, putt line and aim line', ['gm-shade', 'gm-arrow', 'gm-putt', 'gm-aimline'].every((k) => onSvg.includes(k)));

    const t = round.greenReading({ tournament: true, sf, ball, pin, stimp: 10, breakPct: 100 });
    eq('tournament: no surface, no arrows, no putt line, no aim point, hasSlope false', [t.surface, t.field, t.path, t.aim, t.hasSlope], [null, null, null, null, false]);
    eq('tournament: break and aim are zero (nothing to show)', [t.read.aimIn, t.read.elevIn, t.read.breakWord, t.read.holeSlopePct], [0, 0, 'Straight', null]);
    near('tournament: the putt length is still the plain straight-line distance (6 m = 19.7 ft)', t.read.distFt, 6 * 3.28084, 0.05);
    near('tournament: plays-like = plain distance (no slope adjustment)', t.read.playsLikeFt, t.read.distFt, 1e-9);
    const tSvg = draw(t);
    check('tournament: map has no shading, arrows, putt line or aim line', ['gm-shade', 'gm-arrow', 'gm-putt', 'gm-aimline', 'gm-aim'].every((k) => !tSvg.includes(k)));
    check('tournament: map still shows the green, flag and ball', ['gm-green', 'g-flag', 'gm-ball'].every((k) => tSvg.includes(k)));
    eq('tournament, no ball yet: read is null', round.greenReading({ tournament: true, sf, ball: null, pin }).read, null);
    eq('tournament ignores break strength and green speed', round.greenReading({ tournament: true, sf, ball, pin, stimp: 13, breakPct: 150 }).read, t.read);
    const off = round.greenReading({ tournament: true, sf: null, ball, pin });
    eq('tournament on a green with no slope map: same distance-only answer', [off.hasSlope, off.read.aimIn], [false, 0]);
  });
}
learnTests();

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
