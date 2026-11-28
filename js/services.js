// Talks to the free online data services: course maps, wind and elevation.
// Each call has a time limit, retries once, and tries a backup server where one exists.

import { normalizeCourse, bboxQuery, nearbyQuery, fromOsmApi, clipToBox } from './course.js';
import { distanceM } from './geo.js';

export class ServiceError extends Error {
  constructor(message, kind = 'network') { super(message); this.kind = kind; }
}

async function fetchJSON(url, { timeout = 15000, init = {} } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ServiceError('The server is busy right now. Try again in a minute.', 'busy');
    }
    if (!res.ok) throw new ServiceError(`Server said ${res.status}.`, 'server');
    return await res.json();
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    if (e.name === 'AbortError') {
      throw new ServiceError(typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'You’re offline.' : 'That’s taking too long. The free map servers may be busy, or your signal is weak. Try again in a minute.', 'timeout');
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ServiceError('You’re offline.', 'offline');
    throw new ServiceError('Couldn’t reach the server. Check your signal and try again.', 'network');
  } finally {
    clearTimeout(t);
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Course maps (OpenStreetMap) ----------

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

async function overpass(query, timeout = 30000, attempts = 2, servers = OVERPASS) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await wait(1500);
    for (const url of servers) {
      try {
        return await fetchJSON(url, {
          timeout,
          init: { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query) },
        });
      } catch (e) {
        last = e;
        if (e.kind === 'offline') throw e;
      }
    }
  }
  throw last;
}

const courseName = (tags) => tags?.name || 'Unnamed golf course';

/** Golf courses near a point (about 17 miles), closest first. Fast name-search service first, map server as backup. */
export async function nearbyCourses(lat, lon) {
  try {
    const d = 0.25;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=50&bounded=1&q=golf+course&viewbox=${lon - d},${lat + d},${lon + d},${lat - d}`;
    const list = (await fetchJSON(url, { timeout: 12000 }))
      .filter((r) => r.type === 'golf_course' && r.name && (r.osm_type === 'way' || r.osm_type === 'relation'))
      .map((r) => {
        const center = [parseFloat(r.lat), parseFloat(r.lon)];
        const bb = (r.boundingbox || []).map(Number);
        return {
          id: `${r.osm_type}/${r.osm_id}`, name: r.name, center,
          bbox: bb.length === 4 ? [bb[0], bb[2], bb[1], bb[3]] : null,
          place: (r.display_name || '').split(',').slice(2, 4).join(',').trim(),
          distanceMi: distanceM([lat, lon], center) / 1609.34,
        };
      });
    if (list.length) return list.sort((a, b) => a.distanceMi - b.distanceMi).slice(0, 20);
  } catch { /* fall back to the map server below */ }
  const data = await overpass(nearbyQuery(lat, lon), 15000, 1);
  return data.elements
    .filter((e) => e.center && e.tags?.name) // unnamed outlines are usually driving ranges or mistakes
    .map((e) => ({
      id: `${e.type}/${e.id}`,
      name: courseName(e.tags),
      center: [e.center.lat, e.center.lon],
      bbox: e.bounds ? [e.bounds.minlat, e.bounds.minlon, e.bounds.maxlat, e.bounds.maxlon] : null,
      place: e.tags['addr:city'] || '',
      distanceMi: distanceM([lat, lon], [e.center.lat, e.center.lon]) / 1609.34,
    }))
    .sort((a, b) => a.distanceMi - b.distanceMi)
    .slice(0, 20);
}

/**
 * Search courses by name. Two searches run together and are merged:
 *  1) OpenStreetMap's name search (Nominatim), worldwide. It matches loosely, so we also try
 *     the words + "golf course" (e.g. "Renaissance Park Golf" only finds the right one that way).
 *  2) If we know roughly where you are, golf courses within ~60 miles whose name contains your words.
 * Closest first when we know where you are.
 */
export async function searchCourses(text, near) {
  const q = text.trim().replace(/\s+/g, ' ');
  if (q.length < 3) throw new ServiceError('Type at least 3 letters.', 'input');

  const base = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&q=';
  const bias = near ? `&viewbox=${near[1] - 1},${near[0] + 1},${near[1] + 1},${near[0] - 1}` : '';
  const isGolf = (r) => r.type === 'golf_course' && (r.osm_type === 'way' || r.osm_type === 'relation');
  const variants = [q];
  if (!/golf/i.test(q)) variants.push(`${q} golf course`);
  else if (!/course|club|links/i.test(q)) variants.push(`${q} course`);

  const nominatim = (async () => {
    const out = [];
    for (let i = 0; i < variants.length; i++) {
      if (i) await wait(1100); // Nominatim allows about 1 request per second
      try {
        for (const r of await fetchJSON(base + encodeURIComponent(variants[i]) + bias)) {
          if (!isGolf(r)) continue;
          const center = [parseFloat(r.lat), parseFloat(r.lon)];
          const bb = (r.boundingbox || []).map(Number);
          out.push({ id: `${r.osm_type}/${r.osm_id}`, name: r.name || q, center,
            bbox: bb.length === 4 ? [bb[0], bb[2], bb[1], bb[3]] : null,
            place: (r.display_name || '').split(',').slice(2, 4).join(',').trim() });
        }
      } catch (e) { if (i === variants.length - 1 && !out.length) throw e; }
    }
    return out;
  })();

  const local = near ? (async () => {
    const words = q.replace(/\b(golf|course|club|country|the|cc|gc)\b/gi, ' ').trim().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return [];
    const re = words.map((w) => w.replace(/[^\p{L}\p{N}']/gu, '')).filter(Boolean).join('.*');
    const around = `(around:100000,${near[0]},${near[1]})`;
    const data = await overpass(`[out:json][timeout:20];(way["leisure"="golf_course"]["name"~"${re}",i]${around};relation["leisure"="golf_course"]["name"~"${re}",i]${around};);out center bb tags;`, 6000, 1);
    return data.elements.filter((e) => e.center).map((e) => ({
      id: `${e.type}/${e.id}`, name: courseName(e.tags), center: [e.center.lat, e.center.lon], place: e.tags['addr:city'] || '',
      bbox: e.bounds ? [e.bounds.minlat, e.bounds.minlon, e.bounds.maxlat, e.bounds.maxlon] : null,
    }));
  })().catch(() => []) : Promise.resolve([]);

  // Name search first; then give the nearby search a short grace period (it's often slow when the map server is busy).
  let named = [], nameError = null;
  try { named = await nominatim; } catch (e) { nameError = e; }
  const nearby = nameError ? await local : await Promise.race([local, wait(2500).then(() => [])]);
  if (nameError && !nearby.length) throw nameError;
  const merged = new Map();
  for (const r of [...nearby, ...named]) if (!merged.has(r.id)) merged.set(r.id, r);
  const list = [...merged.values()].map((r) => ({ ...r, distanceMi: near ? distanceM(near, r.center) / 1609.34 : null }));
  if (near) list.sort((x, y) => x.distanceMi - y.distanceMi);
  return list.slice(0, 15);
}

/**
 * Downloads one course's holes and greens and turns them into the app's format.
 * The free map servers are often overloaded, so it tries three in turn:
 * the main Overpass server (briefly), the main OpenStreetMap server (fast, but meant for light use), then a backup Overpass server.
 */
export async function downloadCourse({ id, name, center, bbox }) {
  const pad = 0.0015; // ~150 m, so greens right on the edge are included
  const box = bbox
    ? [bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad]
    : [center[0] - 0.012, center[1] - 0.015, center[0] + 0.012, center[1] + 0.015];
  const tries = [
    () => overpass(bboxQuery(box), 12000, 1, [OVERPASS[0]]).then((d) => d.elements),
    () => fetchJSON(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${box[1]},${box[0]},${box[3]},${box[2]}`, { timeout: 25000 })
      .then((d) => fromOsmApi(d.elements || [])),
    () => overpass(bboxQuery(box), 25000, 1, [OVERPASS[1]]).then((d) => d.elements),
  ];
  let last;
  for (const t of tries) {
    try {
      const elements = clipToBox(await t(), box);
      return normalizeCourse(elements, { id, name, center });
    } catch (e) {
      last = e;
      if (e.kind === 'offline') break;
    }
  }
  if (last && (last.kind === 'timeout' || last.kind === 'busy') && navigator.onLine !== false) {
    throw new ServiceError('The free course-map servers are busy right now. Try again in a minute.', 'busy');
  }
  throw last;
}

