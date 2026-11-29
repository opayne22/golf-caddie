// App controller: holds the current state, fetches data, and redraws the screen.

import { store } from './store.js';
import { startGps, stopGps, locateOnce } from './gps.js';
import { nearbyCourses, searchCourses, downloadCourse, weather, elevationQuick, elevationPrecise } from './services.js';
import { normalizeCourse, mappedCount } from './course.js';
import { holeModel, demoSpot } from './round.js';
import { greenSvg, tapToPin } from './green.js';
import { openMap, closeMap } from './map.js';
import { distanceM } from './geo.js';
import * as V from './views.js';
import * as Games from './game/ui.js';
import { loadHomeClub, builtinCourse, isBuiltin, greenData } from './club.js';
import { makeSurface, slopeField, readPutt, ballFromWalk, FT } from './greenread.js';
import { greenMapSvg, tapToSpot } from './greenmap.js';
import { createStepDetector, stepsToFeet, strideFromCalibration, startMotion } from './putt.js';
import { bearing } from './geo.js';
import * as VG from './views-green.js';
import * as SC from './scorecard.js';
import * as VS from './views-score.js';
import { connectPlan, can, currentPlan, setPreview } from './plan.js';

connectPlan(store);

const $ = (sel) => document.querySelector(sel);

const S = {
  view: 'play',
  settings: store.settings(),
  bag: store.bag(),
  course: null,
  holeIdx: 0,
  demo: false,
  pins: {},
  spot: null,               // a spot picked on the map, overrides GPS until cleared
  gps: { status: 'off', pos: null, accM: null },
  weather: { status: 'idle', data: null },
  elev: { status: 'idle', key: null, dzFt: null, source: null },
  whyOpen: false,
  sheet: null,              // 'holes' | 'map' | 'map-setup'
  search: { query: '', state: 'idle', results: [], error: '', last: null, label: '' },
  busy: null,               // full-screen loading message
  home: null,               // built-in home club (Raintree)
  mode: 'approach',         // 'approach' | 'green'
  autoGreen: {},            // holes where we've already switched to the green view automatically
  putt: { ball: null, src: null, walked: null, place: 'pin' },
  walk: { phase: 'ready', steps: 0, startPos: null, error: null, calibrating: false, calibFt: 30, result: null, gpsFt: null, stop: null },
  greenView: null,
  card: store.card(),       // your scorecard in progress (or null)
  entry: {},                // this hole's score before you press Save
  finish: null,             // round summary data while the finish sheet is open
};

const teeOf = (hole) => hole?.tees?.[S.settings.tee] || hole?.tee || null;

// ---------- Position ----------

function position(hole) {
  if (S.spot) return { kind: 'spot', pt: S.spot, accM: null, demo: S.demo };
  if (S.demo) {
    const d = demoSpot(hole);
    return d ? { kind: 'demo', pt: d, accM: 4 } : { kind: 'none' };
  }
  const g = S.gps;
  const ref = hole?.green?.center || S.course?.center;
  if (g.status === 'ok' && g.pos) {
    if (!ref || distanceM(g.pos, ref) < 3000) return { kind: 'gps', pt: g.pos, accM: g.accM };
    if (teeOf(hole)) return { kind: 'tee', pt: teeOf(hole), accM: null, why: 'far' };
    return { kind: 'none', why: 'far' };
  }
  const why = g.status === 'denied' || g.status === 'unavailable' ? 'denied' : 'waiting';
  if (teeOf(hole)) return { kind: 'tee', pt: teeOf(hole), accM: null, why };
  return { kind: 'none', why };
}

const currentHole = () => S.course?.holes[S.holeIdx] || null;
const currentPin = () => S.pins[S.holeIdx] || null;

// ---------- Data fetching ----------

let weatherRetry = null;
async function refreshWeather() {
  const c = S.course?.center || currentHole()?.green?.center;
  if (!c) return;
  clearTimeout(weatherRetry);
  S.weather = { ...S.weather, status: 'loading' };
  render();
  try {
    S.weather = { status: 'ok', data: await weather(c[0], c[1]) };
  } catch (e) {
    S.weather = { status: 'error', data: S.weather.data, error: e.message };
    weatherRetry = setTimeout(refreshWeather, 30000); // try again on its own; a tap retries sooner
  }
  render();
}

