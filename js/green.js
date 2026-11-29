// Draws the green as you see it from your ball (your shot goes "up" the picture),
// and turns a tap on the picture back into a map position for the pin.

import { toLocal, fromLocal, pointInPolygon, distanceM, bearing } from './geo.js';

const W = 320, H = 200, PAD_T = 36, PAD_B = 30; // room for the flag on top and the "you" arrow below
const CY = (PAD_T + (H - PAD_B)) / 2, HALF = (H - PAD_T - PAD_B) / 2;

function frame(green, player) {
  const c = green.center;
  const b = player ? bearing(player, c) : 0;
  const θ = (b * Math.PI) / 180;
  const cos = Math.cos(θ), sin = Math.sin(θ);
  // Rotate local meters so the line of play points up the screen.
  const rot = ([x, y]) => [x * cos - y * sin, x * sin + y * cos];
  const unrot = ([x, y]) => [x * cos + y * sin, -x * sin + y * cos];
  const outline = green.outline ? green.outline.map((p) => rot(toLocal(c, p))) : null;
  let ext = outline ? 9 : 16; // meters, smallest half-size shown (a small green fills the picture; an unmapped one stays a fixed circle)
  const xFit = HALF / (W / 2 - 24); // horizontal room relative to vertical room
  if (outline) for (const [x, y] of outline) ext = Math.max(ext, Math.abs(x) * xFit, Math.abs(y));
  const scale = HALF / ext;
  const toSvg = ([x, y]) => [W / 2 + x * scale, CY - y * scale];
  const fromSvg = ([sx, sy]) => [(sx - W / 2) / scale, -(sy - CY) / scale];
  return { c, rot, unrot, outline, scale, toSvg, fromSvg };
}

export function greenSvg(green, player, pin) {
  const f = frame(green, player);
  const shape = f.outline
    ? `<path class="g-shape" d="${f.outline.map((p, i) => `${i ? 'L' : 'M'}${f.toSvg(p).map((v) => v.toFixed(1)).join(',')}`).join('')}Z"/>`
    : `<circle class="g-shape g-unknown" cx="${W / 2}" cy="${CY}" r="${14 * f.scale}"/>`;
  const [mx, my] = f.toSvg([0, 0]);
  const target = pin ? f.toSvg(f.rot(toLocal(f.c, pin))) : [mx, my];
  const flag = `<g class="g-flag" transform="translate(${target[0].toFixed(1)},${target[1].toFixed(1)})">
      <ellipse cx="0" cy="0" rx="4" ry="2" class="g-cup"/><line x1="0" y1="0" x2="0" y2="-30"/><path d="M0,-30 L16,-24 L0,-18Z"/></g>`;
  return `<svg class="green-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Green, tap to place the pin">
    <defs><pattern id="mow" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="14" class="g-mow"/></pattern></defs>
    ${shape}${f.outline ? `<path class="g-stripes" d="${f.outline.map((p, i) => `${i ? 'L' : 'M'}${f.toSvg(p).map((v) => v.toFixed(1)).join(',')}`).join('')}Z" fill="url(#mow)"/>` : ''}
    ${pin ? `<circle class="g-mid" cx="${mx}" cy="${my}" r="3"/>` : ''}
    ${flag}
    <path class="g-you" d="M${W / 2 - 7},${H - 4} L${W / 2},${H - 16} L${W / 2 + 7},${H - 4}"/>
    ${f.outline ? '' : `<text x="${W / 2}" y="18" class="g-note">Green shape not mapped</text>`}
  </svg>`;
}

/**
 * Converts a tap (clientX/Y on the svg element) into a pin [lat, lon].
 * Returns null if the tap is off the green.
 */
export function tapToPin(svgEl, clientX, clientY, green, player) {
  const r = svgEl.getBoundingClientRect();
  const sx = ((clientX - r.left) / r.width) * W;
  const sy = ((clientY - r.top) / r.height) * H;
  const f = frame(green, player);
  const local = f.unrot(f.fromSvg([sx, sy]));
  const spot = fromLocal(f.c, local);
  if (green.outline) {
    if (pointInPolygon(spot, green.outline)) return spot;
    // Allow a near miss on the edge: within 3 m of the shape counts.
    const near = green.outline.some((p) => distanceM(p, spot) < 3);
    return near ? spot : null;
  }
  return distanceM(spot, f.c) <= 20 ? spot : null;
}
