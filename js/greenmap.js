// Draws a green's slope map: height shading, downhill arrows, the pin, your ball and the putt's path.
// The picture is turned so you're looking at the green from where you're putting (or approaching) from.

import { toLocal, fromLocal, bearing, pointInPolygon } from './geo.js';

const W = 340, H = 300, PAD = 26;

/** Frame: rotate local meters so `viewFrom` → green center points up the screen, and fit the green. */
export function frame(green, viewFrom) {
  const c = green.center;
  const b = viewFrom ? bearing(viewFrom, c) : 0;
  const t = (b * Math.PI) / 180;
  const cos = Math.cos(t), sin = Math.sin(t);
  const rot = ([x, y]) => [x * cos - y * sin, x * sin + y * cos];
  const unrot = ([x, y]) => [x * cos + y * sin, -x * sin + y * cos];
  const outline = green.outline || [];
  const pts = outline.map((p) => rot(toLocal(c, p)));
  let ex = 12, ey = 12;
  for (const [x, y] of pts) { ex = Math.max(ex, Math.abs(x)); ey = Math.max(ey, Math.abs(y)); }
  const scale = Math.min((W / 2 - PAD) / ex, (H / 2 - PAD) / ey);
  const toSvg = (p) => { const [x, y] = rot(toLocal(c, p)); return [W / 2 + x * scale, H / 2 - y * scale]; };
  const fromSvg = ([sx, sy]) => fromLocal(c, unrot([(sx - W / 2) / scale, -(sy - H / 2) / scale]));
  return { toSvg, fromSvg, scale, bearing: b };
}

const f1 = (n) => n.toFixed(1);
const pathD = (pts, toSvg) => pts.map((p, i) => `${i ? 'L' : 'M'}${toSvg(p).map(f1).join(',')}`).join('') + 'Z';

/**
 * SVG for the green.
 * opts: { green, surface, field, viewFrom, pin, ball, path, mode }
 */
export function greenMapSvg({ green, surface, field, viewFrom, pin, ball, path, aim, mode }) {
  const fr = frame(green, viewFrom);
  const { toSvg } = fr;
  const outlineD = green.outline ? pathD(green.outline, toSvg) : '';
  let shading = '';
  if (surface && green.outline) {
    // Height bands every ~1.5 m: lighter = higher. Small squares, clipped to the green.
    const { s, w, n, e } = surface.box;
    const o = [s, w];
    const [Wm] = toLocal(o, [s, e]);
    const [, Hm] = toLocal(o, [n, w]);
    const cells = [];
    let lo = Infinity, hi = -Infinity;
    for (let y = 0.75; y < Hm; y += 1.5) {
      for (let x = 0.75; x < Wm; x += 1.5) {
        const p = fromLocal(o, [x, y]);
        if (!pointInPolygon(p, green.outline)) continue;
        const h = surface.heightAt(p);
        if (h == null) continue;
        lo = Math.min(lo, h); hi = Math.max(hi, h);
        cells.push({ p, h });
      }
    }
    const span = Math.max(0.05, hi - lo);
    const size = 1.5 * fr.scale * 1.08;
    shading = cells.map(({ p, h }) => {
      const [sx, sy] = toSvg(p);
      const k = (h - lo) / span; // 0 low … 1 high
      return `<rect x="${f1(sx - size / 2)}" y="${f1(sy - size / 2)}" width="${f1(size)}" height="${f1(size)}" fill="hsl(${130 - k * 25} ${40 + k * 10}% ${28 + k * 34}%)"/>`;
    }).join('');
  }
  const arrows = (field || []).map(({ p, pct, downhill }) => {
    const [sx, sy] = toSvg(p);
    const ang = downhill - fr.bearing; // screen: 0 = up
    const len = Math.min(16, 5 + pct * 3.5);
    const weight = pct < 0.8 ? 'faint' : pct < 2 ? '' : 'steep';
    return `<g class="gm-arrow ${weight}" transform="translate(${f1(sx)},${f1(sy)}) rotate(${f1(ang)})"><path d="M0,${f1(len / 2)} L0,${f1(-len / 2)} M-3,${f1(-len / 2 + 3.5)} L0,${f1(-len / 2)} L3,${f1(-len / 2 + 3.5)}"/></g>`;
  }).join('');
  const linePath = path && path.length > 1 ? `<path class="gm-putt" d="${path.map((p, i) => `${i ? 'L' : 'M'}${toSvg(p).map(f1).join(',')}`).join('')}"/>` : '';
  const pinSvg = pin ? (() => { const [x, y] = toSvg(pin); return `<g class="g-flag" transform="translate(${f1(x)},${f1(y)})"><ellipse rx="4" ry="2" class="g-cup"/><line x1="0" y1="0" x2="0" y2="-28"/><path d="M0,-28 L15,-22 L0,-16Z"/></g>`; })() : '';
  const aimSvg = ball && aim ? (() => {
    const [bx, by] = toSvg(ball), [ax, ay] = toSvg(aim);
    return `<line class="gm-aimline" x1="${f1(bx)}" y1="${f1(by)}" x2="${f1(ax)}" y2="${f1(ay)}"/><circle class="gm-aim" cx="${f1(ax)}" cy="${f1(ay)}" r="6"/>`;
  })() : '';
  const ballSvg = ball ? (() => { const [x, y] = toSvg(ball); return `<circle class="gm-ball" cx="${f1(x)}" cy="${f1(y)}" r="5"/>`; })() : '';
  return `<svg class="green-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="${surface ? 'Green slope map. Arrows point downhill. ' : 'Green. '}Tap to place the ${mode === 'ball' ? 'ball' : 'pin'}.">
    <defs><clipPath id="gclip"><path d="${outlineD}"/></clipPath></defs>
    <path class="gm-green" d="${outlineD}"/>
    ${shading ? `<g clip-path="url(#gclip)" class="gm-shade">${shading}</g>` : ''}
    <path class="gm-edge" d="${outlineD}"/>
    ${arrows}${aimSvg}${linePath}${ballSvg}${pinSvg}
    <path class="g-you" d="M${W / 2 - 7},${H - 4} L${W / 2},${H - 16} L${W / 2 + 7},${H - 4}"/>
  </svg>`;
}

/** Converts a tap on the svg into [lat, lon]; null if it's well off the green. */
export function tapToSpot(svgEl, clientX, clientY, green, viewFrom) {
  const r = svgEl.getBoundingClientRect();
  const fr = frame(green, viewFrom);
  const p = fr.fromSvg([((clientX - r.left) / r.width) * W, ((clientY - r.top) / r.height) * H]);
  if (!green.outline || pointInPolygon(p, green.outline)) return p;
  // Allow taps just off the edge (fringe): within 4 m of the outline.
  const near = green.outline.some((q) => Math.hypot(...toLocal(q, p)) < 4);
  return near ? p : null;
}
