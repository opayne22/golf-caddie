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
};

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
    if (hole?.tee) return { kind: 'tee', pt: hole.tee, accM: null, why: 'far' };
    return { kind: 'none', why: 'far' };
  }
  const why = g.status === 'denied' || g.status === 'unavailable' ? 'denied' : 'waiting';
  if (hole?.tee) return { kind: 'tee', pt: hole.tee, accM: null, why };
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

// ---------- Rendering ----------

let lastHtml = '';
function render() {
  const view = $('#view');
  let html = '';
  let title = 'Golf Caddie';

  if (S.view === 'play') {
    const hole = currentHole();
    if (!S.course) html = V.playNoCourse();
    else {
      title = S.course.name;
      const pos = position(hole);
      const base = { hole, idx: S.holeIdx, count: S.course.holes.length, pos };
      if (!hole.green) html = V.playUnmapped(base);
      else if (!pos.pt) html = V.playNoPosition(base);
      else {
        const m = holeModel({
          hole, player: pos.pt, pin: currentPin(), accM: pos.accM,
          weather: S.weather.data, dzFt: S.elev.status === 'ok' ? S.elev.dzFt : null,
          bag: S.bag, settings: S.settings,
        });
        html = V.playHole({
          ...base, m, weatherState: S.weather, elevState: S.elev, whyOpen: S.whyOpen,
          green: greenSvg(hole.green, pos.pt, currentPin()),
        });
        scheduleElevation();
      }
    }
  } else if (S.view === 'bag') {
    title = S.course ? S.course.name : '';
    html = V.bagView({ bag: S.bag, settings: S.settings, warnings: bagWarnings() });
  } else if (S.view === 'games') {
    const g = Games.renderGames();
    title = g.title;
    html = g.html;
  } else {
    title = S.course ? S.course.name : '';
    html = V.coursesView({ ...S.search, recent: store.recent(), currentId: S.course?.id });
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
  $('#topbar').innerHTML = V.topbar({ title, tournament: S.settings.tournament, showToggle: S.view === 'play' && !!S.course });
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-current', t.dataset.view === S.view ? 'page' : 'false'));
}

function savedCourses() {
  return store.recent().map((r) => {
    const c = store.course(r.id);
    if (!c) return null;
    const pars = c.holes.map((h) => h.par);
    const ok = (pars.length === 18 || pars.length === 9) && pars.every((p) => [3, 4, 5, 6].includes(p));
    return { id: c.id, name: c.name, pars: ok ? pars : null };
  }).filter(Boolean);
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
  if (kind === 'holes') root.innerHTML = V.holePicker({ holes: S.course.holes, idx: S.holeIdx });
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
    case 'go-bag': return setView('bag');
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
  const r = store.round();
  if (r && r.demo) loadDemo(r.holeIdx || 0);
  else if (r) {
    const c = store.course(r.courseId);
    if (c) startRound(c, { holeIdx: r.holeIdx || 0 });
    else render();
  } else render();

  setInterval(() => { if (S.course && S.view === 'play') refreshWeather(); }, 10 * 60 * 1000);
  // Games tab: separate from Play. It only borrows pars from courses saved on this phone.
  Games.initGames({ rerender: render, toast, savedCourses }).then((code) => {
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
