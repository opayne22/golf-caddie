// Self-checks for the Games section: signing, the game engine, anti-cheat rules, scoring formats and live sync.
// Uses real signatures (the browser's built-in crypto) and a stand-in relay that can cut phones off.
import * as C from '../js/game/crypto.js';
import { replay, scorableSeats, cardString } from '../js/game/engine.js';
import * as F from '../js/game/formats.js';
import { GameSession, MemoryRelay, memoryStorage, gameCodeOf } from '../js/game/sync.js';

const results = [];
let group = 'misc';
const section = (n) => { group = n; };
const check = (name, cond, detail = '') => results.push({ group, name, pass: !!cond, detail });
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
async function safe(name, fn) { try { await fn(); } catch (e) { check(`${name} (threw)`, false, String(e && e.stack || e)); } }
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };

const PARS = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
function rules(over = {}) {
  return {
    name: 'Test game', mode: 'friendly', holes: 18, pars: PARS, si: null, format: 'stroke', handicaps: false,
    players: [
      { seat: 'p1', name: 'Owen', hcp: 10, card: 1 },
      { seat: 'p2', name: 'Gus', hcp: 4, card: 1 },
      { seat: 'p3', name: 'Dave', hcp: 18, card: 2 },
    ],
    organizerSeat: 'p1', skins: { on: false }, junk: { on: false }, pot: { entry: 0 }, ...over,
  };
}

// Builds signed events for several fake phones without a relay. rt = arrival order at the "relay".
async function world(r) {
  const A = await C.newIdentity(), B = await C.newIdentity(), Cc = await C.newIdentity(), X = await C.newIdentity();
  const create = await C.signEvent({ v: 1, g: null, type: 'create', seq: 1, prev: null, t: 1, body: { rules: r, nonce: 'n' } }, A);
  const gameId = gameCodeOf(create.id);
  const seqs = new Map([[A.pub, { seq: 1, prev: create.id }]]);
  let clock = 100;
  const evs = [{ ...create, rt: clock++ }];
  async function mk(who, type, body, { rt = true, seq, prev, t } = {}) {
    const s = seqs.get(who.pub) || { seq: 0, prev: null };
    const ev = await C.signEvent({ v: 1, g: gameId, type, seq: seq ?? s.seq + 1, prev: prev !== undefined ? prev : s.prev, t: t ?? clock, body }, who);
    if (seq == null) seqs.set(who.pub, { seq: s.seq + 1, prev: ev.id });
    const out = rt ? { ...ev, rt: clock++ } : ev;
    return out;
  }
  async function run(list) {
    const valid = new Map();
    for (const e of list) valid.set(e.id, await C.verifyEvent(e));
    return replay(list, { valid, gameId, codeOf: gameCodeOf });
  }
  return { A, B, C: Cc, X, create, gameId, evs, mk, run };
}

// ---------------- crypto ----------------
section('Signing (crypto.js)');
await safe('crypto', async () => {
  const me = await C.newIdentity();
  const ev = await C.signEvent({ v: 1, type: 'score', body: { hole: 1, entries: [{ seat: 'p1', s: 4 }] }, seq: 1 }, me);
  eq('signed event checks out', await C.verifyEvent(ev), true);
  eq('changing the score after signing is caught', await C.verifyEvent({ ...ev, body: { hole: 1, entries: [{ seat: 'p1', s: 3 }] } }), false);
  eq('changing the hole is caught', await C.verifyEvent({ ...ev, body: { ...ev.body, hole: 2 } }), false);
  const other = await C.newIdentity();
  eq('swapping in someone else\'s key is caught', await C.verifyEvent({ ...ev, k: other.pub }), false);
  eq('a garbled signature is caught', await C.verifyEvent({ ...ev, sig: ev.sig.slice(0, -4) + 'AAAA' }), false);
  eq('missing signature is caught', await C.verifyEvent({ ...ev, sig: undefined }), false);
  eq('relay time, relay id and the "not sent" mark don\'t affect the signature', await C.verifyEvent({ ...ev, rt: 99, rid: 'abc', local: true }), true);
  eq('canonical JSON ignores key order', C.canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), C.canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
  const code = C.codeFromHex(ev.id);
  check('game code is 16 easy-to-read characters', /^[A-HJ-NP-Z2-9]{16}$/.test(code), code);
  eq('typed codes are cleaned up', C.cleanCode(` ${C.prettyCode(code).toLowerCase()} `), code);
  eq('pretty code is grouped in 4s', C.prettyCode('ABCDEFGHJKLMNPQR'), 'ABCD-EFGH-JKLM-NPQR');
});

