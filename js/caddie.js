// The caddie math: "plays like" distance, club pick and aim tip.
// Pure functions. Every number here is a published rule of thumb, not a physics model.
// Sources: Arccos and TrackMan wind guidance, Golf Digest / Caddie HQ elevation rules, TrackMan-based temperature and altitude study.

import { angleDiff, distanceYd } from './geo.js';

export const RULES = {
  headPctPerMph: 0.01,     // headwind: add ~1% per mph (Arccos)
  tailPctPerMph: 0.005,    // tailwind: subtract ~0.5% per mph (Arccos; TrackMan: headwind hurts ~2x)
  uphillYdPerYd: 1.0,      // uphill: add ~1 yd per yd of rise (Golf Digest / TrackMan)
  downhillYdPerYd: 0.67,   // downhill: subtract ~2/3 yd per yd of drop (Caddie HQ; sources disagree)
  baseTempF: 70,           // club distances assumed at 70°F
  tempPctPer10F: 0.01,     // ~1% per 10°F (TrackMan-based study, Andrew Rice)
  altPctPer1000ft: 0.015,  // ~1.5% farther per 1,000 ft above sea level (same study, ~1.5–2%)
  driftYdPerMph150: 0.8,   // crosswind drift: ~0.8 yd per mph on a 150-yd shot. ROUGH ESTIMATE, unverified.
  maxWindMph: 40,
};

/** Splits wind into "into you" and "from the right" parts for a shot on `shotBearing`.
 *  windFromDeg is the direction the wind blows FROM (weather convention).
 *  head > 0 = into you, head < 0 = behind you. fromRight > 0 = wind from the right (pushes ball left). */
export function windParts(windFromDeg, speedMph, shotBearing) {
  const speed = Math.min(Math.max(speedMph || 0, 0), RULES.maxWindMph);
  const rel = (angleDiff(shotBearing, windFromDeg) * Math.PI) / 180;
  return { head: speed * Math.cos(rel), fromRight: speed * Math.sin(rel), rel: angleDiff(shotBearing, windFromDeg) };
}

/** Plain-words description of wind relative to the shot, e.g. "Into you, from the left". */
export function windWords({ head, fromRight }, speed) {
  if (!speed || speed < 2) return 'Calm';
  const h = Math.abs(head), c = Math.abs(fromRight);
  const along = head > 0 ? 'Into you' : 'Behind you';
  const side = fromRight > 0 ? 'from the right' : 'from the left';
  if (c < h * 0.4) return along;
  if (h < c * 0.4) return `Across, ${side}`;
  return `${along}, ${side}`;
}

/**
 * Plays-like distance.
 * input: { raw (yd), head (mph), dzFt (pin height minus your height), tempF, altFt }
 * Any missing input (null/undefined) is skipped, so the app still works offline.
 * Returns { total, parts: [{ key, label, yds }] } — parts are rounded and always add up to total.
 */
export function playsLike({ raw, head, dzFt, tempF, altFt }) {
  const parts = [];
  if (head != null && Math.abs(head) >= 0.5) {
    const pct = head > 0 ? RULES.headPctPerMph : RULES.tailPctPerMph;
    parts.push({ key: 'wind', label: head > 0 ? 'Headwind' : 'Tailwind', yds: raw * head * pct });
  }
  if (dzFt != null && Math.abs(dzFt) >= 1) {
    const dzYd = dzFt / 3;
    parts.push({
      key: 'slope',
      label: dzFt > 0 ? 'Uphill' : 'Downhill',
      yds: dzYd > 0 ? dzYd * RULES.uphillYdPerYd : dzYd * RULES.downhillYdPerYd,
    });
  }
  if (tempF != null) {
    const y = raw * ((RULES.baseTempF - tempF) / 10) * RULES.tempPctPer10F;
    if (Math.abs(y) >= 0.5) parts.push({ key: 'temp', label: tempF < RULES.baseTempF ? 'Cold air' : 'Warm air', yds: y });
  }
  if (altFt != null && altFt > 0) {
    const y = -raw * (altFt / 1000) * RULES.altPctPer1000ft;
    if (Math.abs(y) >= 0.5) parts.push({ key: 'alt', label: 'Altitude', yds: y });
  }
  const rounded = parts.map((p) => ({ ...p, yds: Math.round(p.yds) })).filter((p) => p.yds !== 0);
  const rawR = Math.round(raw);
  return { raw: rawR, total: rawR + rounded.reduce((s, p) => s + p.yds, 0), parts: rounded };
}

