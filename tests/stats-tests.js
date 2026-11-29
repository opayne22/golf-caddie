// Self-checks for your own scorecard, stats, handicap math (World Handicap System) and the Free/Pro plan switch.
// Expected numbers are worked out by hand in the comments.
import * as R from '../js/scorecard.js';
import * as P from '../js/plan.js';
import * as A from '../js/aerial.js';

const results = [];
let group = 'misc';
const section = (n) => { group = n; };
const check = (name, cond, detail = '') => results.push({ group, name, pass: !!cond, detail });
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const safe = (name, fn) => { try { fn(); } catch (e) { check(`${name} (threw)`, false, String(e && e.stack || e)); } };
const throws = (name, fn) => { try { fn(); check(name, false, 'did not throw'); } catch { check(name, true); } };

const PARS = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]; // par 72
let clock = Date.UTC(2026, 9, 1, 15);
function played(scores, { rating = 70.8, slope = 127, putts = 2, fw = 'hit', pars = PARS } = {}) {
  let r = R.newRound({ courseId: 'c', courseName: 'Test', pars, rating, slope, date: new Date(clock += 86400000) });
  scores.forEach((s, i) => { r = R.setHole(r, i + 1, { s, putts: Math.min(putts, s), fw }); });
  return { ...r, finished: true };
}
const bogeyGolf = () => played(PARS.map((p) => p + 1)); // 90

section('Scorecard: entering holes');
safe('entry', () => {
  let r = R.newRound({ courseId: 'c', courseName: 'Test', pars: PARS, rating: 70.8, slope: 127 });
  eq('a new round starts empty', [r.holesCount, Object.keys(r.holes).length, r.finished], [18, 0, false]);
  r = R.setHole(r, 3, { s: 3, putts: 1, fw: 'hit' });
  eq('fairway is ignored on a par 3', r.holes[3].fw, null);
  r = R.setHole(r, 1, { s: 5, putts: 9, pen: 1, fw: 'left' });
  eq('putts can\'t be more than the score', r.holes[1].putts, 5);
  throws('a score of 0 is refused', () => R.setHole(r, 2, { s: 0 }));
  throws('hole 19 is refused', () => R.setHole(r, 19, { s: 4 }));
  throws('a fraction is refused', () => R.setHole(r, 2, { s: 4.5 }));
  const bad = R.newRound({ courseId: 'c', courseName: 'T', pars: [4, 7, 0], rating: 200, slope: 10 });
  eq('silly pars become 4, silly rating/slope become unknown', [bad.pars, bad.rating, bad.slope], [[4, 4, 4], null, null]);
  const cleared = R.clearHole(r, 1);
  eq('a hole can be cleared', cleared.holes[1], undefined);
  eq('…without changing the original', r.holes[1].s, 5);
});

section('Scorecard: round totals (missing holes are skipped)');
safe('totals', () => {
  let r = R.newRound({ courseId: 'c', courseName: 'T', pars: PARS });
  r = R.setHole(r, 1, { s: 4, putts: 2, fw: 'hit' });   // par 4: on in 2 → GIR
  r = R.setHole(r, 2, { s: 4, putts: 1, fw: 'right' }); // on in 3 → missed GIR, made par → scramble
  r = R.setHole(r, 3, { s: 5, putts: 3 });               // par 3 double, on in 2 → missed GIR, failed scramble, 3-putt
  r = R.setHole(r, 4, { s: 4, putts: 1, fw: 'hit' });   // par 5 birdie, on in 3 → GIR
  r = R.setHole(r, 6, { s: 6, pen: 1, fw: 'left' });     // no putts entered: not used for GIR
  const t = R.roundTotals(r);
  eq('holes played, strokes, to par', [t.holes, t.complete, t.strokes, t.par, t.toPar], [5, false, 23, 20, 3]);
  eq('putts only from holes with putts entered', [t.putts, t.puttHoles, t.threePutts], [7, 4, 1]);
  eq('fairways 2 of 4', [t.fwHit, t.fwTries], [2, 4]);
  eq('greens in regulation 2 of 4', [t.gir, t.girKnown], [2, 4]);
  eq('scrambling 1 of 2', [t.scrambles, t.scrambleTries], [1, 2]);
  eq('score types', t.kinds, { eagle: 0, birdie: 1, par: 2, bogey: 0, double: 2 });
  eq('penalties', t.pen, 1);
});

