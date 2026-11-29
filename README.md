# Golf Caddie

A phone app that works like a pocket caddie. On every hole it shows:

- **Yards to the flag**, plus the front, middle and back of the green
- **Wind** speed and direction, drawn as an arrow relative to your shot
- **Slope**: how far uphill or downhill the green is
- **"Plays like" distance**: the yards adjusted for wind, slope, temperature and altitude
- **The club to hit**, picked from *your* carry distances
- **An aim tip**: where to aim in a crosswind, and which way to curve it
- **Tournament mode**: distance only, so it follows the Rules of Golf (Rule 4.3)

**Live app:** https://opayne22.github.io/golf-caddie/ · self-checks: https://opayne22.github.io/golf-caddie/tests/

**New: Raintree home club.** North and South are built in, with real scorecards, a slope map and putt read for every green, and walk-your-putt in feet. See [docs/RAINTREE.md](docs/RAINTREE.md).

**Claude team:** type `/chief <what you want>` in Claude Code inside this folder. A Chief in Command hands the work to specialist mods (research, UI, engine, courses, tester, debugger, reviewer, release, docs). See [.claude/README.md](.claude/README.md).

**New look (Nov 29): Raintree club colors, cleaner screens.** Burgundy and cream with Oswald and Lato, the same as Raintree's own site (`fonts/LICENSE.md`). The satellite hole photos were removed (they looked rough); the Map sheet stays for setting up unmapped holes and tap-to-measure.

**New (Nov 29): cleaner My Bag and Green & putt, 3 and 4 Iron, saved pins, Mark shot.** My Bag is a simple list (tap a club to change it), with 3 Iron and 4 Iron added (off until you switch them on). Green & putt puts the answer (distance and aim) on top, with a simple Your ball / Your pin switch. Pins you tap are kept for the day on every hole. **Mark shot** on Play learns how far you really hit each club: tap Mark shot where you hit, then "My ball is here" where it stopped; after 3 shots My Bag offers your real number (it never changes the bag on its own).

**New: scorecard, Stats, handicap and Caddie Pro (live since Nov 29).** Keep score under the yardages, see your stats and a handicap estimate, and play money games like Nassau. Live games now show everyone in one ScoreLynx-style grid. Free vs Pro and the plan to sell it: [docs/PRO.md](docs/PRO.md).

**New: Games tab.** Create or join a game with your group and see live scores, skins, junk and who owes who, with a 🔒 Locked mode for cash games and tournaments. Full guide, feature comparison and anti-cheat details: [docs/GAMES.md](docs/GAMES.md).

It's a web app built for iPhone. You open it in Safari, tap **Share › Add to Home Screen**, and it opens full screen like a normal app. It costs nothing to run.
It is **not** an Apple Watch app yet. That needs Xcode (see "What's next").

```
  iPhone (Safari, on Home Screen)           Free data services
 ┌───────────────────────────┐       ┌──────────────────────────────┐
 │ Play · My Bag · Courses   │       │ OpenStreetMap: course maps   │
 │ GPS → yards → plays like  │ ◄───► │ Open-Meteo:   wind, temp     │
 │      → club → aim tip     │       │ USGS:         elevation      │
 │ Saved on phone: bag,      │       │ Esri:         Map sheet      │
 │ courses, today's pins     │       └──────────────────────────────┘
 └───────────────────────────┘
```

---

## Requirements checklist

| # | What you asked for | Status | Notes |
|---|---|---|---|
| 1 | Distance to the flag on every hole | ✅ Done | Tap where the flag is on the green picture; otherwise it measures to the middle. Front, middle and back always show. Holes not on the free map are set up once by tapping the green on the satellite map. |
| 2 | Wind direction | ✅ Done | Live forecast wind, drawn as an arrow relative to your shot ("Into you, from the left"), plus gusts. |
| 3 | Club pick from your own carry per club | ✅ Done | Set your distances once in **My Bag**. Shows a second club when you're between two. |
| 4 | Adjusted for wind | ✅ Done | Headwind +1% per mph, tailwind −0.5% per mph. |
| 5 | Adjusted for slope | ✅ Done | Uses 1-meter USGS elevation (accurate, takes 3–20 s). Shows a rough number first, marked "rough". |
| 6 | Shot shape (ideally) | ✅ Done, rough | Aim tip plus which way to curve it, based on your usual curve (straight / curves left / curves right). The sideways-drift number is an estimate (see Limits). |
| 7 | Temperature and altitude (from the plan) | ✅ Done | |
| 8 | Tournament mode (from the plan) | ✅ Done | One tap at the top of the Play screen, or in My Bag. |
| 9 | Run the iPhone test | ✅ Done in the browser at iPhone sizes · ⏳ on-course test is yours | See "Test results". Playing 9 real holes with it is the one test only you can do. |
| 10 | Polished and simple | ✅ Done | 3 tabs, 3 settings total. One look in light and dark mode. |
| 11 | Easy to manage | ✅ Done | Everything is saved on the phone. No accounts, servers, keys or bills. |
| 12 | **A watch** with a companion phone app | ❌ Not done | ⚠️ This conflicts with building it today: a web app can't run on Apple Watch, and a watch app needs Xcode on a Mac. The phone app is the "companion" half, and its math carries over to a watch version. |