/**
 * Picks a club from the bag for a target carry.
 * bag: [{ name, carry, on }]. Returns { club, alt, note, kind } or null if the bag is empty.
 * kind: 'normal' | 'long' (can't reach) | 'short' (partial wedge)
 */
export function pickClub(bag, target) {
  // Only clubs that are on and have a real distance can be picked (off, blank, zero or junk distances are skipped).
  const clubs = (Array.isArray(bag) ? bag : [])
    .filter((c) => c && c.on && Number.isFinite(Number(c.carry)) && Number(c.carry) > 0)
    .map((c) => ({ ...c, carry: Number(c.carry) }))
    .sort((a, b) => b.carry - a.carry);
  if (!clubs.length || !(target > 0)) return null;
  const longest = clubs[0], shortest = clubs[clubs.length - 1];

  if (target > longest.carry + 8) {
    return { club: longest, alt: null, kind: 'long', note: `Out of reach. Your longest club carries ${longest.carry}.` };
  }
  if (target < shortest.carry - 8) {
    const pct = Math.round((target / shortest.carry) * 100 / 5) * 5;
    return { club: shortest, alt: null, kind: 'short', note: `Partial swing, about ${Math.max(pct, 20)}% of a full ${shortest.name}.` };
  }

  let best = clubs[0];
  for (const c of clubs) if (Math.abs(c.carry - target) < Math.abs(best.carry - target)) best = c;
  const gap = best.carry - target; // + = club goes past the target

  // Neighbor on the other side of the target, if the target falls between two clubs.
  const i = clubs.indexOf(best);
  const other = gap > 0 ? clubs[i + 1] : clubs[i - 1]; // shorter if best is long, longer if best is short
  let alt = null;
  if (other && Math.abs(gap) >= 3 && Math.abs(other.carry - target) <= 8) alt = other;

  let note = 'Full swing.';
  if (gap >= 4) note = 'Smooth swing, it goes a little past.';
  else if (gap <= -4) note = 'Full swing, it may come up a touch short.';
  return { club: best, alt, kind: 'normal', note };
}

/** How far the wind moves the ball sideways, in yards. Positive = pushed left. Rough estimate. */
export function driftYd(raw, fromRight) {
  return fromRight * RULES.driftYdPerMph150 * (raw / 150);
}

/**
 * Aim and shape tip in plain words.
 * shape: 'straight' | 'left' (your shot usually curves left) | 'right' (usually curves right).
 * Handedness-free on purpose: "curves left/right" means the same for every golfer.
 */
export function aimTip({ drift, head, shape }) {
  const tips = [];
  const d = Math.round(Math.abs(drift));
  if (d >= 3) {
    const pushed = drift > 0 ? 'left' : 'right';
    const aimSide = drift > 0 ? 'right' : 'left';
    if (shape === pushed) {
      tips.push({ title: `Aim ${d + 2} yds ${aimSide}`, body: `Wind pushes the ball ${pushed}, and your shot curves ${pushed} too, so give it extra room.` });
    } else if (shape === aimSide) {
      tips.push({ title: `Aim ${Math.max(Math.round(d / 2), 2)} yds ${aimSide}`, body: `Wind pushes the ball ${pushed}. Your usual curve to the ${aimSide} holds it against the wind.` });
    } else {
      tips.push({ title: `Aim ${d} yds ${aimSide}`, body: `Wind pushes the ball about ${d} yds ${pushed}. If you can curve it ${aimSide}, it holds straighter.` });
    }
  } else {
    tips.push({ title: 'Aim at the flag', body: 'The wind won’t move this one much sideways.' });
  }
  if (head >= 10) tips.push({ title: 'Into the wind', body: 'Take the extra club, swing smooth and keep it low.' });
  else if (head <= -10) tips.push({ title: 'Downwind', body: 'The ball flies with less spin and runs out more. Land it short of the pin.' });
  return tips;
}

/**
 * Honest error range in yards (±). Combines GPS, the pin position and the wind forecast.
 * gpsM: GPS accuracy in meters (null if a fixed spot); pinSet: user placed the pin;
 * greenDepthYd: depth of the green; windYds: size of the wind adjustment; gustMph - speedMph = gustiness.
 */
export function errorRange({ gpsM, pinSet, greenDepthYd, windYds, speedMph, gustMph }) {
  const gps = gpsM != null ? Math.min(gpsM, 30) * 1.09 : 2;
  const pin = pinSet ? 2 : Math.max((greenDepthYd || 30) / 3, 4);
  const gust = Math.max((gustMph || 0) - (speedMph || 0), 0);
  const wind = Math.abs(windYds || 0) * 0.25 + gust * 0.3;
  return Math.max(2, Math.round(Math.sqrt(gps ** 2 + pin ** 2 + wind ** 2)));
}