section('Handicap (World Handicap System)');
safe('handicap', () => {
  eq('strokes on holes: 20 handicap = 1 everywhere + 1 more on the 2 hardest', R.strokesOnHoles(20, 18).reduce((a, b) => a + b, 0), 20);
  eq('…hardest hole (SI 1, hole 1 by default) gets 2', R.strokesOnHoles(20, 18)[0], 2);
  eq('plus 2 gives strokes back on the two easiest holes', R.strokesOnHoles(-2, 18).filter((x) => x < 0).length, 2);
  eq('course handicap: 10.0 index, slope 127, rating 70.8, par 72 → 10', R.courseHandicap(10, 127, 70.8, 72), 10);
  eq('course handicap needs rating and slope', R.courseHandicap(10, null, 70.8, 72), null);
  // 90 on a 70.8/127 course: (113/127) × (90 − 70.8) = 17.08 → 17.1
  eq('differential for a 90 on a 70.8/127 course', R.differential(bogeyGolf(), null).value, 17.1);
  const blowup = played(PARS.map((p, i) => (i === 0 ? 12 : p)));
  eq('no index yet: a 12 on a par 4 counts as 9 (par + 5)', R.adjustedGross(blowup, null), 72 + 5);
  // Index 10 at rating 72 / slope 113 → course handicap 10 → strokes on SI 1–10 (holes 1,3,5,7,9,11,13,15,17,2).
  const blow2 = played(PARS.map((p, i) => (i === 0 || i === 1 ? p + 6 : p)), { rating: 72, slope: 113 });
  eq('with an index: net double bogey caps hole 1 (stroke hole) at par+3 and hole 2 at par+3', R.adjustedGross(blow2, 10), 72 + 3 + 3);
  const blow3 = played(PARS.map((p, i) => (i === 5 ? p + 6 : p)), { rating: 72, slope: 113 });
  eq('…and a hole with no stroke (hole 6 is SI 11) at par+2', R.adjustedGross(blow3, 10), 72 + 2);
  eq('index from 3 rounds: lowest 1 minus 2', R.indexFrom([10, 12, 14]), 8);
  eq('index from 6 rounds: average of lowest 2, minus 1', R.indexFrom([10, 11, 12, 13, 14, 15]), 9.5);
  eq('index from 20 rounds: average of lowest 8', R.indexFrom(Array.from({ length: 20 }, (_, i) => i + 1)), 4.5);
  eq('index needs 3 rounds', R.indexFrom([10, 11]), null);
  eq('index is capped at 54', R.indexFrom([80, 90, 100]), 54);
  const two = R.handicapIndex([bogeyGolf(), bogeyGolf()]);
  eq('2 rounds → no index yet, 1 more needed', [two.index, two.needed], [null, 1]);
  const three = R.handicapIndex([bogeyGolf(), bogeyGolf(), bogeyGolf()]);
  eq('3 rounds of 90 → 17.1 − 2 = 15.1', three.index, 15.1);
  const nine = played(PARS.slice(0, 9).map((p) => p + 1), { pars: PARS.slice(0, 9) });
  eq('9-hole rounds don\'t count toward the index (yet)', R.handicapIndex([bogeyGolf(), bogeyGolf(), nine]).counted, 2);
  const unknown = played(PARS.map((p) => p + 1), { rating: null, slope: null });
  const d = R.differential(unknown, null);
  eq('unknown rating/slope: uses par and 113, marked estimated', [d.value, d.estimated], [18, true]);
  const unfinished = { ...bogeyGolf(), finished: false };
  eq('unfinished rounds don\'t count', R.handicapIndex([bogeyGolf(), bogeyGolf(), unfinished]).counted, 2);
});

section('Stats across rounds');
safe('stats', () => {
  const a = played(PARS.map((p) => p + 1), { putts: 2, fw: 'left' });  // 90, every hole on in par-1+... : s−putts = p−1 → missed GIR
  const b = played(PARS.map((p) => p), { putts: 2, fw: 'hit' });      // 72, every GIR
  const s = R.stats([b, a]);
  eq('rounds and average score', [s.rounds, s.avgScore, s.best], [2, 81, 72]);
  eq('putts per round', s.puttsPerRound, 36);
  eq('fairways: 14 of 28 = 50%, misses all left', [s.fairways, s.fwMiss.left, s.fwMiss.right], [50, 14, 0]);
  eq('greens in regulation 50%', s.gir, 50);
  eq('scrambling 0% (every missed green was a bogey)', s.scrambling, 0);
  eq('scoring by par: +0.5 on every hole type', s.byPar, { 3: 0.5, 4: 0.5, 5: 0.5 });
  eq('putts per green hit', s.puttsPerGir, 2);
  const empty = R.stats([]);
  eq('no rounds: stats are empty, not broken', [empty.rounds, empty.avgScore, empty.gir, empty.trend], [0, null, null, null]);
  const many = Array.from({ length: 10 }, (_, i) => played(PARS.map((p) => p + (i < 5 ? 1 : 0)))); // older 5 = 90, newest 5 = 72
  eq('trend: last 5 vs the 5 before (−18 = better)', R.stats(many.reverse()).trend, -18);
});

