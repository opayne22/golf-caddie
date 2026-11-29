// Built-in home club data (Raintree North and South), loaded from data/raintree.json.
// Built by tools/build_raintree.py. Other clubs can be added the same way later: one JSON file per club.

let cache = null;
let loading = null;

export async function loadHomeClub() {
  if (cache) return cache;
  if (!loading) {
    loading = fetch('data/raintree.json')
      .then((r) => { if (!r.ok) throw new Error('missing'); return r.json(); })
      .then((d) => { cache = d; return d; })
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}

export const isBuiltin = (id) => typeof id === 'string' && id.startsWith('raintree-');

/** A built-in course in the same shape as downloaded courses (plus par/si/yards/tees per hole). */
export async function builtinCourse(id) {
  const d = await loadHomeClub();
  const c = d.club.courses.find((x) => x.id === id);
  return c ? JSON.parse(JSON.stringify(c)) : null;
}

/** The 1-meter height map for a green, if this club has one. */
export function greenData(greenId) {
  return cache?.greens?.[greenId] || null;
}

export function homeClubSync() { return cache; }