/** Typical amateur carry distances, a starting point the golfer edits once. */
export const DEFAULT_BAG = [
  { id: 'dr', name: 'Driver', carry: 220, on: true },
  { id: '3w', name: '3 Wood', carry: 200, on: true },
  { id: '5w', name: '5 Wood', carry: 185, on: false },
  // 3 and 4 Iron start OFF: most bags carry a hybrid or 5 Wood in these gaps, so turning them on by default
  // would put two clubs at nearly the same distance. The carries sit in the gaps so the list stays longest to shortest.
  { id: '3i', name: '3 Iron', carry: 180, on: false },
  { id: '4h', name: '4 Hybrid', carry: 175, on: true },
  { id: '4i', name: '4 Iron', carry: 170, on: false },
  { id: '5i', name: '5 Iron', carry: 165, on: true },
  { id: '6i', name: '6 Iron', carry: 155, on: true },
  { id: '7i', name: '7 Iron', carry: 145, on: true },
  { id: '8i', name: '8 Iron', carry: 135, on: true },
  { id: '9i', name: '9 Iron', carry: 125, on: true },
  { id: 'pw', name: 'Pitching Wedge', carry: 113, on: true },
  { id: 'gw', name: 'Gap Wedge', carry: 100, on: true },
  { id: 'sw', name: 'Sand Wedge', carry: 85, on: true },
  { id: 'lw', name: 'Lob Wedge', carry: 65, on: false },
];

/**
 * Turns whatever was saved on the phone into a safe, complete bag (pure: data in, data out).
 * - Result always has every DEFAULT_BAG club, in default order (longest to shortest).
 * - A saved club keeps its own carry and on/off exactly. A carry that is blank, zero, negative, over 400 yds or not a number
 *   falls back to the typical distance; an on/off that isn't true/false falls back to the default.
 * - A club the saved bag has never seen (added in a later version, like 3 Iron and 4 Iron) comes in OFF,
 *   so an existing player's setup and club picks don't change until they switch it on.
 * - Missing, corrupt or empty saved data (not a list, junk entries) gives the plain defaults.
 */
export const MAX_CARRY = 400; // yds; the bag screen's own limit. Anything saved above this is junk.
export function mergeBag(saved) {
  const fresh = () => DEFAULT_BAG.map((c) => ({ ...c }));
  if (!Array.isArray(saved)) return fresh();
  const byId = {};
  for (const c of saved) if (c && typeof c === 'object' && typeof c.id === 'string') byId[c.id] = c;
  if (!DEFAULT_BAG.some((d) => byId[d.id])) return fresh();
  return DEFAULT_BAG.map((d) => {
    const s = byId[d.id];
    if (!s) return { ...d, on: false };
    const carry = Number(s.carry);
    return {
      ...d, ...s, id: d.id,
      name: typeof s.name === 'string' && s.name.trim() ? s.name : d.name,
      carry: Number.isFinite(carry) && carry > 0 && carry <= MAX_CARRY ? carry : d.carry,
      on: typeof s.on === 'boolean' ? s.on : d.on,
    };
  });
}

// ---------- Learn my club distances ----------
// You mark a shot (GPS spot + club); the next mark (a tap where the ball landed) gives the straight-line yards. Nothing else ends a shot.
// Pure functions: data in, data out. Nothing here ever changes the bag; only the "use this" tap does.

export const LEARN = {
  minYd: 20,        // shorter is a chip, a putt or a mis-tap
  maxYd: 350,      // longer is a wrong mark (walked to the next hole)
  maxAccM: 15,     // GPS worse than this (meters) is too rough to measure a shot
  keep: 10,        // shots kept per club (newest)
  minShots: 3,     // fewer than this shows no learned distance
  trimFrom: 6,     // from this many shots, drop the highest and lowest `trimEach`
  trimEach: 2,
  staleMin: 40,    // a mark older than this is forgotten
};

