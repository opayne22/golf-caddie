// Green reading: the shape of a green from a 1-meter height map, and a simulated putt on it.
// Pure functions (no screen code), so they're easy to test.
//
// Green data (from data/raintree.json → greens[id]):
//   { s, w, n, e: box edges (lat/lon), rows, cols, cm: [[height in cm above the lowest point | null]], fit }

import { toLocal, fromLocal, distanceM, bearing, angleDiff, pointInPolygon } from './geo.js';

const G = 9.81;
const CUP_M = 0.054;       // hole radius (4.25 in diameter)
const PAST_M = 0.4;        // aim to finish about 16 in past the hole ("die it in firmly")
export const FT = 3.28084;
export const IN = 39.3701;

/** Height surface for one green: height at a point, and a smoothed slope at a point. */
export function makeSurface(g) {
  if (!g || !g.cm || !g.rows || !g.cols) return null;
  const { s, w, n, e, rows, cols, cm } = g;
  const lat0 = (s + n) / 2;
  const cellX = ((e - w) * 111195 * Math.cos((lat0 * Math.PI) / 180)) / cols; // meters per column
  const cellY = ((n - s) * 111195) / rows;                                      // meters per row
  const origin = [n, w]; // top-left corner

  // Grid position (fractional row/col) of a lat/lon, cell centers at +0.5.
  const rc = (p) => {
    const [x, y] = toLocal(origin, p);
    return [-y / cellY - 0.5, x / cellX - 0.5];
  };
  const cell = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols ? cm[r][c] : null);

  /** Height in meters (relative), or null off the map. Bilinear between the 4 nearest cells. */
  function heightAt(p) {
    const [r, c] = rc(p);
    const r0 = Math.floor(r), c0 = Math.floor(c);
    const fr = r - r0, fc = c - c0;
    const v = [cell(r0, c0), cell(r0, c0 + 1), cell(r0 + 1, c0), cell(r0 + 1, c0 + 1)];
    if (v.some((x) => x == null)) {
      const near = cell(Math.round(r), Math.round(c));
      return near == null ? null : near / 100;
    }
    return ((v[0] * (1 - fc) + v[1] * fc) * (1 - fr) + (v[2] * (1 - fc) + v[3] * fc) * fr) / 100;
  }

  /**
   * Smoothed slope at a point: a least-squares plane through every cell within `radius` meters.
   * Smoothing matters: the height map has a few cm of noise per cell, far bigger than a green's real tilt per meter.
   * Returns { gx, gy } (rise per meter going east / north), or null if too few cells.
   */
  function gradientAt(p, radius = 4) {
    const [r, c] = rc(p);
    const rr = Math.ceil(radius / cellY) + 1, cc = Math.ceil(radius / cellX) + 1;
    let n0 = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
    for (let i = Math.floor(r) - rr; i <= Math.ceil(r) + rr; i++) {
      for (let j = Math.floor(c) - cc; j <= Math.ceil(c) + cc; j++) {
        const z = cell(i, j);
        if (z == null) continue;
        const x = (j - c) * cellX, y = -(i - r) * cellY;
        const d2 = x * x + y * y;
        if (d2 > radius * radius) continue;
        const zz = z / 100;
        n0++; sx += x; sy += y; sz += zz; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * zz; syz += y * zz;
      }
    }
    if (n0 < 6) return null;
    const xm = sx / n0, ym = sy / n0, zm = sz / n0;
    const Sxx = sxx - n0 * xm * xm, Syy = syy - n0 * ym * ym, Sxy = sxy - n0 * xm * ym;
    const Sxz = sxz - n0 * xm * zm, Syz = syz - n0 * ym * zm;
    const det = Sxx * Syy - Sxy * Sxy;
    if (Math.abs(det) < 1e-9) return null;
    return { gx: (Sxz * Syy - Syz * Sxy) / det, gy: (Syz * Sxx - Sxz * Sxy) / det };
  }

  /** Slope as % and the compass direction it falls toward. */
  function slopeAt(p, radius) {
    const g = gradientAt(p, radius);
    if (!g) return null;
    return { pct: Math.hypot(g.gx, g.gy) * 100, downhill: (Math.atan2(-g.gx, -g.gy) * 180 / Math.PI + 360) % 360, ...g };
  }

  return { heightAt, gradientAt, slopeAt, cellX, cellY, box: { s, w, n, e }, fit: g.fit || null };
}

/** Meters from a point to the nearest edge of a polygon. */
export function edgeDistanceM(p, outline) {
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = toLocal(p, outline[i]), b = toLocal(p, outline[(i + 1) % outline.length]);
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy));
  }
  return best;
}