// ---------------- engine ----------------
section('Engine: joining and basics');
await safe('engine basics', async () => {
  const w = await world(rules());
  const evs = [...w.evs, await w.mk(w.B, 'claim', { seat: 'p2' }), await w.mk(w.C, 'claim', { seat: 'p3' })];
  let st = await w.run(evs);
  eq('organizer plays as Owen', st.keySeat[w.A.pub], 'p1');
  eq('Gus and Dave joined', [st.seats.p2.key === w.B.pub, st.seats.p3.key === w.C.pub], [true, true]);
  eq('friendly game starts right away', st.started, true);
  st = await w.run([...evs, await w.mk(w.X, 'claim', { seat: 'p2' })]);
  eq('a second phone can\'t take Gus\'s seat', st.seats.p2.key, w.B.pub);
  check('…and the log says why', st.log.some((l) => !l.ok && /already taken/.test(l.msg)));
  st = await w.run([...evs, await w.mk(w.B, 'claim', { seat: 'p3' })]);
  eq('one phone can\'t hold two players', st.seats.p3.key, w.C.pub);
  const Y = await C.newIdentity();
  st = await w.run([...evs, await w.mk(Y, 'claim', { seat: 'zz' })]);
  check('claiming a player who doesn\'t exist is ignored', st.log.some((l) => !l.ok && /no such player/.test(l.msg)));
  eq('without the create event the game is "missing"', (await w.run(evs.slice(1))).missing, true);
  eq('Gus may score his card (friendly: anyone)', scorableSeats(st, w.B.pub).length, 3);
  eq('a spectator may not score', scorableSeats(st, w.X.pub), []);
});

section('Engine: friendly scoring');
await safe('friendly', async () => {
  const w = await world(rules());
  const evs = [...w.evs, await w.mk(w.B, 'claim', { seat: 'p2' })];
  evs.push(await w.mk(w.B, 'score', { hole: 1, entries: [{ seat: 'p1', s: 5 }, { seat: 'p2', s: 4 }] }));
  let st = await w.run(evs);
  eq('scores recorded', [st.scores.p1[1].s, st.scores.p2[1].s], [5, 4]);
  evs.push(await w.mk(w.A, 'score', { hole: 1, entries: [{ seat: 'p1', s: 4 }] }));
  st = await w.run(evs);
  eq('friendly: a change replaces the score', st.scores.p1[1].s, 4);
  eq('…and is marked edited', st.scores.p1[1].status, 'edited');
  eq('…with history kept', st.scores.p1[1].history.map((h) => [h.from, h.to]), [[5, 4]]);
  evs.push(await w.mk(w.X, 'score', { hole: 2, entries: [{ seat: 'p1', s: 1 }] }));
  st = await w.run(evs);
  eq('a phone that isn\'t in the game can\'t score', st.scores.p1[2], undefined);
  evs.push(await w.mk(w.B, 'score', { hole: 19, entries: [{ seat: 'p1', s: 4 }] }));
  evs.push(await w.mk(w.B, 'score', { hole: 2, entries: [{ seat: 'p1', s: 0 }, { seat: 'p2', s: 4.5 }, { seat: 'nobody', s: 4 }] }));
  st = await w.run(evs);
  eq('bad hole number / bad scores are ignored', [st.scores.p1[2], st.scores.p2[2]], [undefined, undefined]);
  evs.push(await w.mk(w.B, 'score', { hole: 3, entries: [{ seat: 'p2', s: 2, junk: ['greenie', 'bogus'] }] }));
  st = await w.run(evs);
  eq('junk is kept, unknown junk dropped', st.scores.p2[3].junk, ['greenie']);
});

