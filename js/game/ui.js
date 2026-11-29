// The Games tab: create or join a game, enter scores, live leaderboard, cards, money and the change log.
// Stands on its own: it only borrows pars from courses saved on this phone (if you pick one).

import { loadIdentity, prettyCode, cleanCode } from './crypto.js';
import { GameSession, NtfyRelay, LocalRelay, gameStorage } from './sync.js';
import { can, FREE_PLAYER_LIMIT } from '../plan.js';
import { proTag } from '../views-score.js';
import { checkRules, scorableSeats, cardString, JUNK, whoName } from './engine.js';
import * as F from './formats.js';
import { esc, icon, spinner } from '../views.js';

const STD_PARS = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SPLITS = { winner: [100], top3: [60, 30, 10], top3b: [50, 30, 20] };
const money = (n) => `${n < 0 ? '−' : ''}$${Math.abs(n).toFixed(Math.abs(n) % 1 ? 2 : 0)}`;
const signed = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
const timeOf = (sec) => (sec ? new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

// Testing aid: ?profile=b makes this browser act as a separate phone (own key and own saved games).
const profile = (() => { try { return new URLSearchParams(location.search).get('profile') || ''; } catch { return ''; } })();
const prefix = `gc.${profile ? profile + '.' : ''}`;
// Testing aid: ?relay=local shares games between tabs on this computer instead of the public relay.
const useLocal = (() => { try { return new URLSearchParams(location.search).get('relay') === 'local'; } catch { return false; } })();

const G = {
  screen: 'home', identity: null, storage: gameStorage(prefix), relay: useLocal ? new LocalRelay() : new NtfyRelay(),
  session: null, tab: 'score', hole: 1, entry: {}, junkSel: {}, reason: '', needReason: false,
  seenCells: null, freshUntil: {}, lastCount: 0, lastUpdate: 0, view: 'gross',
  draft: null, errors: [], joinCode: '', joinState: 'idle', joinTimer: null, cardView: null,
  seenPos: {}, busy: false,
};
let ctx = { rerender: () => {}, toast: () => {}, savedCourses: () => [], onMyScore: () => {} };

export async function initGames(c) {
  ctx = c;
  G.identity = await loadIdentity(profile);
  if (G.identity.temporary) ctx.toast('Private browsing: your games won’t be saved after you close this tab.', 5000);
  addEventListener('online', () => G.session?.flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && G.session) { G.session.connect(); G.session.resync(); }
  });
  // The Live board's "updated 2 min ago" ticks over on its own.
  setInterval(() => { if (G.screen === 'game' && G.tab === 'live') ctx.rerender(); }, 15000);
  // A shared link opens straight into joining: …/#join=ABCD-EFGH-…
  const m = location.hash.match(/join=([A-Za-z0-9-]+)/);
  if (m) { history.replaceState(null, '', location.pathname + location.search); return cleanCode(m[1]); }
  // Reconnect to the game you're playing today, so scores from the Play tab can go to it.
  const last = G.storage.list()[0];
  if (last && last.seat && Date.now() - last.at < 12 * 3600 * 1000) { openSession(last.id); G.screen = 'home'; }
  return null;
}

// ---------------- Opening games ----------------

function remember(s) {
  const list = G.storage.list().filter((g) => g.id !== s.gameId);
  const r = s.state?.rules;
  list.unshift({ id: s.gameId, name: r?.name || 'Game', mode: r?.mode, at: Date.now(), seat: s.mySeat, organizer: s.isOrganizer });
  G.storage.saveList(list.slice(0, 30));
}

function openSession(gameId) {
  G.session?.disconnect();
  let s = null;
  s = new GameSession({
    gameId, identity: G.identity, relay: G.relay, storage: G.storage,
    onChange: (me) => {
      if (G.session !== me) return;
      const n = me.events?.size || 0;
      if (n !== G.lastCount) { G.lastCount = n; G.lastUpdate = Date.now(); }
      if (me.state?.rules) remember(me);
      ctx.rerender();
    },
  });
  G.session = s;
  s.recompute();
  s.connect();
  s.flush();
  G.tab = s.mySeat || s.isOrganizer ? 'score' : 'live';
  G.seenCells = null; G.freshUntil = {};
  G.hole = firstOpenHole(s);
  G.entry = {}; G.junkSel = {}; G.reason = ''; G.needReason = false;
  return s;
}

function firstOpenHole(s) {
  const st = s.state;
  if (!st?.rules) return 1;
  const seats = scorableSeats(st, G.identity.pub);
  for (let h = 1; h <= st.rules.holes; h++) if (seats.some((x) => !st.scores[x]?.[h])) return h;
  return st.rules.holes;
}

export async function joinByCode(raw) {
  const code = cleanCode(raw);
  G.joinCode = raw;
  if (code.length !== 16) { G.joinState = 'bad'; ctx.rerender(); return; }
  G.screen = 'game';
  G.joinState = 'looking';
  openSession(code);
  G.tab = 'score'; // new arrivals see "Which player are you?" first (it becomes Scores once they pick)
  clearTimeout(G.joinTimer);
  G.joinTimer = setTimeout(() => { if (G.session?.gameId === code && !G.session.state?.rules) { G.joinState = 'notfound'; ctx.rerender(); } }, 12000);
  ctx.rerender();
}

// ---------------- Rendering ----------------

export function renderGames() {
  if (!G.identity) return { title: '', html: `<div class="busy">${spinner}<p>Getting ready…</p></div>` };
  if (G.screen === 'create') return { title: '', html: createView() };
  if (G.screen === 'game' && G.session) return gameView();
  return { title: '', html: homeView() };
}

function homeView() {
  const list = G.storage.list();
  return `
    <section class="page">
      <h1>Games</h1>
      <p class="lead">Keep score with your group, live on everyone’s phone: leaderboard, skins, side bets and who owes who.</p>
      ${G.session?.state?.rules && !G.session.state.ended ? `<button class="card live-banner" data-act="g-open" data-id="${esc(G.session.gameId)}"><span class="dot dot-ok"></span><span><b>${esc(G.session.state.rules.name)}</b><small>Live now · tap to open</small></span>${icon.chevR}</button>` : ''}
      <button class="btn btn-primary btn-block" data-act="g-new">${icon.flag}<span>Start a game</span></button>
      <form class="search" data-act="g-join" style="margin-top:12px">
        <input name="code" placeholder="Game code" value="${esc(G.joinState === 'bad' ? G.joinCode : '')}" autocomplete="off" autocapitalize="characters" aria-label="Game code">
        <button class="btn btn-primary btn-small" type="submit">Join</button>
      </form>
      ${G.joinState === 'bad' ? '<div class="note warn">That code doesn’t look right. It’s 16 letters and numbers, like ABCD-EFGH-JKLM-NPQR.</div>' : ''}
      <h2>On this phone</h2>
      ${list.length ? `<div class="card list">${list.map((g) => `
        <div class="course-row">
          <button class="course-main" data-act="g-open" data-id="${esc(g.id)}">
            <span class="course-name">${g.mode === 'locked' ? '🔒 ' : ''}${esc(g.name)}</span>
            <span class="course-meta">${esc(prettyCode(g.id))} · ${new Date(g.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}${g.organizer ? ' · you organize' : g.seat ? '' : ' · watching'}</span>
          </button>
          <button class="link danger" data-act="g-forget" data-id="${esc(g.id)}">Remove</button>
        </div>`).join('')}</div>`
      : '<div class="card center-msg"><span>No games yet. Start one, or ask the organizer for the code.</span></div>'}
      <p class="fine" style="margin-top:12px">Games run through a free public relay and are kept there for 12 hours. Each phone keeps its own full copy.</p>
    </section>`;
}

