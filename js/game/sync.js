// Live sync for games: a GameSession keeps this phone's copy of a game's events,
// sends new ones through a relay, and replays everything into the current state.
//
// Dropped signal: new events go into an "outbox" saved on the phone and are sent when the signal is back.
// Late joiners: the relay keeps the last 12 hours, so joining replays the whole game so far.

import { signEvent, verifyEvent, codeFromHex } from './crypto.js';
import { replay } from './engine.js';

// ---------- Relays ----------

/** ntfy.sh: a free public message relay. No account. Keeps messages 12 hours. ~4 KB per message, 250 per day per connection. */
export class NtfyRelay {
  constructor(base = 'https://ntfy.sh') { this.base = base; }
  topic(gameId) { return `gc1-${gameId.toLowerCase()}`; }

  async publish(gameId, ev) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(`${this.base}/${this.topic(gameId)}`, { method: 'POST', body: JSON.stringify(ev), signal: ctrl.signal });
      if (res.status === 429) throw new Error('busy');
      if (!res.ok) throw new Error(`relay ${res.status}`);
      const m = await res.json();
      return { rt: m.time, rid: m.id };
    } finally {
      clearTimeout(timer);
    }
  }

  async poll(gameId, since = 'all') {
    const res = await fetch(`${this.base}/${this.topic(gameId)}/json?poll=1&since=${encodeURIComponent(since)}`);
    if (!res.ok) throw new Error(`relay ${res.status}`);
    const text = await res.text();
    return text.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.event === 'message').map(unwrap).filter(Boolean);
  }

  /** Live feed. Calls onEvent for each event (history first, then new ones) and onStatus('live' | 'reconnecting'). */
  subscribe(gameId, { since = 'all', onEvent, onStatus }) {
    let es = null, closed = false, last = since, retry = null, delay = 1000;
    const open = () => {
      if (closed) return;
      es = new EventSource(`${this.base}/${this.topic(gameId)}/sse?since=${encodeURIComponent(last)}`);
      es.onopen = () => { delay = 1000; onStatus('live'); };
      es.onmessage = (e) => {
        try {
          const m = JSON.parse(e.data);
          if (m.event !== 'message') return;
          last = m.id;
          const ev = unwrap(m);
          if (ev) onEvent(ev);
        } catch { /* ignore junk */ }
      };
      es.onerror = () => {
        onStatus('reconnecting');
        es.close();
        clearTimeout(retry);
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, 30000);
      };
    };
    open();
    return () => { closed = true; clearTimeout(retry); es?.close(); };
  }
}

function unwrap(m) {
  try {
    const ev = JSON.parse(m.message);
    if (!ev || typeof ev !== 'object') return null;
    ev.rt = m.time;
    ev.rid = m.id;
    delete ev.local;
    return ev;
  } catch {
    return null;
  }
}

/** In-memory stand-in relay for tests: several "phones" share one bus, and each can be cut off. */
export class MemoryRelay {
  constructor(bus = { messages: [], subs: new Set(), clock: 1000 }) { this.bus = bus; this.offline = false; }
  clone() { return new MemoryRelay(this.bus); }
  async publish(gameId, ev) {
    if (this.offline) throw new Error('offline');
    const m = { gameId, id: `m${this.bus.messages.length + 1}`, time: this.bus.clock++, message: JSON.stringify(ev) };
    this.bus.messages.push(m);
    for (const s of this.bus.subs) if (s.gameId === gameId && !s.relay.offline) queueMicrotask(() => s.onEvent(unwrap(m)));
    return { rt: m.time, rid: m.id };
  }
  async poll(gameId) {
    if (this.offline) throw new Error('offline');
    return this.bus.messages.filter((m) => m.gameId === gameId).map(unwrap);
  }
  subscribe(gameId, { onEvent, onStatus }) {
    const sub = { gameId, onEvent, relay: this };
    this.bus.subs.add(sub);
    queueMicrotask(async () => {
      if (this.offline) return onStatus('reconnecting');
      onStatus('live');
      for (const ev of await this.poll(gameId)) onEvent(ev);
    });
    return () => this.bus.subs.delete(sub);
  }
}

/**
 * Test-only relay that shares games between browser tabs on one computer (BroadcastChannel + localStorage).
 * Turn it on with ?relay=local. setOffline(true) cuts this tab off, like losing signal.
 */
