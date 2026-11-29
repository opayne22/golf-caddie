// Signing for game events. Each phone has one key pair (ECDSA P-256, built into every browser).
// The private key never leaves the phone; every event carries the public key, so any phone can check it.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

/** JSON with keys in a fixed order, so the same data always gives the same bytes (and the same hash). */
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

export async function sha256Hex(text) {
  const h = await subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1: easy to read aloud
/** 16 easy-to-read characters (80 bits) from a hex hash. Used as the game code. */
export function codeFromHex(hex) {
  let bits = '';
  for (const ch of hex.slice(0, 20)) bits += parseInt(ch, 16).toString(2).padStart(4, '0');
  let out = '';
  for (let i = 0; i < 80; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
export const prettyCode = (c) => c.match(/.{1,4}/g).join('-');
/** Tidies a typed or pasted code: drops spaces, dashes and anything that can't be in a code. */
export const cleanCode = (s) => String(s || '').toUpperCase().split('').filter((ch) => B32.includes(ch)).join('');

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

/** Makes a new key pair. The private key can't be exported (so it can't be copied off the phone). */
export async function newIdentity() {
  const pair = await subtle.generateKey(ALG, false, ['sign', 'verify']);
  const jwk = await subtle.exportKey('jwk', pair.publicKey);
  const pub = `${jwk.x}.${jwk.y}`;
  return { privateKey: pair.privateKey, pub, kid: (await sha256Hex(pub)).slice(0, 16) };
}

export const keyId = async (pub) => (await sha256Hex(pub)).slice(0, 16);

const pubCache = new Map();
async function importPub(pub) {
  if (pubCache.has(pub)) return pubCache.get(pub);
  const [x, y] = pub.split('.');
  const p = subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, ext: true }, ALG, false, ['verify']);
  pubCache.set(pub, p);
  return p;
}

/** The part of an event that gets hashed and signed (everything except id and sig). */
// rt, rid (added by the relay) and local (this phone's "not sent yet" mark) aren't part of what was signed.
const body = (ev) => canonical({ ...ev, id: undefined, sig: undefined, rt: undefined, rid: undefined, local: undefined });

/** Fills in id (hash) and sig (signature) for an unsigned event. */
export async function signEvent(ev, identity) {
  const unsigned = { ...ev, k: identity.pub };
  const text = body(unsigned);
  const id = (await sha256Hex(text)).slice(0, 24);
  const sig = b64u(await subtle.sign(SIGN, identity.privateKey, enc.encode(text)));
  return { ...unsigned, id, sig };
}

/** True if the event's id matches its contents and its signature matches its key. */
export async function verifyEvent(ev) {
  try {
    if (!ev || typeof ev.k !== 'string' || typeof ev.sig !== 'string') return false;
    const text = body(ev);
    if ((await sha256Hex(text)).slice(0, 24) !== ev.id) return false;
    return await subtle.verify(SIGN, await importPub(ev.k), unb64u(ev.sig), enc.encode(text));
  } catch {
    return false;
  }
}

// ---------- Keeping this phone's key (IndexedDB holds the non-exportable key safely) ----------

function idbOnce(dbName, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
    req.onerror = () => { clearTimeout(timer); reject(req.error); };
    req.onblocked = () => { clearTimeout(timer); reject(new Error('blocked')); };
  });
}

/** Opening the key store can hang on some Safari versions; a second try usually works. Never hang the app. */
async function idb(dbName) {
  try { return await idbOnce(dbName, 3000); } catch { return idbOnce(dbName, 4000); }
}

/** This phone's identity, created on first use. `profile` lets one browser act as several phones in testing. */
export async function loadIdentity(profile = '') {
  const name = `gc-keys${profile ? '-' + profile : ''}`;
  try {
    const db = await idb(name);
    const get = () => new Promise((res, rej) => {
      const r = db.transaction('keys').objectStore('keys').get('me');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const saved = await get();
    if (saved && saved.privateKey && saved.pub) return { ...saved, kid: await keyId(saved.pub) };
    const id = await newIdentity();
    await new Promise((res, rej) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').put({ privateKey: id.privateKey, pub: id.pub }, 'me');
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    return id;
  } catch {
    // Private browsing or storage blocked: works for this visit only.
    const id = await newIdentity();
    return { ...id, temporary: true };
  }
}
