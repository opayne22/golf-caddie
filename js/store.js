// Saves settings, the golf bag and downloaded courses on this phone (localStorage).
// Every read and write is wrapped so a private-browsing window or full storage never breaks the app.

import { mergeBag, cleanShots } from './caddie.js';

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
    // mergeBag keeps the player's own carries and on/off, adds clubs new in later versions (switched off),
    // and repairs a corrupt or partial saved bag.
    return mergeBag(read('bag', null));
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

  // Today's pin spots, per course: { [holeIndex]: [lat, lon] }. Cleared when a new day starts (or a round is finished).
  pins(courseId) {
    const p = read('pins.' + courseId, null);
    if (!p || typeof p !== 'object' || p.day !== today() || !p.spots || typeof p.spots !== 'object' || Array.isArray(p.spots)) return {};
    const out = {};
    for (const k of Object.keys(p.spots)) {
      const s = p.spots[k];
      if (Array.isArray(s) && s.length === 2 && s.every(Number.isFinite)) out[k] = s; // old or junk entries are skipped
    }
    return out;
  },
  savePin(courseId, holeIdx, spot) {
    const spots = this.pins(courseId);
    if (spot) spots[holeIdx] = spot; else delete spots[holeIdx];
    return write('pins.' + courseId, { day: today(), spots });
  },
  clearPins(courseId) { remove('pins.' + courseId); },

  // Learn my club distances: { [clubId]: [{ yd, at }] }, newest 10 per club. And the one shot waiting for its end mark.
  shots() { return cleanShots(read('shots', {})); },
  saveShots(all) { return write('shots', cleanShots(all)); },
  mark() {
    const m = read('mark', null);
    const ok = m && typeof m === 'object' && typeof m.clubId === 'string' && typeof m.courseId === 'string'
      && Array.isArray(m.from) && m.from.length === 2 && m.from.every(Number.isFinite)
      && Number.isFinite(m.accM) && Number.isFinite(m.at) && Number.isInteger(m.holeIdx);
    return ok ? m : null;
  },
  saveMark(m) { if (m) return write('mark', m); remove('mark'); return true; },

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
