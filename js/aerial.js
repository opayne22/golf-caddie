// Course pictures: a real satellite photo of each hole (Esri World Imagery, the same free imagery the Map uses),
// turned so the tee is at the bottom and the green at the top, with the hole's line and green drawn on top.
// Pure HTML/CSS: map tiles placed in a rotated layer. No map library, nothing to download up front.

import { bearing } from './geo.js';

const TILE = 256;
const ESRI = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

/** Web Mercator pixel position of [lat, lon] at zoom z. */
export function toPx([lat, lon], z) {
  const n = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

const rot = ([x, y], deg) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [x * c - y * s, x * s + y * c];
};

/**
 * Works out the zoom, center and angle so the whole hole fits a box of w × h (CSS px), tee at the bottom.
 * Returns null when there's nothing to draw (no green).
 */
export function aerialFrame({ tee, line = [], green }, { w = 390, h = 210, pad = 0.08, maxZoom = 19, bottom = 0, top = 30 } = {}) {
  if (!green?.center) return null;
  const start = tee || line[0] || null;
  const angle = start ? bearing(start, green.center) : 0; // direction of play, degrees from north
  const pts = [start, ...line, green.center, ...(green.outline || [])].filter(Boolean);
  for (let z = maxZoom; z >= 12; z--) {
    const px = pts.map((p) => rot(toPx(p, z), -angle));
    const xs = px.map((p) => p[0]), ys = px.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    // `bottom` keeps the lowest strip free for the title, so the hole sits in the space above it.
    const fw = w * (1 - 2 * pad), fh = (h - bottom - top) * (1 - 2 * pad); // `top` leaves room for the flag
    if ((bw <= fw && bh <= fh) || z === 12) {
      // Map zoom only comes in doubling steps; scale up to 1.5× in between so the hole fills the picture.
      const scale = Math.max(1, Math.min(1.5, fw / Math.max(bw, 1), fh / Math.max(bh, 1)));
      // Center of the box (moved down by half the title strip), turned back into normal (north-up) pixels.
      const mid = rot([(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2 + (bottom - top) / 2 / scale], angle);
      return { z, center: mid, angle, start, scale };
    }
  }
  return null;
}

/**
 * HTML for one hole picture. hole: { tee, line, green }, player: [lat, lon] | null.
 * coverW is the widest the box can get on screen (the app is at most 560 px wide).
 */
export function aerialHtml(hole, { h = 210, w = 390, coverW = 560, player = null, cls = '', lines = true, bottom = 0 } = {}) {
  const f = aerialFrame(hole, { w, h, bottom });
  if (!f) return '';
  const { z, center: [cx, cy], angle, scale } = f;
  // Tiles needed to cover the box at any rotation: a circle around the center (in map pixels).
  const R = (Math.hypot(coverW, h) / 2 + 8) / scale;
  const x0 = Math.floor((cx - R) / TILE), x1 = Math.floor((cx + R) / TILE);
  const y0 = Math.floor((cy - R) / TILE), y1 = Math.floor((cy + R) / TILE);
  const max = 2 ** z;
  let tiles = '';
  for (let ty = y0; ty <= y1; ty++) {
    if (ty < 0 || ty >= max) continue;
    for (let tx = x0; tx <= x1; tx++) {
      const wx = ((tx % max) + max) % max;
      tiles += `<img src="${ESRI(z, wx, ty)}" alt="" loading="lazy" decoding="async" draggable="false" style="left:${Math.round(tx * TILE - cx)}px;top:${Math.round(ty * TILE - cy)}px">`;
    }
  }
  const P = (p) => { const [x, y] = toPx(p, z); return [Math.round((x - cx) * 10) / 10, Math.round((y - cy) * 10) / 10]; };
  let svg = '';
  if (lines) {
    const route = [f.start, ...(hole.line || []).slice(1, -1), hole.green.center].filter(Boolean).map(P);
    const outline = (hole.green.outline || []).map(P);
    const [gx, gy] = P(hole.green.center);
    svg = `<svg class="aer-svg" aria-hidden="true">
      ${outline.length > 2 ? `<polygon points="${outline.map((p) => p.join(',')).join(' ')}" class="aer-green"/>` : ''}
      ${route.length > 1 ? `<polyline points="${route.map((p) => p.join(',')).join(' ')}" class="aer-line"/>` : ''}
      ${f.start ? `<circle cx="${P(f.start)[0]}" cy="${P(f.start)[1]}" r="5" class="aer-tee"/>` : ''}
      <g transform="translate(${gx},${gy}) rotate(${angle})"><path d="M0 0V-22" class="aer-pole"/><path d="M0 -22l11 4-11 4z" class="aer-flag"/></g>
      ${player ? `<circle cx="${P(player)[0]}" cy="${P(player)[1]}" r="7" class="aer-you"/>` : ''}
    </svg>`;
  }
  return `<div class="aerial ${cls}" style="height:${h}px">
    <div class="aer-layer" style="transform:rotate(${-angle}deg) scale(${Math.round(scale * 1000) / 1000})">${tiles}${svg}</div>
    <span class="aer-credit">Imagery © Esri</span>
  </div>`;
}

/** A small square picture of a course (one tile around its center), for lists. */
export function courseThumb(center, z = 16) {
  if (!center) return '';
  const [x, y] = toPx(center, z);
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  const ox = Math.round(x - tx * TILE), oy = Math.round(y - ty * TILE);
  return `<span class="thumb" aria-hidden="true"><img src="${ESRI(z, tx, ty)}" alt="" loading="lazy" style="left:${28 - ox}px;top:${28 - oy}px"></span>`;
}
