// HTML for each screen. Functions take plain data and return strings. No state lives here.

import { shortName, LEARN } from './caddie.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sign = (n) => (n > 0 ? `+${n}` : `${n}`);

// ---------- Folds: parts of a screen that open and close (a club's edit view, "Not in my bag", the club chooser) ----------
// Markup: <div class="fold" data-fold="key" [data-fold-group="g"]> <button data-fold-toggle="key">…</button> <div class="fold-body">…</div> </div>
// The screen is redrawn from scratch whenever data changes, so which folds are open is remembered here and each draw asks foldOpen(key).
// Anything inside a fold marked data-fold-close closes it when tapped (e.g. picking a club in the chooser).
const openFolds = new Set();
export const foldOpen = (key) => openFolds.has(key);
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-fold-toggle]');
    const closer = e.target.closest('[data-fold-close]');
    if (!toggle && !closer) return;
    const set = (box, on) => {
      box.classList.toggle('open', on);
      box.querySelector('[data-fold-toggle]')?.setAttribute('aria-expanded', String(on));
      if (on) openFolds.add(box.dataset.fold); else openFolds.delete(box.dataset.fold);
    };
    if (closer) { const box = closer.closest('.fold'); if (box) set(box, false); }
    if (toggle) {
      const box = toggle.closest('.fold');
      if (!box) return;
      const on = !box.classList.contains('open');
      const group = box.dataset.foldGroup; // only one fold in a group is open at a time (one club's edit view)
      if (on && group) document.querySelectorAll(`.fold.open[data-fold-group="${group}"]`).forEach((o) => o !== box && set(o, false));
      set(box, on);
    }
  });
}