// ---------- Weather (Open-Meteo) ----------

const weatherCache = new Map();

/** Current wind and temperature. Wind direction is where it blows FROM, in degrees. Cached 10 minutes. */
export async function weather(lat, lon) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = weatherCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.value;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=mph&temperature_unit=fahrenheit';
  const d = await fetchJSON(url, { timeout: 12000 });
  const c = d.current || {};
  const value = {
    speedMph: c.wind_speed_10m ?? null,
    gustMph: c.wind_gusts_10m ?? null,
    fromDeg: c.wind_direction_10m ?? null,
    tempF: c.temperature_2m ?? null,
    altFt: d.elevation != null ? d.elevation * 3.28084 : null,
    at: Date.now(),
  };
  weatherCache.set(key, { at: Date.now(), value });
  return value;
}

// ---------- Elevation (USGS 1-meter lidar, with a coarse worldwide backup) ----------

// Two sources, used together:
//  - quick: Open-Meteo's worldwide 90 m elevation grid. Answers in under a second, but rough.
//  - precise: USGS 1-meter lidar (US only). Accurate, but often takes 5–20 seconds per point.
// The app shows the quick answer first and swaps in the precise one when it arrives.

const preciseCache = new Map();
const k = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

/** Quick heights in feet for several points in one call. */
export async function elevationQuick(points) {
  const lat = points.map((p) => p[0].toFixed(6)).join(',');
  const lon = points.map((p) => p[1].toFixed(6)).join(',');
  const d = await fetchJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`, { timeout: 10000 });
  const out = (d.elevation || []).map((m) => m * 3.28084);
  if (out.length !== points.length || out.some((v) => !Number.isFinite(v))) throw new ServiceError('No elevation data here.', 'server');
  return out;
}

/** Precise height in feet from USGS, or null if there is no lidar here. Cached per spot. */
export async function elevationPrecise(p) {
  const key = k(p);
  if (preciseCache.has(key)) return preciseCache.get(key);
  const d = await fetchJSON(`https://epqs.nationalmap.gov/v1/json?x=${p[1]}&y=${p[0]}&units=Feet&wkid=4326`, { timeout: 35000 });
  const v = Number(d.value);
  const ft = Number.isFinite(v) && v > -1000 ? v : null;
  preciseCache.set(key, ft);
  return ft;
}
