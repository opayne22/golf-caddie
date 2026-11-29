// Scoring: leaderboard, net scores, Stableford, skins, junk, the entry-fee pot, teams and "settle up".
// Pure functions that read the state from engine.replay().

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** Default stroke index when the organizer didn't enter one: odd holes on the front, even on the back (a common pattern). */
export function defaultSI(holes) {
  if (holes === 9) return [1, 3, 5, 7, 9, 2, 4, 6, 8];
  const front = [1, 3, 5, 7, 9, 11, 13, 15, 17], back = [2, 4, 6, 8, 10, 12, 14, 16, 18];
  return [...front, ...back];
}

/** Handicap strokes a player gets on each hole (index 1..holes). Plus handicaps give strokes back on the easiest holes. */
export function strokesByHole(hcp, holes, si) {
  const H = Math.round(holes === 9 ? (hcp || 0) / 2 : hcp || 0);
  const idx = si || defaultSI(holes);
  const out = {};
  for (let h = 1; h <= holes; h++) {
    const rank = idx[h - 1];
    if (H >= 0) out[h] = Math.floor(H / holes) + (rank <= H % holes ? 1 : 0);
    else out[h] = -(Math.floor(-H / holes) + (rank > holes - (-H % holes) ? 1 : 0));
  }
  return out;
}

export const stablefordPoints = (net, par) => Math.max(0, 2 + par - net);

/** One row per player: thru, gross, to par, net, points, and how many scores were changed or are disputed. */
export function playerRows(st) {
  const r = st.rules;
  const useHcp = !!r.handicaps;
  return Object.values(st.seats).map((p) => {
    const row = st.scores[p.seat] || {};
    const strokes = useHcp ? strokesByHole(p.hcp, r.holes, r.si) : {};
    let thru = 0, gross = 0, par = 0, net = 0, pts = 0, changed = 0, disputed = 0;
    for (const h of range(r.holes)) {
      const sc = row[h];
      if (!sc) continue;
      thru++;
      gross += sc.s;
      par += r.pars[h - 1];
      const n = sc.s - (strokes[h] || 0);
      net += n;
      pts += stablefordPoints(n, r.pars[h - 1]);
      if (sc.status === 'edited' || sc.status === 'corrected') changed++;
      if (sc.status === 'disputed') disputed++;
    }
    return {
      seat: p.seat, name: p.name, team: p.team || null, card: p.card, hcp: p.hcp ?? null, late: !!p.late, joined: !!p.key, wd: !!p.wd,
      thru, gross, toPar: gross - par, net, netToPar: net - par, points: pts, changed, disputed, final: !!st.final[p.seat],
    };
  });
}

/** Sorted leaderboard with positions ("T2" for ties). Players with no scores go to the bottom. */
export function leaderboard(st) {
  const r = st.rules;
  const rows = playerRows(st);
  const key = (x) => (r.format === 'stableford' ? -x.points : r.handicaps ? x.netToPar : x.toPar);
  // Withdrawn players go to the bottom, then players with no scores yet.
  const out = (x) => (x.wd ? 2 : x.thru === 0 ? 1 : 0);
  rows.sort((a, b) => out(a) - out(b) || key(a) - key(b) || b.thru - a.thru || a.name.localeCompare(b.name));
  let pos = 0;
  rows.forEach((x, i) => {
    if (x.wd) { x.pos = 'WD'; return; }
    if (x.thru === 0) { x.pos = '–'; return; }
    if (i === 0 || key(x) !== key(rows[i - 1]) || rows[i - 1].thru === 0) pos = i + 1;
    x.posNum = pos;
  });
  rows.forEach((x) => {
    if (x.thru === 0 || x.wd) return;
    const tied = rows.filter((y) => y.thru > 0 && !y.wd && y.posNum === x.posNum).length > 1;
    x.pos = `${tied ? 'T' : ''}${x.posNum}`;
  });
  return rows;
}

/** Team best ball: lowest (net, if handicaps) score on each hole among the team's players. */
export function teamBoard(st) {
  const r = st.rules;
  const teams = {};
  for (const p of Object.values(st.seats)) if (p.team) (teams[p.team] ||= []).push(p);
  const out = Object.entries(teams).map(([team, members]) => {
    let total = 0, par = 0, thru = 0;
    for (const h of range(r.holes)) {
      const vals = members.map((m) => {
        const sc = st.scores[m.seat]?.[h];
        if (!sc) return null;
        return r.handicaps ? sc.s - (strokesByHole(m.hcp, r.holes, r.si)[h] || 0) : sc.s;
      }).filter((v) => v != null);
      if (!vals.length) continue;
      thru++;
      total += Math.min(...vals);
      par += r.pars[h - 1];
    }
    return { team, members: members.map((m) => m.name), thru, total, toPar: total - par };
  });
  return out.sort((a, b) => (a.thru === 0) - (b.thru === 0) || a.toPar - b.toPar);
}

