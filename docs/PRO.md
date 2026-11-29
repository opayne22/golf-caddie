# Toward a paid app: 18 Birdies features, Caddie Pro, and what's next

Written 2026-11-28 on branch `pro-features`. Nothing here is live yet.

## 1. What 18 Birdies members use most

From 18 Birdies' own help center and App Store listing, plus reviews (sources at the bottom). 18 Birdies doesn't publish usage numbers, so "most used" is based on what's free (the reason people download it) and what Premium is sold on.

| 18 Birdies feature | Free or Premium there | Our app | Why |
|---|---|---|---|
| GPS rangefinder (front, middle, back) | Free | ✅ Already had it. **Free here too** | The #1 reason people open a golf app |
| Digital scorecard (score, putts, fairways, penalties) | Free | ✅ **New:** a score box on the Play tab | 18 Birdies' core habit: you score while you use the GPS |
| Round history + basic stats | Free | ✅ **New:** Stats tab | Keeps people coming back after the round |
| Handicap tracking | Free | ✅ **New:** World Handicap System math (unofficial) | Golfers care about this number more than any other stat |
| Side games (skins, Nassau, match play, wolf, Vegas…) | Free | ✅ Had skins, Stableford, junk, pot. **New:** Nassau and withdrawals | Nassau is the most common money game after skins |
| Live group scoring / leaderboards | Free | ✅ Had it. **New:** ScoreLynx-style Live grid | Asked for, and it's what makes a group adopt the app together |
| Plays-like distances + club recommendations | **Premium** | ✅ Already had it. **Pro here** | Same line 18 Birdies draws |
| Green slopes / putting help | Premium | ✅ Raintree only. **Pro** | Unique: real 1 m lidar slope maps |
| Advanced stats (trends, strokes gained) | Premium | ✅ **New:** trends, scoring by par, scrambling, 3-putts, biggest leak. **Pro** | Simple strokes-gained-style insights without shot tracking |
| Shot tracking (mark each shot by GPS) | Free (manual), Premium (auto) | ❌ Not yet | Next on the list (see below). It's the biggest piece left |
| Apple Watch app | Free/Premium | ❌ | Needs Xcode and a native app |
| AI swing analysis, lessons, social feed, tee times | Mixed | ❌ Skipped | Not caddie features, and each is a business of its own |

**Picked:** scorecard, stats, handicap, Nassau, live grid, and a Free/Pro split. Each one either makes people open the app every round (scorecard, handicap) or gives groups a reason to all install it (live grid, money games).

## 2. Free vs Caddie Pro

| | Free forever | Caddie Pro: $4.99/mo or $29.99/yr, 14-day trial |
|---|---|---|
| GPS front/middle/back | ✅ | ✅ |
| Scorecard, history, basic stats, handicap estimate | ✅ | ✅ |
| Live group games up to 8 players: stroke, Stableford, skins | ✅ | ✅ |
| Plays-like yards (wind, slope, temperature, altitude) | | ✅ |
| Club pick and aim tips | | ✅ |
| Green slope maps, putt reads, walk-your-putt | | ✅ |
| Pro stats (trends, scoring by par, scrambling, leaks) | | ✅ |
| Money games: Nassau, junk, pot, settle-up | | ✅ |
| 🔒 Locked tournament mode | | ✅ |
| Events over 8 players | | ✅ |

**Why this price:** 18 Birdies Premium is $99.99/yr (help center) or $19.99/mo. $29.99/yr is under a third of that, and still about $2.50 a month, which beats most golfers' per-round coffee. Treat it as a starting guess to test, not a final number.

**How the code is set up for a paywall:** `js/plan.js` lists every feature and its plan. Screens ask `can('playsLike')` and so on before showing anything Pro. Today `PAYWALL_ON = false`, so everyone gets everything as a free beta. To charge later: set it to `true` and connect a purchase (App Store in-app purchase if it becomes a native app, or Stripe on the web) that calls `setPurchased(true)`. **Stats → Caddie Pro and plans → Test the paywall** lets you see the app as a Free or Pro user right now.

## 3. The Live scorecard (ScoreLynx-style)

Everyone in one grid: players down the side (sorted by position, with ▲▼ movement), holes across with Out/In/Total, par row, birdie circles and bogey squares, handicap-stroke dots, and the current hole highlighted. Scores flash green as they arrive. The left columns stay put while you scroll holes.
⚠️ ScoreLynxPro doesn't publish screenshots in text form and its old website is gone, so this layout follows the standard live-scorecard layout their App Store listing describes. Send screenshots if you want it closer.

Edge cases handled and tested:
- **Missing scores:** empty cells, totals in grey italic until a nine is complete.
- **Joining mid-round:** the organizer adds a player any time in a friendly game; their phone gets the whole game so far.
- **Leaving mid-round:** new **Withdraw** (the player or the organizer). Their scores stay, they show as WD at the bottom, skins and Nassau carry on without them, they can't win the pot, and their unsigned card no longer blocks "money final".
- **Lost connection:** a banner on Live, scores queue on the phone, and they send on their own when the signal returns.

## 4. What's left before it's sellable (in order)

1. **Play it.** A real round at Raintree with 2–3 friends on the live grid (the only test I can't do).
2. **Sticky score button** on Play, so you don't scroll past the green picture to reach the score box on long holes.
3. **Shot tracking** (tap "mark ball" at each shot → real club distances that feed My Bag). It's 18 Birdies' biggest free feature we don't have.
4. **Accounts + cloud backup** (rounds live only on the phone today; a lost phone loses history). Needs a backend: Supabase or Firebase have free tiers. **Costs money at scale, so ask Owen first.**
5. **Payments:** a web app can take Stripe. An App Store app needs Apple's $99/yr developer account and in-app purchase (Apple takes 15% under the Small Business Program).
6. **More courses with full data** (pars, stroke index, rating/slope). Downloaded courses have no rating/slope; the app asks for them at round end or marks the handicap "estimated".
7. **Official handicap:** an official index needs a golf association (USGA/GHIN). The app's index is clearly labeled unofficial.
8. **Native app / Apple Watch** (Xcode): push notifications, lock-screen live scores, a watch app.

Sources: 18 Birdies help center ["What's included with Premium"](https://help.18birdies.com/article/661-whats-included-with-18birdies-premium) and ["How much does it cost?"](https://help.18birdies.com/article/96-where-can-i-download-the-app-and-how-much-does-it-cost); [App Store listing](https://apps.apple.com/us/app/-/id892700751); [Golf Monthly review](https://www.golfmonthly.com/reviews/gps/18birdies-app-review-is-this-the-best-free-golf-gps-app); [ScoreLynxPro App Store listing](https://apps.apple.com/us/app/scorelynxpro/id1552917844).