let elevTimer = null;
function scheduleElevation() {
  const hole = currentHole();
  if (!hole?.green || S.settings.tournament) return;
  const pos = position(hole);
  if (!pos.pt) return;
  const target = currentPin() || hole.green.center;
  // Round to ~5 m so GPS jitter doesn't refetch constantly.
  const key = [pos.pt, target].map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|');
  if (key === S.elev.key && S.elev.status !== 'error') return;
  clearTimeout(elevTimer);
  S.elev = { ...S.elev, key, status: S.elev.dzFt == null ? 'loading' : S.elev.status };
  const spots = [pos.pt, target];
  elevTimer = setTimeout(async () => {
    // 1) Quick, rough answer right away.
    try {
      const [a, b] = await elevationQuick(spots);
      if (S.elev.key === key && S.elev.source !== 'usgs') {
        S.elev = { status: 'ok', key, dzFt: b - a, source: 'coarse' };
        render();
      }
    } catch {
      if (S.elev.key === key && S.elev.dzFt == null) { S.elev = { ...S.elev, status: 'waiting' }; render(); }
    }
    // 2) Precise answer when USGS replies (often 5–20 s).
    try {
      const [a, b] = await Promise.all(spots.map(elevationPrecise));
      if (S.elev.key !== key) return; // moved on meanwhile
      if (a != null && b != null) S.elev = { status: 'ok', key, dzFt: b - a, source: 'usgs' };
      else if (S.elev.dzFt == null) S.elev = { status: 'error', key, dzFt: null, source: null };
    } catch {
      if (S.elev.key === key && S.elev.dzFt == null) S.elev = { status: 'error', key, dzFt: null, source: null };
    }
    render();
  }, S.elev.dzFt == null ? 0 : 1500);
}

// ---------- Opening courses ----------

function startRound(course, { demo = false, holeIdx = 0 } = {}) {
  S.course = course;
  S.demo = demo;
  S.holeIdx = Math.min(holeIdx, course.holes.length - 1);
  S.pins = demo ? {} : store.pins(course.id);
  S.spot = null;
  S.elev = { status: 'idle', key: null, dzFt: null, source: null };
  S.weather = { status: 'idle', data: null };
  resetHoleView();
  store.saveRound({ courseId: course.id, holeIdx: S.holeIdx, demo });
  if (demo) stopGps(); else startGps(onGps);
  S.view = 'play';
  render();
  refreshWeather();
}

async function loadDemo(holeIdx = 0, announce = false) {
  S.busy = 'Loading the demo course…';
  render();
  try {
    const res = await fetch('data/demo-osm.json');
    const data = await res.json();
    const course = normalizeCourse(data.elements, { id: 'demo', name: 'Demo · Harry Jones Sr.', center: [35.1737, -80.9137] });
    S.busy = null;
    startRound(course, { demo: true, holeIdx });
    if (announce) toast('Demo: we pretend you’re 150 yds out on every hole.');
  } catch {
    S.busy = null;
    render();
    toast('Couldn’t load the demo. Reload the page and try again.');
  }
}

function resetHoleView() {
  S.entry = {};
  S.mode = 'approach';
  S.putt = { ball: null, src: null, walked: null, place: 'pin' };
}

/** Opens Raintree North or South (built into the app, nothing to download). */
async function openBuiltin(id, holeIdx = 0) {
  try {
    const course = await builtinCourse(id);
    if (!course) throw new Error('missing');
    S.autoGreen = {};
    startRound(course, { holeIdx });
  } catch {
    toast('Couldn’t load the home club data. Reload the page and try again.');
    render();
  }
}

async function openCourse(item) {
  const saved = store.course(item.id);
  if (saved) return startRound(saved);
  S.busy = `Downloading ${item.name}…`;
  render();
  try {
    const course = await downloadCourse(item);
    if (!store.saveCourse(course)) toast('Phone storage is full, so this course won’t be saved for offline use.');
    S.busy = null;
    startRound(course);
    const n = mappedCount(course);
    if (n === 0) toast('This course isn’t mapped yet. Set up each hole by tapping its green on the map.', 6000);
    else if (n < course.holes.length) toast(`${n} of ${course.holes.length} holes are mapped. Set up the rest on the map.`, 5000);
  } catch (e) {
    S.busy = null;
    render();
    toast(e.message || 'Couldn’t download that course. Try again.', 5000);
  }
}

function onGps(g) {
  const was = S.gps.status;
  S.gps = g;
  if (g.status === 'denied' && was !== 'denied') toast('Location is off, so yards are from the tee.', 4000);
  render();
}

// ---------- Your scorecard ----------

const holeN = () => S.holeIdx + 1;
const parOf = (n) => (S.card && S.card.courseId === S.course?.id ? S.card.pars[n - 1] : null) ?? S.course?.holes[n - 1]?.par ?? 4;
const todayIso = () => SC.isoDay(new Date());

function scoreBoxHtml() {
  if (!S.course) return '';
  const card = S.card && S.card.courseId === S.course.id ? S.card : null;
  return VS.scoreBox({ card, n: holeN(), par: parOf(holeN()), entry: S.entry, link: Games.linkedGame(S.course.holes.length) });
}

/** The card for the course you're on today. An older unfinished card is kept in Rounds (marked unfinished). */
function ensureCard() {
  const c = S.card;
  if (c && c.courseId === S.course.id && c.date === todayIso()) return c;
  if (c && Object.keys(c.holes).length) store.saveHistory([{ ...c, finished: false }, ...store.history()]);
  const ts = (S.course.teeSets || []).find((t) => t.name === S.settings.tee);
  const card = SC.newRound({
    courseId: S.course.id, courseName: S.course.name, tee: ts ? ts.name : null,
    pars: S.course.holes.map((h) => h.par), si: S.course.holes.every((h) => h.si) ? S.course.holes.map((h) => h.si) : null,
    rating: ts?.rating ?? null, slope: ts?.slope ?? null,
  });
  card.demo = !!S.demo;
  S.card = card;
  return card;
}