/**
 * Skins: the single lowest score on a hole wins it; ties carry over if carry is on.
 * A hole is decided once every player in the skins game has a score on it (or the game has ended).
 * Players added after a locked game started are left out of skins. Disputed holes wait.
 */
export function skins(st) {
  const r = st.rules;
  const cfg = r.skins || {};
  if (!cfg.on) return null;
  const players = Object.values(st.seats).filter((p) => !p.late);
  const n = players.length;
  const holes = [];
  let carry = 0;
  const won = Object.fromEntries(players.map((p) => [p.seat, 0]));
  for (const h of range(r.holes)) {
    const entries = players.map((p) => ({ p, sc: st.scores[p.seat]?.[h] })).filter((x) => x.sc);
    // A hole is ready when everyone still playing it has a score (a withdrawn player only counts on holes they finished).
    const needed = players.filter((p) => !p.wd || st.scores[p.seat]?.[h]).length;
    const ready = (entries.length === needed && needed > 0) || (st.ended && entries.length > 0);
    if (!ready) { holes.push({ hole: h, status: 'waiting' }); continue; }
    if (entries.some((x) => x.sc.status === 'disputed')) { holes.push({ hole: h, status: 'disputed' }); continue; }
    const val = (x) => (cfg.net ? x.sc.s - (strokesByHole(x.p.hcp, r.holes, r.si)[h] || 0) : x.sc.s);
    const low = Math.min(...entries.map(val));
    const best = entries.filter((x) => val(x) === low);
    const pot = 1 + carry;
    if (best.length === 1) {
      won[best[0].p.seat] += pot;
      holes.push({ hole: h, status: 'won', seat: best[0].p.seat, name: best[0].p.name, skins: pot, score: low });
      carry = 0;
    } else {
      holes.push({ hole: h, status: 'tied', score: low, carried: cfg.carry !== false });
      carry = cfg.carry !== false ? pot : 0;
    }
  }
  const per = cfg.per || 0;
  const totalWon = Object.values(won).reduce((a, b) => a + b, 0);
  // Each skin is worth `per` from every other player in the skins game.
  const money = Object.fromEntries(players.map((p) => [p.seat, per * (won[p.seat] * (n - 1) - (totalWon - won[p.seat]))]));
  return { holes, won, carry, money, per };
}

/** Junk (greenie, sandy…): each one is worth `per` from every other player. */
export function junk(st) {
  const r = st.rules;
  const cfg = r.junk || {};
  if (!cfg.on) return null;
  const players = Object.values(st.seats);
  const n = players.length;
  const count = {}, detail = {};
  for (const p of players) {
    count[p.seat] = 0;
    detail[p.seat] = [];
    for (const [h, sc] of Object.entries(st.scores[p.seat] || {})) {
      for (const j of sc.junk || []) { count[p.seat]++; detail[p.seat].push({ hole: Number(h), kind: j }); }
    }
  }
  const total = Object.values(count).reduce((a, b) => a + b, 0);
  const per = cfg.per || 0;
  const money = Object.fromEntries(players.map((p) => [p.seat, per * (count[p.seat] * (n - 1) - (total - count[p.seat]))]));
  return { count, detail, money, per };
}

/** Entry-fee pot, paid out by finishing position. Ties share the places they cover. */
export function pot(st) {
  const r = st.rules;
  const cfg = r.pot || {};
  if (!cfg.entry) return null;
  const board = leaderboard(st).filter((x) => !x.late || r.mode === 'friendly');
  const total = cfg.entry * board.length;
  const split = cfg.split || [60, 30, 10];
  const money = Object.fromEntries(Object.keys(st.seats).map((s) => [s, 0]));
  const entrants = board.filter((x) => x.thru > 0 && !x.wd); // a withdrawn player still paid in, but can't place
  for (const x of board) money[x.seat] -= cfg.entry;
  let i = 0;
  while (i < entrants.length && i < split.length) {
    const group = entrants.filter((x) => x.posNum === entrants[i].posNum);
    const share = split.slice(i, i + group.length).reduce((a, b) => a + b, 0);
    for (const g of group) money[g.seat] += (total * share) / 100 / group.length;
    i += group.length;
  }
  return { total, split, money };
}

