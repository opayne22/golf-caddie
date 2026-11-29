// Free vs Pro: one place that says which features need Caddie Pro.
// No payments exist yet. PAYWALL_ON = false means everyone gets everything ("free beta"),
// but every Pro feature already asks can('feature') first, so turning the paywall on later is a
// one-line change plus a real purchase flow (App Store / Stripe) that calls setPurchased(true).

export const PAYWALL_ON = false;

export const PRICES = { monthly: 4.99, yearly: 29.99, trialDays: 14 };

/** Every gated feature, with the plan it belongs to and the words shown on the plans screen. */
export const FEATURES = {
  // Free forever: the things people open a golf app for.
  gps:          { plan: 'free', label: 'GPS yards to the front, middle and back of every green' },
  scorecard:    { plan: 'free', label: 'Scorecard with putts, fairways and penalties' },
  history:      { plan: 'free', label: 'Round history and basic stats' },
  handicap:     { plan: 'free', label: 'Handicap index estimate (World Handicap System math)' },
  liveGames:    { plan: 'free', label: 'Live group scoring for up to 8 players: stroke play, Stableford, skins' },
  // Pro: the "caddie" brain, deeper stats, and money games.
  playsLike:    { plan: 'pro', label: 'Plays-like yards: wind, slope, temperature and altitude' },
  clubPick:     { plan: 'pro', label: 'Club pick from your own distances, plus aim tips' },
  greenRead:    { plan: 'pro', label: 'Green slope maps, putt reads and walk-your-putt' },
  proStats:     { plan: 'pro', label: 'Pro stats: trends, scoring by par, scrambling, where you lose strokes' },
  moneyGames:   { plan: 'pro', label: 'Money games: Nassau, junk, entry-fee pot and settle-up' },
  lockedGames:  { plan: 'pro', label: '🔒 Locked tournament mode with signed cards' },
  bigEvents:    { plan: 'pro', label: 'Events with more than 8 players' },
};

export const FREE_PLAYER_LIMIT = 8;

let storeRef = null;
/** main.js passes its store in so this file stays free of storage details (and easy to test). */
export function connectPlan(store) { storeRef = store; }

/**
 * The plan this phone is using right now.
 * previewPlan ('free' | 'pro') is a testing switch on the plans screen, so Owen can see the paywall without paying.
 */
export function currentPlan() {
  const s = storeRef?.settings() || {};
  if (s.previewPlan === 'free' || s.previewPlan === 'pro') return s.previewPlan;
  if (!PAYWALL_ON) return 'pro';
  return s.purchased ? 'pro' : 'free';
}

export const isPro = () => currentPlan() === 'pro';

export function can(feature) {
  const f = FEATURES[feature];
  if (!f) return true;
  return f.plan === 'free' || isPro();
}

/** Called by a future purchase flow. Kept here so nothing else needs to change. */
export function setPurchased(on) { storeRef?.saveSettings({ purchased: !!on }); }
export function setPreview(plan) { storeRef?.saveSettings({ previewPlan: plan === 'free' || plan === 'pro' ? plan : null }); }

export const freeFeatures = () => Object.entries(FEATURES).filter(([, f]) => f.plan === 'free');
export const proFeatures = () => Object.entries(FEATURES).filter(([, f]) => f.plan === 'pro');