section('Engine: locked (cash / tournament) anti-cheat');
await safe('locked', async () => {
  const w = await world(rules({ mode: 'locked' }));
  const evs = [...w.evs, await w.mk(w.B, 'claim', { seat: 'p2' }), await w.mk(w.C, 'claim', { seat: 'p3' })];
  evs.push(await w.mk(w.B, 'score', { hole: 1, entries: [{ seat: 'p2', s: 4 }] }));
  let st = await w.run(evs);
  eq('no scoring before the organizer starts', st.scores.p2[1], undefined);
  evs.push(await w.mk(w.A, 'start', {}));
  evs.push(await w.mk(w.B, 'score', { hole: 1, entries: [{ seat: 'p1', s: 5 }, { seat: 'p2', s: 4 }] }));
  st = await w.run(evs);
  eq('after the start, scores count', [st.scores.p1[1].s, st.scores.p2[1].s], [5, 4]);
  evs.push(await w.mk(w.C, 'score', { hole: 1, entries: [{ seat: 'p1', s: 3 }] }));
  st = await w.run(evs);
  eq('Dave (other card) can\'t score Owen', st.scores.p1[1].s, 5);
  check('…and the log says so', st.log.some((l) => /not on your card/.test(l.msg)));
  evs.push(await w.mk(w.A, 'score', { hole: 1, entries: [{ seat: 'p1', s: 4 }] }));
  st = await w.run(evs);
  eq('a quiet change (no reason) does NOT replace the first score', st.scores.p1[1].s, 5);
  eq('…it\'s flagged as disputed', st.scores.p1[1].status, 'disputed');
  eq('…and both numbers are kept', st.scores.p1[1].alt.s, 4);
  evs.push(await w.mk(w.A, 'score', { hole: 1, entries: [{ seat: 'p1', s: 4 }], reason: 'Counted the penalty twice' }));
  st = await w.run(evs);
  eq('a correction with a reason replaces it', st.scores.p1[1].s, 4);
  eq('…marked corrected', st.scores.p1[1].status, 'corrected');
  eq('…with the reason in the history', st.scores.p1[1].history.at(-1).reason, 'Counted the penalty twice');
  evs.push(await w.mk(w.B, 'score', { hole: 1, entries: [{ seat: 'p1', s: 4 }] }));
  st = await w.run(evs);
  check('Gus re-entering the same number counts as agreement', st.scores.p1[1].confirms.has(w.B.pub));
  evs.push(await w.mk(w.B, 'start', {}));
  evs.push(await w.mk(w.B, 'end', {}));
  evs.push(await w.mk(w.B, 'add', { player: { seat: 'p9', name: 'Sneaky', card: 1 } }));
  st = await w.run(evs);
  eq('only the organizer can start, end or add players', [st.ended, !!st.seats.p9], [false, false]);
  evs.push(await w.mk(w.A, 'add', { player: { seat: 'p4', name: 'Late Larry', card: 2 } }));
  st = await w.run(evs);
  eq('locked: no new players after the start (rules are fixed)', !!st.seats.p4, false);
});

section('Engine: rules are sealed into the game code');
await safe('sealed', async () => {
  const w = await world(rules({ mode: 'locked', pot: { entry: 20 } }));
  // Someone forges a new "create" with a bigger pot and posts it into the same game.
  const forged = await C.signEvent({ v: 1, g: null, type: 'create', seq: 1, prev: null, t: 2, body: { rules: rules({ mode: 'locked', pot: { entry: 500 } }), nonce: 'n' } }, w.X);
  let st = await w.run([...w.evs, { ...forged, rt: 50 }]);
  eq('a forged create with new rules is ignored', st.rules.pot.entry, 20);
  check('…its code doesn\'t match', gameCodeOf(forged.id) !== w.gameId);
  // The organizer edits the rules inside the original create event.
  const altered = { ...w.create, body: { ...w.create.body, rules: { ...w.create.body.rules, pot: { entry: 500 } } } };
  st = await w.run([{ ...altered, rt: 100 }]);
  eq('editing the original rules breaks the signature, so the game won\'t load', st.missing, true);
  eq('rules are checked when the game is created', F && (await import('../js/game/engine.js')).checkRules({ ...rules(), holes: 18, pars: [4] }).length > 0, true);
});

section('Engine: tampering, duplicates, order, late messages');
await safe('robustness', async () => {
  const w = await world(rules({ mode: 'locked' }));
  const claim = await w.mk(w.B, 'claim', { seat: 'p2' });
  const start = await w.mk(w.A, 'start', {});
  const s1 = await w.mk(w.B, 'score', { hole: 1, entries: [{ seat: 'p2', s: 4 }] });
  const s2 = await w.mk(w.B, 'score', { hole: 2, entries: [{ seat: 'p2', s: 5 }] });
  const s3 = await w.mk(w.B, 'score', { hole: 3, entries: [{ seat: 'p2', s: 3 }] });
  const base = [...w.evs, claim, start, s1, s2, s3];
  const good = await w.run(base);
  const tampered = { ...s2, body: { hole: 2, entries: [{ seat: 'p2', s: 3 }] } };
  let st = await w.run([...w.evs, claim, start, s1, tampered, s3]);
  eq('a message changed in transit is thrown out', st.scores.p2[2], undefined);
  check('…listed as a problem', st.problems.length === 1);
  eq('…and later messages from that phone wait for the missing one', st.held.includes(s3.id), true);
  st = await w.run([...base, ...base, { ...s2 }]);
  eq('duplicates change nothing', JSON.stringify(Object.keys(st.scores.p2)), JSON.stringify(Object.keys(good.scores.p2)));
  const shuffled = [s3, start, w.evs[0], s1, claim, s2];
  st = await w.run(shuffled);
  eq('arriving out of order gives the same result', [st.scores.p2[1]?.s, st.scores.p2[2]?.s, st.scores.p2[3]?.s], [4, 5, 3]);
  st = await w.run([...w.evs, claim, start, s1, s3]);
  eq('a gap: hole 3 waits until hole 2 arrives', [st.scores.p2[3], st.held.length], [undefined, 1]);
  // Same phone sends two different messages with the same number (trying to rewrite what it sent).
  const twin = await w.mk(w.B, 'score', { hole: 2, entries: [{ seat: 'p2', s: 2 }] }, { seq: s2.seq, prev: s1.id });
  st = await w.run([...base, twin]);
  eq('two versions of the same message: the first one stands', st.scores.p2[2].s, 5);
  check('…and the other is flagged', st.log.some((l) => /two different versions/.test(l.msg)));
  // A phone sends a burst within the same millisecond (same relay second), then the organizer ends the game.
  {
    const w2 = await world(rules({ holes: 9, pars: PARS.slice(0, 9) }));
    const burst = [];
    const claim2 = await w2.mk(w2.B, 'claim', { seat: 'p2' });
    for (let h = 1; h <= 9; h++) burst.push(await w2.mk(w2.B, 'score', { hole: h, entries: [{ seat: 'p2', s: 4 }] }, { rt: false, t: 777 }));
    const sameMoment = burst.map((e) => ({ ...e, rt: 500 })); // identical time, so only the numbering can order them
    const endEv = await w2.mk(w2.A, 'end', {});
    let all = [...w2.evs, claim2, ...sameMoment.reverse(), { ...endEv, rt: 600 }];
    for (let i = 0; i < 5; i++) {
      all = all.sort(() => Math.random() - 0.5); // arrival order shouldn't matter either
      const st2 = await w2.run(all);
      if (Object.keys(st2.scores.p2).length !== 9) { eq('a same-moment burst all counts before "Game ended"', Object.keys(st2.scores.p2).length, 9); break; }
      if (i === 4) eq('a same-moment burst all counts before "Game ended" (5 random arrival orders)', Object.keys(st2.scores.p2).length, 9);
    }
  }
  const wrongGame = await C.signEvent({ v: 1, g: 'AAAAAAAAAAAAAAAA', type: 'score', seq: 4, prev: s3.id, t: 9, body: { hole: 4, entries: [{ seat: 'p2', s: 1 }] } }, w.B);
  st = await w.run([...base, { ...wrongGame, rt: 999 }]);
  eq('a message from another game can\'t be replayed into this one', st.scores.p2[4], undefined);
});