/**
 * Nassau (stroke play): three bets, the front 9, the back 9 and the overall 18.
 * Lowest total (net if chosen) wins each bet and collects `per` from every other player in it. A tie is a push (no money).
 * A bet is decided once everyone in it has scored all of its holes (or the game ended). 9-hole games have one bet: the overall.
 * A withdrawn player is only in the bets they finished.
 */
export function nassau(st) {
  const r = st.rules;
  const cfg = r.nassau || {};
  if (!cfg.on) return null;
  const segs = r.holes === 18 ? [['Front 9', 1, 9], ['Back 9', 10, 18], ['Overall', 1, 18]] : [['Overall', 1, r.holes]];
  const players = Object.values(st.seats).filter((p) => !p.late);
  const money = Object.fromEntries(Object.keys(st.seats).map((s) => [s, 0]));
  const per = cfg.per || 0;
  const bets = segs.map(([name, a, b]) => {
    const holes = range(b - a + 1).map((i) => a - 1 + i);
    const done = (p) => holes.every((h) => st.scores[p.seat]?.[h]);
    const field = players.filter((p) => !p.wd || done(p));
    if (!field.length) return { name, status: 'waiting' };
    const all = field.every(done);
    if (!all && !st.ended) {
      const live = field.map((p) => ({ p, thru: holes.filter((h) => st.scores[p.seat]?.[h]).length }));
      return { name, status: 'live', thru: Math.min(...live.map((x) => x.thru)), of: holes.length };
    }
    const scored = field.filter(done);
    if (holes.some((h) => scored.some((p) => st.scores[p.seat][h].status === 'disputed'))) return { name, status: 'disputed' };
    const total = (p) => holes.reduce((t, h) => t + st.scores[p.seat][h].s - (cfg.net ? strokesByHole(p.hcp, r.holes, r.si)[h] || 0 : 0), 0);
    if (scored.length < 2) return { name, status: 'void' };
    const low = Math.min(...scored.map(total));
    const best = scored.filter((p) => total(p) === low);
    if (best.length > 1) return { name, status: 'push', score: low, names: best.map((p) => p.name) };
    const w = best[0];
    money[w.seat] += per * (scored.length - 1);
    for (const p of scored) if (p !== w) money[p.seat] -= per;
    return { name, status: 'won', seat: w.seat, winner: w.name, score: low };
  });
  return { bets, money, per, net: !!cfg.net };
}

/** Is the money final? Locked: the game ended and every card is signed. Friendly: the game ended. */
export function moneyStatus(st) {
  if (!st.ended) return 'live';
  if (st.rules.mode === 'locked' && Object.entries(st.final).some(([seat, f]) => !f && !st.seats[seat]?.wd)) return 'unsigned';
  const disputed = Object.values(st.scores).some((row) => Object.values(row).some((x) => x.status === 'disputed'));
  return disputed ? 'disputed' : 'final';
}

/** Adds up every game's money per player and works out the fewest payments to settle. Cents are rounded. */
export function settleUp(st) {
  const parts = [skins(st), junk(st), pot(st), nassau(st)].filter(Boolean);
  const net = Object.fromEntries(Object.keys(st.seats).map((s) => [s, 0]));
  for (const part of parts) for (const [s, v] of Object.entries(part.money)) net[s] += v;
  for (const s of Object.keys(net)) net[s] = Math.round(net[s] * 100) / 100;
  const debtors = Object.entries(net).filter(([, v]) => v < -0.004).map(([s, v]) => ({ s, v: -v })).sort((a, b) => b.v - a.v);
  const creditors = Object.entries(net).filter(([, v]) => v > 0.004).map(([s, v]) => ({ s, v })).sort((a, b) => b.v - a.v);
  const pays = [];
  while (debtors.length && creditors.length) {
    const d = debtors[0], c = creditors[0];
    const amt = Math.round(Math.min(d.v, c.v) * 100) / 100;
    if (amt > 0) pays.push({ from: d.s, to: c.s, amount: amt });
    d.v -= amt; c.v -= amt;
    if (d.v < 0.005) debtors.shift();
    if (c.v < 0.005) creditors.shift();
  }
  return { net, pays, status: moneyStatus(st) };
}
