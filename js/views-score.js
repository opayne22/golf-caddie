// Screens for your own scorecard (on the Play tab), the Stats tab and the Caddie Pro plans page.
// Plain functions: data in, HTML out.

import { esc, icon } from './views.js';
import { roundTotals } from './scorecard.js';
import { PRICES, freeFeatures, proFeatures, FEATURES, PAYWALL_ON } from './plan.js';

const signed = (n) => (n == null ? '–' : n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
const cls = (s, par) => (s == null ? '' : s - par <= -2 ? 'eagle' : s - par === -1 ? 'birdie' : s === par ? 'par' : s - par === 1 ? 'bogey' : 'double');
const fmtDay = (iso) => { try { return new Date(iso + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch { return iso; } };

export const proTag = '<span class="pro-tag">PRO</span>';

/** A small "this is Pro" card shown in place of a locked feature. */
export function upsell(feature, extra = '') {
  const f = FEATURES[feature];
  return `<section class="card upsell">
    <div class="upsell-top">${proTag}<b>${esc(f ? f.label : 'Caddie Pro')}</b></div>
    ${extra ? `<p class="fine">${extra}</p>` : ''}
    <button class="btn btn-primary btn-block" data-act="go-plans">Try Caddie Pro free for ${PRICES.trialDays} days</button>
  </section>`;
}

// ---------------- Play tab: score this hole ----------------

/**
 * The score box under the yardages. entry = this hole's draft { s, putts, fw, pen } (falls back to the saved score, then par).
 * link = { name } when you're in a live game this score also goes to.
 */
export function scoreBox({ card, n, par, entry, link }) {
  const saved = card?.holes?.[n];
  const s = entry.s ?? saved?.s ?? par;
  const putts = entry.putts !== undefined ? entry.putts : saved?.putts ?? null;
  const fw = entry.fw !== undefined ? entry.fw : saved?.fw ?? null;
  const pen = entry.pen ?? saved?.pen ?? 0;
  const t = card ? roundTotals(card) : null;
  const dirty = !saved || saved.s !== s || saved.putts !== putts || saved.fw !== fw || (saved.pen || 0) !== pen;
  const last = card && n === card.holesCount;
  return `
    <section class="card scorebox" aria-label="Your score on this hole">
      <div class="sb-head">
        <div><div class="eyebrow">Your score</div>
          <div class="sb-total">${t && t.holes ? `${signed(t.toPar)} <small>thru ${t.holes} · ${t.strokes}</small>` : '<small>Starts when you save your first hole</small>'}</div></div>
        ${card ? `<button class="link" data-act="sc-open">${icon.flag} Card</button>` : ''}
      </div>
      <div class="sb-row">
        <span class="sb-label">Strokes</span>
        <div class="stepper sb-stepper">
          <button data-act="sc-step" data-d="-1" aria-label="One less stroke" ${s <= 1 ? 'disabled' : ''}>−</button>
          <output class="sb-val ${cls(s, par)}" aria-live="polite">${s}</output>
          <button data-act="sc-step" data-d="1" aria-label="One more stroke" ${s >= 15 ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <div class="sb-row">
        <span class="sb-label">Putts</span>
        <div class="segmented sb-seg" role="radiogroup" aria-label="Putts">
          ${[0, 1, 2, 3].map((v) => `<button role="radio" aria-checked="${putts === v}" class="${putts === v ? 'active' : ''}" data-act="sc-putts" data-v="${v}" ${v > s ? 'disabled' : ''}>${v}</button>`).join('')}
          <button role="radio" aria-checked="${putts != null && putts > 3}" class="${putts != null && putts > 3 ? 'active' : ''}" data-act="sc-putts" data-v="4" ${s < 4 ? 'disabled' : ''}>4+</button>
        </div>
      </div>
      ${par > 3 ? `<div class="sb-row">
        <span class="sb-label">Fairway</span>
        <div class="segmented sb-seg" role="radiogroup" aria-label="Tee shot">
          ${[['left', '← Left'], ['hit', 'Hit'], ['right', 'Right →']].map(([v, l]) => `<button role="radio" aria-checked="${fw === v}" class="${fw === v ? 'active' : ''}" data-act="sc-fw" data-v="${v}">${l}</button>`).join('')}
        </div>
      </div>` : ''}
      <div class="sb-row">
        <span class="sb-label">Penalties</span>
        <div class="stepper sb-stepper small">
          <button data-act="sc-pen" data-d="-1" aria-label="One less penalty" ${pen <= 0 ? 'disabled' : ''}>−</button>
          <output class="sb-val">${pen}</output>
          <button data-act="sc-pen" data-d="1" aria-label="One more penalty" ${pen >= s - 1 ? 'disabled' : ''}>+</button>
        </div>
      </div>
      ${link ? `<p class="fine sb-link"><span class="dot dot-ok"></span>Also goes to <b>${esc(link.name)}</b> (live game)</p>` : ''}
      <button class="btn btn-primary btn-block" data-act="sc-save">${saved && !dirty ? (last ? 'Saved · finish round' : 'Saved · next hole') : `Save hole ${n}${last ? '' : ' & next'}`}</button>
    </section>`;
}

// ---------------- Scorecard sheet ----------------

export function cardSheet({ card, curN }) {
  const t = roundTotals(card);
  const n = card.holesCount;
  const half = (a, b) => {
    const hs = Array.from({ length: b - a + 1 }, (_, i) => a + i);
    const sum = (f) => hs.reduce((x, h) => x + (f(h) || 0), 0);
    const anyS = hs.some((h) => card.holes[h]);
    return { hs, par: sum((h) => card.pars[h - 1]), s: anyS ? sum((h) => card.holes[h]?.s) : null, putts: hs.some((h) => card.holes[h]?.putts != null) ? sum((h) => card.holes[h]?.putts) : null };
  };
  const nines = n === 18 ? [['Out', half(1, 9)], ['In', half(10, 18)]] : [['Tot', half(1, n)]];
  const table = (label, h) => `
    <table class="sc-table">
      <thead><tr><th>Hole</th>${h.hs.map((x) => `<th><button class="sc-h ${x === curN ? 'cur' : ''}" data-act="sc-goto" data-n="${x}">${x}</button></th>`).join('')}<th>${label}</th></tr></thead>
      <tbody>
        <tr class="muted"><td>Par</td>${h.hs.map((x) => `<td>${card.pars[x - 1]}</td>`).join('')}<td>${h.par}</td></tr>
        <tr><td>Score</td>${h.hs.map((x) => { const sc = card.holes[x]; return `<td>${sc ? `<span class="sc-mark ${cls(sc.s, card.pars[x - 1])}">${sc.s}</span>` : '<span class="muted">·</span>'}</td>`; }).join('')}<td><b>${h.s ?? '–'}</b></td></tr>
        <tr class="muted"><td>Putts</td>${h.hs.map((x) => `<td>${card.holes[x]?.putts ?? ''}</td>`).join('')}<td>${h.putts ?? ''}</td></tr>
      </tbody>
    </table>`;
  return `
    <div class="sheet" role="dialog" aria-label="Scorecard">
      <div class="sheet-head"><h2>${esc(card.courseName)}</h2><button class="icon-btn" data-act="close-sheet" aria-label="Close">${icon.close}</button></div>
      <p class="fine">${fmtDay(card.date)}${card.tee ? ` · ${esc(card.tee)} tees` : ''} · ${t.holes} of ${n} holes · ${signed(t.toPar)} (${t.strokes})</p>
      <div class="sc-wrap">${nines.map(([l, h]) => table(l, h)).join('')}</div>
      <p class="fine">Tap a hole number to go back and change it. Missing holes are fine: stats use the holes you scored.</p>
      <div class="legend"><span class="sc-mark birdie">3</span> birdie <span class="sc-mark eagle">2</span> eagle <span class="sc-mark bogey">5</span> bogey <span class="sc-mark double">6</span> double+</div>
      <button class="btn btn-primary btn-block" data-act="sc-finish" ${t.holes ? '' : 'disabled'}>Finish round</button>
      <button class="btn btn-ghost btn-block" data-act="sc-discard">Delete this card</button>
    </div>`;
}

/** After "Finish round": the summary, and rating/slope for courses that don't come with them. */
export function finishSheet({ card, diff, before, after, demo }) {
  const t = roundTotals(card);
  const need = card.holesCount === 18 && t.complete && (card.rating == null || card.slope == null);
  return `
    <div class="sheet" role="dialog" aria-label="Round summary">
      <div class="sheet-head"><h2>Round summary</h2><button class="icon-btn" data-act="close-sheet" aria-label="Close">${icon.close}</button></div>
      <section class="card hero center">
        <div class="eyebrow">${esc(card.courseName)}</div>
        <div class="big">${t.strokes}<span class="unit">${signed(t.toPar)}</span></div>
        <div class="hero-sub">${t.holes} of ${card.holesCount} holes${t.complete ? '' : ' · not every hole was scored'}</div>
      </section>
      <section class="tiles">
        ${tile('Putts', t.putts ?? '–', t.puttHoles ? `${t.threePutts} three-putt${t.threePutts === 1 ? '' : 's'}` : 'not entered')}
        ${tile('Fairways', t.fwTries ? `${t.fwHit}/${t.fwTries}` : '–', 'par 4s and 5s')}
        ${tile('Greens', t.girKnown ? `${t.gir}/${t.girKnown}` : '–', 'in regulation')}
      </section>
      ${demo ? '<div class="note">Demo rounds aren’t saved to your stats or handicap.</div>'
        : card.holesCount !== 18 ? '<div class="note">9-hole rounds are saved to your stats. Only 18-hole rounds count toward the handicap estimate for now.</div>'
        : !t.complete ? '<div class="note">Only complete 18-hole rounds count toward your handicap. This one is saved to your stats.</div>'
        : `<div class="card list">
            ${need ? `<p class="fine">This course didn’t come with a rating and slope. They’re on the scorecard or the club’s website. Leave them blank to use par and 113 (marked “estimated”).</p>
              <div class="sb-inputs"><label>Rating<input inputmode="decimal" data-act="sc-rating" value="${card.rating ?? ''}" placeholder="e.g. 70.8"></label>
              <label>Slope<input inputmode="numeric" data-act="sc-slope" value="${card.slope ?? ''}" placeholder="e.g. 127"></label></div>` : ''}
            <div class="why-row"><span>Score differential</span><span>${diff ? diff.value : '–'}${diff?.estimated ? ' <small class="muted">est.</small>' : ''}</span></div>
            <div class="why-row"><span>Handicap index</span><span>${before ?? '–'} → <b>${after ?? 'needs 3 rounds'}</b></span></div>
          </div>`}
      <button class="btn btn-primary btn-block" data-act="sc-finish-ok">Save round</button>
      <button class="btn btn-ghost btn-block" data-act="sc-open">Back to the card</button>
    </div>`;
}

const tile = (label, val, sub) => `<div class="tile"><div class="tile-label">${label}</div><div class="tile-val">${val}</div><div class="tile-sub">${sub}</div></div>`;

// ---------------- Stats tab ----------------

export function statsView({ st, hcp, history, pro, card }) {
  const bars = (k) => {
    const total = Object.values(st.kinds).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(st.kinds).map(([kind, v]) => `<div class="dist-row"><span>${{ eagle: 'Eagle+', birdie: 'Birdie', par: 'Par', bogey: 'Bogey', double: 'Double+' }[kind]}</span>
      <div class="dist-bar"><i class="${kind}" style="width:${Math.round((v / total) * 100)}%"></i></div><span>${Math.round((v / total) * 100)}%</span></div>`).join('');
  };
  const trendLine = () => {
    if (st.last.length < 2) return '<p class="fine">Play two full rounds to see a trend line.</p>';
    const vals = st.last.map((r) => r.strokes);
    const lo = Math.min(...vals) - 2, hi = Math.max(...vals) + 2;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 300},${90 - ((v - lo) / (hi - lo)) * 80}`).join(' ');
    return `<svg class="trend" viewBox="-10 0 320 100" role="img" aria-label="Your last ${vals.length} scores">
      <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${vals.map((v, i) => `<circle cx="${(i / (vals.length - 1)) * 300}" cy="${90 - ((v - lo) / (hi - lo)) * 80}" r="5"/><text x="${(i / (vals.length - 1)) * 300}" y="${90 - ((v - lo) / (hi - lo)) * 80 - 9}" text-anchor="middle">${v}</text>`).join('')}
    </svg>`;
  };
  return `
    <section class="page">
      <h1>Stats</h1>
      ${card ? `<div class="note">Round in progress at <b>${esc(card.courseName)}</b>. <button class="link" data-act="go-play">Keep scoring</button></div>` : ''}
      <section class="card hcp-card">
        <div><div class="eyebrow">Handicap index</div>
          <div class="big">${hcp.index ?? '–'}${hcp.estimated ? '<span class="unit">est.</span>' : ''}</div>
          <p class="fine">${hcp.index == null ? `Finish ${hcp.needed} more 18-hole round${hcp.needed === 1 ? '' : 's'} to get one.` : `From your best ${hcp.used.length} of ${hcp.counted} recent rounds (World Handicap System math). Unofficial: for an official index, post scores with your golf association.`}</p></div>
      </section>
      ${st.rounds ? `
        <section class="tiles tiles-4">
          ${tile('Avg score', st.avgScore ?? '–', st.best ? `best ${st.best}` : '18-hole rounds')}
          ${tile('Putts', st.puttsPerRound ?? '–', 'per round')}
          ${tile('Fairways', st.fairways != null ? st.fairways + '%' : '–', st.fwMiss.left + st.fwMiss.right ? `miss ${st.fwMiss.left >= st.fwMiss.right ? 'left' : 'right'} more` : 'hit')}
          ${tile('Greens', st.gir != null ? st.gir + '%' : '–', 'in regulation')}
        </section>
        <h2>Pro stats ${pro ? '' : proTag}</h2>
        ${pro ? `
          <section class="card"><div class="card-head"><b>Last ${st.last.length} rounds</b>${st.trend != null ? `<span class="${st.trend < 0 ? 'good' : 'bad'}">${st.trend < 0 ? '▼' : '▲'} ${Math.abs(st.trend)} vs the 5 before</span>` : ''}</div>${trendLine()}</section>
          <section class="tiles">
            ${tile('Scrambling', st.scrambling != null ? st.scrambling + '%' : '–', 'saved par after a missed green')}
            ${tile('3-putts', st.threePuttsPerRound ?? '–', 'per round')}
            ${tile('Penalties', st.penaltiesPerRound ?? '–', 'per round')}
          </section>
          <section class="card"><b>Scoring by par</b>
            ${[3, 4, 5].map((p) => `<div class="why-row"><span>Par ${p}s</span><span>${st.byPar[p] == null ? '–' : `${st.byPar[p] > 0 ? '+' : ''}${st.byPar[p].toFixed(2)} per hole`}</span></div>`).join('')}
            ${st.leaks[0] && st.leaks[0].over > 0 ? `<p class="fine">Biggest leak: <b>par ${st.leaks[0].par}s</b>. ${({ 3: 'Work on mid-iron distance control and lag putting.', 4: 'Tee shots in play and safer approaches save the most here.', 5: 'Lay up to a full-swing number instead of forcing it.' })[st.leaks[0].par]}</p>` : ''}
          </section>
          <section class="card"><b>Score types</b>${bars()}</section>
          ${st.puttsPerGir != null ? `<section class="card"><div class="why-row"><span>Putts per green hit</span><span>${st.puttsPerGir}</span></div></section>` : ''}`
        : upsell('proStats', 'Trends, scrambling, 3-putts, scoring by par and where you lose the most strokes.')}
      ` : `<section class="card empty-card"><h2>No rounds yet</h2><p>Open a course on <b>Play</b> and use the score box under the yardages. Finish the round to see your stats here.</p>
          <button class="btn btn-primary btn-block" data-act="go-play">${icon.flag}<span>Go to Play</span></button></section>`}
      ${history.length ? `<h2>Rounds</h2><div class="card list">${history.map((r) => { const t = roundTotals(r); return `
        <div class="course-row"><div class="course-main static"><span class="course-name">${esc(r.courseName)}${r.demo ? ' <small class="muted">demo</small>' : ''}</span>
          <span class="course-meta">${fmtDay(r.date)} · ${t.strokes} (${signed(t.toPar)}) · ${t.holes}/${r.holesCount} holes${hcp.used?.includes(r.id) ? ' · counts toward index' : ''}</span></div>
          <button class="link danger" data-act="st-del" data-id="${esc(r.id)}">Delete</button></div>`; }).join('')}</div>` : ''}
      <button class="btn btn-ghost btn-block" data-act="go-plans">${proTag} Caddie Pro and plans</button>
    </section>`;
}

// ---------------- Plans ----------------

export function plansView({ plan, preview }) {
  return `
    <section class="page">
      <div class="gm-back"><button class="link" data-act="go-stats">${icon.chevL} Back</button></div>
      <h1>Caddie Pro</h1>
      <p class="lead">Everything an 18 Birdies Premium member uses most, for less than a third of the price.</p>
      ${PAYWALL_ON ? '' : '<div class="note"><b>Free beta:</b> every Pro feature is unlocked for everyone right now. Nothing is charged.</div>'}
      <div class="plan-cards">
        <div class="card plan"><div class="eyebrow">Yearly</div><div class="plan-price">$${PRICES.yearly}<small>/yr</small></div><p class="fine">About $${(PRICES.yearly / 12).toFixed(2)} a month · ${PRICES.trialDays}-day free trial</p></div>
        <div class="card plan"><div class="eyebrow">Monthly</div><div class="plan-price">$${PRICES.monthly}<small>/mo</small></div><p class="fine">Cancel any time</p></div>
      </div>
      <h2>Free, forever</h2>
      <div class="card list">${freeFeatures().map(([, f]) => `<div class="feat"><span class="ok-tick">✓</span>${esc(f.label)}</div>`).join('')}</div>
      <h2>${proTag} Pro adds</h2>
      <div class="card list">${proFeatures().map(([, f]) => `<div class="feat"><span class="ok-tick pro">★</span>${esc(f.label)}</div>`).join('')}</div>
      <button class="btn btn-primary btn-block" disabled>Start free trial (coming soon)</button>
      <h2>Test the paywall</h2>
      <div class="card"><p class="fine">See the app the way a free or paying user will. This only changes this phone. You’re seeing: <b>${plan === 'pro' ? 'Pro' : 'Free'}</b>.</p>
        <div class="segmented" role="radiogroup">${[['', 'Normal'], ['free', 'As Free'], ['pro', 'As Pro']].map(([v, l]) => `<button role="radio" aria-checked="${(preview || '') === v}" class="${(preview || '') === v ? 'active' : ''}" data-act="plan-preview" data-v="${v}">${l}</button>`).join('')}</div></div>
    </section>`;
}