function draftScore() {
  const n = holeN(), par = parOf(n);
  const saved = S.card && S.card.courseId === S.course.id ? S.card.holes[n] : null;
  return {
    s: S.entry.s ?? saved?.s ?? par,
    putts: S.entry.putts !== undefined ? S.entry.putts : saved?.putts ?? null,
    fw: S.entry.fw !== undefined ? S.entry.fw : saved?.fw ?? null,
    pen: S.entry.pen ?? saved?.pen ?? 0,
  };
}

function saveScore() {
  const n = holeN();
  const d = draftScore();
  const before = S.card && S.card.courseId === S.course.id ? S.card.holes[n] : null;
  const card = ensureCard();
  try { S.card = SC.setHole(card, n, d); } catch (e) { return toast(e.message); }
  if (!store.saveCard(S.card)) toast('Phone storage is full, so this card may not be saved.');
  const changed = !before || before.s !== d.s;
  if (changed) {
    const sent = Games.sendMyScore(n, d.s, S.course.holes.length);
    if (sent) toast(sent);
  }
  S.entry = {};
  if (n < S.card.holesCount) gotoHole(S.holeIdx + 1);
  else openFinish();
}

function openFinish() {
  if (!S.card || !Object.keys(S.card.holes).length) return toast('Score at least one hole first.');
  const real = store.history().filter((r) => !r.demo);
  const before = SC.handicapIndex(real).index;
  const done = { ...S.card, finished: true };
  const diff = S.card.demo ? null : SC.differential(done, before);
  const after = S.card.demo ? before : SC.handicapIndex([done, ...real]).index;
  S.finish = { card: S.card, diff, before, after, demo: !!S.card.demo };
  if (S.sheet) { S.sheet = 'finish'; renderSheet(); } else openSheet('finish');
}

function finishRound() {
  const done = { ...S.card, finished: true, finishedAt: Date.now() };
  store.saveHistory([done, ...store.history().filter((r) => r.id !== done.id)]);
  S.card = null; S.finish = null; S.entry = {};
  store.saveCard(null);
  closeSheet();
  toast(done.demo ? 'Demo round finished (not counted in stats).' : 'Round saved. Here are your stats.');
  setView('stats');
}

/** A score you entered on the Games tab for yourself also lands on your card (if you're keeping one today). */
function onMyGameScore(h, s) {
  const c = S.card;
  if (!c || c.date !== todayIso() || h > c.holesCount || c.holes[h]?.s === s) return;
  try { S.card = SC.setHole(c, h, { ...(c.holes[h] || {}), s }); store.saveCard(S.card); } catch { /* ignore */ }
}

// ---------- Rendering ----------