/** Slope arrows across the green for drawing: one every `spacing` meters, inside the outline,
 *  leaving out a 2 m band along the edge where banks and collars exaggerate the slope. */
export function slopeField(surface, outline, spacing = 3, edgeM = 2) {
  if (!surface || !outline) return [];
  const { s, w, n, e } = surface.box;
  const o = [s, w];
  const [W] = toLocal(o, [s, e]);
  const [, H] = toLocal(o, [n, w]);
  const out = [];
  for (let y = spacing / 2; y < H; y += spacing) {
    for (let x = spacing / 2; x < W; x += spacing) {
      const p = fromLocal(o, [x, y]);
      if (!pointInPolygon(p, outline) || edgeDistanceM(p, outline) < edgeM) continue;
      const sl = surface.slopeAt(p);
      if (sl) out.push({ p, pct: sl.pct, downhill: sl.downhill });
    }
  }
  return out;
}

/** Stimpmeter → rolling deceleration (m/s²). A ball leaving the stimpmeter at 1.83 m/s rolls `stimpFt` feet on flat. */
export const decelFromStimp = (stimpFt) => (1.83 * 1.83) / (2 * (stimpFt / FT));

/**
 * Rolls a ball on the green. Positions in meters relative to the hole (x east, y north).
 * Gravity pulls the ball downhill (5/7 g × slope, for a rolling ball); friction slows it at a steady rate.
 * Returns the path and whether it dropped (passed over the cup slowly enough).
 */
export function roll({ surface, hole, start, angle, speed, decel, maxT = 20 }) {
  const dt = 0.01;
  let x = start[0], y = start[1];
  let vx = speed * Math.sin(angle), vy = speed * Math.cos(angle);
  const path = [[x, y]];
  let closest = Infinity, closestAt = null, holed = false, t = 0;
  const gradCache = new Map();
  const grad = (px, py) => {
    if (!surface) return { gx: 0, gy: 0 };
    const key = `${Math.round(px * 2)},${Math.round(py * 2)}`; // reuse within 0.5 m
    if (!gradCache.has(key)) gradCache.set(key, surface.gradientAt(fromLocal(hole, [px, py])) || { gx: 0, gy: 0 });
    return gradCache.get(key);
  };
  while (t < maxT) {
    const v = Math.hypot(vx, vy);
    if (v < 0.01) break;
    const g = grad(x, y);
    const ax = -(vx / v) * decel - (5 / 7) * G * g.gx;
    const ay = -(vy / v) * decel - (5 / 7) * G * g.gy;
    const nvx = vx + ax * dt, nvy = vy + ay * dt;
    // Stop if friction would reverse the ball (it has come to rest on a gentle slope).
    if (nvx * vx + nvy * vy < 0 && Math.hypot(nvx, nvy) < decel * dt * 2) { vx = 0; vy = 0; break; }
    vx = nvx; vy = nvy;
    x += vx * dt; y += vy * dt;
    t += dt;
    const d = Math.hypot(x, y);
    if (d < closest) { closest = d; closestAt = { x, y, v: Math.hypot(vx, vy) }; }
    // Over the cup at a speed it can drop at (about 1.6 m/s max for a center hit).
    if (d < CUP_M && Math.hypot(vx, vy) < 1.6) holed = true;
    if (path.length < 2000 && Math.round(t * 100) % 5 === 0) path.push([x, y]);
  }
  path.push([x, y]);
  return { path, end: [x, y], closest, closestAt, holed };
}

/**
 * Reads a putt: finds the start line and pace that roll the ball into the hole, finishing ~16 in past if it missed.
 * ball, hole: [lat, lon]. Returns everything the screen shows, in feet and inches.
 */