section('Free vs Pro (plan.js)');
safe('plan', () => {
  let settings = {};
  const fake = { settings: () => settings, saveSettings: (p) => { settings = { ...settings, ...p }; return settings; } };
  P.connectPlan(fake);
  eq('paywall is off for now', P.PAYWALL_ON, false);
  eq('with the paywall off, everyone gets Pro features', [P.can('playsLike'), P.can('greenRead'), P.isPro()], [true, true, true]);
  P.setPreview('free');
  eq('"Preview as Free" hides Pro features but keeps free ones', [P.can('playsLike'), P.can('moneyGames'), P.can('gps'), P.can('scorecard')], [false, false, true, true]);
  P.setPreview('pro');
  eq('"Preview as Pro" shows them again', P.can('playsLike'), true);
  P.setPreview(null);
  eq('unknown features are allowed (never lock someone out by mistake)', P.can('nope'), true);
  check('every feature has a plan and a label', Object.values(P.FEATURES).every((f) => ['free', 'pro'].includes(f.plan) && f.label.length > 10));
  check('prices make sense (yearly cheaper than 12 months)', P.PRICES.yearly < P.PRICES.monthly * 12);
});


section('Course pictures (aerial.js)');
safe('aerial', () => {
  eq('map pixel of 0°,0° at zoom 0 is the middle of the world tile', A.toPx([0, 0], 0).map(Math.round), [128, 128]);
  const green = { center: [35.0, -80.0], outline: [[35.0002, -80.0002], [35.0002, -79.9998], [34.9998, -79.9998], [34.9998, -80.0002]] };
  const north = A.aerialFrame({ tee: [34.996, -80.0], green }, { w: 390, h: 250, bottom: 70 });
  check('a hole played due north isn\'t turned', Math.abs(north.angle) < 1 || Math.abs(north.angle - 360) < 1, north.angle);
  check('zoom is a whole number between 12 and 19', Number.isInteger(north.z) && north.z >= 12 && north.z <= 19, north.z);
  check('in-between zoom stays between 1× and 1.5×', north.scale >= 1 && north.scale <= 1.5, north.scale);
  const east = A.aerialFrame({ tee: [35.0, -80.004], green }, { w: 390, h: 250 });
  check('a hole played due east is turned 90°', Math.abs(east.angle - 90) < 1, east.angle);
  eq('no green → no picture', A.aerialFrame({ tee: [35, -80], green: null }), null);
  const html = A.aerialHtml({ tee: [34.996, -80.0], green }, { h: 250, bottom: 70 });
  check('the picture uses Esri imagery tiles and credits Esri', html.includes('server.arcgisonline.com') && html.includes('Imagery © Esri'));
  const tiles = (html.match(/<img /g) || []).length;
  check(`a hole picture loads a sensible number of tiles (${tiles})`, tiles >= 4 && tiles <= 30, tiles);
  check('…and the green, line, tee and flag are drawn', /aer-green/.test(html) && /aer-line/.test(html) && /aer-tee/.test(html) && /aer-flag/.test(html));
  check('a course thumbnail is one tile', (A.courseThumb([35, -80]).match(/<img /g) || []).length === 1);
  eq('no center → no thumbnail', A.courseThumb(null), '');
});

const pass = results.filter((r) => r.pass).length, fail = results.length - pass;
const sEl = document.getElementById('summary');
sEl.textContent = fail ? `${fail} FAILED, ${pass} passed (of ${results.length})` : `All ${pass} stats tests passed`;
sEl.className = fail ? 'bad' : 'ok';
const groups = [...new Set(results.map((r) => r.group))];
document.getElementById('out').innerHTML = groups.map((g) => `<h2>${g}</h2><ul>` + results.filter((r) => r.group === g).map((r) =>
  `<li class="${r.pass ? 'pass' : 'fail'}">${r.pass ? '✓' : '✗'} ${r.name}${r.pass ? '' : `<pre>${String(r.detail).replace(/</g, '&lt;')}</pre>`}</li>`).join('') + '</ul>').join('');
window.__results = { pass, fail, failures: results.filter((r) => !r.pass) };
