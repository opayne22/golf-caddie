// Turns raw OpenStreetMap golf data into the app's simple course format. Pure functions.
//
// Course format:
// { id, name, center:[lat,lon], source:'osm', loadedAt,
//   holes: [{ n, label, par, tee:[lat,lon]|null, line:[[lat,lon]...], green: Green|null }],
//   spareGreens: [Green] }   // greens on the map not linked to any hole (used when setting up holes by hand)
// Green: { id, center:[lat,lon], outline:[[lat,lon]...]|null }

import { centroid, distanceM, pointInPolygon } from './geo.js';

const geom = (el) => (el.geometry || []).map((g) => [g.lat, g.lon]);

function toGreen(el) {
  let outline = geom(el);
  if (outline.length > 1) {
    const a = outline[0], b = outline[outline.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) outline = outline.slice(0, -1); // drop closing point
  }
  return { id: `w${el.id}`, center: centroid(outline), outline: outline.length >= 3 ? outline : null };
}

/** Finds the green at the end of a hole line: one containing the end point, else the nearest within 80 m. */
function matchGreen(end, greens, used) {
  const free = greens.filter((g) => !used.has(g.id));
  const inside = free.find((g) => g.outline && pointInPolygon(end, g.outline));
  if (inside) return inside;
  let best = null, bestD = 80;
  for (const g of free) {
    const d = distanceM(end, g.center);
    if (d < bestD) { best = g; bestD = d; }
  }
  return best;
}

/**
 * Builds a course from Overpass elements (ways with geometry, tags).
 * meta: { id, name, center }
 */
export function normalizeCourse(elements, meta) {
  const greens = elements.filter((e) => e.type === 'way' && e.tags?.golf === 'green' && e.geometry?.length)
    .map(toGreen).filter((g) => g.center);
  const pins = elements.filter((e) => e.type === 'node' && e.tags?.golf === 'pin').map((e) => [e.lat, e.lon]);

  const rawHoles = elements
    .filter((e) => e.type === 'way' && e.tags?.golf === 'hole' && (e.geometry?.length || 0) >= 2)
    .map((e) => ({
      ref: parseInt(e.tags.ref, 10),
      par: parseInt(e.tags.par, 10) || null,
      name: e.tags.name || null,
      line: geom(e),
    }))
    .sort((a, b) => (Number.isNaN(a.ref) ? 99 : a.ref) - (Number.isNaN(b.ref) ? 99 : b.ref));

  const used = new Set();
  const seen = {};
  const holes = rawHoles.map((h, i) => {
    const end = h.line[h.line.length - 1];
    let green = matchGreen(end, greens, used);
    if (green) used.add(green.id);
    else {
      // No green shape mapped: use a mapped pin near the end, or the end of the hole line.
      const pin = pins.find((p) => distanceM(p, end) < 60);
      green = { id: `end${i}`, center: pin || end, outline: null };
    }
    const n = Number.isNaN(h.ref) ? i + 1 : h.ref;
    seen[n] = (seen[n] || 0) + 1;
    return { n, label: String(n), par: h.par, name: h.name, tee: h.line[0], line: h.line, green };
  });

  // Courses with 27+ holes repeat numbers (1–9 on each nine). Label repeats so they stay apart.
  const count = {};
  for (const h of holes) {
    if (seen[h.n] > 1) {
      count[h.n] = (count[h.n] || 0) + 1;
      h.label = h.name ? `${h.n} · ${h.name}` : `${h.n}${'ABCDEF'[count[h.n] - 1] || ''}`;
    }
  }

  const spareGreens = greens.filter((g) => !used.has(g.id));
  let finalHoles = holes;
  if (!holes.length) {
    // Nothing mapped as holes: start with 18 empty holes the golfer sets up by tapping greens.
    finalHoles = Array.from({ length: 18 }, (_, i) => ({ n: i + 1, label: String(i + 1), par: null, name: null, tee: null, line: [], green: null }));
  }

  return {
    id: meta.id,
    name: meta.name || 'Golf course',
    center: meta.center || (greens[0] && greens[0].center) || null,
    source: 'osm',
    loadedAt: Date.now(),
    holes: finalHoles,
    spareGreens,
  };
}

/** How many holes have a green we can measure to. */
export const mappedCount = (course) => course.holes.filter((h) => h.green).length;

/** Overpass query for holes, greens and pins inside a box [south, west, north, east]. */
export function bboxQuery([s, w, n, e]) {
  return `[out:json][timeout:25][bbox:${s},${w},${n},${e}];(way["golf"="hole"];way["golf"="green"];node["golf"="pin"];);out geom tags;`;
}

/** Overpass query for golf courses within `radiusM` of a point. */
export function nearbyQuery(lat, lon, radiusM = 30000) {
  return `[out:json][timeout:25];(way["leisure"="golf_course"](around:${radiusM},${lat},${lon});relation["leisure"="golf_course"](around:${radiusM},${lat},${lon}););out center bb tags;`;
}

/** Turns the main OpenStreetMap API's raw answer (nodes + ways) into the same shape Overpass gives. */
export function fromOsmApi(elements) {
  const nodes = new Map();
  for (const e of elements) if (e.type === 'node') nodes.set(e.id, e);
  const out = [];
  for (const e of elements) {
    const golf = e.tags?.golf;
    if (e.type === 'node' && golf === 'pin') out.push({ type: 'node', id: e.id, lat: e.lat, lon: e.lon, tags: e.tags });
    if (e.type === 'way' && (golf === 'hole' || golf === 'green')) {
      const geometry = (e.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map((n) => ({ lat: n.lat, lon: n.lon }));
      out.push({ type: 'way', id: e.id, tags: e.tags, geometry });
    }
  }
  return out;
}

/** Keeps only holes and greens that sit mostly inside the course's box, so a neighboring course doesn't leak in. */
export function clipToBox(elements, [s, w, n, e]) {
  const inside = (lat, lon) => lat >= s && lat <= n && lon >= w && lon <= e;
  return elements.filter((el) => {
    if (el.type === 'node') return inside(el.lat, el.lon);
    const g = el.geometry || [];
    if (!g.length) return false;
    const lat = g.reduce((a, p) => a + p.lat, 0) / g.length;
    const lon = g.reduce((a, p) => a + p.lon, 0) / g.length;
    return inside(lat, lon);
  });
}
