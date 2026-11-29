// Saves settings, the golf bag and downloaded courses on this phone (localStorage).
// Every read and write is wrapped so a private-browsing window or full storage never breaks the app.

import { DEFAULT_BAG } from './caddie.js';

const P = 'gc.';

function read(key, fallback) {
  try {
    const v = localStorage.getItem(P + key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(P + key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or blocked; the app keeps working for this session
  }
}

function remove(key) {
  try { localStorage.removeItem(P + key); } catch { /* ignore */ }
}

const DEFAULT_SETTINGS = { tournament: false, shape: 'straight', onboarded: false, tee: 'White', stimp: 10, strideFt: 2.5, breakPct: 100 };

export const store = {
  settings() {
    return { ...DEFAULT_SETTINGS, ...read('settings', {}) };
  },
  saveSettings(patch) {
    const next = { ...this.settings(), ...patch };
    write('settings', next);
    return next;
  },

  bag() {
    const saved = read('bag', null);
    if (!Array.isArray(saved) || !saved.length) return DEFAULT_BAG.map((c) => ({ ...c }));
    // Keep any new default clubs added in later versions.
    const byId = Object.fromEntries(saved.map((c) => [c.id, c]));
    return DEFAULT_BAG.map((d) => ({ ...d, ...(byId[d.id] || {}) }));
  },
  saveBag(bag) { write('bag', bag); },
  resetBag() { remove('bag'); return this.bag(); },

  // Downloaded courses, keyed by id like "way/123".
  course(id) { return read('course.' + id, null); },
  saveCourse(course) {
    const ok = write('course.' + course.id, course);
    const recent = this.recent().filter((r) => r.id !== course.id);
    recent.unshift({ id: course.id, name: course.name, holes: course.holes.length, mapped: course.holes.filter((h) => h.green).length, savedAt: Date.now() });
    write('recent', recent.slice(0, 12));
    return ok;
  },
  removeCourse(id) {
    remove('course.' + id);
    remove('pins.' + id);
    write('recent', this.recent().filter((r) => r.id !== id));
    const r = this.round();
    if (r && r.courseId === id) this.saveRound(null);
  },
  recent() { return read('recent', []); },

  // Today's pin spots, per course: { [holeIndex]: [lat, lon] }. Cleared when a new day starts.
  pins(courseId) {
    const p = read('pins.' + courseId, null);
    if (!p || p.day !== today()) return {};
    return p.spots || {};
  },
  savePin(courseId, holeIdx, spot) {
    const spots = this.pins(courseId);
    if (spot) spots[holeIdx] = spot; else delete spots[holeIdx];
    write('pins.' + courseId, { day: today(), spots });
  },

  // Where you are: { courseId, holeIdx, demo }
  round() { return read('round', null); },
  saveRound(r) { if (r) write('round', r); else remove('round'); },

  // Your scorecard in progress (one at a time) and finished rounds (newest first, up to 200).
  card() { return read('card', null); },
  saveCard(c) { if (c) return write('card', c); remove('card'); return true; },
  history() { const h = read('rounds', []); return Array.isArray(h) ? h : []; },
  saveHistory(list) { return write('rounds', list.slice(0, 200)); },

  resetAll() {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(P)).forEach((k) => localStorage.removeItem(k));
    } catch { /* ignore */ }
  },
};

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
