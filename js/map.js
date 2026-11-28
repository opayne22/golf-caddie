// Satellite map of a hole (Leaflet, loaded only when the map is opened).
// Two jobs: tap to measure from a spot, and tap a green to set up a hole.

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
let loading = null;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  const fail = () => { loading = null; throw new Error('The map couldn’t load. Check your signal and try again.'); };
  const add = (tag, attrs) => new Promise((resolve, reject) => {
    const el = Object.assign(document.createElement(tag), attrs);
    el.onload = resolve;
    el.onerror = reject;
    document.head.appendChild(el);
  });
  // Wait for both the style sheet and the script, so the map measures itself correctly.
  loading = Promise.all([add('link', { rel: 'stylesheet', href: LEAFLET_CSS }), add('script', { src: LEAFLET_JS })])
    .then(() => window.L, fail);
  return loading;
}

let map = null;

/**
 * Opens the map inside element `el`.
 * opts: { hole, spareGreens, player, pin, setup, onSpot(latlon), onGreen(green) }
 */
export async function openMap(el, opts) {
  const L = await loadLeaflet();
  closeMap();
  map = L.map(el, { zoomControl: false, attributionControl: true, zoomSnap: 0.25 });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxNativeZoom: 19, maxZoom: 21, attribution: 'Imagery © Esri · Map data © OpenStreetMap',
  }).addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  const { hole, spareGreens = [], player, pin, setup } = opts;
  const bounds = [];
  const ll = (p) => L.latLng(p[0], p[1]);

  if (hole.line?.length > 1) {
    L.polyline(hole.line.map(ll), { color: '#ffffff', weight: 2, opacity: 0.8, dashArray: '6 6' }).addTo(map);
    hole.line.forEach((p) => bounds.push(p));
  }

  // In setup mode, every unlinked green is tappable.
  if (setup) {
    for (const g of spareGreens) {
      if (!g.outline) continue;
      const poly = L.polygon(g.outline.map(ll), { color: '#ffd84d', weight: 4, fillOpacity: 0.45 }).addTo(map);
      poly.on('click', (e) => { L.DomEvent.stopPropagation(e); opts.onGreen(g); });
    }
  }

  if (hole.green) {
    if (hole.green.outline) L.polygon(hole.green.outline.map(ll), { color: '#7CFC9A', weight: 2, fillOpacity: setup ? 0.1 : 0.25, interactive: false }).addTo(map);
    const target = pin || hole.green.center;
    L.circleMarker(ll(target), { radius: 7, color: '#fff', weight: 2, fillColor: '#e0452b', fillOpacity: 1, interactive: false }).addTo(map);
    bounds.push(hole.green.center);
  }
  let you = null;
  if (player) {
    you = L.circleMarker(ll(player), { radius: 8, color: '#fff', weight: 3, fillColor: '#2f7bf6', fillOpacity: 1, interactive: false }).addTo(map);
    bounds.push(player);
  }

  map.on('click', (e) => {
    const p = [e.latlng.lat, e.latlng.lng];
    if (setup) {
      // Forgiving taps: a tap within a finger's width (~28 px) of a highlighted green picks that green.
      const at = e.containerPoint;
      let best = null, bestPx = 28;
      for (const g of spareGreens) {
        const pts = g.outline || [g.center];
        for (const q of [g.center, ...pts]) {
          const d = map.latLngToContainerPoint(ll(q)).distanceTo(at);
          if (d < bestPx) { best = g; bestPx = d; }
        }
      }
      opts.onGreen(best || { id: `tap${Date.now()}`, center: p, outline: null });
      return;
    }
    if (you) you.setLatLng(e.latlng);
    else you = L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#2f7bf6', fillOpacity: 1 }).addTo(map);
    opts.onSpot(p);
  });

  const frameView = () => {
    if (!map) return;
    map.invalidateSize({ animate: false });
    const now = { animate: false };
    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds.map(ll)), { padding: [40, 40], maxZoom: 18, ...now });
    else if (setup && opts.near) map.setView(ll(opts.near), 17, now); // next hole is usually near the last green
    else if (setup && spareGreens.length) map.fitBounds(L.latLngBounds(spareGreens.map((g) => ll(g.center))), { padding: [30, 30], maxZoom: 18, ...now });
    else if (bounds.length === 1) map.setView(ll(bounds[0]), 17, now);
    else if (opts.center) map.setView(ll(opts.center), 16, now);
    else map.setView([35.2, -80.8], 12, now);
  };
  frameView();
  setTimeout(frameView, 350); // again once the sheet has finished sliding in
}

export function closeMap() {
  if (map) { map.remove(); map = null; }
}
