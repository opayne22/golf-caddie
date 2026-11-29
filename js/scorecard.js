// Your own scorecard (separate from group Games): per-hole score, putts, fairway and penalties,
// then stats across rounds and a handicap index using World Handicap System math.
// Pure functions, no storage or screen code, so every number here is checked in tests/stats-tests.js.

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** A new round for a course. pars/si are arrays per hole (si may be null). rating/slope may be null (unknown). */
export function newRound({ courseId, courseName, tee = null, pars, si = null, rating = null, slope = null, date = new Date() }) {
  const holes = pars.length;
  return {
    id: `r${date.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    courseId, courseName, tee, date: isoDay(date), startedAt: date.getTime(),
    holesCount: holes, pars: pars.map((p) => ([3, 4, 5, 6].includes(p) ? p : 4)),
    si: si && si.length === holes && new Set(si).size === holes ? si : null,
    rating: validRating(rating) ? rating : null, slope: validSlope(slope) ? slope : null,
    holes: {}, finished: false, gameId: null,
  };
}

export const validRating = (r) => typeof r === 'number' && r >= 25 && r <= 85;
export const validSlope = (s) => typeof s === 'number' && s >= 55 && s <= 155;
export const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Records one hole. Returns a new round object (doesn't change the old one).
 * s: strokes 1–15. putts 0–s. fw: 'hit' | 'left' | 'right' | null (par 3s are always null). pen 0–s.
 */
export function setHole(round, n, { s, putts = null, fw = null, pen = 0 }) {
  if (!(n >= 1 && n <= round.holesCount)) throw new Error('No such hole');
  if (!Number.isInteger(s) || s < 1 || s > 15) throw new Error('Score must be 1 to 15');
  const par = round.pars[n - 1];
  const p = putts == null ? null : Math.max(0, Math.min(Math.round(putts), s));
  const pens = Math.max(0, Math.min(Math.round(pen || 0), s - 1));
  const fair = par === 3 ? null : ['hit', 'left', 'right'].includes(fw) ? fw : null;
  return { ...round, holes: { ...round.holes, [n]: { s, putts: p, fw: fair, pen: pens } } };
}

export function clearHole(round, n) {
  const holes = { ...round.holes };
  delete holes[n];
  return { ...round, holes };
}

/** Totals for one round, using only the holes that have a score (missing holes are simply not counted). */
export function roundTotals(round) {
  const played = range(round.holesCount).filter((n) => round.holes[n]);
  let strokes = 0, par = 0, putts = 0, puttHoles = 0, fwHit = 0, fwTries = 0, gir = 0, girKnown = 0, pen = 0, threePutts = 0;
  let scrambleTries = 0, scrambles = 0;
  const kinds = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 };
  for (const n of played) {
    const h = round.holes[n], hp = round.pars[n - 1];
    strokes += h.s; par += hp; pen += h.pen || 0;
    const d = h.s - hp;
    kinds[d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double']++;
    if (h.fw) { fwTries++; if (h.fw === 'hit') fwHit++; }
    if (h.putts != null) {
      putts += h.putts; puttHoles++;
      if (h.putts >= 3) threePutts++;
      girKnown++;
      const onIn = h.s - h.putts; // strokes to reach the green
      const hitGir = onIn <= hp - 2;
      if (hitGir) gir++;
      else { scrambleTries++; if (h.s <= hp) scrambles++; }
    }
  }
  return {
    holes: played.length, complete: played.length === round.holesCount,
    strokes, par, toPar: strokes - par, putts: puttHoles ? putts : null, puttHoles,
    fwHit, fwTries, gir, girKnown, pen, threePutts, scrambles, scrambleTries, kinds,
  };
}

// ---------------- Handicap (World Handicap System, simplified) ----------------

/**
 * Strokes a player receives on each hole for a course handicap (whole number).
 * si = stroke index list (1 = hardest). Without one, odd holes on the front get strokes first.
 */
export function strokesOnHoles(courseHcp, holes, si) {
  const idx = si || (holes === 9 ? [1, 3, 5, 7, 9, 2, 4, 6, 8] : [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
  const H = Math.round(courseHcp);
  return idx.map((rank) => (H >= 0
    ? Math.floor(H / holes) + (rank <= H % holes ? 1 : 0)
    : -(Math.floor(-H / holes) + (rank > holes - (-H % holes) ? 1 : 0))));
}

/** Course handicap = index × slope / 113 + (rating − par), rounded. */
export function courseHandicap(index, slope, rating, par) {
  if (index == null || !validSlope(slope) || !validRating(rating)) return null;
  return Math.round((index * slope) / 113 + (rating - par));
}

/**
 * Adjusted gross score: each hole capped at net double bogey (par + 2 + strokes received).
 * A player with no index yet caps each hole at par + 5 (WHS rule).
 */
export function adjustedGross(round, index) {
  const t = roundTotals(round);
  if (!t.complete) return null;
  const par = round.pars.reduce((a, b) => a + b, 0);
  const ch = index == null ? null : courseHandicap(index, round.slope ?? 113, round.rating ?? par, par);
  const strokes = ch == null ? null : strokesOnHoles(ch, round.holesCount, round.si);
  let total = 0;
  for (const n of range(round.holesCount)) {
    const hp = round.pars[n - 1];
    const cap = strokes ? hp + 2 + strokes[n - 1] : hp + 5;
    total += Math.min(round.holes[n].s, cap);
  }
  return total;
}

/**
 * Score differential = (113 / slope) × (adjusted gross − rating), rounded to 1 decimal.
 * Only complete 18-hole rounds count. Unknown rating/slope → uses par and 113, marked estimated.
 */
export function differential(round, index) {
  if (round.holesCount !== 18) return null;
  const ags = adjustedGross(round, index);
  if (ags == null) return null;
  const par = round.pars.reduce((a, b) => a + b, 0);
  const rating = round.rating ?? par, slope = round.slope ?? 113;
  return { value: Math.round(((113 / slope) * (ags - rating)) * 10) / 10, ags, estimated: round.rating == null || round.slope == null };
}

// How many of your lowest differentials count, and the adjustment, by number of rounds (WHS table).
const WHS_TABLE = { 3: [1, -2], 4: [1, -1], 5: [1, 0], 6: [2, -1], 7: [2, 0], 8: [2, 0], 9: [3, 0], 10: [3, 0], 11: [3, 0], 12: [4, 0], 13: [4, 0], 14: [4, 0], 15: [5, 0], 16: [5, 0], 17: [6, 0], 18: [6, 0], 19: [7, 0], 20: [8, 0] };

/**
 * Handicap index from your most recent 20 counted rounds (newest first in `rounds`).
 * Each round's differential uses the index as it stood before that round (oldest → newest).
 * Returns null with fewer than 3 counted rounds.
 */
export function handicapIndex(rounds) {
  const usable = rounds.filter((r) => r.finished && r.holesCount === 18 && roundTotals(r).complete)
    .sort((a, b) => a.startedAt - b.startedAt);
  let index = null;
  const diffs = [];
  for (const r of usable) {
    const d = differential(r, index);
    if (!d) continue;
    diffs.push({ id: r.id, ...d });
    index = indexFrom(diffs.slice(-20).map((x) => x.value));
  }
  const recent = diffs.slice(-20);
  const result = indexFrom(recent.map((x) => x.value));
  if (result == null) return { index: null, counted: recent.length, needed: 3 - recent.length, diffs: recent };
  const [use] = WHS_TABLE[recent.length];
  const lowest = [...recent].sort((a, b) => a.value - b.value).slice(0, use).map((x) => x.id);
  return { index: result, counted: recent.length, needed: 0, diffs: recent, used: lowest, estimated: recent.some((x) => x.estimated) };
}

export function indexFrom(values) {
  const n = values.length;
  if (n < 3) return null;
  const [use, adj] = WHS_TABLE[Math.min(n, 20)];
  const low = [...values].sort((a, b) => a - b).slice(0, use);
  const avg = low.reduce((a, b) => a + b, 0) / use + adj;
  return Math.min(54, Math.round(avg * 10) / 10); // WHS rounds to the nearest tenth
}

// ---------------- Stats across rounds ----------------

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const avg = (a, b) => (b ? Math.round((a / b) * 10) / 10 : null);

/** Stats from finished rounds (newest first). Per-round numbers are scaled to 18 holes. */
export function stats(rounds) {
  const done = rounds.filter((r) => r.finished && roundTotals(r).holes >= 9);
  const T = done.map((r) => ({ r, t: roundTotals(r) }));
  const sum = (f) => T.reduce((a, x) => a + f(x), 0);
  const holes = sum((x) => x.t.holes);
  const per18 = (v) => (holes ? Math.round(((v * 18) / holes) * 10) / 10 : null);
  const byPar = {};
  for (const p of [3, 4, 5]) {
    let n = 0, d = 0;
    for (const { r } of T) for (const k of Object.keys(r.holes)) if (r.pars[k - 1] === p) { n++; d += r.holes[k].s - p; }
    byPar[p] = n ? Math.round((d / n) * 100) / 100 : null;
  }
  const kinds = { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 };
  for (const { t } of T) for (const k of Object.keys(kinds)) kinds[k] += t.kinds[k];
  const full18 = T.filter((x) => x.t.holes === 18 && x.r.holesCount === 18);
  const scores = full18.map((x) => x.t.strokes);
  const recent = full18.slice(0, 5).map((x) => x.t.strokes), before = full18.slice(5, 10).map((x) => x.t.strokes);
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const trend = recent.length >= 2 && before.length >= 2 ? Math.round((mean(recent) - mean(before)) * 10) / 10 : null;
  const puttHoles = sum((x) => x.t.puttHoles);
  const girPutts = T.reduce((a, { r }) => a + Object.entries(r.holes).filter(([k, h]) => h.putts != null && h.s - h.putts <= r.pars[k - 1] - 2).reduce((s, [, h]) => s + h.putts, 0), 0);
  // Where strokes go: average strokes over par per round on each hole type, scaled to 18 holes.
  const leaks = [3, 4, 5].map((p) => ({ par: p, over: byPar[p] })).filter((x) => x.over != null).sort((a, b) => b.over - a.over);
  return {
    rounds: done.length, holes,
    avgScore: scores.length ? Math.round(mean(scores) * 10) / 10 : null,
    best: scores.length ? Math.min(...scores) : null,
    avgToPar: per18(sum((x) => x.t.toPar)),
    puttsPerRound: puttHoles ? Math.round(((sum((x) => x.t.putts || 0) * 18) / puttHoles) * 10) / 10 : null,
    puttsPerGir: avg(girPutts, sum((x) => x.t.gir)),
    threePuttsPerRound: puttHoles ? Math.round(((sum((x) => x.t.threePutts) * 18) / puttHoles) * 10) / 10 : null,
    fairways: pct(sum((x) => x.t.fwHit), sum((x) => x.t.fwTries)),
    fwMiss: (() => { let l = 0, r = 0; for (const { r: rd } of T) for (const h of Object.values(rd.holes)) { if (h.fw === 'left') l++; if (h.fw === 'right') r++; } return { left: l, right: r }; })(),
    gir: pct(sum((x) => x.t.gir), sum((x) => x.t.girKnown)),
    scrambling: pct(sum((x) => x.t.scrambles), sum((x) => x.t.scrambleTries)),
    penaltiesPerRound: per18(sum((x) => x.t.pen)),
    byPar, kinds, trend, leaks,
    last: full18.slice(0, 10).map((x) => ({ id: x.r.id, date: x.r.date, strokes: x.t.strokes, toPar: x.t.toPar, course: x.r.courseName })).reverse(),
  };
}
