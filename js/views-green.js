// Screens for the green: slope map, putt read, "walk your putt", stride calibration and course switching.

import { esc, icon, spinner, holeHeader, positionPill, homeClubCard, foldOpen } from './views.js';
import { aimWords } from './greenread.js';

const ft = (n) => (n < 10 ? n.toFixed(1) : Math.round(n));
const compass = (deg) => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];

/** Direction the green falls, relative to how you're looking at it (screen up = away from you). */
function fallWords(downhill, viewBearing) {
  const rel = ((downhill - viewBearing) % 360 + 360) % 360;
  const words = ['away from you', 'away and to the right', 'to the right', 'toward you, to the right', 'toward you', 'toward you, to the left', 'to the left', 'away and to the left'];
  return words[Math.round(rel / 45) % 8];
}

/** The aim in one phrase and an arrow tilt: "2 cups left", "Left edge", or the middle of the cup. A cup is 4.25 in wide. */
function aimGlance(aimIn) {
  const a = Math.abs(aimIn), side = aimIn > 0 ? 'right' : 'left';
  if (a < 1.5) return { words: 'Middle of the cup', tilt: 0 };
  if (a < 4) return { words: aimWords(aimIn), tilt: side === 'right' ? 20 : -20 };
  if (a >= 24) return { words: `${ft(a / 12)} ft ${side}`, tilt: side === 'right' ? 80 : -80 };
  const cups = Math.round((a / 4.25) * 2) / 2;
  const num = cups % 1 ? `${Math.floor(cups) || ''}½` : `${cups}`;
  return { words: `${num} ${cups === 1 ? 'cup' : 'cups'} ${side}`, tilt: (side === 'right' ? 1 : -1) * (cups < 3 ? 45 : 70) };
}

/**
 * pinSet: true when you've placed today's flag, which shows a "Pin back to middle" link.
 * tournament: distance only (Rule 4.3). No aim, break, slope, "plays like" or slope key is drawn, and nothing says "slope".
 */