export const icon = {
  flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4m0 0h10l-2 3.5L16 11H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7V4.5a1.5 1.5 0 0 1 3 0V7m2 0V3.5a1.5 1.5 0 0 1 3 0V7M6 7h12l-1 14H7L6 7Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="9.5" r="2.5" fill="currentColor"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  chevL: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5m0 0-6 6m6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  target: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H5a3 3 0 0 0 3 4m8-4h3a3 3 0 0 1-3 4m-4 3v4m-4 3h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export const spinner = '<span class="spinner" aria-hidden="true"></span>';

// ---------- Top bar ----------

export function topbar({ title, tournament, showToggle, switchable }) {
  return `
    ${switchable ? `<button class="topbar-title topbar-switch" data-act="switch-course" aria-label="Change course">${esc(title)} <span class="chev-down">${icon.chevR}</span></button>` : `<div class="topbar-title">${esc(title)}</div>`}
    ${showToggle ? `<button class="pill ${tournament ? 'pill-on' : ''}" data-act="toggle-tournament" aria-pressed="${tournament}">
      ${icon.trophy}<span>${tournament ? 'Tournament on' : 'Tournament'}</span></button>` : ''}`;
}

// ---------- Play: empty states ----------

export function playNoCourse(home, tee) {
  return `
    <section class="empty">
      <div class="empty-art">${icon.flag}</div>
      <h1>Your pocket caddie</h1>
      <p>Yards, wind, the right club from <b>your</b> distances, and a read on every green.</p>
    </section>
    ${home ? homeClubCard(home, tee) : ''}
    <button class="btn btn-ghost btn-block" data-act="go-courses">${icon.search}<span>Another course</span></button>
    <button class="btn btn-ghost btn-block" data-act="demo">Try the demo round</button>
    <p class="fine center">Tip: set your club distances once in <a href="#" data-act="go-bag">My Bag</a>.</p>`;
}

/** Home club: one big button per course, with par and yardage from your tees. */
export function homeClubCard(home, tee, currentId) {
  return `
    <section class="card home-club">
      <div class="eyebrow">Home club</div>
      <h2>${esc(home.club.name)}</h2>
      <div class="home-courses">
        ${home.club.courses.map((c) => {
          const ts = c.teeSets.find((t) => t.name === tee) || c.teeSets[0];
          return `<button class="home-course ${c.id === currentId ? 'current' : ''}" data-act="open-builtin" data-id="${esc(c.id)}">
            <span class="hc-name">${esc(c.short)}</span>
            <span class="hc-meta">Par ${c.par} · ${ts.yards.toLocaleString()} yds</span>
            <span class="hc-meta">${esc(ts.name)} tees${c.id === currentId ? ' · playing' : ''}</span>
          </button>`;
        }).join('')}
      </div>
    </section>`;
}

export function holeHeader({ hole, idx, count, tee, mode }) {
  const yds = hole.yards && tee ? hole.yards[tee] : null;
  const sub = [hole.par ? `Par ${hole.par}` : null, yds ? `${yds} yds` : null, hole.si ? `SI ${hole.si}` : null].filter(Boolean).join(' · ') || `${idx + 1} of ${count}`;
  return `
    <section class="hole-head">
      <button class="icon-btn" data-act="prev" aria-label="Previous hole" ${idx === 0 ? 'disabled' : ''}>${icon.chevL}</button>
      <button class="hole-title" data-act="holes" aria-label="Pick a hole">
        <span class="hole-num">Hole ${esc(hole.label)}</span>
        <span class="hole-sub">${esc(sub)}</span>
      </button>
      <button class="icon-btn" data-act="next" aria-label="Next hole" ${idx === count - 1 ? 'disabled' : ''}>${icon.chevR}</button>
    </section>
    ${hole.green && mode ? `<div class="segmented mode-tabs" role="tablist">
      <button role="tab" aria-selected="${mode === 'approach'}" class="${mode === 'approach' ? 'active' : ''}" data-act="mode" data-v="approach">Approach</button>
      <button role="tab" aria-selected="${mode === 'green'}" class="${mode === 'green' ? 'active' : ''}" data-act="mode" data-v="green">Green &amp; putt</button>
    </div>` : ''}`;
}

export function positionPill(pos) {
  const map = {
    gps: { cls: pos.accM > 15 ? 'warn' : 'ok', text: `GPS ±${Math.max(1, Math.round((pos.accM || 0) * 1.09))} yds` },
    demo: { cls: 'info', text: 'Demo: you’re in the fairway' },
    spot: { cls: 'info', text: 'Measuring from your map spot' },
    tee: { cls: 'muted', text: pos.why === 'far' ? 'Not at this course · yards from the tee' : pos.why === 'denied' ? 'Location off · yards from the tee' : 'Finding GPS… · yards from the tee' },
    none: { cls: 'muted', text: pos.why === 'denied' ? 'Location is off' : 'Finding GPS…' },
  }[pos.kind];
  const clear = pos.kind === 'spot' ? `<button class="link" data-act="clear-spot">${pos.demo ? 'Back to demo spot' : 'Use GPS'}</button>` : '';
  return `<div class="pos-row"><span class="dot dot-${map.cls}"></span><span>${esc(map.text)}</span>${clear}</div>`;
}

export function playUnmapped({ hole, idx, count, pos, tee, mode }) {
  return `
    ${holeHeader({ hole, idx, count, tee, mode })}
    ${positionPill(pos)}
    <section class="card empty-card">
      <div class="empty-art small">${icon.map}</div>
      <h2>Hole ${esc(hole.label)} isn’t on the map yet</h2>
      <p>Open the map and tap the middle of this hole’s green. It takes 10 seconds, and it’s saved for next time.</p>
      <button class="btn btn-primary btn-block" data-act="map-setup">${icon.map}<span>Set up hole ${esc(hole.label)}</span></button>
    </section>`;
}

export function playNoPosition({ hole, idx, count, pos, tee, mode }) {
  const denied = pos.why === 'denied';
  return `
    ${holeHeader({ hole, idx, count, tee, mode })}
    ${positionPill(pos)}
    <section class="card empty-card">
      ${denied ? `<h2>Location is off</h2>
        <p>To measure from where you stand, turn on location: <b>Settings › Privacy &amp; Security › Location Services › Safari Websites › While Using</b>. Then reload.</p>`
      : `<h2>${spinner} Finding your spot…</h2><p>Stand still for a few seconds with a clear view of the sky.</p>`}
      <button class="btn btn-ghost btn-block" data-act="map">${icon.map}<span>Or tap your spot on the map</span></button>
    </section>`;
}

// ---------- Play: the hole ----------

export function playHole({ hole, idx, count, pos, m, weatherState, elevState, whyOpen, green, tee, mode, mark }) {
  const yd = (n) => (n == null ? '–' : n);
  if (m.tournament) {
    return `
      ${holeHeader({ hole, idx, count, tee, mode })}
      ${positionPill(pos)}
      <section class="card hero">
        <div class="eyebrow">${m.pinSet ? 'To the pin' : 'To the middle'}</div>
        <div class="big" aria-live="polite">${m.raw}<span class="unit">yds</span></div>
        ${m.proLocked
          ? `<div class="badge-legal pro-badge-line"><span class="pro-tag">PRO</span> Plays-like yards, wind, slope and your club pick are in Caddie Pro. <button class="link" data-act="go-plans">See Pro</button></div>`
          : `<div class="badge-legal">${icon.trophy} Distance only. Wind, slope and clubs are hidden (Rule 4.3)</div>`}
      </section>
      ${fcb(m)}
      ${markBar(mark)}
      ${greenCard(green, m)}`;
  }

  const pick = m.pick;
  const clubLine = pick
    ? `<div class="club ${pick.kind !== 'normal' ? 'club-warn' : ''}">
         <span class="club-name">${esc(pick.club.name)}</span>
         ${pick.alt ? `<span class="club-alt">or ${esc(pick.alt.name)}</span>` : ''}
       </div>
       <div class="club-note">${esc(pick.note)}</div>`
    : `<div class="club club-empty"><a href="#" data-act="go-bag">Add your clubs</a> to get a club pick</div>`;

  return `
    ${holeHeader({ hole, idx, count, tee, mode })}
    ${positionPill(pos)}
    <section class="card hero">
      ${!m.wind && m.dzFt == null && weatherState.status === 'error' && elevState.status === 'error'
        ? `<div class="eyebrow">Distance</div>
           <div class="big" aria-live="polite">${m.plays}<span class="unit">yds</span></div>
           <div class="hero-sub">No wind or slope data right now, so this is the straight distance <span class="pm">±${m.err}</span></div>`
        : `<div class="eyebrow">Plays like</div>
           <div class="big" aria-live="polite">${m.plays}<span class="unit">yds</span></div>
           <div class="hero-sub">${m.raw} to the ${m.pinSet ? 'pin' : 'middle'} <span class="pm">±${m.err}</span></div>`}
      ${clubLine}
    </section>

    ${m.far ? `<div class="note">That’s a long way. Check you’re on the right hole.</div>` : ''}
    ${pos.kind === 'tee' && hole.yards?.[tee] && hole.yards[tee] - m.center > 15 ? `<div class="note">This hole plays ${hole.yards[tee]} yds around the dogleg. ${m.center} is straight at the green.</div>` : ''}

    ${fcb(m)}
    ${markBar(mark)}

    <section class="tiles">
      ${windTile(m, weatherState)}
      ${slopeTile(m, elevState)}
      ${airTile(m, weatherState)}
    </section>

    ${greenCard(green, m)}

    <section class="card tip">
      ${m.tips.map((t, i) => `<div class="tip-row ${i ? 'tip-more' : ''}"><div class="tip-title">${esc(t.title)}</div><div class="tip-body">${esc(t.body)}</div></div>`).join('')}
    </section>

    <section class="card why">
      <button class="why-head" data-act="toggle-why" aria-expanded="${whyOpen}">
        <span>Why ${m.plays}?</span><span class="chev ${whyOpen ? 'open' : ''}">${icon.chevR}</span>
      </button>
      ${whyOpen ? `<div class="why-body">
        <div class="why-row"><span>To the ${m.pinSet ? 'pin' : 'middle'}</span><span>${m.raw}</span></div>
        ${m.parts.map((p) => `<div class="why-row"><span>${esc(p.label)}</span><span>${sign(p.yds)}</span></div>`).join('')}
        ${m.parts.length ? '' : '<div class="why-row muted"><span>No adjustments right now</span><span>0</span></div>'}
        <div class="why-row total"><span>Plays like</span><span>${m.plays}</span></div>
        <p class="fine">Rules of thumb: headwind +1% per mph, tailwind −0.5% per mph, about 1 yd per 3 ft uphill (⅔ downhill), 1% per 10°F from 70°F, 1.5% per 1,000 ft of altitude. The ± range covers GPS, the pin and gusts. Your own swing adds more.</p>
      </div>` : ''}
    </section>`;
}

function fcb(m) {
  return `
    <section class="card fcb">
      <div><div class="fcb-label">Front</div><div class="fcb-val">${m.front ?? '–'}</div></div>
      <div class="fcb-mid"><div class="fcb-label">${m.pinSet ? 'Pin' : 'Middle'}</div><div class="fcb-val">${m.raw}</div></div>
      <div><div class="fcb-label">Back</div><div class="fcb-val">${m.back ?? '–'}</div></div>
    </section>`;
}

function windTile(m, ws) {
  if (m.wind) {
    return `<div class="tile">
      <div class="tile-label">Wind</div>
      <div class="wind-row"><span class="wind-arrow" style="transform:rotate(${m.wind.arrowDeg}deg)">${icon.arrow}</span>
      <span class="tile-val">${m.wind.speed}<small> mph</small></span></div>
      <div class="tile-sub">${esc(m.wind.words)}${m.wind.gust && m.wind.gust - m.wind.speed >= 5 ? ` · gusts ${m.wind.gust}` : ''}</div></div>`;
  }
  if (ws.status === 'loading') return `<div class="tile"><div class="tile-label">Wind</div><div class="tile-val">${spinner}</div><div class="tile-sub">Checking…</div></div>`;
  return `<button class="tile tile-btn" data-act="retry-weather"><div class="tile-label">Wind</div><div class="tile-val">–</div><div class="tile-sub">Unavailable · tap to retry</div></button>`;
}

function slopeTile(m, es) {
  if (m.dzFt != null) {
    const words = Math.abs(m.dzFt) < 2 ? 'Flat' : m.dzFt > 0 ? 'Uphill' : 'Downhill';
    return `<div class="tile"><div class="tile-label">Slope</div>
      <div class="tile-val">${Math.abs(m.dzFt) < 2 ? '0' : Math.abs(m.dzFt)}<small> ft</small></div>
      <div class="tile-sub">${words}${es.source === 'coarse' ? ' · rough' : ''}</div></div>`;
  }
  if (es.status === 'loading' || es.status === 'waiting') return `<div class="tile"><div class="tile-label">Slope</div><div class="tile-val">${spinner}</div><div class="tile-sub">Measuring…</div></div>`;
  return `<button class="tile tile-btn" data-act="retry-elev"><div class="tile-label">Slope</div><div class="tile-val">–</div><div class="tile-sub">Unavailable · tap to retry</div></button>`;
}

function airTile(m, ws) {
  if (m.tempF != null) return `<div class="tile"><div class="tile-label">Air</div><div class="tile-val">${m.tempF}<small>°F</small></div><div class="tile-sub">${m.tempF < 60 ? 'Ball flies shorter' : m.tempF > 80 ? 'Ball flies farther' : 'Normal'}</div></div>`;
  if (ws.status === 'loading') return `<div class="tile"><div class="tile-label">Air</div><div class="tile-val">${spinner}</div><div class="tile-sub">Checking…</div></div>`;
  return `<div class="tile"><div class="tile-label">Air</div><div class="tile-val">–</div><div class="tile-sub">Unavailable</div></div>`;
}

/** Your pin: the green as a picture. Tap it to place today's flag; the yards at the top change at once. */
function greenCard(green, m) {
  return `
    <section class="card pin-card">
      <div class="pin-head">
        <div>
          <div class="eyebrow">Your pin</div>
          <div class="pin-state ${m.pinSet ? 'set' : ''}">${m.pinSet ? 'Flag placed for today' : 'Middle of the green'}</div>
        </div>
        <div class="pin-dist" aria-live="polite"><span class="pin-num">${m.raw}</span><span class="pin-unit">yds to ${m.pinSet ? 'pin' : 'middle'}</span></div>
      </div>
      <div class="green-wrap" data-act="green-tap">${green}<span class="tap-hint">${m.pinSet ? 'Tap to move the flag' : 'Tap to place the flag'}</span></div>
      <div class="pin-actions">
        ${m.pinSet ? '<button class="btn btn-small btn-ghost" data-act="pin-reset">Back to middle</button>' : '<span class="fine">Where is the flag today? Tap the green. You’re hitting from the bottom of the picture.</span>'}
        <button class="btn btn-small btn-ghost" data-act="map">${icon.map}<span>Map</span></button>
      </div>
      ${m.pinCount > 0 ? '<button class="link danger pin-clear" data-act="pins-clear">Clear every pin I set today</button>' : ''}
    </section>`;
}

/**
 * Mark shot: one slim row on Play. Tap it where you stand (before you hit), then tap "My ball is here" where the ball lands;
 * that measures the shot for "My Bag › learned distance". Changing hole cancels an open mark.
 * The right-hand button shows the club and opens a simple chooser.
 */
function markBar(mk) {
  if (!mk || !mk.available) return '';
  const open = mk.open;
  const clubId = open ? open.clubId : mk.clubId;
  const clubName = open ? open.clubName : mk.clubName;
  const inBag = mk.clubs.filter((c) => c.on);
  const choices = inBag.length ? inBag : mk.clubs;
  const accYd = mk.gpsAccM != null ? Math.max(1, Math.round(mk.gpsAccM * 1.09)) : null;
  const gpsLine = mk.gpsReady ? 'GPS ready' : accYd != null ? `GPS ±${accYd} yds, wait a moment` : 'Waiting for GPS';
  const chooser = `
    <div class="fold-body mark-choose">
      <div class="fine">${open ? 'Club for the shot you marked' : 'Club you’re about to hit'}</div>
      <div class="mark-clubs">${choices.map((c) => `<button class="chip club-chip ${c.id === clubId ? 'on' : ''}" data-act="mark-club" data-id="${esc(c.id)}" data-fold-close aria-label="${esc(c.name)}" aria-pressed="${c.id === clubId}">${esc(shortName(c.name))}</button>`).join('')}</div>
    </div>`;
  const clubBtn = `<button class="mark-club ${clubName ? '' : 'need'}" data-fold-toggle="mark" aria-expanded="${foldOpen('mark')}" aria-label="Change club">
      <span>${clubName ? esc(clubName) : 'Pick club'}</span><span class="chev">${icon.chevR}</span></button>`;
  if (open) {
    return `
      <section class="card markbar fold mark-open ${foldOpen('mark') ? 'open' : ''}" data-fold="mark">
        <div class="mark-live">
          <div><div class="eyebrow">Shot marked</div><div class="fine">${esc(open.clubName || 'Club')} · hole ${open.hole} · ${open.ageMin < 1 ? 'just now' : `${open.ageMin} min ago`}</div></div>
          <div class="mark-yds" aria-live="polite">${open.yards == null ? '–' : open.yards}<small>yds</small></div>
        </div>
        <div class="mark-row">
          <button class="btn btn-primary mark-main" data-act="mark-shot"><span>My ball is here</span></button>
          ${clubBtn}
        </div>
        ${chooser}
        <div class="mark-foot"><span class="fine">Tap it where the ball lands. Changing hole cancels it.</span>
          <button class="link danger" data-act="mark-cancel">Cancel</button></div>
      </section>`;
  }
  const main = clubName
    ? `<button class="mark-main ${mk.gpsReady ? '' : 'wait'}" data-act="mark-shot"><span class="mark-ico">${icon.target}</span><span class="mark-txt"><b>Mark shot</b><small>${esc(gpsLine)}</small></span></button>`
    : `<button class="mark-main need" data-fold-toggle="mark" aria-expanded="${foldOpen('mark')}"><span class="mark-ico">${icon.target}</span><span class="mark-txt"><b>Mark shot</b><small>Pick your club first</small></span></button>`;
  return `
    <section class="card markbar fold ${foldOpen('mark') ? 'open' : ''}" data-fold="mark">
      <div class="mark-row">${main}${clubBtn}</div>
      ${chooser}
    </section>`;
}

// ---------- Hole picker ----------

export function holePicker({ holes, idx, tee }) {
  return `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Pick a hole">
      <div class="sheet-head"><h2>Pick a hole</h2><button class="icon-btn" data-act="close-sheet" aria-label="Close">${icon.close}</button></div>
      <div class="hole-grid">
        ${holes.map((h, i) => `<button class="hole-cell ${i === idx ? 'current' : ''} ${h.green ? '' : 'unmapped'}" data-act="goto-hole" data-i="${i}">
          <span>${esc(h.label)}</span>${h.par ? `<small>Par ${h.par}${h.yards?.[tee] ? ` · ${h.yards[tee]}` : ''}</small>` : h.green ? '' : '<small>Set up</small>'}</button>`).join('')}
      </div>
    </div>`;
}

// ---------- My Bag ----------

const BAG_GROUPS = [['Woods', /driver|wood/i], ['Hybrids', /hybrid/i], ['Irons', /iron/i], ['Wedges', /wedge/i], ['Putter', /putter/i]];
const groupOf = (c) => (BAG_GROUPS.find(([, re]) => re.test(c.name)) || ['Other'])[0];
const hasDist = (c) => Number.isFinite(Number(c.carry)) && Number(c.carry) > 0;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** What My Bag shows for the shots you marked with Mark shot. Only a suggestion: nothing changes until you tap Use. */
function learnPanel(r) {
  if (!r || !r.n) return '<p class="fine">No shots marked yet. Tap <b>Mark shot</b> on the Play screen before you hit to learn this club.</p>';
  const diff = r.diff ? `${r.diff > 0 ? '+' : '−'}${Math.abs(r.diff)} vs your ${r.typed}` : 'same as yours';
  const top = r.learned != null
    ? `<div class="learn-top">
         <div><div class="eyebrow">Learned from your shots</div>
           <div class="learn-num">${r.learned}<small>yds</small></div>
           <div class="fine">${plural(r.n, 'shot')}${r.used < r.n ? ` (middle ${r.used} used)` : ''} · ${diff}</div></div>
         ${r.canUse ? `<button class="btn btn-primary" data-act="learn-use" data-id="${esc(r.id)}">Use ${r.learned}</button>` : ''}
       </div>`
    : `<p class="fine">${plural(r.n, 'shot')} marked. ${plural(Math.max(1, LEARN.minShots - r.n), 'more shot')} and this club shows a learned distance.</p>`;
  return `${top}
    <div class="shot-list" aria-label="Shots, newest first">${r.shots.map((s) => `<span class="shot-chip">${s.yd}</span>`).join('')}</div>
    <button class="link danger" data-act="learn-clear" data-id="${esc(r.id)}">Clear ${plural(r.n, 'shot')}</button>`;
}

/** One club: name and carry on one line (tap to edit), the on/off switch, learned distance, and the edit view. */
function clubRow(c, r) {
  const key = `club-${c.id}`;
  const open = foldOpen(key);
  const ok = hasDist(c);
  const learned = r && r.learned != null
    ? `<div class="club-learn"><span>Learned ${r.learned} · ${plural(r.n, 'shot')}</span>${r.canUse ? `<button class="link" data-act="learn-use" data-id="${esc(c.id)}" aria-label="Use learned ${r.learned} yards for ${esc(c.name)}">Use</button>` : ''}</div>`
    : '';
  return `
    <div class="fold club-row ${c.on ? '' : 'off'} ${open ? 'open' : ''}" data-fold="${key}" data-fold-group="bag">
      <div class="club-line">
        <button class="club-open" data-fold-toggle="${key}" aria-expanded="${open}" aria-label="${esc(c.name)}, carries ${ok ? Math.round(c.carry) + ' yards' : 'no distance set'}. Tap to edit">
          <span class="club-nm">${esc(c.name)}</span>
          <span class="club-yd ${ok ? '' : 'missing'}">${ok ? Math.round(c.carry) : '–'}</span>
          <span class="chev">${icon.chevR}</span>
        </button>
        <label class="switch" aria-label="${esc(c.name)} in my bag">
          <input type="checkbox" data-act="club-on" data-id="${esc(c.id)}" ${c.on ? 'checked' : ''}><span></span>
        </label>
      </div>
      ${ok ? learned : '<div class="club-learn warn"><span>No distance yet. Enter how far it carries.</span></div>'}
      <div class="fold-body club-edit">
        <div class="eyebrow">${esc(c.name)} carry, yards</div>
        <div class="stepper big">
          <button data-act="club-step" data-id="${esc(c.id)}" data-d="-5" aria-label="5 yards shorter">−5</button>
          <button data-act="club-step" data-id="${esc(c.id)}" data-d="-1" aria-label="1 yard shorter">−1</button>
          <input type="number" inputmode="numeric" min="20" max="400" value="${ok ? Math.round(c.carry) : ''}" placeholder="yds" data-act="club-carry" data-id="${esc(c.id)}" aria-label="${esc(c.name)} carry in yards">
          <button data-act="club-step" data-id="${esc(c.id)}" data-d="1" aria-label="1 yard longer">+1</button>
          <button data-act="club-step" data-id="${esc(c.id)}" data-d="5" aria-label="5 yards longer">+5</button>
        </div>
        <div class="learn-box">${learnPanel(r)}</div>
      </div>
    </div>`;
}

export function bagView({ bag, settings, warnings, learn = [] }) {
  const L = Object.fromEntries((learn || []).map((r) => [r.id, r]));
  const inBag = bag.filter((c) => c.on), out = bag.filter((c) => !c.on);
  const groups = [];
  for (const c of inBag) {
    const g = groupOf(c);
    (groups.find((x) => x[0] === g) || (groups.push([g, []]), groups[groups.length - 1]))[1].push(c);
  }
  const moreOpen = foldOpen('bag-more') || !inBag.length; // with nothing switched on, show the whole list
  return `
    <section class="page">
      <h1>My Bag</h1>
      <p class="lead">How far each club <b>carries in the air</b>. Tap a club to change its distance.</p>
      ${warnings.length ? `<div class="note warn">${warnings.map(esc).join('<br>')}</div>` : ''}
      ${groups.map(([name, list]) => `
        <div class="bag-group-name eyebrow">${name}</div>
        <div class="card list">${list.map((c) => clubRow(c, L[c.id])).join('')}</div>`).join('')}
      ${out.length ? `
        <div class="fold card list bag-off ${moreOpen ? 'open' : ''}" data-fold="bag-more">
          <button class="bag-more" data-fold-toggle="bag-more" aria-expanded="${moreOpen}">
            ${inBag.length
              ? `<span><b>Not in my bag</b> <span class="count">${out.length}</span>
                  <span class="fine">${out.map((c) => esc(shortName(c.name))).join(' · ')}</span></span>`
              : '<span><b>Switch on the clubs you carry</b></span>'}
            <span class="chev">${icon.chevR}</span>
          </button>
          <div class="fold-body">${out.map((c) => clubRow(c, L[c.id])).join('')}</div>
        </div>` : ''}

      <h2>My usual shot</h2>
      <p class="fine">Used for the aim tip in crosswinds.</p>
      <div class="segmented" role="radiogroup" aria-label="My usual shot">
        ${[['straight', 'Straight'], ['left', 'Curves left'], ['right', 'Curves right']].map(([v, l]) =>
          `<button role="radio" aria-checked="${settings.shape === v}" class="${settings.shape === v ? 'active' : ''}" data-act="shape" data-v="${v}">${l}</button>`).join('')}
      </div>

      <h2>Tournament mode</h2>
      <div class="card setting">
        <div><b>Distance only</b><p class="fine">Hides wind, slope and club picks (Rules of Golf 4.3). Yards to the green stay.</p></div>
        <label class="switch" aria-label="Tournament mode"><input type="checkbox" data-act="tournament" ${settings.tournament ? 'checked' : ''}><span></span></label>
      </div>

      <button class="btn btn-ghost btn-block" data-act="reset-bag">Reset to typical distances</button>

      <h2>About the numbers</h2>
      <p class="fine">Plays-like distances use published rules of thumb, not a launch monitor. Expect to be right within about a club. Course maps © OpenStreetMap contributors (ODbL). Weather by Open-Meteo. Elevation from USGS 3DEP. Satellite imagery © Esri.</p>
    </section>`;
}

// ---------- Courses ----------

export function coursesView({ query, state, results, error, recent, currentId, label, home, tee }) {
  let body = '';
  if (state === 'loading') body = `<div class="card center-msg">${spinner}<span>${esc(label || 'Searching…')}</span></div>`;
  else if (state === 'error') body = `<div class="card center-msg error"><span>${esc(error)}</span><button class="btn btn-small" data-act="retry-search">Try again</button></div>`;
  else if (state === 'done' && !results.length) body = `<div class="card center-msg"><span>No golf courses found${query ? ` for “${esc(query)}”` : ' nearby'}. Try the course’s full name, like “Renaissance Park Golf”.</span></div>`;
  else if (results.length) body = `<div class="card list">${results.map((r) => courseRow(r, 'open-result')).join('')}</div>`;

  return `
    <section class="page">
      <h1>Courses</h1>
      ${home ? homeClubCard(home, tee, currentId) : ''}
      <h2>Other courses</h2>
      <form class="search" data-act="search">
        <span class="search-icon">${icon.search}</span>
        <input type="search" name="q" placeholder="Search by course name" value="${esc(query)}" autocomplete="off" enterkeyhint="search" aria-label="Course name">
        <button class="btn btn-primary btn-small" type="submit">Search</button>
      </form>
      <button class="btn btn-ghost btn-block" data-act="near-me">${icon.pin}<span>Courses near me</span></button>
      ${body}

      <h2>On this phone</h2>
      <div class="card list">
        ${recent.map((r) => `
          <div class="course-row ${r.id === currentId ? 'current' : ''}">
            <button class="course-main" data-act="open-saved" data-id="${esc(r.id)}">
              <span class="course-name">${esc(r.name)}</span>
              <span class="course-meta">${r.mapped != null && r.mapped < r.holes ? `${r.mapped} of ${r.holes} holes set up` : `${r.holes} holes`}${r.id === currentId ? ' · playing now' : ''}</span>
            </button>
            <button class="link danger" data-act="remove-course" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.name)}">Remove</button>
          </div>`).join('')}
        <div class="course-row">
          <button class="course-main" data-act="demo">
            <span class="course-name">Demo round</span>
            <span class="course-meta">Harry Jones Sr. (Renaissance Park), Charlotte · works anywhere</span>
          </button>
        </div>
      </div>
      <p class="fine">Courses are saved after the first download, so they work with no signal.</p>
    </section>`;
}

