// Builds everything the hole screen shows from the current inputs. Pure: easy to test.

import { distanceYd, bearing, frontBackYd, depthYd, destination, distanceM } from './geo.js';
import { readPutt, FT } from './greenread.js';
import { windParts, windWords, playsLike, pickClub, driftYd, aimTip, errorRange } from './caddie.js';

/** Where the demo pretends you are: ~150 yds short of the green on the line of the hole (or the tee on short holes). */
export function demoSpot(hole) {
  if (!hole?.green) return null;
  const c = hole.green.center;
  const line = hole.line?.length ? hole.line : null;
  const from = line ? line[Math.max(0, line.length - 2)] : null;
  const tee = hole.tee || from;
  if (!tee) return destination(c, 180, 137);
  const len = distanceYd(tee, c);
  if (len < 210) return tee;
  const back = bearing(c, from && distanceM(from, c) > 20 ? from : tee);
  return destination(c, back, 150 / 1.0936);
}

/**
 * Saved pins that still make sense for this course: { [holeIndex]: [lat, lon] }.
 * A pin is dropped if the hole doesn't exist or has no green, or the pin is more than 60 m from that green's middle
 * (the green was re-mapped, or the pin was saved for a different course layout). Pure.
 */
export function keepPinsOnGreens(holes, pins) {
  const out = {};
  if (!Array.isArray(holes) || !pins || typeof pins !== 'object') return out;
  for (const k of Object.keys(pins)) {
    const p = pins[k], c = holes[k]?.green?.center;
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || !c) continue;
    if (distanceM(p, c) <= 60) out[k] = p;
  }
  return out;
}

/** How many pins are set today for this course ({ [holeIndex]: [lat, lon] }). Junk entries don't count. Pure. */
export function countPins(pins) {
  if (!pins || typeof pins !== 'object') return 0;
  return Object.keys(pins).filter((k) => { const p = pins[k]; return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite); }).length;
}

/**
 * What the Green & putt screen may show. Rule 4.3: in Tournament mode it is distance only, so no slope colors or
 * arrows, no break, no aim line and no putt advice. Returns the pieces the map and the read card are built from.
 * input: { tournament, sf: { s: surface, field } | null, ball, pin, stimp, breakPct }  (sf null = no slope map for this green)
 * Returns { surface, field, read, path, aim, hasSlope }. `read` is null until there is a ball.
 * Pure (readPutt does the rolling math, only when slope is allowed).
 */
export function greenReading({ tournament, sf, ball, pin, stimp = 10, breakPct = 100 }) {
  if (tournament) {
    // Only the straight-line distance survives. Every slope/break/aim field is flat or empty.
    const distFt = ball && pin ? distanceM(ball, pin) * FT : 0;
    return {
      surface: null, field: null, path: null, aim: null, hasSlope: false,
      read: ball ? { distFt, elevIn: 0, aimIn: 0, playsLikeFt: distFt, breakWord: 'Straight', converged: true, path: [], aimPoint: null, holeSlopePct: null, flatSpeed: 0 } : null,
    };
  }
  const read = ball ? readPutt({ surface: sf?.s || null, ball, hole: pin, stimp, strength: breakPct / 100 }) : null;
  return {
    surface: sf?.s || null, field: sf?.field || null, hasSlope: !!sf, read,
    path: sf ? read?.path || null : null,
    aim: sf && read && Math.abs(read.aimIn) >= 1.5 ? read.aimPoint : null,
  };
}

/**
 * input: { hole, player:[lat,lon]|null, pin:[lat,lon]|null (user-set), accM, weather, dzFt, bag, settings }
 * Returns a view model, or { empty: reason } when there is nothing to measure.
 */
export function holeModel({ hole, player, pin, accM, weather, dzFt, bag, settings }) {
  if (!hole?.green) return { empty: 'unmapped' };
  if (!player) return { empty: 'no-position' };

  const target = pin || hole.green.center;
  const raw = distanceYd(player, target);
  const shotBearing = bearing(player, target);
  const fb = frontBackYd(player, hole.green.center, hole.green.outline);
  const model = {
    raw: Math.round(raw),
    front: fb ? Math.round(fb.front) : null,
    back: fb ? Math.round(fb.back) : null,
    center: Math.round(distanceYd(player, hole.green.center)),
    pinSet: !!pin,
    shotBearing,
    tournament: !!settings.tournament,
    far: raw > 700,
  };
  if (settings.tournament) return model;

  const w = weather && weather.speedMph != null && weather.fromDeg != null ? weather : null;
  const parts = w ? windParts(w.fromDeg, w.speedMph, shotBearing) : null;
  const pl = playsLike({
    raw,
    head: parts ? parts.head : null,
    dzFt: dzFt ?? null,
    tempF: weather?.tempF ?? null,
    altFt: weather?.altFt ?? null,
  });
  const windYds = pl.parts.find((p) => p.key === 'wind')?.yds || 0;
  const drift = parts ? driftYd(raw, parts.fromRight) : 0;

  Object.assign(model, {
    plays: pl.total,
    parts: pl.parts,
    pick: pickClub(bag, pl.total),
    wind: w ? {
      speed: Math.round(w.speedMph),
      gust: w.gustMph != null ? Math.round(w.gustMph) : null,
      words: windWords(parts, w.speedMph),
      // Arrow angle on screen: where the wind blows TOWARD, relative to your shot (0 = toward the flag).
      arrowDeg: (w.fromDeg + 180 - shotBearing + 360) % 360,
    } : null,
    dzFt: dzFt == null ? null : Math.round(dzFt),
    tempF: weather?.tempF != null ? Math.round(weather.tempF) : null,
    tips: aimTip({ drift, head: parts ? parts.head : 0, shape: settings.shape }),
    err: errorRange({
      gpsM: accM,
      pinSet: !!pin,
      greenDepthYd: depthYd(hole.green.outline, shotBearing),
      windYds,
      speedMph: w?.speedMph,
      gustMph: w?.gustMph,
    }),
  });
  return model;
}