let lastHtml = '';
function render() {
  const view = $('#view');
  let html = '';
  let title = 'Golf Caddie';

  if (S.view === 'play') {
    const hole = currentHole();
    if (!S.course) html = V.playNoCourse(S.home, S.settings.tee);
    else {
      title = S.course.name;
      const pos = position(hole);
      // Walking onto the green switches to the green view once per hole (you can switch back).
      if (pos.kind === 'gps' && hole.green && !S.autoGreen[S.holeIdx] && distanceM(pos.pt, hole.green.center) < 30) {
        S.autoGreen[S.holeIdx] = true;
        S.mode = 'green';
      }
      const base = { hole, idx: S.holeIdx, count: S.course.holes.length, pos, tee: S.settings.tee, mode: hole.green ? S.mode : null };
      if (!hole.green) html = V.playUnmapped(base);
      else if (S.mode === 'green') html = can('greenRead') ? renderGreen(hole, pos, base) : V.holeHeader(base) + VS.upsell('greenRead', 'Slope maps for every green, the putt’s break and where to aim, and walk-your-putt distances.');
      else if (!pos.pt) html = V.playNoPosition(base);
      else {
        const locked = !can('playsLike') && !S.settings.tournament; // free plan: distance only, with a Pro note
        const m = holeModel({
          hole, player: pos.pt, pin: currentPin(), accM: pos.accM,
          weather: S.weather.data, dzFt: S.elev.status === 'ok' ? S.elev.dzFt : null,
          bag: S.bag, settings: locked ? { ...S.settings, tournament: true } : S.settings,
        });
        if (locked) m.proLocked = true;
        html = V.playHole({
          ...base, m, weatherState: S.weather, elevState: S.elev, whyOpen: S.whyOpen,
          green: greenSvg(hole.green, pos.pt, currentPin()),
        });
        scheduleElevation();
      }
      html += scoreBoxHtml();
    }
  } else if (S.view === 'stats') {
    const real = store.history().filter((r) => !r.demo);
    html = VS.statsView({ st: SC.stats(real), hcp: SC.handicapIndex(real), history: store.history(), pro: can('proStats'), card: S.card && S.card.courseId !== S.course?.id ? S.card : null });
  } else if (S.view === 'plans') {
    html = VS.plansView({ plan: currentPlan(), preview: store.settings().previewPlan });
  } else if (S.view === 'bag') {
    title = S.course ? S.course.name : '';
    const teeSets = S.course?.teeSets || S.home?.club?.courses?.[0]?.teeSets || null;
    html = V.bagView({ bag: S.bag, settings: S.settings, warnings: bagWarnings() })
      .replace('<h2>About the numbers</h2>', VG.homeSettings({ teeSets, tee: S.settings.tee, stimp: S.settings.stimp, strideFt: S.settings.strideFt, breakPct: S.settings.breakPct }) + '<h2>About the numbers</h2>');
  } else if (S.view === 'games') {
    const g = Games.renderGames();
    title = g.title;
    html = g.html;
  } else {
    title = S.course ? S.course.name : '';
    html = V.coursesView({ ...S.search, recent: store.recent().map((r) => ({ ...r, center: store.course(r.id)?.center || null })), currentId: S.course?.id, home: S.home, tee: S.settings.tee });
  }

  if (S.busy) html = `<div class="busy">${V.spinner}<p>${V.esc(S.busy)}</p></div>`;

  if (html !== lastHtml) {
    // Keep focus and cursor in a text box while typing, even if the screen redraws (e.g. a live score arrives).
    const active = document.activeElement;
    let keep = null;
    if (active && active.dataset?.act && view.contains(active) && active.tagName === 'INPUT') {
      keep = ['act', 'id', 'i', 'k', 'seat'].filter((a) => active.dataset[a] != null).map((a) => `[data-${a}="${CSS.escape(active.dataset[a])}"]`).join('');
    }
    view.innerHTML = html;
    lastHtml = html;
    if (keep) {
      const el = view.querySelector(`input${keep}`);
      if (el) { el.focus(); const v = el.value; el.value = ''; el.value = v; }
    }
  }
  $('#topbar').innerHTML = V.topbar({ title, tournament: S.settings.tournament, showToggle: S.view === 'play' && !!S.course, switchable: S.view === 'play' && !!S.course });
  const tabOf = S.view === 'plans' ? 'stats' : S.view;
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-current', t.dataset.view === tabOf ? 'page' : 'false'));
}

// ---------- Green & putt ----------

const surfaces = new Map();
function surfaceFor(green) {
  if (!green) return null;
  if (!surfaces.has(green.id)) {
    const s = makeSurface(greenData(green.id));
    surfaces.set(green.id, s ? { s, field: slopeField(s, green.outline, 3) } : null);
  }
  return surfaces.get(green.id);
}

let readCache = { key: null, read: null };
function renderGreen(hole, pos, base) {
  const sf = surfaceFor(hole.green);
  const pin = currentPin() || hole.green.center;
  let ball = S.putt.ball, src = S.putt.src;
  if (!ball && pos.kind === 'gps' && (pos.accM ?? 99) <= 12 && distanceM(pos.pt, hole.green.center) < 45) { ball = pos.pt; src = 'gps'; }
  const viewFrom = ball || (pos.pt && distanceM(pos.pt, hole.green.center) < 600 ? pos.pt : teeOf(hole)) || null;
  S.greenView = { viewFrom };
  let read = null;
  if (ball) {
    const key = `${hole.green.id}|${ball.join()}|${pin.join()}|${S.settings.stimp}|${S.settings.breakPct}`;
    if (readCache.key !== key) readCache = { key, read: readPutt({ surface: sf?.s || null, ball, hole: pin, stimp: S.settings.stimp, strength: S.settings.breakPct / 100 }) };
    read = readCache.read;
  }
  const distFt = S.putt.src === 'walk' && S.putt.walked ? S.putt.walked.ft : ball ? distanceM(ball, pin) * FT : 0;
  const svg = greenMapSvg({ green: hole.green, surface: sf?.s, field: sf?.field, viewFrom, pin, ball, path: sf ? read?.path : null, aim: sf && read && Math.abs(read.aimIn) >= 1.5 ? read.aimPoint : null, mode: S.putt.place });
  return VG.greenMode({
    ...base, svg, read, ball, ballSource: src, walked: S.putt.walked, hasSlope: !!sf, fit: greenData(hole.green.id)?.fit,
    viewBearing: viewFrom ? bearing(viewFrom, hole.green.center) : 0, place: S.putt.place, stimp: S.settings.stimp, distFt, breakPct: S.settings.breakPct,
  });
}

function renderSheet() {
  const root = $('#sheet-root');
  if (S.sheet === 'walk') root.innerHTML = VG.walkSheet({ ...S.walk, strideFt: S.settings.strideFt });
  else if (S.sheet === 'courses') root.innerHTML = VG.courseSheet({ home: S.home, tee: S.settings.tee, currentId: S.course?.id, recent: store.recent() });
  else if (S.sheet === 'card' && S.card) root.innerHTML = VS.cardSheet({ card: S.card, curN: S.course?.id === S.card.courseId ? S.holeIdx + 1 : null });
  else if (S.sheet === 'finish' && S.finish) root.innerHTML = VS.finishSheet(S.finish);
}