section('Engine: late joiners and signing cards');
await safe('attest', async () => {
  const r = rules({ mode: 'locked', holes: 9, pars: PARS.slice(0, 9) });
  const w = await world(r);
  const evs = [...w.evs, await w.mk(w.A, 'start', {})];
  // Owen scores holes 1–5 for himself and Gus before Gus's phone joins.
  for (let h = 1; h <= 5; h++) evs.push(await w.mk(w.A, 'score', { hole: h, entries: [{ seat: 'p1', s: 4 }, { seat: 'p2', s: 5 }] }));
  evs.push(await w.mk(w.B, 'claim', { seat: 'p2' }));
  let st = await w.run(evs);
  eq('Gus joins late and sees his first 5 holes', Object.keys(st.scores.p2).length, 5);
  check('…the log says he joined after the start', st.log.some((l) => /joined \(after the start\)/.test(l.msg)));
  for (let h = 6; h <= 9; h++) evs.push(await w.mk(w.B, 'score', { hole: h, entries: [{ seat: 'p1', s: 4 }, { seat: 'p2', s: 5 }] }));
  st = await w.run(evs);
  const owenCard = cardString(st.scores.p1, 9);
  evs.push(await w.mk(w.A, 'attest', { seat: 'p1', card: '4,4,4,4,4,4,4,4,3' }));
  st = await w.run(evs);
  check('signing a card that doesn\'t match the scores is refused', st.log.some((l) => /different card/.test(l.msg)));
  evs.push(await w.mk(w.A, 'attest', { seat: 'p1', card: owenCard }));
  st = await w.run(evs);
  eq('player signed alone: not final yet', st.final.p1, false);
  evs.push(await w.mk(w.B, 'attest', { seat: 'p1', card: owenCard }));
  st = await w.run(evs);
  eq('player + playing partner signed: final', st.final.p1, true);
  evs.push(await w.mk(w.B, 'score', { hole: 9, entries: [{ seat: 'p1', s: 3 }], reason: 'oops' }));
  st = await w.run(evs);
  eq('a final card can\'t be changed, even with a reason', st.scores.p1[9].s, 4);
  // Dave (card 2, nobody else on it): incomplete card can't be signed.
  evs.push(await w.mk(w.C, 'claim', { seat: 'p3' }));
  evs.push(await w.mk(w.C, 'attest', { seat: 'p3', card: '-' }));
  st = await w.run(evs);
  check('an incomplete card can\'t be signed', st.log.some((l) => /isn't complete/.test(l.msg)));
  evs.push(await w.mk(w.A, 'end', {}));
  evs.push(await w.mk(w.C, 'score', { hole: 1, entries: [{ seat: 'p3', s: 4 }] }));
  st = await w.run(evs);
  eq('after the game ends, nothing more counts', st.scores.p3[1], undefined);
  eq('money stays unofficial until every card is signed', F.moneyStatus(st), 'unsigned');
});

section('Engine: disputes block signing until settled');
await safe('dispute', async () => {
  const r = rules({ mode: 'locked', holes: 9, pars: PARS.slice(0, 9) });
  const w = await world(r);
  const evs = [...w.evs, await w.mk(w.B, 'claim', { seat: 'p2' }), await w.mk(w.A, 'start', {})];
  for (let h = 1; h <= 9; h++) evs.push(await w.mk(w.A, 'score', { hole: h, entries: [{ seat: 'p2', s: 5 }] }));
  evs.push(await w.mk(w.B, 'score', { hole: 4, entries: [{ seat: 'p2', s: 4 }] })); // Gus thinks he made 4
  let st = await w.run(evs);
  eq('hole 4 is disputed', st.scores.p2[4].status, 'disputed');
  evs.push(await w.mk(w.B, 'attest', { seat: 'p2', card: cardString(st.scores.p2, 9) }));
  st = await w.run(evs);
  check('a card with a dispute can\'t be signed', st.log.some((l) => /disputed score/.test(l.msg)));
  evs.push(await w.mk(w.A, 'score', { hole: 4, entries: [{ seat: 'p2', s: 5 }], reason: 'Gus agreed: ball moved, 1 penalty' }));
  st = await w.run(evs);
  eq('settled with a reason: 5 stands, marked corrected', [st.scores.p2[4].s, st.scores.p2[4].status], [5, 'corrected']);
});

// ---------------- formats ----------------
section('Scoring formats (formats.js)');
await safe('formats', async () => {
  const s18 = F.strokesByHole(18, 18, null);
  eq('18 handicap: a stroke on every hole', Object.values(s18).every((v) => v === 1), true);
  const s9 = F.strokesByHole(9, 18, Array.from({ length: 18 }, (_, i) => i + 1));
  eq('9 handicap: strokes on the 9 hardest holes', Object.values(s9).reduce((a, b) => a + b, 0), 9);
  eq('…hole with stroke index 1 gets one, 10 doesn\'t', [s9[1], s9[10]], [1, 0]);
  const plus = F.strokesByHole(-2, 18, Array.from({ length: 18 }, (_, i) => i + 1));
  eq('+2 gives strokes back on the 2 easiest holes', [plus[17], plus[18], plus[1]], [-1, -1, 0]);
  eq('9-hole game halves the handicap', Object.values(F.strokesByHole(10, 9, null)).reduce((a, b) => a + b, 0), 5);
  eq('Stableford: net birdie = 3, net double = 0', [F.stablefordPoints(3, 4), F.stablefordPoints(6, 4)], [3, 0]);
});

function fakeState(scoresBySeat, over = {}) {
  const r = { ...rules(), holes: 3, pars: [4, 4, 3], ...over };
  const seats = {};
  for (const p of r.players) seats[p.seat] = { ...p, key: 'k' + p.seat };
  const scores = {};
  for (const [seat, arr] of Object.entries(scoresBySeat)) {
    scores[seat] = {};
    arr.forEach((v, i) => { if (v != null) scores[seat][i + 1] = typeof v === 'object' ? { status: 'ok', junk: [], ...v } : { s: v, status: 'ok', junk: [] }; });
  }
  return { rules: r, seats, scores, final: {}, ended: false, ...over.state };
}

await safe('boards', async () => {
  let st = fakeState({ p1: [4, 4, 3], p2: [5, 4, 3], p3: [4, 4, 3] });
  let lb = F.leaderboard(st);
  eq('leaderboard ties show T1', lb.map((x) => x.pos), ['T1', 'T1', '3']);
  st = fakeState({ p1: [4, 4], p2: [], p3: [3] });
  lb = F.leaderboard(st);
  eq('players with no scores sit at the bottom', lb.at(-1).name, 'Gus');
  eq('thru counts holes played', lb.find((x) => x.seat === 'p1').thru, 2);
  st = fakeState({ p1: [4, 4, 3], p2: [4, 5, 3], p3: [4, 4, 3] }, { skins: { on: true, per: 5, carry: true } });
  let sk = F.skins(st);
  eq('skins: all tie on 1, Gus loses 2, all tie 3: no winner, 3 carry', [sk.holes.map((h) => h.status), sk.carry], [['tied', 'tied', 'tied'], 3]);
  st = fakeState({ p1: [4, 3, 3], p2: [4, 4, 3], p3: [4, 4, 2] }, { skins: { on: true, per: 5, carry: true } });
  sk = F.skins(st);
  eq('skins carryover: Owen wins hole 2 worth 2 skins, Dave hole 3', [sk.won.p1, sk.won.p3], [2, 1]);
  eq('skins money adds up to zero', Object.values(sk.money).reduce((a, b) => a + b, 0), 0);
  eq('Owen: 2 skins × $5 × 2 others − Dave\'s 1 skin × $5', sk.money.p1, 15);
  st = fakeState({ p1: [4, 3], p2: [4], p3: [4, 4] }, { skins: { on: true, per: 5 } });
  eq('skins wait until everyone has a score', F.skins(st).holes[1].status, 'waiting');
  st = fakeState({ p1: [4, { s: 3, status: 'disputed' }], p2: [4, 4], p3: [4, 4] }, { skins: { on: true, per: 5 } });
  eq('skins wait on a disputed score', F.skins(st).holes[1].status, 'disputed');
  st = fakeState({ p1: [{ s: 3, junk: ['greenie', 'birdie'] }], p2: [{ s: 4, junk: ['sandy'] }], p3: [4] }, { junk: { on: true, per: 2 } });
  const jk = F.junk(st);
  eq('junk counted', [jk.count.p1, jk.count.p2, jk.count.p3], [2, 1, 0]);
  eq('junk money adds up to zero', Object.values(jk.money).reduce((a, b) => a + b, 0), 0);
  st = fakeState({ p1: [3, 4, 3], p2: [4, 4, 3], p3: [4, 4, 3] }, { pot: { entry: 20, split: [60, 30, 10] } });
  const pt = F.pot(st);
  eq('pot: 3 × $20 = $60', pt.total, 60);
  eq('pot: winner gets 60%, tied 2nd/3rd share 40%', [pt.money.p1, pt.money.p2, pt.money.p3], [16, -8, -8]);
  eq('pot money adds up to zero', Object.values(pt.money).reduce((a, b) => a + b, 0), 0);
  const su = F.settleUp(st);
  eq('settle up: 2 payments to the winner', su.pays.map((p) => [p.from, p.to, p.amount]), [['p2', 'p1', 8], ['p3', 'p1', 8]]);
  const teams = fakeState({ p1: [5, 4, 3], p2: [4, 5, 4], p3: [4, 4, 3] }, {
    players: [{ seat: 'p1', name: 'Owen', card: 1, team: 'A' }, { seat: 'p2', name: 'Gus', card: 1, team: 'A' }, { seat: 'p3', name: 'Dave', card: 2, team: 'B' }],
  });
  eq('team best ball takes the low score each hole', F.teamBoard(teams).find((t) => t.team === 'A').total, 4 + 4 + 3);
  st = fakeState({ p1: [5, 5, 4], p2: [4, 4, 3], p3: [] }, { format: 'stableford', handicaps: true, players: [
    { seat: 'p1', name: 'Owen', hcp: 18, card: 1 }, { seat: 'p2', name: 'Gus', hcp: 0, card: 1 }, { seat: 'p3', name: 'Dave', hcp: 0, card: 2 }] });
  // Owen: 3 holes in a 9?  holes:3 isn't 9 → full handicap 18 over 3 holes = 6 strokes a hole.
  lb = F.leaderboard(st);
  eq('Stableford with handicaps ranks by points', lb[0].name, 'Owen');
});

// ---------------- live sync ----------------
section('Live sync (sync.js, stand-in relay)');
await safe('sync', async () => {
  const relayA = new MemoryRelay();
  const relayB = relayA.clone(), relayC = relayA.clone();
  const A = await C.newIdentity(), B = await C.newIdentity(), Cc = await C.newIdentity();
  const r = rules({ mode: 'locked' });
  const sa = await GameSession.create({ rules: r, identity: A, relay: relayA, storage: memoryStorage() });
  sa.connect();
  await settle();
  await sa.flush();
  eq('after creating a game, the label says Live once everything is sent (not "Sending 0…")', [sa.status, sa.pending], ['live', 0]);
  const sb = new GameSession({ gameId: sa.gameId, identity: B, relay: relayB, storage: memoryStorage() });
  sb.connect();
  await settle();
  eq('a second phone joins with just the code', sb.state?.rules?.name, 'Test game');
  await sb.send('claim', { seat: 'p2' });
  await sa.send('start', {});
  await settle();
  eq('both phones see Gus joined and the start', [sa.state.seats.p2.key === B.pub, sb.state.started], [true, true]);

  await sa.send('score', { hole: 1, entries: [{ seat: 'p1', s: 4 }, { seat: 'p2', s: 5 }] });
  await settle();
  eq('a score shows up on the other phone live', sb.state.scores.p2[1]?.s, 5);

  // Gus loses signal and enters holes 2–4.
  relayB.offline = true;
  for (let h = 2; h <= 4; h++) await sb.send('score', { hole: h, entries: [{ seat: 'p2', s: 4 }] });
  await settle();
  eq('offline: Gus sees his own scores right away', sb.state.scores.p2[4]?.s, 4);
  eq('…3 messages wait in the outbox', sb.pending, 3);
  eq('…Owen doesn\'t have them yet', sa.state.scores.p2[2], undefined);
  relayB.offline = false;
  await sb.flush();
  await settle();
  eq('back online: the outbox empties', sb.pending, 0);
  eq('…Owen now has holes 2–4', [2, 3, 4].map((h) => sa.state.scores.p2[h]?.s), [4, 4, 4]);

  // Both phones offline enter different scores for Owen on hole 5 (a real clash).
  relayA.offline = true; relayB.offline = true;
  await sa.send('score', { hole: 5, entries: [{ seat: 'p1', s: 4 }] });
  await sb.send('score', { hole: 5, entries: [{ seat: 'p1', s: 6 }] });
  relayB.offline = false; await sb.flush();
  relayA.offline = false; await sa.flush();
  await sa.resync(); await sb.resync();
  await settle();
  eq('clashing offline entries: both phones agree on the result', [sa.state.scores.p1[5].s, sa.state.scores.p1[5].status], [sb.state.scores.p1[5].s, sb.state.scores.p1[5].status]);
  eq('…the first to reach the relay stands, flagged as disputed', [sa.state.scores.p1[5].s, sa.state.scores.p1[5].status], [6, 'disputed']);

  // A late phone (Dave) joins now and gets the whole round.
  const sc = new GameSession({ gameId: sa.gameId, identity: Cc, relay: relayC, storage: memoryStorage() });
  sc.connect();
  await settle();
  await sc.send('claim', { seat: 'p3' });
  await settle();
  eq('late joiner sees every hole so far', Object.keys(sc.state.scores.p2).length, 4);
  eq('…and matches the others exactly', JSON.stringify(F.leaderboard(sc.state).map((x) => [x.seat, x.gross])), JSON.stringify(F.leaderboard(sa.state).map((x) => [x.seat, x.gross])));
  eq('…and everyone sees Dave joined', sa.state.seats.p3.key === Cc.pub, true);

  // The phone restarts: a new session from the same saved data keeps everything, including the outbox.
  const store = memoryStorage();
  const sd = new GameSession({ gameId: sa.gameId, identity: B, relay: relayB, storage: store });
  sd.connect(); await settle();
  relayB.offline = true;
  await sd.send('score', { hole: 6, entries: [{ seat: 'p2', s: 3 }] });
  sd.disconnect();
  const again = new GameSession({ gameId: sa.gameId, identity: B, relay: relayB, storage: store });
  eq('after a restart, the unsent score is still waiting', again.pending, 1);
  again.recompute(); // the screen may draw before the saved copy is re-checked…
  eq('…a half-loaded copy never overwrites the saved one', store.load(sa.gameId).events.length > 5, true);
  await again.ready;
  eq('…the game reloads from the phone with its rules and scores', [again.state.rules?.name, again.state.scores.p2[6]?.s, again.mySeat], ['Test game', 3, 'p2']);
  relayB.offline = false;
  again.connect(); await settle(); await again.flush(); await settle();
  await sa.resync(); await settle();
  eq('…and it goes out when the app reopens', sa.state.scores.p2[6]?.s, 3);

  // The screen's update hook may read the session while it's still being set up.
  let seen = 0;
  const hooked = new GameSession({ gameId: sa.gameId, identity: Cc, relay: relayC, storage: memoryStorage(), onChange: (me) => { seen += me.state ? 1 : 0; } });
  await hooked.ready;
  check('the update hook can run while a game is opening without crashing', seen > 0 && hooked.loaded);

  // Two quick taps can't create two messages with the same number.
  await Promise.all([sb.send('score', { hole: 7, entries: [{ seat: 'p2', s: 4 }] }), sb.send('score', { hole: 8, entries: [{ seat: 'p2', s: 4 }] })]);
  await settle(); await sa.resync(); await settle();
  eq('rapid double send: both count', [sa.state.scores.p2[7]?.s, sa.state.scores.p2[8]?.s], [4, 4]);
  check('…nothing flagged as tampering', !sa.state.log.some((l) => /two different versions/.test(l.msg)));
});


// ---------------- Nassau and players leaving mid-round ----------------
section('Nassau and withdrawals (new)');
await safe('nassau', async () => {
  const w = await world(rules({ nassau: { on: true, per: 5 } }));
  const evs = [...w.evs];
  // Front: Owen 36, Gus 35 (birdie on 3), Dave 37 (bogey on 4) → Gus wins.
  // Back: Owen 36, Gus 37 (bogey on 12), Dave 36 → Owen and Dave tie → push. Overall: Owen 72, Gus 72 → push.
  const delta = { p1: {}, p2: { 3: -1, 12: 1 }, p3: { 4: 1 } };
  for (let h = 1; h <= 18; h++) {
    evs.push(await w.mk(w.A, 'score', { hole: h, entries: ['p1', 'p2', 'p3'].map((seat) => ({ seat, s: PARS[h - 1] + (delta[seat][h] || 0) })) }));
    if (h === 5) {
      const mid = F.nassau(await w.run(evs));
      eq('front 9 is "live" with 5 of 9 holes in', [mid.bets[0].status, mid.bets[0].thru], ['live', 5]);
    }
  }
  const st = await w.run(evs);
  const n = F.nassau(st);
  eq('three bets on 18 holes', n.bets.map((b) => b.name), ['Front 9', 'Back 9', 'Overall']);
  eq('front 9 won by Gus', [n.bets[0].status, n.bets[0].winner], ['won', 'Gus']);
  eq('back 9 and overall are pushes (ties)', [n.bets[1].status, n.bets[2].status], ['push', 'push']);
  eq('money: Gus +$10, Owen −$5, Dave −$5', [n.money.p1, n.money.p2, n.money.p3], [-5, 10, -5]);
  eq('Nassau is part of settle up', F.settleUp(st).net.p2, 10);
  const w9 = await world(rules({ holes: 9, pars: PARS.slice(0, 9), nassau: { on: true, per: 2 } }));
  eq('9-hole game has one bet (overall)', F.nassau(await w9.run(w9.evs)).bets.map((b) => b.name), ['Overall']);
});

await safe('withdraw', async () => {
  const w = await world(rules({ skins: { on: true, per: 1, carry: true }, pot: { entry: 10, split: [100] } }));
  const evs = [...w.evs];
  evs.push(await w.mk(w.B, 'claim', { seat: 'p2' }));
  for (let h = 1; h <= 3; h++) evs.push(await w.mk(w.A, 'score', { hole: h, entries: ['p1', 'p2', 'p3'].map((seat) => ({ seat, s: PARS[h - 1] })) }));
  evs.push(await w.mk(w.B, 'withdraw', { seat: 'p3' }));
  evs.push(await w.mk(w.A, 'withdraw', { seat: 'p3' }));
  for (let h = 4; h <= 18; h++) {
    const entries = [{ seat: 'p1', s: PARS[h - 1] - (h === 5 ? 1 : 0) }, { seat: 'p2', s: PARS[h - 1] }, { seat: 'p3', s: 1 }];
    evs.push(await w.mk(w.A, 'score', { hole: h, entries }));
  }
  const st = await w.run(evs);
  check('a player can\'t withdraw someone else', st.log.some((l) => !l.ok && /only the player or the organizer/.test(l.msg)));
  eq('the organizer can withdraw a player; it records when', st.seats.p3.wd, { after: 3 });
  eq('scores for a withdrawn player are ignored', [st.scores.p3[3]?.s, st.scores.p3[4]], [PARS[2], undefined]);
  const lb = F.leaderboard(st);
  eq('withdrawn player shows WD at the bottom', [lb.at(-1).name, lb.at(-1).pos], ['Dave', 'WD']);
  eq('the others still get positions', lb.slice(0, 2).map((x) => x.pos), ['1', '2']);
  const sk = F.skins(st);
  eq('skins carry on without the withdrawn player (hole 4 tied, hole 5 won)', [sk.holes[3].status, sk.holes[4].status, sk.holes[4].name], ['tied', 'won', 'Owen']);
  const pt = F.pot(st);
  eq('withdrawn player paid the entry but can\'t win the pot', [pt.money.p1, pt.money.p3], [20, -10]);
  const lw = await world(rules({ mode: 'locked' }));
  const le = [...lw.evs, await lw.mk(lw.A, 'start', {}), await lw.mk(lw.C, 'claim', { seat: 'p3' }), await lw.mk(lw.C, 'withdraw', { seat: 'p3' }), await lw.mk(lw.A, 'end', {})];
  const ls = await lw.run(le);
  check('a player can withdraw themself in a locked game', !!ls.seats.p3.wd);
  eq('an unsigned card from a withdrawn player doesn\'t block final money', F.moneyStatus({ ...ls, final: { p1: true, p2: true, p3: false } }), 'final');
  eq('…but anyone else\'s unsigned card still does', F.moneyStatus({ ...ls, final: { p1: true, p2: false, p3: false } }), 'unsigned');
});

// ---------------- report ----------------
const pass = results.filter((r) => r.pass).length, fail = results.length - pass;
const s = document.getElementById('summary');
s.textContent = fail ? `${fail} FAILED, ${pass} passed (of ${results.length})` : `All ${pass} games tests passed`;
s.className = fail ? 'bad' : 'ok';
const out = document.getElementById('out');
const groups = [...new Set(results.map((r) => r.group))];
out.innerHTML = groups.map((g) => `<h2>${g}</h2><ul>` + results.filter((r) => r.group === g).map((r) =>
  `<li class="${r.pass ? 'pass' : 'fail'}">${r.pass ? '✓' : '✗'} ${r.name}${r.pass ? '' : `<pre>${String(r.detail).replace(/</g, '&lt;')}</pre>`}</li>`).join('') + '</ul>').join('');
window.__results = { pass, fail, failures: results.filter((r) => !r.pass) };