const isPt = (p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

/** Can this club's shots be learned? Anything with an id except a putter. */
export function isLearnable(club) {
  if (!club || typeof club.id !== 'string' || !club.id) return false;
  return club.id !== 'pt' && !/putter/i.test(String(club.name || ''));
}

/**
 * Is this pair of GPS marks a real shot? input: { from, to: [lat,lon]|null, fromAccM, toAccM (meters), fromAt, toAt (ms, optional) }
 * Returns { ok:true, yd } (whole yards) or { ok:false, why, say } with why = 'no-gps' | 'gps' | 'too-short' | 'too-long' | 'stale'.
 */
export function judgeShot({ from, to, fromAccM, toAccM, fromAt, toAt }) {
  const no = (why, say, yd) => ({ ok: false, why, say, ...(yd != null ? { yd } : {}) });
  if (!isPt(from) || !isPt(to)) return no('no-gps', 'No GPS fix, so that shot wasn’t counted.');
  const bad = (a) => !(typeof a === 'number' && a >= 0 && a <= LEARN.maxAccM);
  if (bad(fromAccM) || bad(toAccM)) return no('gps', `GPS wasn’t accurate enough (better than ${LEARN.maxAccM} m is needed), so that shot wasn’t counted.`);
  if (Number.isFinite(fromAt) && Number.isFinite(toAt) && (toAt - fromAt) / 60000 > LEARN.staleMin) return no('stale', 'That mark was too old, so it wasn’t counted.');
  const yd = distanceYd(from, to);
  if (yd < LEARN.minYd) return no('too-short', `That was under ${LEARN.minYd} yds, so it wasn’t counted.`, Math.round(yd));
  if (yd > LEARN.maxYd) return no('too-long', `That was over ${LEARN.maxYd} yds, so it wasn’t counted.`, Math.round(yd));
  return { ok: true, yd: Math.round(yd) };
}

/** Cleans one club's saved shots into [{ yd, at }], oldest first, only real numbers in range, newest 10 kept. */
export function cleanShotList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((s) => (typeof s === 'number' ? { yd: s, at: 0 } : s))
    .filter((s) => s && Number.isFinite(s.yd) && s.yd >= LEARN.minYd && s.yd <= LEARN.maxYd)
    .map((s) => ({ yd: Math.round(s.yd), at: Number.isFinite(s.at) ? s.at : 0 }))
    .slice(-LEARN.keep);
}

/** Cleans everything saved: { [clubId]: [{ yd, at }] }. Junk (not an object, odd ids) becomes {}. */
export function cleanShots(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of Object.keys(raw)) {
    const l = cleanShotList(raw[id]);
    if (l.length) out[id] = l;
  }
  return out;
}

/** Adds a shot (newest last), keeping the last 10. Returns a new list. */
export function addShot(list, yd, at = Date.now()) {
  return cleanShotList([...cleanShotList(list), { yd, at }]);
}

/**
 * The learned carry: needs 3+ shots. From 6 shots, the highest 2 and lowest 2 are dropped first.
 * Returns { carry (whole yds), n (shots kept), used (shots averaged) } or null.
 */
export function learnedCarry(list) {
  const yds = cleanShotList(list).map((s) => s.yd);
  if (yds.length < LEARN.minShots) return null;
  let use = yds.slice().sort((a, b) => a - b);
  if (use.length >= LEARN.trimFrom) use = use.slice(LEARN.trimEach, use.length - LEARN.trimEach);
  return { carry: Math.round(use.reduce((s, v) => s + v, 0) / use.length), n: yds.length, used: use.length };
}

/**
 * One row per learnable club in the bag, for the My Bag screen.
 * { id, name, on, typed (the number in the bag), n, shots:[{yd, at}] newest first, learned (yds|null), used, diff (learned - typed | null), canUse }
 * Shots saved for a club that is no longer in the bag are ignored.
 */
export function learnSummary(bag, shots) {
  const all = cleanShots(shots);
  return (Array.isArray(bag) ? bag : []).filter(isLearnable).map((c) => {
    const list = all[c.id] || [];
    const L = learnedCarry(list);
    const typed = Number(c.carry);
    return {
      id: c.id, name: c.name, on: !!c.on, typed: Number.isFinite(typed) ? typed : null,
      n: list.length, shots: list.slice().reverse(),
      learned: L ? L.carry : null, used: L ? L.used : 0,
      diff: L && Number.isFinite(typed) ? L.carry - typed : null,
      canUse: !!L && L.carry !== typed,
    };
  });
}

/** Short club label for tight spaces, e.g. "7i", "PW". */
export function shortName(name) {
  const m = name.match(/^(\d)\s*(Iron|Wood|Hybrid)$/i);
  if (m) return m[1] + { iron: 'i', wood: 'W', hybrid: 'H' }[m[2].toLowerCase()];
  return { Driver: 'Dr', 'Pitching Wedge': 'PW', 'Gap Wedge': 'GW', 'Sand Wedge': 'SW', 'Lob Wedge': 'LW' }[name] || name;
}