function stopWalk() {
  if (S.walk.stop) { try { S.walk.stop(); } catch { /* ignore */ } }
  S.walk.stop = null;
}

async function walkStart() {
  stopWalk();
  const w = S.walk;
  Object.assign(w, { phase: 'walking', steps: 0, error: null, result: null, gpsFt: null, startPos: S.gps.status === 'ok' ? S.gps.pos : null });
  renderSheet();
  const det = createStepDetector({ onStep: (n) => { if (S.walk === w && w.phase === 'walking') { w.steps = n; renderSheet(); } } });
  try {
    const stop = await startMotion((t, x, y, z) => det.feed(t, x, y, z));
    if (w.phase !== 'walking') { stop(); return; } // stopped while we were waiting for permission
    w.stop = stop;
  } catch (e) {
    if (w.phase === 'walking') { w.phase = 'ready'; w.error = e.message; renderSheet(); }
  }
}

function walkStop() {
  const w = S.walk;
  stopWalk();
  if (w.calibrating) {
    w.result = { stride: strideFromCalibration(w.steps, Number(w.calibFt)) };
  } else {
    if (w.steps < 1) { w.phase = 'ready'; w.error = 'No steps counted. Try again, or count them yourself.'; renderSheet(); return; }
    w.result = stepsToFeet(w.steps, S.settings.strideFt);
    const end = S.gps.status === 'ok' ? S.gps.pos : null;
    w.gpsFt = w.startPos && end ? distanceM(w.startPos, end) * FT : null;
  }
  w.phase = 'done';
  renderSheet();
}

function walkUse() {
  const hole = currentHole();
  if (!hole?.green) return;
  const pin = currentPin() || hole.green.center;
  const from = S.walk.startPos || S.greenView?.viewFrom || teeOf(hole) || hole.green.center;
  const feet = S.walk.result.ft;
  S.putt = { ...S.putt, ball: ballFromWalk(pin, from, feet), src: 'walk', walked: { ft: feet, steps: S.walk.steps } };
  S.mode = 'green';
  closeSheet();
  toast(`${feet < 10 ? feet.toFixed(1) : Math.round(feet)} ft putt. Read below.`);
}

function savedCourses() {
  const builtin = (S.home?.club?.courses || []).map((c) => ({ id: c.id, name: c.name, pars: c.holes.map((h) => h.par), si: c.holes.map((h) => h.si) }));
  return builtin.concat(store.recent().map((r) => {
    const c = store.course(r.id);
    if (!c) return null;
    const pars = c.holes.map((h) => h.par);
    const ok = (pars.length === 18 || pars.length === 9) && pars.every((p) => [3, 4, 5, 6].includes(p));
    return { id: c.id, name: c.name, pars: ok ? pars : null };
  }).filter(Boolean));
}

function bagWarnings() {
  const on = S.bag.filter((c) => c.on);
  const w = [];
  if (!on.length) w.push('Turn on at least one club to get club picks.');
  for (let i = 1; i < on.length; i++) {
    if (on[i].carry >= on[i - 1].carry) w.push(`Your ${on[i].name} goes as far as your ${on[i - 1].name}. Double-check those two.`);
  }
  return w;
}

// ---------- Sheets (hole picker, map) ----------

function openSheet(kind) {
  S.sheet = kind;
  const root = $('#sheet-root');
  const hole = currentHole();
  if (kind === 'holes') root.innerHTML = V.holePicker({ holes: S.course.holes, idx: S.holeIdx, tee: S.settings.tee });
  else if (['walk', 'courses', 'card', 'finish'].includes(kind)) { S.sheet = kind; renderSheet(); }
  else root.innerHTML = V.mapSheet({ hole, setup: kind === 'map-setup', demo: S.demo });
  root.classList.add('open');
  document.body.classList.add('no-scroll');

  if (kind === 'map' || kind === 'map-setup') {
    const pos = position(hole);
    openMap($('#map'), {
      hole, spareGreens: S.course.spareGreens, player: pos.pt, pin: currentPin(),
      setup: kind === 'map-setup', center: S.course.center, near: lastMappedCenter(),
      onSpot: (p) => { S.spot = p; S.elev.key = null; render(); toast('Measuring from that spot.'); },
      onGreen: (g) => assignGreen(g),
    }).catch((e) => {
      const m = $('#map');
      if (m) m.innerHTML = `<div class="center-msg error"><span>${V.esc(e.message)}</span></div>`;
    });
  }
}

function lastMappedCenter() {
  const h = S.course?.holes.slice(0, S.holeIdx).reverse().find((x) => x.green);
  return h ? h.green.center : null;
}

function closeSheet() {
  closeMap();
  stopWalk();
  S.sheet = null;
  const root = $('#sheet-root');
  root.classList.remove('open');
  root.innerHTML = '';
  document.body.classList.remove('no-scroll');
  render();
}