export function greenMode({ hole, idx, count, pos, tee, svg, read, ball, ballSource, walked, hasSlope, fit, viewBearing, place, stimp, distFt, breakPct = 100, pinSet, tournament = false }) {
  const ballLine = {
    walk: `From your walk: ${ft(walked?.ft || 0)} ft`,
    tap: 'Ball placed on the map',
    gps: `From your GPS (±${Math.round((pos.accM || 0) * 3.28)} ft)`,
  }[ballSource] || '';
  let readCard, detailCard = '';
  if (!ball) {
    readCard = `<section class="card read empty-card">
      <h2>Where’s your ball?</h2>
      <p>Choose <b>Your ball</b> below and tap the green where it is, or walk your putt.</p>
      <button class="btn btn-primary btn-block" data-act="walk-open">${icon.pin}<span>Walk my putt</span></button>
    </section>`;
  } else if (!read) {
    readCard = `<section class="card read center-msg">${spinner}<span>Reading the green…</span></section>`;
  } else {
    const up = read.elevIn;
    const len = (n) => { const a = Math.abs(n); return a >= 24 ? `${(a / 12).toFixed(1)} ft` : `${a < 10 ? a.toFixed(1) : Math.round(a)} in`; };
    const slopeLine = Math.abs(up) < 1 ? 'About level' : `${len(up)} ${up > 0 ? 'uphill' : 'downhill'}`;
    const aim = hasSlope ? aimGlance(read.aimIn) : { words: 'Straight at the hole', tilt: 0 };
    readCard = `<section class="card read">
      <div class="read-hero">
        <div class="read-dist"><div class="eyebrow">Putt</div><div class="read-big">${ft(distFt)}<span class="unit">ft</span></div>${tournament && ballLine ? `<div class="fine">${esc(ballLine)}</div>` : ''}</div>
        ${tournament ? '' : `<div class="read-aim">
          <span class="aim-arrow" style="transform:rotate(${aim.tilt}deg)">${icon.arrow}</span>
          <div><div class="eyebrow">Aim</div><div class="read-aimtext">${esc(aim.words)}</div></div>
        </div>`}
      </div>
      <div class="read-chips">
        ${tournament ? `<span class="chip-info">${icon.trophy} Tournament mode: distance only</span>`
          : hasSlope ? `<span class="chip-info">${esc(slopeLine)}</span><span class="chip-info">Plays like ${ft(read.playsLikeFt)} ft</span>` : '<span class="chip-info">No slope map for this course</span>'}
      </div>
      ${hasSlope && read.holeSlopePct > 4 ? `<p class="note warn">Steep spot: the map shows ${read.holeSlopePct.toFixed(1)}% around the hole. Double-check with your eyes.</p>` : ''}
      ${hasSlope && !read.converged ? '<p class="note warn">Tricky read: no clean line found (probably a big ridge between you and the hole). Trust your eyes.</p>' : ''}
    </section>`;
    if (!tournament) detailCard = `<section class="card read read-details">
      <div class="fold ${foldOpen('putt-more') ? 'open' : ''}" data-fold="putt-more">
        <button class="fold-link" data-fold-toggle="putt-more" aria-expanded="${foldOpen('putt-more')}"><span>Putt details</span><span class="chev">${icon.chevR}</span></button>
        <div class="fold-body read-rows">
          <div class="why-row"><span>Ball</span><span>${esc(ballLine)}</span></div>
          <div class="why-row"><span>Slope</span><span>${hasSlope ? esc(slopeLine) : 'No slope map'}</span></div>
          <div class="why-row"><span>Break</span><span>${hasSlope ? esc(read.breakWord) : '–'}</span></div>
          ${hasSlope && Math.abs(read.aimIn) >= 1.5 ? `<div class="why-row"><span>Aim point</span><span>${len(read.aimIn)} ${read.aimIn > 0 ? 'right' : 'left'} of the hole</span></div>` : ''}
          <div class="why-row"><span>Hit it like</span><span>${hasSlope ? `${ft(read.playsLikeFt)} ft on a flat green` : `${ft(distFt)} ft`}</span></div>
          ${hasSlope && fit ? `<div class="why-row"><span>Whole green</span><span>${fit.slopePct.toFixed(1)}% ${esc(fallWords(fit.downhillDeg, viewBearing))}</span></div>` : ''}
          <p class="fine">Green speed ${stimp} · break strength ${breakPct}% (both in My Bag). The line assumes a firm pace that would finish about 16 in past the hole.</p>
        </div>
      </div>
    </section>`;
  }
  const hint = tournament ? (place === 'ball' ? 'Tap the green where your ball is.' : 'Tap the green to move the flag.')
    : !hasSlope ? 'No slope map for this course yet, so this is distance only.'
    : place === 'ball' ? 'Tap the green where your ball is.'
    : ball ? 'Start it at the ring. The dashes show how it rolls.' : 'Tap the green to move the flag.';
  return `
    ${holeHeader({ hole, idx, count, tee, mode: 'green' })}
    ${positionPill(pos)}
    ${readCard}
    <section class="card green-big">
      <div class="segmented place-seg" role="radiogroup" aria-label="What a tap on the green places">
        <button role="radio" aria-checked="${place === 'pin'}" class="${place === 'pin' ? 'active' : ''}" data-act="place" data-v="pin">Your pin</button>
        <button role="radio" aria-checked="${place === 'ball'}" class="${place === 'ball' ? 'active' : ''}" data-act="place" data-v="ball">Your ball</button>
      </div>
      <div class="green-wrap gm-wrap" data-act="gm-tap">${svg}</div>
      ${hasSlope ? '<div class="slope-key"><span>Flat</span><i class="key-bar"></i><span>Steep</span><span class="key-note">Arrows point downhill</span></div>' : ''}
      <div class="green-foot">
        <span class="fine">${hint}</span>
        <span class="foot-actions">
          ${pinSet ? '<button class="link" data-act="pin-reset">Pin back to middle</button>' : ''}
          ${ball && ballSource !== 'gps' ? '<button class="link" data-act="ball-clear">Clear ball</button>' : ''}
        </span>
      </div>
    </section>
    ${detailCard}
    ${ball ? '<button class="btn btn-ghost btn-block" data-act="walk-open">' + icon.pin + '<span>Walk my putt</span></button>' : ''}`;
}

// ---------- Walk your putt (sheet) ----------

