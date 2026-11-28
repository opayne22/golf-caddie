// Builds everything the hole screen shows from the current inputs. Pure: easy to test.

import { distanceYd, bearing, frontBackYd, depthYd, destination, distanceM } from './geo.js';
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
