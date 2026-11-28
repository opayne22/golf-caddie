// Geometry helpers. Points are [lat, lon] arrays. Pure functions, no browser APIs.

const R = 6371008.8; // Earth radius in meters
export const M_TO_YD = 1.0936133;

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Distance in meters between two [lat, lon] points (haversine). */
export function distanceM(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const distanceYd = (a, b) => distanceM(a, b) * M_TO_YD;

/** Compass bearing from a to b, 0–360 (0 = north, 90 = east). */
export function bearing(a, b) {
  const φ1 = rad(a[0]);
  const φ2 = rad(b[0]);
  const Δλ = rad(b[1] - a[1]);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Point reached by going `meters` from `a` on compass `bearingDeg`. */
export function destination(a, bearingDeg, meters) {
  const δ = meters / R;
  const θ = rad(bearingDeg);
  const φ1 = rad(a[0]);
  const λ1 = rad(a[1]);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 =
    λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [deg(φ2), ((deg(λ2) + 540) % 360) - 180];
}

/** Signed angle difference b - a, in (-180, 180]. */
export function angleDiff(a, b) {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** Local flat coordinates (meters east, meters north) of p relative to origin. Fine over a golf hole. */
export function toLocal(origin, p) {
  const x = rad(p[1] - origin[1]) * R * Math.cos(rad(origin[0]));
  const y = rad(p[0] - origin[0]) * R;
  return [x, y];
}

/** Inverse of toLocal. */
export function fromLocal(origin, [x, y]) {
  const lat = origin[0] + deg(y / R);
  const lon = origin[1] + deg(x / (R * Math.cos(rad(origin[0]))));
  return [lat, lon];
}

/** Area-weighted centroid of a polygon (list of [lat, lon]). Falls back to the vertex average. */
export function centroid(poly) {
  if (!poly || poly.length === 0) return null;
  const o = poly[0];
  const pts = poly.map((p) => toLocal(o, p));
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    a += f;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-6) {
    const avg = pts.reduce((s, [x, y]) => [s[0] + x, s[1] + y], [0, 0]).map((v) => v / pts.length);
    return fromLocal(o, avg);
  }
  return fromLocal(o, [cx / (3 * a), cy / (3 * a)]);
}

/** Is point p inside the polygon? (Ray casting in local coordinates.) */
export function pointInPolygon(p, poly) {
  if (!poly || poly.length < 3) return false;
  const o = poly[0];
  const [px, py] = toLocal(o, p);
  const pts = poly.map((q) => toLocal(o, q));
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Front and back of the green as seen from the player: the nearest and farthest
 * green-edge distances measured along the line from the player to the green center.
 * Returns yards, or null if there is no outline.
 */
export function frontBackYd(player, center, outline) {
  if (!outline || outline.length < 3) return null;
  const b = bearing(player, center);
  let min = Infinity, max = -Infinity;
  for (const p of outline) {
    const along = distanceYd(player, p) * Math.cos(rad(angleDiff(b, bearing(player, p))));
    if (along < min) min = along;
    if (along > max) max = along;
  }
  return { front: min, back: max };
}

/** Depth of the green in yards along a given bearing (used for the "pin unknown" error range). */
export function depthYd(outline, bearingDeg) {
  if (!outline || outline.length < 3) return null;
  const o = outline[0];
  const θ = rad(bearingDeg);
  const ux = Math.sin(θ), uy = Math.cos(θ);
  let min = Infinity, max = -Infinity;
  for (const p of outline) {
    const [x, y] = toLocal(o, p);
    const d = x * ux + y * uy;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return (max - min) * M_TO_YD;
}