export function walkSheet({ phase, steps, strideFt, result, gpsFt, error, calibrating, calibFt }) {
  const title = calibrating ? 'Measure your step' : 'Walk your putt';
  let body = '';
  if (phase === 'ready') {
    body = calibrating
      ? `<p>Walk <b>normally</b> along a distance you know, like a tape measure laid on the putting green. Enter that distance, tap <b>Start</b>, walk it, then tap <b>Stop</b>.</p>
         <label class="gm-field"><span>Distance you’ll walk (feet)</span><input type="number" inputmode="decimal" min="5" max="100" data-act="calib-ft" value="${esc(calibFt)}"></label>`
      : `<p>Stand <b>at your ball</b>. Tap <b>Start</b>, put the phone in your pocket or hand, and walk normally to the hole. Tap <b>Stop</b> at the hole.</p>`;
    body += `<button class="btn btn-primary btn-block" data-act="walk-start">Start walking</button>
      <button class="btn btn-ghost btn-block" data-act="walk-manual">Count steps myself</button>
      ${error ? `<div class="note warn">${esc(error)}</div>` : ''}`;
  } else if (phase === 'walking' || phase === 'manual') {
    body = `<div class="walk-count" aria-live="polite"><span class="walk-num">${steps}</span><span class="walk-label">step${steps === 1 ? '' : 's'}</span></div>
      ${phase === 'manual' ? `<div class="walk-steppers"><button class="btn" data-act="walk-step" data-d="-1" aria-label="One step less">−</button><button class="btn" data-act="walk-step" data-d="1" aria-label="One step more">+</button></div>
        <p class="fine center">Tap + for each step as you walk, or count and enter them after.</p>`
      : `<p class="fine center">Counting… walk at your normal pace. ${calibrating ? '' : `About ${ft(steps * strideFt)} ft so far.`}</p>`}
      <button class="btn btn-primary btn-block" data-act="walk-stop">${calibrating ? 'Stop, I walked it' : 'Stop, I’m at the hole'}</button>`;
  } else if (phase === 'done') {
    body = calibrating
      ? `<div class="walk-count"><span class="walk-num">${result?.stride ? result.stride.toFixed(2) : '–'}</span><span class="walk-label">ft per step</span></div>
         ${result?.stride ? `<p class="fine center">${steps} steps over ${esc(calibFt)} ft.</p>` : '<div class="note warn">That doesn’t look right (too few steps, or a very short or long stride). Try again, walking normally.</div>'}
         ${result?.stride ? '<button class="btn btn-primary btn-block" data-act="calib-save">Save my step length</button>' : ''}
         <button class="btn btn-ghost btn-block" data-act="walk-again">Try again</button>`
      : `<div class="walk-count"><span class="walk-num">${ft(result.ft)}</span><span class="walk-label">feet</span></div>
         <p class="fine center">${steps} steps × ${strideFt.toFixed(2)} ft · about ±${ft(result.plusMinus)} ft</p>
         ${gpsFt != null ? `<p class="fine center">GPS says about ${Math.round(gpsFt)} ft (GPS is rough at this range, ±10 ft or more).</p>` : ''}
         <button class="btn btn-primary btn-block" data-act="walk-use">Use this putt</button>
         <button class="btn btn-ghost btn-block" data-act="walk-again">Walk again</button>`;
  }
  return `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="sheet-head"><h2>${title}</h2><button class="icon-btn" data-act="walk-close" aria-label="Close">${icon.close}</button></div>
      ${body}
      ${!calibrating && phase !== 'done' ? `<p class="fine">Your step: ${strideFt.toFixed(2)} ft. <a href="#" data-act="calib-open">Measure it</a> for better accuracy.</p>` : ''}
    </div>`;
}

// ---------- Course switcher (sheet) ----------

export function courseSheet({ home, tee, currentId, recent }) {
  return `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Choose a course">
      <div class="sheet-head"><h2>Choose a course</h2><button class="icon-btn" data-act="close-sheet" aria-label="Close">${icon.close}</button></div>
      ${home ? homeClubCard(home, tee, currentId) : ''}
      ${recent.length ? `<h2>On this phone</h2><div class="card list">${recent.map((r) => `
        <div class="course-row"><button class="course-main" data-act="open-saved" data-id="${esc(r.id)}">
          <span class="course-name">${esc(r.name)}</span><span class="course-meta">${r.holes} holes</span></button></div>`).join('')}</div>` : ''}
      <button class="btn btn-ghost btn-block" data-act="go-courses-close">${icon.search}<span>Find another course</span></button>
    </div>`;
}

// ---------- My Bag: home club settings ----------

export function homeSettings({ teeSets, tee, stimp, strideFt, breakPct = 100 }) {
  return `
    <h2>On the course</h2>
    <div class="card list">
      ${teeSets ? `<div class="setting gm-setting"><div><b>My tees</b><p class="fine">Used for hole yardages.</p></div></div>
      <div class="segmented">${teeSets.map((t) => `<button class="${t.name === tee ? 'active' : ''}" data-act="tee" data-v="${esc(t.name)}">${esc(t.name)}</button>`).join('')}</div>` : ''}
      <div class="setting gm-setting"><div><b>Green speed</b><p class="fine">Stimp reading. Most clubs run 9–11.</p></div>
        <div class="stepper"><button data-act="stimp" data-d="-0.5" aria-label="Slower greens">−</button><output class="stimp-val">${stimp.toFixed(1)}</output><button data-act="stimp" data-d="0.5" aria-label="Faster greens">+</button></div></div>
      <div class="setting gm-setting"><div><b>Break strength</b><p class="fine">Turn down if reads over-break.</p></div>
        <div class="stepper"><button data-act="break-pct" data-d="-10" aria-label="Less break">−</button><output class="stimp-val">${breakPct}%</output><button data-act="break-pct" data-d="10" aria-label="More break">+</button></div></div>
      <div class="setting gm-setting"><div><b>My step</b><p class="fine">${strideFt.toFixed(2)} ft per step, for walking putts.</p></div>
        <button class="btn btn-small btn-ghost" data-act="calib-open">Measure</button></div>
    </div>`;
}

export { compass };