---

## How to use it

1. **Courses tab** → **Courses near me** or search by name → tap your course. It downloads once (2–15 seconds) and then works with no signal.
2. **My Bag tab** → type how far each club **carries in the air**. Switch off clubs you don't carry. Pick your usual shot curve.
3. **Play tab** → walk up to your ball. The big number is the "plays like" distance, and the green button is your club.
   - Tap the green picture where the flag is for exact yards to the pin. It's kept for every hole until the end of the day.
   - Swipe left/right or use the arrows to change holes. Tap "Hole 6" to jump to any hole.
   - Tap **Why 155?** to see every adjustment.
   - **Map** shows the hole on satellite. Tap anywhere to measure from that spot (for example, from the tee before you hit).
4. Playing in a competition? Tap **Tournament** at the top. It shows yards only.

**A hole says "isn't on the map yet"?** Tap **Set up hole N**, then tap that hole's green on the satellite map (yellow shapes are greens the map already knows). It's saved for next time.

**Try it at home:** Courses › **Demo round** pretends you're 150 yards out on every hole of Harry Jones Sr. (Renaissance Park) in Charlotte.

## How to manage it

| You want to… | Do this |
|---|---|
| Change a club distance | My Bag › type the number, or tap − / + |
| Go back to typical distances | My Bag › Reset to typical distances |
| Remove a saved course | Courses › Remove (you can download it again any time) |
| Fix a hole linked to the wrong green | Play › Map › Wrong green? Fix it |
| Update the app after a code change | Change `CACHE_VERSION` in `sw.js` (for example `caddie-v2`) so phones pick up the new files |

There's nothing else to manage: no logins, no database and no monthly costs.

## How to run it

**On your Mac (for testing):** open Terminal and run:

```bash
cd ~/Documents/"Golf Caddie" && python3 -m http.server 8000
```

Then open http://localhost:8000 in Safari or Chrome. GPS on a Mac is rough, so use the Demo round or the map to try things.

**On your iPhone:** it's live at **https://opayne22.github.io/golf-caddie/** (GitHub Pages, free, published from the `first-build` branch of `opayne22/golf-caddie`). iPhones only share GPS with secure `https://` sites, which is why it has to be online. Any change pushed to `first-build` goes live in about a minute.

Other hosting options, for reference:

| Option | Cost | What it takes |
|---|---|---|
| **GitHub Pages** (recommended) | Free | Push this folder to a public GitHub repo, then Settings › Pages › turn on. You get `https://<you>.github.io/golf-caddie/`. The site and the code are public, but nothing private is in them. |
| Netlify | Uses your Netlify credits | Drag the folder onto Netlify. |

Once it's online: open the link in Safari › Share › **Add to Home Screen**. The first time you open a course, allow location ("While Using").