export class LocalRelay {
  constructor(ns = 'gc-local-relay') {
    this.ns = ns; this.offline = false; this.subs = new Set();
    try { this.bc = new BroadcastChannel(ns); this.bc.onmessage = (e) => this.deliver(e.data); } catch { this.bc = null; }
  }
  key(g) { return `${this.ns}.${g}`; }
  all(g) { try { return JSON.parse(localStorage.getItem(this.key(g)) || '[]'); } catch { return []; } }
  deliver(m) { if (this.offline) return; for (const s of this.subs) if (s.gameId === m.gameId) s.onEvent(unwrap(m)); }
  async publish(gameId, ev) {
    if (this.offline) throw new Error('offline');
    const list = this.all(gameId);
    const last = list.at(-1)?.time || 0;
    const m = { gameId, id: `L${list.length + 1}${Math.random().toString(36).slice(2, 6)}`, time: Math.max(last, Math.floor(Date.now() / 1000)), message: JSON.stringify(ev) };
    list.push(m);
    localStorage.setItem(this.key(gameId), JSON.stringify(list));
    this.bc?.postMessage(m);
    queueMicrotask(() => this.deliver(m));
    return { rt: m.time, rid: m.id };
  }
  async poll(gameId) { if (this.offline) throw new Error('offline'); return this.all(gameId).map(unwrap); }
  subscribe(gameId, { onEvent, onStatus }) {
    const sub = { gameId, onEvent, onStatus };
    this.subs.add(sub);
    queueMicrotask(() => { if (this.offline) return onStatus('reconnecting'); onStatus('live'); for (const m of this.all(gameId)) onEvent(unwrap(m)); });
    return () => this.subs.delete(sub);
  }
  setOffline(on) {
    this.offline = !!on;
    for (const s of this.subs) {
      if (on) s.onStatus('reconnecting');
      else { s.onStatus('live'); for (const m of this.all(s.gameId)) s.onEvent(unwrap(m)); }
    }
  }
}

// ---------- Saving games on this phone ----------