// ---------- Create ----------

function newDraft() {
  const me = localStorage.getItem(prefix + 'myname') || '';
  return {
    name: `${new Date().toLocaleDateString([], { weekday: 'long' })} game`, courseId: '', holes: 18, pars: [...STD_PARS], editPars: false,
    mode: 'friendly', format: 'stroke', handicaps: false, playing: true,
    players: [{ name: me, hcp: '', card: 1, team: '' }, { name: '', hcp: '', card: 1, team: '' }],
    teams: false, skinsOn: false, skinsPer: 5, carry: true, skinsNet: false, junkOn: false, junkPer: 1, entry: 0, split: 'top3',
    nassauOn: false, nassauPer: 5, nassauNet: false,
  };
}

function createView() {
  const d = G.draft;
  const courses = ctx.savedCourses();
  const pars = d.pars.slice(0, d.holes);
  const seg = (name, val, opts) => `<div class="segmented" role="radiogroup">${opts.map(([v, l]) =>
    `<button type="button" role="radio" aria-checked="${val === v}" class="${val === v ? 'active' : ''}" data-act="g-set" data-k="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const money = can('moneyGames');
  const sw = (k, on, label, sub = '', pro = false) => `<div class="setting gm-setting"><div><b>${label}</b>${pro ? ` ${proTag}` : ''}${sub ? `<p class="fine">${sub}</p>` : ''}</div>
    <label class="switch" aria-label="${label}"><input type="checkbox" data-act="g-toggle" data-k="${k}" ${on ? 'checked' : ''}><span></span></label></div>`;
  const num = (k, v, label, step = 1) => `<label class="gm-num"><span>${label}</span><input type="number" inputmode="decimal" min="0" step="${step}" data-act="g-field" data-k="${k}" value="${esc(v)}"></label>`;

  return `
    <section class="page">
      <div class="gm-back"><button class="link" data-act="g-home">${icon.chevL} Games</button></div>
      <h1>New game</h1>
      ${G.errors.length ? `<div class="note warn">${G.errors.map(esc).join('<br>')}</div>` : ''}

      <div class="card gm-form">
        <label class="gm-field"><span>Game name</span><input data-act="g-field" data-k="name" value="${esc(d.name)}" maxlength="60"></label>
        <label class="gm-field"><span>Course (for pars)</span>
          <select data-act="g-course">
            <option value="">Standard par 72</option>
            ${courses.map((c) => `<option value="${esc(c.id)}" ${d.courseId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></label>
        ${seg('holes', String(d.holes), [['18', '18 holes'], ['9', '9 holes']])}
        <button type="button" class="link" data-act="g-toggle-pars">${d.editPars ? 'Hide pars' : `Pars: ${pars.reduce((a, b) => a + b, 0)} total · edit`}</button>
        ${d.editPars ? `<div class="gm-pars">${pars.map((p, i) => `<label><small>${i + 1}</small><select data-act="g-par" data-i="${i}">${[3, 4, 5, 6].map((v) => `<option ${v === p ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`).join('')}</div>` : ''}
      </div>

      <h2>How strict?</h2>
      ${seg('mode', d.mode, [['friendly', 'Friendly'], ['locked', `🔒 Locked${can('lockedGames') ? '' : ' · Pro'}`]])}
      <p class="fine gm-explain">${d.mode === 'locked'
        ? '<b>For cash games and tournaments.</b> Rules are sealed into the game code. Scoring starts when you press Start. Each person scores only their own card. A changed score needs a reason everyone can see; a clash is flagged instead of overwritten. Players sign their cards at the end, and money isn’t final until every card is signed.'
        : 'Relaxed: anyone in the game can enter or fix any score. Every change is still logged.'}</p>

      <h2>Players</h2>
      <div class="card list">
        ${d.players.map((p, i) => `
          <div class="gm-player">
            <input class="gm-pname" data-act="g-pfield" data-i="${i}" data-k="name" placeholder="${i === 0 && d.playing ? 'Your name' : `Player ${i + 1}`}" value="${esc(p.name)}" maxlength="30" aria-label="Player ${i + 1} name">
            <input class="gm-small" data-act="g-pfield" data-i="${i}" data-k="hcp" placeholder="Hcp" inputmode="decimal" value="${esc(p.hcp)}" aria-label="Handicap">
            <label class="gm-card"><small>Card</small><select data-act="g-pfield" data-i="${i}" data-k="card">${Array.from({ length: 10 }, (_, k) => k + 1).map((v) => `<option ${v === p.card ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
            ${d.teams ? `<select class="gm-team" data-act="g-pfield" data-i="${i}" data-k="team" aria-label="Team">${['', 'A', 'B', 'C', 'D'].map((t) => `<option value="${t}" ${p.team === t ? 'selected' : ''}>${t || 'Team'}</option>`).join('')}</select>` : ''}
            ${d.players.length > 1 ? `<button type="button" class="icon-btn gm-x" data-act="g-premove" data-i="${i}" aria-label="Remove player">${icon.close}</button>` : ''}
          </div>`).join('')}
      </div>
      <button type="button" class="btn btn-ghost btn-block" data-act="g-padd">+ Add player</button>
      <p class="fine gm-explain">“Card” is the group playing together (up to 4). One phone per card is enough to keep score; others can watch or join.</p>
      <div class="card">
        ${sw('playing', d.playing, 'I’m playing', 'Off if you’re only running the game.')}
        ${sw('teams', d.teams, 'Teams', 'Adds a team best-ball leaderboard.')}
      </div>

      <h2>Scoring</h2>
      ${seg('format', d.format, [['stroke', 'Stroke play'], ['stableford', 'Stableford']])}
      <div class="card">${sw('handicaps', d.handicaps, 'Use handicaps', 'Net scores and net Stableford. Strokes go on odd holes first (a common stroke index).')}</div>

      <h2>Side games (optional)</h2>
      <div class="card">
        ${sw('skinsOn', d.skinsOn, 'Skins', 'Lowest score on a hole wins it outright.')}
        ${d.skinsOn ? `<div class="gm-row">${num('skinsPer', d.skinsPer, '$ per skin, from each player')}</div>
          ${sw('carry', d.carry, 'Ties carry over')}${d.handicaps ? sw('skinsNet', d.skinsNet, 'Net skins') : ''}` : ''}
        ${sw('nassauOn', d.nassauOn, 'Nassau', d.holes === 18 ? 'Three bets: front 9, back 9 and overall. Ties push.' : 'One bet on the 9 holes. Ties push.', !money)}
        ${d.nassauOn ? `<div class="gm-row">${num('nassauPer', d.nassauPer, '$ per bet, from each player')}</div>${d.handicaps ? sw('nassauNet', d.nassauNet, 'Net Nassau') : ''}` : ''}
        ${sw('junkOn', d.junkOn, 'Junk', 'Greenies, sandies, birdies, poleys, chip-ins.', !money)}
        ${d.junkOn ? `<div class="gm-row">${num('junkPer', d.junkPer, '$ per junk, from each player')}</div>` : ''}
        <div class="gm-row">${num('entry', d.entry, `Entry fee $ (0 = none)${money ? '' : ' · Pro'}`)}</div>
        ${Number(d.entry) > 0 ? seg('split', d.split, [['winner', 'Winner takes all'], ['top3', '60/30/10'], ['top3b', '50/30/20']]) : ''}
      </div>
      <p class="fine gm-explain">The app only keeps track of money. It never holds or sends any.</p>

      <button class="btn btn-primary btn-block" data-act="g-create" ${G.busy ? 'disabled' : ''}>${G.busy ? spinner : icon.flag}<span>Create game</span></button>
    </section>`;
}

/** Stroke index from the course scorecard. For 9 holes, the front nine re-ranked 1–9. */
function siFor(d) {
  if (!d.si || d.si.length !== 18) return null;
  if (d.holes === 18) return d.si;
  const front = d.si.slice(0, 9);
  const order = [...front].sort((a, b) => a - b);
  return front.map((v) => order.indexOf(v) + 1);
}

function draftToRules(d) {
  const players = d.players.filter((p) => p.name.trim()).map((p, i) => ({
    seat: `p${i + 1}`, name: p.name.trim(), hcp: p.hcp === '' || p.hcp == null ? null : Number(p.hcp), card: Number(p.card) || 1, team: d.teams && p.team ? p.team : null,
  }));
  return {
    name: d.name.trim(), mode: d.mode, holes: d.holes, pars: d.pars.slice(0, d.holes), si: siFor(d),
    format: d.format, handicaps: d.handicaps, players, organizerSeat: d.playing && players.length ? 'p1' : null,
    skins: { on: d.skinsOn, per: Number(d.skinsPer) || 0, carry: d.carry, net: d.handicaps && d.skinsNet },
    junk: { on: d.junkOn, per: Number(d.junkPer) || 0 },
    nassau: { on: d.nassauOn, per: Number(d.nassauPer) || 0, net: d.handicaps && d.nassauNet },
    pot: { entry: Number(d.entry) || 0, split: SPLITS[d.split] },
  };
}

// ---------- Game ----------

function gameView() {
  const s = G.session;
  const st = s.state;
  if (!st?.rules) {
    const msg = G.joinState === 'notfound'
      ? `<h2>Can’t find that game</h2><p>Check the code with the organizer. Games are kept for 12 hours after the last update.</p>
         <button class="btn btn-ghost btn-block" data-act="g-home">Back</button>`
      : `<h2>${spinner} Finding the game…</h2><p>${s.status === 'reconnecting' ? 'Waiting for a connection.' : 'Loading every score so far.'}</p>`;
    return { title: '', html: `<section class="page"><div class="gm-back"><button class="link" data-act="g-home">${icon.chevL} Games</button></div><div class="card empty-card">${msg}</div></section>` };
  }
  const r = st.rules;
  const mySeat = s.mySeat;
  const hasMoney = r.skins?.on || r.junk?.on || r.nassau?.on || r.pot?.entry;
  const tabs = [['score', mySeat || (s.isOrganizer && r.mode === 'friendly') ? 'Score' : 'Join'], ['live', 'Live'], ...(hasMoney ? [['money', 'Money']] : []), ['card', 'Cards'], ['more', 'Log']];
  if (G.tab === 'board' || (G.tab === 'money' && !hasMoney)) G.tab = 'live';
  let body = '';
  if (G.tab === 'score') body = scoreTab(s);
  else if (G.tab === 'live') body = liveTab(s);
  else if (G.tab === 'money') body = moneyTab(s);
  else if (G.tab === 'card') body = cardTab(s);
  else body = moreTab(s);
  return {
    title: r.name,
    html: `
      <section class="page gm">
        <div class="gm-back"><button class="link" data-act="g-home">${icon.chevL} Games</button></div>
        <div class="gm-head">
          <div>
            <div class="gm-title">${r.mode === 'locked' ? '🔒 ' : ''}${esc(r.name)}</div>
            <div class="fine">${r.holes} holes · ${r.format === 'stableford' ? 'Stableford' : 'Stroke play'}${r.handicaps ? ', net' : ''} · ${mySeat ? `you’re ${esc(st.seats[mySeat].name)}` : s.isOrganizer ? 'you organize' : 'watching'}</div>
          </div>
          ${syncPill(s)}
        </div>
        <button class="gm-code" data-act="g-share">Code <b>${esc(prettyCode(s.gameId))}</b> · Share</button>
        ${r.mode === 'locked' && !st.started ? `<div class="note">Locked game: scoring opens when the organizer presses <b>Start</b>.${s.isOrganizer ? ' <button class="link" data-act="g-start">Start now</button>' : ''}</div>` : ''}
        ${st.ended ? `<div class="note">Game over. ${F.moneyStatus(st) === 'final' ? 'Money is final.' : r.mode === 'locked' ? 'Waiting for every card to be signed before money is final.' : ''}</div>` : ''}
        <div class="segmented gm-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${G.tab === k}" class="${G.tab === k ? 'active' : ''}" data-act="g-tab" data-v="${k}">${l}</button>`).join('')}</div>
        ${body}
      </section>`,
  };
}

function syncPill(s) {
  const map = {
    live: ['ok', 'Live'], sending: ['warn', `Sending ${s.pending}…`], offline: ['warn', `Offline · ${s.pending} waiting`],
    reconnecting: ['warn', s.pending ? `Reconnecting · ${s.pending} waiting` : 'Reconnecting…'], connecting: ['muted', 'Connecting…'],
  };
  const [cls, text] = map[s.pending && s.status === 'live' ? 'sending' : s.status] || map.connecting;
  return `<span class="gm-sync"><span class="dot dot-${cls}"></span>${esc(text)}</span>`;
}

function scoreTab(s) {
  const st = s.state, r = st.rules;
  const me = G.identity.pub;
  if (!s.mySeat && !(s.isOrganizer && r.mode === 'friendly')) return seatPicker(s);
  if (st.ended) return '<div class="card center-msg"><span>The game is over. See Board for results.</span></div>';
  if (r.mode === 'locked' && !st.started) return '<div class="card center-msg"><span>Waiting for the organizer to start the game.</span></div>';
  if (s.mySeat && st.seats[s.mySeat].wd && r.mode === 'locked') return '<div class="card center-msg"><span>You withdrew from this game. You can still watch on Live.</span></div>';
  const seats = scorableSeats(st, me).filter((x) => !st.final[x] && !st.seats[x].wd);
  if (!seats.length) return `<div class="card center-msg"><span>${s.mySeat && st.seats[s.mySeat].wd ? 'You withdrew from this game. Watch on Live.' : 'Your card is signed and final. Nice round.'}</span></div>`;
  const h = G.hole, par = r.pars[h - 1];
  const wdNote = s.mySeat && st.seats[s.mySeat].wd ? '<div class="note">You withdrew, so you’re off the leaderboard. You can still keep score for the others.</div>' : '';
  const rows = seats.map((seat) => {
    const p = st.seats[seat];
    const cur = st.scores[seat]?.[h];
    const val = G.entry[seat] ?? cur?.s ?? par;
    const changed = cur && G.entry[seat] != null && G.entry[seat] !== cur.s;
    const theirs = leaveToOwner(st, seat, cur);
    const mark = cur ? statusMark(cur) : '';
    const junkOn = r.junk?.on;
    const sel = G.junkSel[seat] ?? cur?.junk ?? [];
    return `
      <div class="gm-entry ${changed ? 'changed' : ''} ${theirs ? 'theirs' : ''}">
        <div class="gm-entry-top">
          <span class="gm-ename">${esc(p.name)}${seat === s.mySeat ? ' <small>(you)</small>' : ''} ${mark}</span>
          <div class="stepper gm-stepper">
            <button data-act="g-step" data-seat="${seat}" data-d="-1" aria-label="${esc(p.name)} one less">−</button>
            <output class="gm-val ${val < par ? 'under' : val > par ? 'over' : ''}">${val}</output>
            <button data-act="g-step" data-seat="${seat}" data-d="1" aria-label="${esc(p.name)} one more">+</button>
          </div>
        </div>
        ${cur ? `<div class="fine">Saved: ${cur.s}${cur.status === 'disputed' ? ` · also entered as ${cur.alt.s} (clash)` : ''}</div>`
          : theirs ? '<div class="fine">Has their own phone, so they’ll enter it. Tap − or + to enter it for them.</div>' : '<div class="fine">Not saved yet</div>'}
        ${junkOn ? `<div class="gm-junk">${JUNK.map((j) => `<button class="chip ${sel.includes(j) ? 'on' : ''}" data-act="g-junk" data-seat="${seat}" data-v="${j}">${j}</button>`).join('')}</div>` : ''}
      </div>`;
  }).join('');
  const anyChange = seats.some((seat) => { const c = st.scores[seat]?.[h]; return c && ((G.entry[seat] != null && G.entry[seat] !== c.s) || c.status === 'disputed'); });
  const locked = r.mode === 'locked';
  return `
    ${wdNote}
    <div class="hole-head gm-hole">
      <button class="icon-btn" data-act="g-hole" data-d="-1" ${h === 1 ? 'disabled' : ''} aria-label="Previous hole">${icon.chevL}</button>
      <div class="hole-title"><span class="hole-num">Hole ${h}</span><span class="hole-sub">Par ${par}</span></div>
      <button class="icon-btn" data-act="g-hole" data-d="1" ${h === r.holes ? 'disabled' : ''} aria-label="Next hole">${icon.chevR}</button>
    </div>
    <div class="card list">${rows}</div>
    ${anyChange && locked ? `<label class="gm-field gm-reason"><span>Why are you changing or settling a score? Everyone will see this.</span>
      <input data-act="g-reason" value="${esc(G.reason)}" maxlength="120" placeholder="e.g. Missed a penalty stroke"></label>` : ''}
    ${anyChange && !locked ? '<p class="fine gm-explain">Changing a saved score. It’s logged for everyone to see.</p>' : ''}
    <button class="btn btn-primary btn-block" data-act="g-save">Save hole ${h}</button>
    ${holeDots(s, seats)}
    ${s.mySeat && !st.seats[s.mySeat].wd ? `<button class="link danger gm-wd" data-act="g-wd" data-seat="${s.mySeat}">I have to leave (withdraw)</button>` : ''}`;
}

/** A card-mate with their own phone enters their own score, unless you deliberately tap − or + for them. */
function leaveToOwner(st, seat, cur) {
  const p = st.seats[seat];
  return !cur && G.entry[seat] == null && !!p.key && p.key !== G.identity.pub;
}

function statusMark(sc) {
  if (sc.status === 'disputed') return '<span class="gm-flag bad" title="Two different scores entered">⚠ clash</span>';
  if (sc.status === 'corrected' || sc.status === 'edited') return '<span class="gm-flag" title="Changed after entry">✎</span>';
  return '';
}

function holeDots(s, seats) {
  const st = s.state, r = st.rules;
  return `<div class="gm-dots">${Array.from({ length: r.holes }, (_, i) => i + 1).map((h) => {
    const done = seats.every((x) => st.scores[x]?.[h]);
    const bad = seats.some((x) => st.scores[x]?.[h]?.status === 'disputed');
    return `<button class="gm-dot ${done ? 'done' : ''} ${bad ? 'bad' : ''} ${h === G.hole ? 'cur' : ''}" data-act="g-goto" data-h="${h}" aria-label="Hole ${h}">${h}</button>`;
  }).join('')}</div>`;
}

function seatPicker(s) {
  const st = s.state, r = st.rules;
  const lateLocked = r.mode === 'locked' && st.started;
  const open = Object.values(st.seats);
  return `
    <div class="card">
      <h2>Which player are you?</h2>
      <p class="fine">${lateLocked ? 'The game has started, but you can still take your spot. Your card-mates may have entered your first holes already.' : 'Tap your name to keep score from this phone.'}</p>
      <div class="list">${open.map((p) => `
        <div class="course-row">
          <button class="course-main" data-act="g-claim" data-seat="${p.seat}" ${p.key || p.wd ? 'disabled' : ''}>
            <span class="course-name">${esc(p.name)}</span>
            <span class="course-meta">Card ${p.card}${p.hcp != null ? ` · hcp ${p.hcp}` : ''}${p.wd ? ' · withdrew' : p.key ? ' · already on a phone' : ''}</span>
          </button>
        </div>`).join('')}</div>
      <p class="fine">Not playing? Open <b>Live</b>: you’re watching in real time.</p>
    </div>`;
}

/**
 * Live: the ScoreLynx-style group scorecard. Every player in one grid (players down the side, holes across),
 * sorted by position, updating the moment a score arrives on any phone.
 */
function liveTab(s) {
  const st = s.state, r = st.rules;
  const lb = F.leaderboard(st);
  const holes = Array.from({ length: r.holes }, (_, i) => i + 1);
  const nines = r.holes === 18 ? [[1, 9, 'Out'], [10, 18, 'In']] : [[1, r.holes, null]];
  const hcpOn = !!r.handicaps;
  const mode = r.format === 'stableford' ? 'points' : hcpOn && G.view === 'net' ? 'net' : 'gross';
  const now = Date.now();

  // Which cells just changed (they flash for a few seconds). Nothing flashes the first time you open the board.
  const cur = {};
  for (const p of Object.values(st.seats)) for (const h of holes) { const sc = st.scores[p.seat]?.[h]; if (sc) cur[`${p.seat}|${h}`] = `${sc.s}${sc.status}`; }
  if (G.seenCells) for (const [k, v] of Object.entries(cur)) if (G.seenCells[k] !== v) G.freshUntil[k] = now + 4000;
  G.seenCells = cur;

  const strokes = {};
  if (hcpOn) for (const p of Object.values(st.seats)) strokes[p.seat] = F.strokesByHole(p.hcp, r.holes, r.si);
  const mark = (s2, par) => (s2 - par <= -2 ? 'eagle' : s2 - par === -1 ? 'birdie' : s2 === par ? 'par' : s2 - par === 1 ? 'bogey' : 'double');
  const toParOf = (x) => (mode === 'points' ? `${x.points}` : signed(mode === 'net' ? x.netToPar : x.toPar));
  const move = (x) => {
    const before = G.seenPos[x.seat];
    if (before == null || x.posNum == null) return '';
    return before > x.posNum ? '<i class="mv up" aria-label="moved up">▲</i>' : before < x.posNum ? '<i class="mv down" aria-label="moved down">▼</i>' : '';
  };
  const nextHole = Math.min(r.holes, Math.max(0, ...lb.filter((x) => !x.wd).map((x) => x.thru)) + 1);
  const sum = (seat, a, b) => {
    let t = 0, n = 0;
    for (let h = a; h <= b; h++) { const sc = st.scores[seat]?.[h]; if (sc) { t += sc.s; n++; } }
    return n ? { t, full: n === b - a + 1 } : null;
  };
  const head = `
    <tr class="lv-hole"><th class="sticky c1">Pos</th><th class="sticky c2">Player</th><th class="sticky c3">${mode === 'points' ? 'Pts' : mode === 'net' ? 'Net' : '±'}</th>
      ${nines.map(([a, b, l]) => holes.slice(a - 1, b).map((h) => `<th class="${h === nextHole ? 'now' : ''}">${h}</th>`).join('') + (l ? `<th class="sub">${l}</th>` : '')).join('')}<th class="sub">Tot</th></tr>
    <tr class="lv-par"><th class="sticky c1"></th><th class="sticky c2">Par</th><th class="sticky c3"></th>
      ${nines.map(([a, b, l]) => holes.slice(a - 1, b).map((h) => `<th>${r.pars[h - 1]}</th>`).join('') + (l ? `<th class="sub">${r.pars.slice(a - 1, b).reduce((x, y) => x + y, 0)}</th>` : '')).join('')}<th class="sub">${r.pars.reduce((x, y) => x + y, 0)}</th></tr>`;
  const body = lb.map((x) => {
    const cells = nines.map(([a, b, l]) => holes.slice(a - 1, b).map((h) => {
      const sc = st.scores[x.seat]?.[h];
      const dot = hcpOn && strokes[x.seat]?.[h] > 0 ? `<i class="hs" title="${strokes[x.seat][h]} handicap stroke${strokes[x.seat][h] > 1 ? 's' : ''}">${'•'.repeat(Math.min(2, strokes[x.seat][h]))}</i>` : '';
      if (!sc) return `<td class="${h === nextHole ? 'now' : ''} empty">${x.wd && h > x.thru ? '<small>–</small>' : ''}${dot}</td>`;
      const fresh = (G.freshUntil[`${x.seat}|${h}`] || 0) > now;
      return `<td class="${h === nextHole ? 'now' : ''} ${fresh ? 'fresh' : ''}"><span class="lv-s ${mark(sc.s, r.pars[h - 1])} ${sc.status === 'disputed' ? 'clash' : ''}" title="${sc.status === 'disputed' ? `Clash: also entered as ${sc.alt.s}` : sc.status !== 'ok' ? 'Changed after entry' : ''}">${sc.s}</span>${sc.status === 'disputed' ? '<sup>⚠</sup>' : sc.status !== 'ok' ? '<sup>✎</sup>' : ''}${dot}</td>`;
    }).join('') + (l ? (() => { const t = sum(x.seat, a, b); return `<td class="sub ${t && !t.full ? 'part' : ''}">${t ? t.t : ''}</td>`; })() : '')).join('');
    const tot = sum(x.seat, 1, r.holes);
    const thru = x.wd ? 'WD' : x.thru === r.holes ? 'F' : x.thru ? `thru ${x.thru}` : 'not started';
    return `<tr class="${x.seat === s.mySeat ? 'me' : ''} ${x.wd ? 'wd' : ''}">
      <td class="sticky c1">${x.pos}${move(x)}</td>
      <td class="sticky c2"><span class="lv-name">${esc(x.name)}</span><small>${thru}${x.final ? ' · ✓ signed' : ''}${!x.joined && !x.wd ? ' · no phone' : ''}</small></td>
      <td class="sticky c3 ${x.thru && !x.wd ? (mode === 'points' ? '' : (mode === 'net' ? x.netToPar : x.toPar) < 0 ? 'under' : (mode === 'net' ? x.netToPar : x.toPar) > 0 ? 'over' : '') : ''}">${x.thru ? toParOf(x) : '–'}</td>
      ${cells}<td class="sub ${tot && !tot.full ? 'part' : ''}"><b>${tot ? tot.t : ''}</b></td></tr>`;
  }).join('');
  const teams = Object.values(st.seats).some((p) => p.team) ? F.teamBoard(st) : null;
  const ago = G.lastUpdate ? Math.round((now - G.lastUpdate) / 1000) : null;
  const fresh = ago == null ? '' : ago < 10 ? 'just now' : ago < 60 ? `${ago}s ago` : `${Math.round(ago / 60)} min ago`;
  const offline = s.status === 'offline' || s.status === 'reconnecting';
  return `
    ${offline ? `<div class="note warn">No connection. You’re seeing the last scores this phone received${s.pending ? `, and ${s.pending === 1 ? '1 of your scores is' : `${s.pending} of your scores are`} waiting to send` : ''}. It catches up on its own.</div>` : ''}
    <div class="lv-bar">
      <span class="fine">${st.ended ? 'Final' : `Updated ${fresh || '…'}`} · ${lb.filter((x) => x.thru && !x.wd).length} of ${lb.length} playing</span>
      ${hcpOn && r.format !== 'stableford' ? `<div class="segmented lv-seg">${[['gross', 'Gross'], ['net', 'Net']].map(([k, l]) => `<button class="${(G.view === k) ? 'active' : ''}" data-act="g-view" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
    </div>
    <div class="card lv-wrap" tabindex="0" aria-label="Live scorecard for every player"><table class="lv"><thead>${head}</thead><tbody>${body}</tbody></table></div>
    <div class="legend"><span class="lv-s eagle">2</span>eagle <span class="lv-s birdie">3</span>birdie <span class="lv-s bogey">5</span>bogey <span class="lv-s double">6</span>double+ ${hcpOn ? '<i class="hs">•</i> stroke' : ''}</div>
    ${teams ? `<h2>Teams (best ball)</h2><div class="card gm-board">${teams.map((t) => `<div class="gm-brow"><span>${esc(t.team)}</span><span class="gm-bname">${t.members.map(esc).join(', ')}</span><span>${t.thru || '–'}</span><span class="gm-score">${t.thru ? signed(t.toPar) : '–'}</span></div>`).join('')}</div>` : ''}`;
}

/** Money: skins, Nassau, junk, the pot, and who pays who. */
function moneyTab(s) {
  const st = s.state;
  const sk = F.skins(st), jk = F.junk(st), pt = F.pot(st), na = F.nassau(st), su = F.settleUp(st);
  const name = (seat) => esc(st.seats[seat]?.name || '?');
  const status = { live: 'Live, not final', unsigned: 'Waiting for signed cards', disputed: 'A score is disputed', final: 'Final' }[su.status];
  return `
    ${na ? `<h2>Nassau · ${money(na.per)} a bet${na.net ? ' (net)' : ''}</h2><div class="card list">${na.bets.map((b) => `<div class="why-row"><span>${b.name}</span><span>${
      b.status === 'won' ? `<b>${esc(b.winner)}</b> (${b.score})` : b.status === 'push' ? `Push: ${b.names.map(esc).join(' & ')}` : b.status === 'live' ? `Live · ${b.thru}/${b.of} holes` : b.status === 'disputed' ? '⚠ disputed' : b.status === 'void' ? 'Not enough players' : 'Waiting'}</span></div>`).join('')}</div>` : ''}
    ${sk ? `<h2>Skins · ${money(sk.per)} each</h2><div class="card gm-skins">${sk.holes.map((h) => `<span class="gm-skin ${h.status}" title="Hole ${h.hole}">${h.hole}<small>${h.status === 'won' ? esc(st.seats[h.seat].name.split(' ')[0]) + (h.skins > 1 ? ` ×${h.skins}` : '') : h.status === 'tied' ? 'tie' : h.status === 'disputed' ? '⚠' : '·'}</small></span>`).join('')}
      ${sk.carry ? `<p class="fine">${sk.carry} skin${sk.carry > 1 ? 's' : ''} carrying over.</p>` : ''}</div>` : ''}
    ${jk ? `<h2>Junk · ${money(jk.per)} each</h2><div class="card list">${Object.entries(jk.count).filter(([, c]) => c).map(([seat, c]) => `<div class="why-row"><span>${name(seat)}</span><span>${c} · ${jk.detail[seat].map((d) => `${d.kind} #${d.hole}`).join(', ')}</span></div>`).join('') || '<p class="fine">None yet.</p>'}</div>` : ''}
    <h2>Money · ${status}</h2><div class="card list">
      ${Object.entries(su.net).map(([seat, v]) => `<div class="why-row"><span>${name(seat)}${st.seats[seat]?.wd ? ' <small class="muted">WD</small>' : ''}</span><span class="${v > 0 ? 'gm-plus' : v < 0 ? 'gm-minus' : ''}">${money(v)}</span></div>`).join('')}
      ${pt ? `<p class="fine">Pot ${money(pt.total)} (${pt.split.join('/')}).</p>` : ''}
      ${su.pays.length ? `<h3 class="gm-h3">Settle up</h3>${su.pays.map((p) => `<div class="why-row"><span>${name(p.from)} pays ${name(p.to)}</span><span>${money(p.amount)}</span></div>`).join('')}` : ''}
      <p class="fine">The app tracks money only. Pay each other however your group does.</p></div>`;
}

function cardTab(s) {
  const st = s.state, r = st.rules;
  const cards = [...new Set(Object.values(st.seats).map((p) => p.card))].sort((a, b) => a - b);
  const mine = s.mySeat ? st.seats[s.mySeat].card : cards[0];
  const card = G.cardView ?? mine;
  const players = Object.values(st.seats).filter((p) => p.card === card);
  const holes = Array.from({ length: r.holes }, (_, i) => i + 1);
  const cell = (p, h) => {
    const sc = st.scores[p.seat]?.[h];
    if (!sc) return '<td class="muted">·</td>';
    const par = r.pars[h - 1];
    const cls = sc.s < par ? 'under' : sc.s > par ? 'over' : '';
    return `<td class="${cls} ${sc.status}" title="${sc.status}">${sc.s}${sc.status === 'disputed' ? `<sup>⚠${sc.alt.s}</sup>` : sc.status !== 'ok' ? '<sup>✎</sup>' : ''}</td>`;
  };
  const total = (p) => holes.reduce((a, h) => a + (st.scores[p.seat]?.[h]?.s || 0), 0);
  const canSign = (p) => {
    if (st.final[p.seat]) return false;
    const alone = !Object.values(st.seats).some((m) => m.card === p.card && m.seat !== p.seat && m.key);
    const myCard = s.mySeat ? st.seats[s.mySeat].card : null;
    // You can sign your own card, a card-mate's, or (as organizer) the card of someone playing alone.
    if (p.seat !== s.mySeat && myCard !== p.card && !(s.isOrganizer && alone)) return false;
    if ([...st.attest[p.seat]].some((a) => a.k === G.identity.pub && a.card === cardString(st.scores[p.seat], r.holes))) return false;
    return holes.every((h) => st.scores[p.seat]?.[h]) && !holes.some((h) => st.scores[p.seat][h].status === 'disputed');
  };
  const changes = players.flatMap((p) => Object.entries(st.scores[p.seat] || {}).flatMap(([h, sc]) => sc.history.map((x) => ({ p, h, x }))));
  return `
    ${cards.length > 1 ? `<div class="segmented gm-cards">${cards.map((c) => `<button class="${c === card ? 'active' : ''}" data-act="g-cardview" data-v="${c}">Card ${c}</button>`).join('')}</div>` : ''}
    <div class="card gm-table-wrap">
      <table class="gm-table">
        <thead><tr><th>Hole</th><th>Par</th>${players.map((p) => `<th>${esc(p.name.split(' ')[0])}</th>`).join('')}</tr></thead>
        <tbody>${holes.map((h) => `<tr><td>${h}</td><td class="muted">${r.pars[h - 1]}</td>${players.map((p) => cell(p, h)).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="muted">${r.pars.reduce((a, b) => a + b, 0)}</td>${players.map((p) => `<td>${total(p) || '–'}</td>`).join('')}</tr>
          <tr><td colspan="2">Signed</td>${players.map((p) => `<td>${st.final[p.seat] ? '✓ final' : st.attest[p.seat].size ? `${st.attest[p.seat].size}/2` : '–'}</td>`).join('')}</tr></tfoot>
      </table>
    </div>
    ${players.filter(canSign).map((p) => `<button class="btn btn-ghost btn-block" data-act="g-attest" data-seat="${p.seat}">✍︎ Sign ${p.seat === s.mySeat ? 'my' : `${esc(p.name)}’s`} card (${total(p)})</button>`).join('')}
    ${r.mode === 'locked' ? '<p class="fine gm-explain">A card is final when the player and one playing partner both sign the same scores. After that, nobody can change it.</p>' : ''}
    ${changes.length ? `<h2>Changes on this card</h2><div class="card list">${changes.map(({ p, h, x }) => `<div class="why-row"><span>${esc(p.name)}, hole ${h}: ${x.from ?? '–'} → ${x.to}${x.reason ? ` · “${esc(x.reason)}”` : ''}</span><span class="muted">${esc(whoName(st, x.by))} ${timeOf(x.rt)}</span></div>`).join('')}</div>` : ''}`;
}

function moreTab(s) {
  const st = s.state, r = st.rules;
  const org = s.isOrganizer;
  const log = [...st.log].reverse();
  return `
    ${org ? `<h2>Organizer</h2><div class="card">
      ${r.mode === 'locked' && !st.started ? '<button class="btn btn-primary btn-block" data-act="g-start">Start the game (locks players and rules)</button>' : ''}
      ${!st.ended && (r.mode === 'friendly' || !st.started) ? `<form class="gm-add" data-act="g-add"><input name="name" placeholder="Add a player" maxlength="30"><select name="card">${Array.from({ length: 10 }, (_, k) => `<option>${k + 1}</option>`).join('')}</select><button class="btn btn-small btn-primary" type="submit">Add</button></form>` : ''}
      ${Object.values(st.seats).filter((p) => p.key && p.key !== G.identity.pub && !st.final[p.seat]).map((p) => `<div class="why-row"><span>${esc(p.name)} is on a phone</span><button class="link" data-act="g-release" data-seat="${p.seat}">Free up</button></div>`).join('')}
      ${!st.ended ? Object.values(st.seats).filter((p) => !p.wd && !st.final[p.seat]).map((p) => `<div class="why-row"><span>${esc(p.name)}</span><button class="link danger" data-act="g-wd" data-seat="${p.seat}">Withdraw</button></div>`).join('') : ''}
      ${!st.ended ? '<button class="btn btn-ghost btn-block" data-act="g-end">End the game</button>' : ''}
      <p class="fine">“Free up” lets a player rejoin from a new phone. It’s logged.</p></div>` : ''}
    <h2>Rules (sealed in the code)</h2>
    <div class="card list">
      <div class="why-row"><span>Mode</span><span>${r.mode === 'locked' ? '🔒 Locked' : 'Friendly'}</span></div>
      <div class="why-row"><span>Format</span><span>${r.format === 'stableford' ? 'Stableford' : 'Stroke play'}${r.handicaps ? ', with handicaps' : ''}</span></div>
      ${r.skins?.on ? `<div class="why-row"><span>Skins</span><span>${money(r.skins.per)}${r.skins.carry ? ', carry over' : ''}${r.skins.net ? ', net' : ''}</span></div>` : ''}
      ${r.junk?.on ? `<div class="why-row"><span>Junk</span><span>${money(r.junk.per)} each</span></div>` : ''}
      ${r.nassau?.on ? `<div class="why-row"><span>Nassau</span><span>${money(r.nassau.per)} a bet${r.nassau.net ? ', net' : ''}</span></div>` : ''}
      ${r.pot?.entry ? `<div class="why-row"><span>Entry</span><span>${money(r.pot.entry)} · ${r.pot.split.join('/')}</span></div>` : ''}
    </div>
    <h2>Everything that happened</h2>
    <p class="fine">Every message is signed by the phone that sent it. Times come from the relay, not the phones.</p>
    <div class="card list gm-log">${log.map((l) => `<div class="gm-logrow ${l.ok ? '' : 'no'}"><span>${l.ok ? '' : '✕ '}${esc(l.msg)}${l.local ? ' <small class="muted">(not sent yet)</small>' : ''}</span><span class="muted">${timeOf(l.rt)}</span></div>`).join('')}
      ${st.problems.map((p) => `<div class="gm-logrow no"><span>✕ ${esc(p.msg)}</span></div>`).join('')}</div>
    <button class="btn btn-ghost btn-block" data-act="g-forget" data-id="${esc(s.gameId)}">Remove from this phone</button>`;
}

// ---------------- Actions ----------------

export async function gamesClick(act, el) {
  const s = G.session;
  const st = s?.state;
  switch (act) {
    case 'g-home':
      G.screen = 'home'; G.joinState = 'idle';
      // Stay connected to a game you're playing in (so Play-tab scores still reach it); drop anything else.
      if (!(G.session?.mySeat && !G.session.state?.ended)) { G.session?.disconnect(); G.session = null; }
      break;
    case 'g-new': G.draft = newDraft(); G.errors = []; G.screen = 'create'; break;
    case 'g-open': G.screen = 'game'; G.joinState = 'looking'; if (G.session?.gameId !== el.dataset.id) openSession(el.dataset.id); break;
    case 'g-forget':
      if (!confirm('Remove this game from this phone? Others keep their copy.')) return;
      G.storage.remove(el.dataset.id);
      if (G.session?.gameId === el.dataset.id) { G.session.disconnect(); G.session = null; G.screen = 'home'; }
      break;
    case 'g-set':
      if (el.dataset.k === 'mode' && el.dataset.v === 'locked' && !can('lockedGames')) { ctx.toast('🔒 Locked tournament mode is part of Caddie Pro.'); return; }
      G.draft[el.dataset.k] = el.dataset.k === 'holes' ? Number(el.dataset.v) : el.dataset.v; break;
    case 'g-view': G.view = el.dataset.v; break;
    case 'g-wd': {
      const p = st.seats[el.dataset.seat];
      const self = el.dataset.seat === s.mySeat;
      if (!confirm(self ? 'Withdraw from this game? Your scores so far stay, but you drop out of positions and payouts. This can’t be undone.' : `Withdraw ${p.name}? Their scores so far stay, but they drop out of positions and payouts. Everyone will see this.`)) return;
      await s.send('withdraw', { seat: p.seat });
      ctx.toast(`${p.name} withdrew.`);
      if (self) G.tab = 'live';
      break;
    }
    case 'g-toggle-pars': G.draft.editPars = !G.draft.editPars; break;
    case 'g-padd': G.draft.players.push({ name: '', hcp: '', card: Math.floor(G.draft.players.length / 4) + 1, team: '' }); break;
    case 'g-premove': G.draft.players.splice(Number(el.dataset.i), 1); break;
    case 'g-create': return createGame();
    case 'g-tab': if (G.tab === 'live') snapshotPositions(); G.tab = el.dataset.v; break;
    case 'g-share': return share();
    case 'g-claim':
      await s.send('claim', { seat: el.dataset.seat });
      G.tab = 'score'; G.hole = firstOpenHole(s);
      localStorage.setItem(prefix + 'myname', st.seats[el.dataset.seat].name);
      ctx.toast(`You’re ${st.seats[el.dataset.seat].name}.`);
      break;
    case 'g-hole': G.hole = Math.min(Math.max(1, G.hole + Number(el.dataset.d)), st.rules.holes); G.entry = {}; G.junkSel = {}; G.reason = ''; break;
    case 'g-goto': G.hole = Number(el.dataset.h); G.entry = {}; G.junkSel = {}; G.reason = ''; break;
    case 'g-step': {
      const seat = el.dataset.seat;
      const cur = G.entry[seat] ?? st.scores[seat]?.[G.hole]?.s ?? st.rules.pars[G.hole - 1];
      G.entry[seat] = Math.min(15, Math.max(1, cur + Number(el.dataset.d)));
      break;
    }
    case 'g-junk': {
      const seat = el.dataset.seat;
      const cur = G.junkSel[seat] ?? st.scores[seat]?.[G.hole]?.junk ?? [];
      G.junkSel[seat] = cur.includes(el.dataset.v) ? cur.filter((j) => j !== el.dataset.v) : [...cur, el.dataset.v];
      break;
    }
    case 'g-save': return saveHole();
    case 'g-attest': {
      const seat = el.dataset.seat;
      await s.send('attest', { seat, card: cardString(st.scores[seat], st.rules.holes) });
      ctx.toast('Signed. Needs the player and one partner to be final.');
      break;
    }
    case 'g-cardview': G.cardView = Number(el.dataset.v); break;
    case 'g-start':
      if (!confirm('Start the game? Players and rules can’t change after this.')) return;
      await s.send('start', {});
      break;
    case 'g-end':
      if (!confirm('End the game? No more scores can be entered.')) return;
      await s.send('end', {});
      break;
    case 'g-release': {
      const p = st.seats[el.dataset.seat];
      if (!confirm(`Free up ${p.name} so they can rejoin from another phone? Everyone will see this.`)) return;
      await s.send('release', { seat: p.seat });
      break;
    }
    default: return;
  }
  ctx.rerender();
}

async function saveHole() {
  const s = G.session, st = s.state, r = st.rules;
  const seats = scorableSeats(st, G.identity.pub).filter((x) => !st.final[x] && !st.seats[x].wd);
  const entries = [];
  let changing = false;
  for (const seat of seats) {
    const cur = st.scores[seat]?.[G.hole];
    if (leaveToOwner(st, seat, cur)) continue; // they have their own phone and you didn't touch their score
    const v = G.entry[seat] ?? cur?.s ?? r.pars[G.hole - 1];
    const junk = G.junkSel[seat] ?? cur?.junk ?? [];
    if (cur && cur.s === v && (cur.junk || []).join() === junk.join() && cur.status !== 'disputed') continue; // nothing new
    if (cur && (cur.s !== v || cur.status === 'disputed')) changing = true; // settling a clash needs a reason too
    entries.push({ seat, s: v, junk });
  }
  if (!entries.length) { advance(r); ctx.rerender(); return; }
  if (changing && r.mode === 'locked' && !G.reason.trim()) {
    ctx.toast('Add a reason for changing or settling a score.');
    ctx.rerender();
    return;
  }
  const body = { hole: G.hole, entries };
  if (G.reason.trim()) body.reason = G.reason.trim();
  await s.send('score', body);
  const mine = entries.find((e) => e.seat === s.mySeat);
  if (mine) ctx.onMyScore(G.hole, mine.s); // also lands on your own scorecard on the Play tab
  ctx.toast(s.status === 'live' ? `Hole ${G.hole} saved.` : `Hole ${G.hole} saved on this phone. It’ll send when you have signal.`);
  advance(r);
  ctx.rerender();
}

function advance(r) {
  G.entry = {}; G.junkSel = {}; G.reason = '';
  if (G.hole < r.holes) G.hole++;
}

async function createGame() {
  const d = G.draft;
  const rules = draftToRules(d);
  G.errors = checkRules(rules);
  if (rules.players.length === 0) G.errors.unshift('Add at least one player name.');
  const counts = {};
  for (const p of rules.players) counts[p.card] = (counts[p.card] || 0) + 1;
  if (Object.values(counts).some((n) => n > 6)) G.errors.push('A card can hold up to 6 players.');
  if (rules.players.length > FREE_PLAYER_LIMIT && !can('bigEvents')) G.errors.push(`Games with more than ${FREE_PLAYER_LIMIT} players are part of Caddie Pro.`);
  if ((rules.nassau.on || rules.junk.on || rules.pot.entry) && !can('moneyGames')) G.errors.push('Nassau, junk and entry fees are part of Caddie Pro.');
  if (rules.mode === 'locked' && !can('lockedGames')) G.errors.push('🔒 Locked mode is part of Caddie Pro.');
  if (G.errors.length) { ctx.rerender(); window.scrollTo({ top: 0 }); return; }
  G.busy = true;
  ctx.rerender();
  try {
    if (d.playing && rules.players[0]) localStorage.setItem(prefix + 'myname', rules.players[0].name);
    const s = await GameSession.create({ rules, identity: G.identity, relay: G.relay, storage: G.storage });
    G.busy = false;
    G.screen = 'game';
    G.joinState = 'looking';
    openSession(s.gameId);
    remember(s);
    G.tab = rules.mode === 'locked' ? 'more' : rules.organizerSeat ? 'score' : 'live';
    ctx.rerender();
    share();
  } catch (e) {
    G.busy = false;
    G.errors = ['Couldn’t create the game on this phone. Reload and try again.'];
    ctx.rerender();
  }
}

async function share() {
  const s = G.session;
  const url = `${location.origin}${location.pathname}#join=${prettyCode(s.gameId)}`;
  const text = `Join “${s.state?.rules?.name || 'our golf game'}” in Golf Caddie. Code ${prettyCode(s.gameId)}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Golf game', text, url }); return; }
  } catch { return; } // they closed the share sheet
  try { await navigator.clipboard.writeText(`${text}\n${url}`); ctx.toast('Link copied. Paste it in your group chat.'); }
  catch { ctx.toast(`Code: ${prettyCode(s.gameId)}`, 6000); }
}

function snapshotPositions() {
  const st = G.session?.state;
  if (!st?.rules) return;
  for (const x of F.leaderboard(st)) if (x.posNum != null) G.seenPos[x.seat] = x.posNum;
}

export function gamesSubmit(form) {
  const act = form.dataset.act;
  if (act === 'g-join') { joinByCode(new FormData(form).get('code')); return true; }
  if (act === 'g-add') {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    if (!name) { ctx.toast('Type a name first.'); return true; }
    const st = G.session.state;
    const seat = `p${Object.keys(st.seats).length + 1}${Math.random().toString(36).slice(2, 5)}`;
    G.session.send('add', { player: { seat, name: name.slice(0, 30), card: Number(fd.get('card')) || 1, hcp: null } }).then(() => ctx.rerender());
    return true;
  }
  return false;
}

export function gamesInput(el) {
  const act = el.dataset.act;
  const d = G.draft;
  if (act === 'g-field' && d) { d[el.dataset.k] = el.type === 'number' ? el.value : el.value; return true; }
  if (act === 'g-pfield' && d) {
    const p = d.players[Number(el.dataset.i)];
    p[el.dataset.k] = el.dataset.k === 'card' ? Number(el.value) : el.value;
    return true;
  }
  if (act === 'g-reason') { G.reason = el.value; return true; }
  return false;
}

export function gamesChange(el) {
  const act = el.dataset.act;
  const d = G.draft;
  if (act === 'g-toggle' && d) {
    if (['junkOn', 'nassauOn'].includes(el.dataset.k) && el.checked && !can('moneyGames')) { el.checked = false; ctx.toast('Money games are part of Caddie Pro.'); return true; }
    d[el.dataset.k] = el.checked; ctx.rerender(); return true;
  }
  if (act === 'g-course' && d) {
    d.courseId = el.value;
    const c = el.value ? ctx.savedCourses().find((x) => x.id === el.value) : null;
    d.pars = c && c.pars ? c.pars : [...STD_PARS];
    d.si = c && c.si ? c.si : null;
    if (c && c.pars && c.pars.length === 9) d.holes = 9;
    ctx.rerender();
    return true;
  }
  if (act === 'g-par' && d) { d.pars[Number(el.dataset.i)] = Number(el.value); ctx.rerender(); return true; }
  if ((act === 'g-pfield' && el.tagName === 'SELECT') || (act === 'g-field' && el.type === 'number')) { gamesInput(el); ctx.rerender(); return true; }
  return false;
}

/** The live game this phone plays in today (for the Play tab's score box), or null. */
export function linkedGame(holeCount) {
  const s = G.session, st = s?.state, r = st?.rules;
  if (!r || !s.mySeat || st.ended || st.seats[s.mySeat].wd || st.final[s.mySeat]) return null;
  if (r.mode === 'locked' && !st.started) return null;
  if (holeCount && r.holes !== holeCount) return null;
  return { name: r.name, gameId: s.gameId };
}

/** Sends a score saved on the Play tab to that game. Returns a message for the toast (or null). */
export function sendMyScore(hole, strokes, holeCount) {
  const link = linkedGame(holeCount);
  if (!link) return null;
  const s = G.session, st = s.state;
  const cur = st.scores[s.mySeat]?.[hole];
  if (cur && cur.s === strokes) return null;
  if (cur && st.rules.mode === 'locked') return `Not sent: ${st.rules.name} already has a ${cur.s} for you on hole ${hole}. Change it on the Games tab (it needs a reason).`;
  s.send('score', { hole, entries: [{ seat: s.mySeat, s: strokes, junk: cur?.junk || [] }] }).then(() => ctx.rerender());
  return s.status === 'live' ? `Hole ${hole} saved · sent to ${link.name}.` : `Hole ${hole} saved · goes to ${link.name} when you have signal.`;
}

export const gamesState = G; // for tests and debugging