function assignGreen(g) {
  const course = S.course;
  const hole = course.holes[S.holeIdx];
  const old = hole.green;
  hole.green = g;
  course.spareGreens = course.spareGreens.filter((x) => x.id !== g.id);
  if (old && old.outline && old.id.startsWith('w')) course.spareGreens.push(old);
  delete S.pins[S.holeIdx];
  if (!S.demo) { store.saveCourse(course); store.savePin(course.id, S.holeIdx, null); }
  S.elev.key = null;
  closeSheet();
  toast(`Hole ${hole.label} is set up.`);
}

function gotoHole(i) {
  if (!S.course) return;
  const n = Math.max(0, Math.min(S.course.holes.length - 1, i));
  if (n === S.holeIdx) return;
  S.holeIdx = n;
  S.spot = null;
  resetHoleView();
  S.elev = { status: 'idle', key: null, dzFt: null, source: null };
  store.saveRound({ courseId: S.course.id, holeIdx: n, demo: S.demo });
  render();
  window.scrollTo({ top: 0 });
}

// ---------- Events ----------

function setView(v) {
  S.view = v;
  render();
  window.scrollTo({ top: 0 });
}

function updateClub(id, fn) {
  S.bag = S.bag.map((c) => (c.id === id ? fn(c) : c));
  store.saveBag(S.bag);
}