**Run the self-checks:** open `tests/index.html` from the local server above (http://localhost:8000/tests/). It should say **All 130 tests passed**. Games: open `tests/games.html`; it should say **All 110 games tests passed**. Raintree: `tests/raintree.html` → **All 56 Raintree tests passed**.

---

## Test results (2026-11-28)

**Automated:** 130 of 130 checks pass (`tests/index.html`). They cover distance and bearing math, front/back of green, plays-like adjustments (each one adds up), club picks (between clubs, out of range, partial wedge, empty bag), aim tips, error range, reading course maps (a fully mapped course, a greens-only course, the backup map source) and the play-screen numbers (demo spot, tournament mode, headwind, uphill, back pin).

**By hand, in the browser at iPhone sizes:** iPhone SE (320×568), iPhone 13 mini/standard (375×812), iPhone 14/15 (390×844) and Pro Max (430×932), in light and dark mode, plus desktop. No sideways scrolling at any size. Screenshots are in `docs/screenshots/`.

| Tested | Result |
|---|---|
| Demo round: every hole, hole picker, swipe, Why breakdown | ✅ Breakdown adds up (150 + 1 + 5 + 1 − 1 = 156) |
| Tap the pin on the green; tap off the green | ✅ Re-measures to the pin; a tap off the green gets a polite "Tap on the green" |
| Tournament mode on/off | ✅ Hides wind, slope, club and tips; yards stay |
| Live GPS (simulated phone location) | ✅ Off-course → measures from the tee. On course → "GPS ±4 yds", 150 yds (matches an independent check). Walked 30 yds → 120. Weak signal → amber dot, wider ± range |
| Courses near me (Charlotte) | ✅ ~2 s, closest first |
| Search "Renaissance Park Golf", "ballantyne", nonsense, 2 letters | ✅ Right courses found; empty and too-short searches get clear messages |
| Download a fully mapped course (Charles T. Myers) | ✅ 18/18 holes in under 2 s |
| Download a greens-only course (Ballantyne CC) and set up a hole | ✅ 18 holes to set up, 20 greens to tap; a near-miss tap still picks the green; saved |
| Bag: typing, − / +, blank, letters, 9999, 5, clubs out of order | ✅ Bad input reverts or is capped (20–400); "7 iron goes as far as your 6 iron" warning |
| No signal (simulated) | ✅ Saved course opens; wind/slope say "Unavailable · tap to retry"; big number relabels to "Distance"; search says "You're offline" |
| Busy servers (happened for real during testing) | ✅ Falls back to a second source; messages no longer blame your signal |

**Problems found and fixed during testing:** slope always came back "rough" (USGS takes up to 20 s); the green picture collapsed on all screen sizes; map overlays were invisible and the map wasn't framed on the hole; course downloads and "near me" timed out when the free map server was overloaded; the wrong course came up for "Renaissance Park Golf"; the demo jumped back to hole 1 after a reload; messages overwrote each other; the tournament badge over-promised that it was "legal"; tapping outside a pop-up didn't close it.

**Not tested here (needs a real iPhone):** real GPS accuracy on a course, battery drain over 18 holes, Add to Home Screen, and the location permission prompt in Safari.

---

## Limits (be honest with yourself on the course)

- **Rules of thumb, not a launch monitor.** Expect to be right within about a club. The ± number shows the uncertainty from GPS, the pin and gusts. Your own swing adds more.
- **Crosswind drift is an estimate** (~0.8 yd per mph on a 150-yard shot). No solid published figure was found.
- **Wind is a forecast** for the area, measured about 30 ft up. Trees and hills change it.
- **Slope uses USGS lidar** (US only). Elsewhere it uses a rough worldwide grid and says "rough".
- **Course maps come from OpenStreetMap volunteers.** About 30 Charlotte courses are fully mapped; others need the one-time tap setup.
- **Free services have fair-use limits.** Fine for you and friends. A public launch would need paid map, weather and satellite plans.
- **Battery:** GPS runs while the Play screen is open. Lock the phone between shots.

## What's next (your call)

1. **Play 9 holes with it** and note the app's club vs your gut vs what was right. This is the real "iPhone test".
2. ~~Put it online~~ Done 2026-11-28: https://opayne22.github.io/golf-caddie/
3. **Apple Watch version:** free up ~40 GB on your Mac, install Xcode (free, Mac App Store), then the same math becomes a SwiftUI watch + iPhone app.

## Files

| File | What it does |
|---|---|
| `index.html`, `css/app.css` | The page and its look (one set of colors and sizes, light and dark mode) |
| `js/main.js` | Runs the app: screens, taps, GPS, loading data |
| `js/views.js` | What each screen looks like |
| `js/caddie.js` | **The caddie math**: plays-like, club pick, aim tip, typical distances. Change rules of thumb here (`RULES`). |
| `js/round.js` | Puts the numbers together for the hole screen |
| `js/geo.js` | Distance and direction math |
| `js/course.js` | Reads course maps |
| `js/services.js` | Talks to the map, weather and elevation services, with backups |
| `js/green.js`, `js/map.js` | The green picture and the satellite map |
| `js/store.js`, `js/gps.js` | Saving on the phone; following GPS |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen app and offline support |
| `data/demo-osm.json` | The demo course (© OpenStreetMap contributors, ODbL) |
| `js/club.js`, `data/raintree.json` | Built-in home club (Raintree North + South). Rebuilt by `tools/build_raintree.py` |
| `js/greenread.js`, `js/greenmap.js` | Green slope map and putt simulation |
| `js/putt.js`, `js/views-green.js` | Walk-your-putt step counter; green, putt, course-switcher screens |
| `js/game/` | **Games tab**: signing (`crypto.js`), rules and anti-cheat (`engine.js`), scoring and money (`formats.js`), live sync (`sync.js`), screens (`ui.js`) |
| `tests/` | Self-checks (`index.html` caddie, `games.html` games) and the two sample courses they use |

Data: course maps © OpenStreetMap contributors (ODbL). Weather by Open-Meteo (free for non-commercial use). Elevation from USGS 3DEP. Satellite imagery © Esri. Map library: Leaflet 1.9.4.