export function readPutt({ surface: raw, ball, hole, stimp = 10, strength = 1 }) {
  const decel = decelFromStimp(stimp);
  // "Break strength" lets the golfer tone the slopes down (or up) once they've checked a few reads on the course.
  const surface = raw && strength !== 1 ? {
    ...raw,
    heightAt: (p) => { const h = raw.heightAt(p); return h == null ? null : h * strength; },
    gradientAt: (p, r) => { const g = raw.gradientAt(p, r); return g && { gx: g.gx * strength, gy: g.gy * strength }; },
    slopeAt: (p, r) => { const s2 = raw.slopeAt(p, r); return s2 && { ...s2, pct: s2.pct * strength, gx: s2.gx * strength, gy: s2.gy * strength }; },
  } : raw;
  const start = toLocal(hole, ball);
  const dist = Math.hypot(start[0], start[1]);
  const lineAngle = Math.atan2(-start[0], -start[1]); // from ball toward the hole
  const dh = surface ? (surface.heightAt(hole) ?? 0) - (surface.heightAt(ball) ?? 0) : 0;

  const flatSpeed = (d) => Math.sqrt(Math.max(0, 2 * decel * d));
  const len = dist || 1;
  const ux = -start[0] / len, uy = -start[1] / len; // unit vector ball → hole

  // For a start line, find the pace (by halving the range) that finishes PAST_M beyond the hole, then
  // report how far left/right of the hole the ball passed. + = passed right (as seen from the ball).
  function tryLine(angle) {
    let lo = 0.05, hi = 7, r = null, speed = 0;
    for (let i = 0; i < 18; i++) {
      speed = (lo + hi) / 2;
      r = roll({ surface, hole, start, angle, speed, decel });
      const along = r.end[0] * ux + r.end[1] * uy;
      if (along > PAST_M) hi = speed; else lo = speed;
    }
    const ca = r.closestAt || { x: r.end[0], y: r.end[1] };
    const side = ca.x * uy - ca.y * ux;
    return { angle, speed, r, side, err: Math.abs(side) };
  }

  // Home in on the start line (secant steps), never more than 70° off the straight line.
  const LIMIT = (70 * Math.PI) / 180;
  const clampA = (a) => lineAngle + Math.max(-LIMIT, Math.min(LIMIT, angleDiff(lineAngle * 180 / Math.PI, a * 180 / Math.PI) * Math.PI / 180));
  let a0 = tryLine(lineAngle);
  let best = a0;
  let a1 = tryLine(clampA(lineAngle - Math.atan2(a0.side, Math.max(dist, 0.5))));
  if (a1.err < best.err) best = a1;
  for (let i = 0; i < 12 && best.err > 0.02; i++) {
    const dSide = a1.side - a0.side;
    const next = Math.abs(dSide) > 1e-6
      ? a1.angle - a1.side * (a1.angle - a0.angle) / dSide
      : a1.angle - Math.atan2(a1.side, Math.max(dist, 0.5));
    a0 = a1;
    a1 = tryLine(clampA(next));
    if (a1.err < best.err) best = a1;
  }

  // Aim point: where the start line passes the hole, measured sideways from the hole.
  const offsetM = Math.sin(best.angle - lineAngle) * dist; // + = aim right of the hole
  const playsLikeM = (best.speed * best.speed) / (2 * decel) - PAST_M; // flat-green length with the same pace
  const sl = surface ? surface.slopeAt(hole) : null;
  return {
    distFt: dist * FT,
    elevIn: dh * IN,                    // + = hole is higher (uphill)
    aimIn: offsetM * IN,                // + = aim right of the hole
    playsLikeFt: Math.max(0, playsLikeM * FT),
    breakWord: Math.abs(offsetM * IN) < 2 ? 'Straight' : offsetM > 0 ? 'Breaks right to left' : 'Breaks left to right',
    // A good read passes within ~2 in of the hole; much worse means a ridge or a spot the ball can't hold.
    converged: best.err < 0.06 && Math.abs(offsetM) < Math.max(1.5, dist * 0.6),
    path: best.r.path.map(([x, y]) => fromLocal(hole, [x, y])),
    // Where to aim: on the start line, level with the hole.
    aimPoint: fromLocal(hole, [start[0] + Math.sin(best.angle) * dist, start[1] + Math.cos(best.angle) * dist]),
    holeSlopePct: sl ? sl.pct : null,
    flatSpeed: flatSpeed(dist),
  };
}

/** Plain words for an aim offset, e.g. "2 cups outside right", "Inside left edge". A cup is 4.25 in. */
export function aimWords(aimIn) {
  const a = Math.abs(aimIn);
  if (a < 1.5) return 'Center of the cup';
  const side = aimIn > 0 ? 'right' : 'left';
  if (a < 2.2) return `Inside ${side} edge`;
  if (a < 4) return `${side[0].toUpperCase() + side.slice(1)} edge`;
  const cups = Math.round(a / 4.25 * 2) / 2;
  return `${cups} cup${cups === 1 ? '' : 's'} outside ${side}`;
}

/** Ball spot a given distance from the hole, back along the direction toward `from` (e.g. where you walked from). */
export function ballFromWalk(hole, from, feet) {
  const b = bearing(hole, from);
  return fromLocal(hole, [Math.sin((b * Math.PI) / 180) * (feet / FT), Math.cos((b * Math.PI) / 180) * (feet / FT)]);
}

export { distanceM, angleDiff };