async function runSearch(kind) {
  S.search.last = kind;
  if (kind === 'near') {
    S.search = { ...S.search, state: 'loading', label: 'Finding your location…', results: [] };
    render();
    try {
      const here = await locateOnce();
      S.search.near = here;
      S.search.label = 'Looking for courses near you…';
      render();
      const results = await nearbyCourses(here[0], here[1]);
      S.search = { ...S.search, state: 'done', results, query: '' };
    } catch (e) {
      S.search = { ...S.search, state: 'error', error: e.message };
    }
  } else {
    const q = S.search.query;
    S.search = { ...S.search, state: 'loading', label: 'Searching…', results: [] };
    render();
    try {
      const results = await searchCourses(q, S.search.near || S.course?.center || null);
      S.search = { ...S.search, state: 'done', results };
    } catch (e) {
      S.search = { ...S.search, state: 'error', error: e.message };
    }
  }
  render();
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (tab) return setView(tab.dataset.view);
  if (e.target.id === 'sheet-root') return closeSheet(); // tapped the dimmed area outside a sheet
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (el.tagName === 'A') e.preventDefault();

  switch (act) {
    case 'go-courses': return setView('courses');
    case 'go-courses-close': closeSheet(); return setView('courses');
    case 'open-builtin': if (S.sheet) closeSheet(); return openBuiltin(el.dataset.id);
    case 'switch-course': return openSheet('courses');
    case 'mode': S.mode = el.dataset.v; render(); window.scrollTo({ top: 0 }); return;
    case 'place': S.putt.place = el.dataset.v; return render();
    case 'ball-clear': S.putt = { ...S.putt, ball: null, src: null, walked: null }; return render();
    case 'gm-tap': {
      const svg = el.querySelector('svg');
      const hole = currentHole();
      const spot = svg && hole?.green && tapToSpot(svg, e.clientX, e.clientY, hole.green, S.greenView?.viewFrom);
      if (!spot) return toast('Tap on the green.');
      if (S.putt.place === 'ball') {
        S.putt = { ...S.putt, ball: spot, src: 'tap', walked: null, place: 'pin' };
      } else {
        S.pins[S.holeIdx] = spot;
        if (!S.demo) store.savePin(S.course.id, S.holeIdx, spot);
        S.elev.key = null;
      }
      return render();
    }
    case 'walk-open': S.walk = { ...S.walk, phase: 'ready', steps: 0, error: null, calibrating: false, result: null }; return openSheet('walk');
    case 'calib-open': S.walk = { ...S.walk, phase: 'ready', steps: 0, error: null, calibrating: true, result: null }; return openSheet('walk');
    case 'walk-start': return walkStart();
    case 'walk-manual': stopWalk(); Object.assign(S.walk, { phase: 'manual', steps: 0, error: null, startPos: S.gps.status === 'ok' ? S.gps.pos : null }); return renderSheet();
    case 'walk-step': S.walk.steps = Math.max(0, S.walk.steps + Number(el.dataset.d)); return renderSheet();
    case 'walk-stop': return walkStop();
    case 'walk-again': stopWalk(); Object.assign(S.walk, { phase: 'ready', steps: 0, result: null, error: null }); return renderSheet();
    case 'walk-use': return walkUse();
    case 'walk-close': return closeSheet();
    case 'calib-save':
      S.settings = store.saveSettings({ strideFt: Math.round(S.walk.result.stride * 100) / 100 });
      toast(`Saved: ${S.settings.strideFt.toFixed(2)} ft per step.`);
      Object.assign(S.walk, { phase: 'ready', steps: 0, calibrating: false, result: null });
      if (S.view === 'play' && S.mode === 'green') { renderSheet(); render(); return; }
      closeSheet();
      return;
    case 'tee': S.settings = store.saveSettings({ tee: el.dataset.v }); S.elev.key = null; return render();
    case 'break-pct': S.settings = store.saveSettings({ breakPct: Math.min(150, Math.max(30, S.settings.breakPct + Number(el.dataset.d))) }); return render();
    case 'stimp': S.settings = store.saveSettings({ stimp: Math.min(15, Math.max(6, S.settings.stimp + Number(el.dataset.d))) }); return render();
    case 'go-bag': return setView('bag');
    case 'go-plans': if (S.sheet) closeSheet(); return setView('plans');
    case 'go-stats': return setView('stats');
    case 'go-play': return setView('play');
    case 'plan-preview': setPreview(el.dataset.v || null); toast(el.dataset.v ? `Showing the app as ${el.dataset.v === 'pro' ? 'Pro' : 'Free'}.` : 'Back to normal.'); return render();
    case 'sc-step': { const d = draftScore(); const v = Math.min(15, Math.max(1, d.s + Number(el.dataset.d))); S.entry.s = v; if (d.putts != null && d.putts > v) S.entry.putts = v; if (d.pen > v - 1) S.entry.pen = Math.max(0, v - 1); return render(); }
    case 'sc-putts': { const v = Number(el.dataset.v); S.entry.putts = draftScore().putts === v ? null : v; return render(); }
    case 'sc-fw': S.entry.fw = draftScore().fw === el.dataset.v ? null : el.dataset.v; return render();
    case 'sc-pen': { const d = draftScore(); S.entry.pen = Math.min(Math.max(0, d.s - 1), Math.max(0, d.pen + Number(el.dataset.d))); return render(); }
    case 'sc-save': return saveScore();
    case 'sc-open': if (!S.card) return; if (S.sheet) { S.sheet = 'card'; return renderSheet(); } return openSheet('card');
    case 'sc-goto': { const n = Number(el.dataset.n); closeSheet(); if (S.card && S.course?.id !== S.card.courseId) return toast('That card is for another course.'); setView('play'); return gotoHole(n - 1); }
    case 'sc-finish': return openFinish();
    case 'sc-finish-ok': return finishRound();
    case 'sc-discard':
      if (!confirm('Delete this scorecard? This can’t be undone.')) return;
      S.card = null; S.entry = {}; store.saveCard(null); closeSheet(); return toast('Card deleted.');
    case 'st-del': {
      const r = store.history().find((x) => x.id === el.dataset.id);
      if (r && confirm(`Delete your round at ${r.courseName}? It comes out of your stats and handicap.`)) { store.saveHistory(store.history().filter((x) => x.id !== r.id)); render(); }
      return;
    }
    case 'demo': return loadDemo(0, true);
    case 'prev': return gotoHole(S.holeIdx - 1);
    case 'next': return gotoHole(S.holeIdx + 1);
    case 'holes': return openSheet('holes');
    case 'goto-hole': closeSheet(); return gotoHole(Number(el.dataset.i));
    case 'close-sheet': return closeSheet();
    case 'map': return openSheet('map');
    case 'map-setup': closeMap(); return openSheet('map-setup');
    case 'cancel-setup': closeMap(); return openSheet('map');
    case 'clear-spot':
      S.spot = null; S.elev.key = null;
      if (S.sheet) closeSheet(); else render();
      return;
    case 'toggle-tournament':
      S.settings = store.saveSettings({ tournament: !S.settings.tournament });
      toast(S.settings.tournament ? 'Tournament mode: distance only.' : 'Tournament mode off.');
      return render();
    case 'toggle-why': S.whyOpen = !S.whyOpen; return render();
    case 'retry-weather': return refreshWeather();
    case 'retry-elev': S.elev = { status: 'idle', key: null, dzFt: null, source: null }; return render();
    case 'pin-reset':
      delete S.pins[S.holeIdx];
      if (!S.demo) store.savePin(S.course.id, S.holeIdx, null);
      S.elev.key = null;
      return render();
    case 'green-tap': {
      const svg = el.querySelector('svg');
      const hole = currentHole();
      const pos = position(hole);
      const spot = svg && tapToPin(svg, e.clientX, e.clientY, hole.green, pos.pt);
      if (!spot) return toast('Tap on the green to place the pin.');
      S.pins[S.holeIdx] = spot;
      if (!S.demo) store.savePin(S.course.id, S.holeIdx, spot);
      S.elev.key = null;
      return render();
    }
    case 'shape':
      S.settings = store.saveSettings({ shape: el.dataset.v });
      return render();
    case 'club-step':
      updateClub(el.dataset.id, (c) => ({ ...c, carry: clamp(c.carry + Number(el.dataset.d)) }));
      return render();
    case 'reset-bag':
      if (confirm('Reset every club to the typical distances?')) { S.bag = store.resetBag(); render(); toast('Distances reset.'); }
      return;
    case 'near-me': return runSearch('near');
    case 'retry-search': return runSearch(S.search.last || 'text');
    case 'open-result': {
      const item = S.search.results.find((r) => r.id === el.dataset.id);
      return item && openCourse(item);
    }
    case 'open-saved': {
      const c = store.course(el.dataset.id);
      if (S.sheet) closeSheet();
      if (c) startRound(c); else toast('That course isn’t saved anymore. Search for it again.');
      return;
    }
    case 'remove-course': {
      const r = store.recent().find((x) => x.id === el.dataset.id);
      if (r && confirm(`Remove ${r.name} from this phone? You can download it again any time.`)) {
        store.removeCourse(r.id);
        if (S.course?.id === r.id) { S.course = null; stopGps(); }
        render();
      }
      return;
    }
    default:
      if (act.startsWith('g-')) Games.gamesClick(act, el);
  }
});