function courseRow(r, act) {
  const meta = [r.place, r.distanceMi != null ? `${r.distanceMi < 10 ? r.distanceMi.toFixed(1) : Math.round(r.distanceMi)} mi` : ''].filter(Boolean).join(' · ');
  return `<div class="course-row"><button class="course-main" data-act="${act}" data-id="${esc(r.id)}">
    <span class="course-name">${esc(r.name)}</span><span class="course-meta">${esc(meta)}</span></button>
    <span class="chev">${icon.chevR}</span></div>`;
}

// ---------- Map sheet ----------

export function mapSheet({ hole, setup, demo }) {
  return `
    <div class="sheet sheet-full" role="dialog" aria-modal="true" aria-label="Hole map">
      <div class="sheet-head">
        <div><h2>Hole ${esc(hole.label)}</h2><p class="fine" id="map-hint">${setup
          ? 'Tap the green for this hole. Tap a highlighted green shape, or the middle of the green if none shows.'
          : 'Tap anywhere to measure from that spot.'}</p></div>
        <button class="btn btn-small btn-primary" data-act="close-sheet">Done</button>
      </div>
      <div id="map" class="map"></div>
      <div class="map-foot">
        ${setup ? '' : `<button class="btn btn-small btn-ghost" data-act="clear-spot">${icon.pin}<span>${demo ? 'Back to demo spot' : 'Use my GPS'}</span></button>`}
        ${setup ? (hole.green ? '<button class="btn btn-small btn-ghost" data-act="cancel-setup">Cancel</button>' : '')
          : `<button class="btn btn-small btn-ghost" data-act="map-setup">Wrong green? Fix it</button>`}
      </div>
    </div>`;
}