export function gameStorage(prefix = 'gc.') {
  const get = (k, d) => { try { const v = localStorage.getItem(prefix + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(prefix + k, JSON.stringify(v)); return true; } catch { return false; } };
  return {
    list: () => get('games', []),
    saveList: (l) => set('games', l),
    load: (id) => get(`game.${id}`, { events: [], outbox: [] }),
    save: (id, data) => set(`game.${id}`, data),
    remove: (id) => { try { localStorage.removeItem(`${prefix}game.${id}`); } catch { /* ignore */ } set('games', get('games', []).filter((g) => g.id !== id)); },
  };
}

/** Memory-only storage for tests. */
export function memoryStorage() {
  const m = new Map();
  return {
    list: () => m.get('games') || [],
    saveList: (l) => m.set('games', l),
    load: (id) => m.get(id) || { events: [], outbox: [] },
    save: (id, d) => m.set(id, JSON.parse(JSON.stringify(d))),
    remove: (id) => m.delete(id),
  };
}

export const gameCodeOf = (createId) => codeFromHex(createId);

// ---------- One game on this phone ----------

export class GameSession {
  constructor({ gameId, identity, relay, storage, onChange = () => {} }) {
    Object.assign(this, { gameId, identity, relay, storage, onChange });
    this.events = new Map();
    this.valid = new Map();
    this.outbox = [];
    this.status = 'connecting';
    this.state = null;
    this.unsub = null;
    this.flushing = false;
    this.retryTimer = null;
    this.loaded = false;
    const saved = storage.load(gameId);
    this.outbox = saved.outbox || [];
    // Saved events are checked again (signatures aren't stored as trusted), then the game is replayed.
    // Until that finishes, nothing is written back, so a half-loaded copy can never overwrite the saved one.
    // Starts on the next tick (never inside the constructor), and can't fail: a bad saved copy just means starting empty.
    this.ready = Promise.resolve()
      .then(() => this.ingest(saved.events || []))
      .catch(() => {})
      .then(() => { this.loaded = true; this.recompute(); });
  }

  /** Builds and signs the first event of a new game. Returns the session for it. */
  static async create({ rules, identity, relay, storage, onChange }) {
    const draft = { v: 1, g: null, type: 'create', seq: 1, prev: null, t: Date.now(), body: { rules, nonce: Math.random().toString(36).slice(2) } };
    const ev = await signEvent(draft, identity);
    const gameId = gameCodeOf(ev.id);
    const s = new GameSession({ gameId, identity, relay, storage, onChange });
    await s.ready;
    await s.ingest([{ ...ev, local: true }]);
    s.outbox.push(ev.id);
    s.persist();
    return s;
  }

  persist() {
    if (!this.loaded) return;
    this.storage.save(this.gameId, { events: [...this.events.values()], outbox: this.outbox });
  }

  /** Adds events (from the relay or this phone), checks signatures, and replays. */
  async ingest(list) {
    let changed = false;
    for (const ev of list) {
      if (!ev || !ev.id) continue;
      const have = this.events.get(ev.id);
      if (have) {
        // The relay's copy carries the relay time; keep it.
        if (ev.rt != null && have.rt == null) { this.events.set(ev.id, { ...have, rt: ev.rt, rid: ev.rid, local: false }); changed = true; }
        continue;
      }
      if (!this.valid.has(ev.id)) this.valid.set(ev.id, await verifyEvent(ev));
      this.events.set(ev.id, ev);
      changed = true;
    }
    if (changed || !this.state) this.recompute();
    return changed;
  }

  recompute() {
    this.state = replay([...this.events.values()], { valid: this.valid, gameId: this.gameId, codeOf: gameCodeOf });
    this.persist();
    this.onChange(this);
  }

  /** Signs a new event from this phone (claim, score, attest…) and sends it. Saved first, so nothing is lost offline. */
  send(type, body) {
    // One at a time, so two quick taps can't produce two messages with the same number.
    this.sendChain = (this.sendChain || Promise.resolve()).then(() => this._send(type, body), () => this._send(type, body));
    return this.sendChain;
  }

  async _send(type, body) {
    await this.ready;
    const mine = [...this.events.values()].filter((e) => e.k === this.identity.pub && (e.g === this.gameId || e.type === 'create'));
    const last = mine.sort((a, b) => b.seq - a.seq)[0];
    const draft = { v: 1, g: this.gameId, type, seq: last ? last.seq + 1 : 1, prev: last ? last.id : null, t: Date.now(), body };
    const ev = await signEvent(draft, this.identity);
    await this.ingest([{ ...ev, local: true }]);
    this.outbox.push(ev.id);
    this.persist();
    this.flush();
    return ev;
  }

  /** Sends everything waiting in the outbox, oldest first. Stops at the first failure and tries again later. */
  async flush() {
    await this.ready;
    if (this.flushing) return;
    this.flushing = true;
    clearTimeout(this.retryTimer);
    try {
      while (this.outbox.length) {
        const ev = this.events.get(this.outbox[0]);
        if (!ev) { this.outbox.shift(); continue; }
        const { local, rt, rid, ...wire } = ev;
        try {
          const meta = await this.relay.publish(this.gameId, wire);
          this.outbox.shift();
          this.events.set(ev.id, { ...ev, rt: ev.rt ?? meta.rt, rid: meta.rid, local: false });
          this.recompute();
        } catch {
          this.status = 'offline';
          this.onChange(this);
          this.retryTimer = setTimeout(() => this.flush(), 8000);
          return;
        }
      }
      // Everything is sent: back to "Live" (fixes a label stuck on "Sending 0…" right after creating a game).
      if (this.status === 'offline' || this.status === 'sending') this.status = 'live';
      this.onChange(this);
    } finally {
      this.flushing = false;
    }
  }

  /** Starts the live feed. Safe to call again after the phone wakes up. */
  connect() {
    this.unsub?.();
    this.unsub = this.relay.subscribe(this.gameId, {
      since: 'all',
      onEvent: (ev) => this.ingest([ev]),
      onStatus: (s) => {
        this.status = this.outbox.length && s === 'live' ? 'sending' : s;
        this.onChange(this);
        if (s === 'live') this.flush();
      },
    });
  }

  /** Catch up by asking the relay for everything (used when the phone wakes, in case the live feed slept). */
  async resync() {
    try {
      await this.ingest(await this.relay.poll(this.gameId, 'all'));
      this.flush();
    } catch { /* stays offline; the live feed retries */ }
  }

  disconnect() { this.unsub?.(); this.unsub = null; clearTimeout(this.retryTimer); }

  get mySeat() { return this.state?.keySeat?.[this.identity.pub] || null; }
  get isOrganizer() { return this.state?.organizer === this.identity.pub; }
  get pending() { return this.outbox.length; }
}
