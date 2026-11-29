// The game engine. A game is a list of signed events (create, claim, score, ...).
// Every phone replays the same events in the same order and gets the same result,
// so nobody's phone is "the server" and nobody can quietly change history.
// Pure and synchronous: signatures are checked beforehand (see verify in sync.js).

export const MODES = { friendly: 'friendly', locked: 'locked' };
export const JUNK = ['greenie', 'sandy', 'birdie', 'poley', 'chip-in'];

/**
 * The order every phone agrees on: relay time first (set by the relay, not the phone),
 * then the phone's own clock, then the event id. Events not yet sent sort last.
 */
export function eventOrder(a, b) {
  const ra = a.rt ?? Infinity, rb = b.rt ?? Infinity;
  if (ra !== rb) return ra - rb;
  if ((a.t || 0) !== (b.t || 0)) return (a.t || 0) - (b.t || 0);
  if (a.k === b.k && a.seq !== b.seq) return a.seq - b.seq; // same phone, same moment: keep its own numbering
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Checks the rules a game is created with. Returns a list of problems (empty = fine). */
export function checkRules(r) {
  const errs = [];
  if (!r || typeof r !== 'object') return ['Missing rules.'];
  if (!r.name || String(r.name).length > 60) errs.push('Give the game a name (up to 60 letters).');
  if (![MODES.friendly, MODES.locked].includes(r.mode)) errs.push('Pick friendly or locked.');
  if (![9, 18].includes(r.holes)) errs.push('Games are 9 or 18 holes.');
  if (!Array.isArray(r.pars) || r.pars.length !== r.holes || r.pars.some((p) => ![3, 4, 5, 6].includes(p))) errs.push('Each hole needs a par of 3, 4, 5 or 6.');
  if (r.si && (!Array.isArray(r.si) || r.si.length !== r.holes || new Set(r.si).size !== r.holes)) errs.push('Stroke index must list each hole once.');
  if (!['stroke', 'stableford'].includes(r.format)) errs.push('Pick stroke play or Stableford.');
  if (!Array.isArray(r.players) || r.players.length < 1 || r.players.length > 40) errs.push('Add 1 to 40 players.');
  const seats = new Set();
  for (const p of r.players || []) {
    if (!p.seat || seats.has(p.seat)) errs.push('Each player needs a unique seat.');
    seats.add(p.seat);
    if (!p.name || String(p.name).length > 30) errs.push('Each player needs a name (up to 30 letters).');
    if (p.hcp != null && !(p.hcp >= -10 && p.hcp <= 54)) errs.push(`${p.name || 'A player'}: handicap must be between -10 and 54.`);
    if (!(p.card >= 1 && p.card <= 20)) errs.push(`${p.name || 'A player'} needs a card (group) number.`);
  }
  if (r.organizerSeat != null && !seats.has(r.organizerSeat)) errs.push('Organizer seat is not a player.');
  const money = (v) => v == null || (typeof v === 'number' && v >= 0 && v <= 10000);
  if (!money(r.skins?.per) || !money(r.junk?.per) || !money(r.pot?.entry) || !money(r.nassau?.per)) errs.push('Money amounts must be between $0 and $10,000.');
  if (r.pot?.split && (r.pot.split.reduce((a, b) => a + b, 0) !== 100)) errs.push('Payout split must add up to 100%.');
  return errs;
}

const cardString = (row, holes) => Array.from({ length: holes }, (_, i) => row[i + 1]?.s ?? '-').join(',');

/**
 * Replays all events for one game.
 * events: every event seen for this game (any order, duplicates OK).
 * valid: Map id → true/false from signature checks. Events without a true entry are rejected.
 * gameId: the 16-character game code; only the create event whose id produces it counts.
 * codeOf: function(createId) → game code (passed in to keep this file free of crypto).
 */
export function replay(events, { valid, gameId, codeOf }) {
  const st = {
    gameId, rules: null, organizer: null, started: false, ended: false,
    seats: {}, keySeat: {}, scores: {}, attest: {}, final: {},
    log: [], held: [], problems: [],
  };
  const note = (ev, ok, msg) => st.log.push({ id: ev.id, type: ev.type, rt: ev.rt, t: ev.t, k: ev.k, ok, msg, local: !!ev.local });

  // 1. Drop duplicates and anything with a bad signature.
  const seen = new Map();
  for (const ev of events) {
    if (!ev || !ev.id || seen.has(ev.id)) continue;
    if (valid.get(ev.id) !== true) { st.problems.push({ id: ev.id, msg: 'Bad signature or altered message, ignored.' }); continue; }
    seen.set(ev.id, ev);
  }
  const all = [...seen.values()].sort(eventOrder);

  // 2. Find the real create event: its id must produce this game's code. Rules can't change after that.
  const create = all.find((e) => e.type === 'create' && codeOf(e.id) === gameId);
  if (!create) return { ...st, missing: true };
  const r = create.body?.rules;
  const ruleErrs = checkRules(r);
  if (ruleErrs.length) return { ...st, missing: true, problems: [{ id: create.id, msg: `Broken rules: ${ruleErrs[0]}` }] };
  st.rules = r;
  st.organizer = create.k;
  for (const p of r.players) { st.seats[p.seat] = { ...p, key: null }; st.scores[p.seat] = {}; st.attest[p.seat] = new Set(); }
  if (r.organizerSeat) { st.seats[r.organizerSeat].key = create.k; st.keySeat[create.k] = r.organizerSeat; }
  if (r.mode === MODES.friendly) st.started = true; // friendly games start right away
  note(create, true, 'Game created');

  // 3. Per-phone chains: each phone numbers its messages 1, 2, 3… and links each to the previous one.
  //    Gaps wait; two different messages with the same number are flagged and the later one ignored.
  const nextSeq = new Map([[create.k, 2]]);
  const lastId = new Map([[create.k, create.id]]);
  const bySeq = new Map(); // key|seq → first event
  let queue = all.filter((e) => e !== create && e.type !== 'create');
  const others = all.filter((e) => e.type === 'create' && e !== create);
  for (const e of others) note(e, false, 'Ignored: a second "create" doesn\'t match this game\'s code');

  // Walk the agreed order once. A message that arrives ahead of an earlier one from the same phone waits,
  // and is applied the moment that earlier one is applied (so it keeps its place, e.g. before "Game ended").
  const waiting = new Map(); // key → Map(seq → [events])
  const tryOne = (ev) => {
    const slot = `${ev.k}|${ev.seq}`;
    if (bySeq.has(slot) && bySeq.get(slot) !== ev.id) { note(ev, false, 'Ignored: this phone sent two different versions of the same message'); return false; }
    const want = nextSeq.get(ev.k) || 1;
    if (ev.seq > want) {
      if (!waiting.has(ev.k)) waiting.set(ev.k, new Map());
      const w = waiting.get(ev.k);
      w.set(ev.seq, [...(w.get(ev.seq) || []), ev]);
      return false;
    }
    if (ev.seq < want) { note(ev, false, 'Ignored: out-of-order copy'); return false; }
    if ((ev.prev || null) !== (lastId.get(ev.k) || null) || ev.g !== gameId) { note(ev, false, 'Ignored: doesn\'t link to this phone\'s earlier messages'); return false; }
    bySeq.set(slot, ev.id);
    nextSeq.set(ev.k, want + 1);
    lastId.set(ev.k, ev.id);
    apply(st, ev, note);
    return true;
  };
  for (const ev of queue) {
    if (!tryOne(ev)) continue;
    // Release anything from this phone that was waiting for it.
    const w = waiting.get(ev.k);
    while (w && w.has(nextSeq.get(ev.k))) {
      const seq = nextSeq.get(ev.k);
      const list = w.get(seq);
      w.delete(seq);
      let applied = false;
      for (const e of list) { if (!applied) applied = tryOne(e); else tryOne(e); }
      if (!applied) break;
    }
  }
  for (const w of waiting.values()) for (const list of w.values()) for (const ev of list) { st.held.push(ev.id); note(ev, false, 'Waiting for an earlier message from the same phone'); }

  // 4. Cards: final once the player and one other person on the card have signed matching scores.
  for (const seat of Object.keys(st.seats)) st.final[seat] = isFinal(st, seat);
  return st;
}

function seatOf(st, k) { return st.keySeat[k] || null; }
function nameOf(st, k) {
  const s = seatOf(st, k);
  if (s) return st.seats[s].name;
  return k === st.organizer ? 'Organizer' : 'Someone';
}
export const whoName = nameOf;

function isFinal(st, seat) {
  const r = st.rules;
  const row = st.scores[seat];
  const card = cardString(row, r.holes);
  const signers = [...st.attest[seat]].filter((x) => x.card === card);
  const keys = new Set(signers.map((x) => x.k));
  const own = st.seats[seat].key;
  if (!own || !keys.has(own)) return false;
  const mates = Object.values(st.seats).filter((p) => p.card === st.seats[seat].card && p.seat !== seat && p.key);
  if (!mates.length) return keys.has(st.organizer) || r.mode === MODES.friendly; // alone on a card: organizer (or nobody, if friendly)
  return mates.some((m) => keys.has(m.key));
}

function apply(st, ev, note) {
  const r = st.rules;
  const locked = r.mode === MODES.locked;
  const who = nameOf(st, ev.k);
  const isOrg = ev.k === st.organizer;
  const b = ev.body || {};

  switch (ev.type) {
    case 'claim': {
      const seat = st.seats[b.seat];
      if (!seat) return note(ev, false, 'Ignored: no such player');
      if (seat.key && seat.key !== ev.k) return note(ev, false, `Ignored: ${seat.name} is already taken by another phone`);
      if (st.keySeat[ev.k] && st.keySeat[ev.k] !== b.seat) return note(ev, false, 'Ignored: this phone already plays as someone else');
      seat.key = ev.k;
      st.keySeat[ev.k] = b.seat;
      return note(ev, true, `${seat.name} joined${st.started && locked ? ' (after the start)' : ''}`);
    }
    case 'release': {
      if (!isOrg) return note(ev, false, 'Ignored: only the organizer can free up a player');
      const seat = st.seats[b.seat];
      if (!seat || !seat.key) return note(ev, false, 'Ignored: nothing to free up');
      if (st.final[b.seat]) return note(ev, false, 'Ignored: card already signed');
      delete st.keySeat[seat.key];
      seat.key = null;
      return note(ev, true, `Organizer freed up ${seat.name} (for example, a new phone)`);
    }
    case 'add': {
      if (!isOrg) return note(ev, false, 'Ignored: only the organizer can add players');
      if (locked && st.started) return note(ev, false, 'Ignored: locked game already started, players can\'t be added');
      if (st.ended) return note(ev, false, 'Ignored: game is over');
      const p = b.player || {};
      if (!p.seat || st.seats[p.seat] || !p.name || !(p.card >= 1 && p.card <= 20) || (p.hcp != null && !(p.hcp >= -10 && p.hcp <= 54))) {
        return note(ev, false, 'Ignored: bad player details');
      }
      st.seats[p.seat] = { seat: p.seat, name: String(p.name).slice(0, 30), hcp: p.hcp ?? null, card: p.card, team: p.team ?? null, key: null, late: st.started };
      st.scores[p.seat] = {};
      st.attest[p.seat] = new Set();
      return note(ev, true, `${p.name} added${st.started ? ' late' : ''}`);
    }
    case 'withdraw': {
      // A player leaves mid-round (hurt, has to go…). Their scores so far stay; they drop out of positions and payouts.
      const seat = st.seats[b.seat];
      if (!seat) return note(ev, false, 'Ignored: no such player');
      if (!(isOrg || seatOf(st, ev.k) === b.seat)) return note(ev, false, 'Ignored: only the player or the organizer can withdraw a player');
      if (st.ended) return note(ev, false, 'Ignored: game is over');
      if (seat.wd) return note(ev, false, `Ignored: ${seat.name} already withdrew`);
      if (st.final[b.seat]) return note(ev, false, 'Ignored: card already signed');
      seat.wd = { after: Object.keys(st.scores[b.seat] || {}).length };
      return note(ev, true, `${seat.name} withdrew after ${seat.wd.after} hole${seat.wd.after === 1 ? '' : 's'}${isOrg && seatOf(st, ev.k) !== b.seat ? ' (by the organizer)' : ''}`);
    }
    case 'start':
      if (!isOrg) return note(ev, false, 'Ignored: only the organizer can start');
      if (st.started && locked) return note(ev, false, 'Already started');
      st.started = true;
      return note(ev, true, 'Game started. Rules are locked in.');
    case 'end':
      if (!isOrg) return note(ev, false, 'Ignored: only the organizer can end the game');
      st.ended = true;
      return note(ev, true, 'Game ended. Scores are final.');
    case 'score': return applyScore(st, ev, note, { who, locked, isOrg });
    case 'attest': {
      const seat = b.seat;
      if (!st.seats[seat]) return note(ev, false, 'Ignored: no such player');
      const mySeat = seatOf(st, ev.k);
      const sameCard = mySeat && st.seats[mySeat].card === st.seats[seat].card;
      if (!(mySeat === seat || sameCard || isOrg)) return note(ev, false, 'Ignored: only the player or someone on their card can sign');
      const row = st.scores[seat];
      const missing = Array.from({ length: r.holes }, (_, i) => i + 1).filter((h) => !row[h]);
      if (missing.length) return note(ev, false, `Ignored: ${st.seats[seat].name}'s card isn't complete`);
      if (Object.values(row).some((x) => x.status === 'disputed')) return note(ev, false, `Ignored: ${st.seats[seat].name} has a disputed score`);
      if (b.card !== cardString(row, r.holes)) return note(ev, false, 'Ignored: signed a different card than the scores on file');
      st.attest[seat].add({ k: ev.k, card: b.card });
      st.final[seat] = isFinal(st, seat);
      return note(ev, true, `${who} signed ${mySeat === seat ? 'their own' : `${st.seats[seat].name}'s`} card${st.final[seat] ? ' (card is final)' : ''}`);
    }
    default:
      return note(ev, false, 'Ignored: unknown message');
  }
}

function applyScore(st, ev, note, { who, locked, isOrg }) {
  const r = st.rules;
  const b = ev.body || {};
  if (st.ended) return note(ev, false, 'Ignored: game is over');
  if (locked && !st.started) return note(ev, false, 'Ignored: locked game hasn\'t started yet');
  const mySeat = seatOf(st, ev.k);
  if (!mySeat && !(isOrg && !locked)) return note(ev, false, 'Ignored: this phone isn\'t a player in the game');
  if (!(b.hole >= 1 && b.hole <= r.holes) || !Array.isArray(b.entries) || !b.entries.length) return note(ev, false, 'Ignored: bad score message');
  const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 120) : '';
  const parts = [];
  let applied = 0;

  for (const en of b.entries) {
    const p = st.seats[en.seat];
    if (!p) { parts.push('unknown player skipped'); continue; }
    if (!Number.isInteger(en.s) || en.s < 1 || en.s > 20) { parts.push(`${p.name}: bad score skipped`); continue; }
    if (p.wd) { parts.push(`${p.name}: withdrew, skipped`); continue; }
    if (locked && mySeat !== en.seat && st.seats[mySeat]?.card !== p.card) { parts.push(`${p.name}: not on your card, skipped`); continue; }
    if (st.final[en.seat]) { parts.push(`${p.name}: card already signed, skipped`); continue; }
    const junk = Array.isArray(en.junk) ? en.junk.filter((j) => JUNK.includes(j)) : [];
    const row = st.scores[en.seat];
    const cur = row[b.hole];
    const stamp = { by: ev.k, rt: ev.rt, t: ev.t, id: ev.id };

    if (!cur) {
      row[b.hole] = { s: en.s, junk, ...stamp, status: 'ok', confirms: new Set([ev.k]), history: [] };
      parts.push(`${p.name} ${en.s}`);
      applied++;
      continue;
    }
    if (cur.s === en.s) {
      cur.confirms.add(ev.k);
      if (cur.status === 'disputed' && reason) { cur.history.push({ from: cur.alt?.s, to: en.s, ...stamp, reason }); cur.status = 'corrected'; cur.alt = null; }
      if (junk.join() !== cur.junk.join()) { cur.history.push({ from: cur.s, to: en.s, junkFrom: cur.junk, junkTo: junk, ...stamp, reason }); cur.junk = junk; }
      parts.push(`${p.name} ${en.s} (agrees)`);
      applied++;
      continue;
    }
    // A different number for a score that already exists.
    if (!locked || reason) {
      cur.history.push({ from: cur.s, to: en.s, ...stamp, reason });
      Object.assign(cur, { s: en.s, junk, ...stamp, status: locked ? 'corrected' : 'edited', confirms: new Set([ev.k]), alt: null });
      parts.push(`${p.name} changed ${cur.history.at(-1).from} → ${en.s}${reason ? ` ("${reason}")` : ''}`);
      applied++;
    } else {
      // Locked game, no reason given: keep the first number, flag the clash for the group to settle.
      cur.status = 'disputed';
      cur.alt = { s: en.s, ...stamp };
      parts.push(`${p.name}: ${en.s} clashes with ${cur.s} already entered (flagged)`);
      applied++;
    }
  }
  return note(ev, applied > 0, `${who}, hole ${b.hole}: ${parts.join(', ')}`);
}

/** Which players this phone may enter scores for. */
export function scorableSeats(st, myKey) {
  if (!st.rules) return [];
  const mine = st.keySeat[myKey];
  const all = Object.values(st.seats);
  if (st.rules.mode === MODES.friendly) return mine || myKey === st.organizer ? all.map((p) => p.seat) : [];
  if (!mine) return [];
  const card = st.seats[mine].card;
  return all.filter((p) => p.card === card).map((p) => p.seat);
}

export { cardString };