document.addEventListener('submit', (e) => {
  if (Games.gamesSubmit(e.target)) { e.preventDefault(); return; }
  if (e.target.dataset.act !== 'search') return;
  e.preventDefault();
  S.search.query = new FormData(e.target).get('q') || '';
  e.target.querySelector('input')?.blur();
  runSearch('text');
});

document.addEventListener('change', (e) => {
  const el = e.target;
  const act = el.dataset?.act;
  if (act?.startsWith('g-') && Games.gamesChange(el)) return;
  if (act === 'club-on') { updateClub(el.dataset.id, (c) => ({ ...c, on: el.checked })); render(); }
  if (act === 'tournament') { S.settings = store.saveSettings({ tournament: el.checked }); render(); }
  if ((act === 'sc-rating' || act === 'sc-slope') && S.card) {
    const v = el.value.trim() === '' ? null : Number(el.value);
    const ok = act === 'sc-rating' ? SC.validRating(v) : SC.validSlope(v);
    if (v != null && !ok) toast(act === 'sc-rating' ? 'Course rating is usually between 60 and 78.' : 'Slope is between 55 and 155.');
    S.card = { ...S.card, [act === 'sc-rating' ? 'rating' : 'slope']: ok ? v : null };
    store.saveCard(S.card);
    openFinish();
  }
  if (act === 'club-carry') {
    const v = parseInt(el.value, 10);
    if (Number.isNaN(v)) { el.value = S.bag.find((c) => c.id === el.dataset.id).carry; return; }
    updateClub(el.dataset.id, (c) => ({ ...c, carry: clamp(v) }));
    lastHtml = ''; // force redraw so a clamped value shows
    render();
  }
});

document.addEventListener('input', (e) => {
  if (e.target.dataset?.act?.startsWith('g-') && Games.gamesInput(e.target)) return;
  if (e.target.name === 'q') S.search.query = e.target.value;
  if (e.target.dataset?.act === 'calib-ft') S.walk.calibFt = e.target.value;
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.sheet) closeSheet();
});

// Swipe left/right on the hole screen to change holes.
let touch = null;
document.addEventListener('touchstart', (e) => {
  if (S.view !== 'play' || S.sheet || e.target.closest('.green-wrap, .stepper, input')) { touch = null; return; }
  touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x;
  const dy = e.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) gotoHole(S.holeIdx + (dx < 0 ? 1 : -1));
}, { passive: true });

const clamp = (v) => Math.max(20, Math.min(400, Math.round(v)));

// ---------- Toast ----------

// Messages queue up so an important one isn't replaced by the next. Repeats are skipped.
const toastQueue = [];
let toastBusy = false;
function toast(msg, ms = 2600) {
  if (toastQueue.some((q) => q.msg === msg) || ($('#toast').textContent === msg && toastBusy)) return;
  toastQueue.push({ msg, ms });
  if (!toastBusy) nextToast();
}
function nextToast() {
  const t = $('#toast');
  const item = toastQueue.shift();
  if (!item) { toastBusy = false; return; }
  toastBusy = true;
  t.textContent = item.msg;
  t.classList.add('show');
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(nextToast, toastQueue.length ? 250 : 0);
  }, toastQueue.length ? Math.min(item.ms, 2200) : item.ms);
}

// ---------- Start ----------

function boot() {
  loadHomeClub().then((d) => { S.home = d; render(); }).catch(() => {});
  const r = store.round();
  if (r && r.demo) loadDemo(r.holeIdx || 0);
  else if (r && isBuiltin(r.courseId)) openBuiltin(r.courseId, r.holeIdx || 0);
  else if (r) {
    const c = store.course(r.courseId);
    if (c) startRound(c, { holeIdx: r.holeIdx || 0 });
    else render();
  } else render();

  setInterval(() => { if (S.course && S.view === 'play') refreshWeather(); }, 10 * 60 * 1000);
  // Games tab: separate from Play. It only borrows pars from courses saved on this phone.
  Games.initGames({ rerender: render, toast, savedCourses, onMyScore: onMyGameScore }).then((code) => {
    if (code) { S.view = 'games'; Games.joinByCode(code); }
    render();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.course && !S.demo) startGps(onGps);
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot();

// For tests and debugging in the browser console.
window.__caddie = { S, render, gotoHole, games: Games.gamesState };
