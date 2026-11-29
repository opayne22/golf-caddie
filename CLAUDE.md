# Golf Caddie: notes for Claude

Owen's free iPhone web app: yards, wind, plays-like, club pick, Raintree green reading, and a Games tab for group scoring. Plain HTML/CSS/JavaScript modules. No build step, no npm, no accounts. Owen is a beginner: explain in plain words.

## Where things are
- `index.html` + `js/` (main.js is the screen, `geo` `caddie` `round` `course` are the math, `greenread` `putt` `club` are Raintree, `js/game/` is Games)
- `data/raintree.json` Raintree North/South (made by `tools/build_raintree.py`; don't hand-edit)
- `js/scorecard.js` your scorecard, stats and handicap math · `js/plan.js` Free vs Pro (paywall off for now) · `js/views-score.js` their screens
- `fonts/` Oswald + Lato (Raintree's fonts, OFL). The satellite hole photos (aerial.js) were removed on Nov 29; don't bring them back without asking Owen.
- `tests/` self-checks. `docs/RAINTREE.md`, `docs/GAMES.md` guides. `README.md` is the full guide for Owen.
- Vault note: `~/Documents/Owen OS/Owen OS/Businesses/Golf Watch/Golf Caddie App.md`

## Branches (there is no `main`)
- `first-build` = **the live site** (GitHub Pages, https://opayne22.github.io/golf-caddie/). Pushing it publishes to the public.
- Do work on a new branch cut from `first-build`. Commit there. **Never push or merge into `first-build` without Owen's OK.** Run `/preflight` first.
- Commits use Owen's GitHub noreply email (already set in this repo). Never his Gmail. The repo is public, so no private info in code.

## The team (mods)
- `/chief <request>` runs the Chief in Command, which hands work to the `caddie-*` mods in `.claude/agents/`. Who owns what: `.claude/README.md`.

## Test before saying done (must pass, show the numbers)
0. Easiest: `tools/browser-tests/run.sh` runs every self-check in headless Chrome and prints one JSON line (`e2e` / `solo` / `shots <url>` for more).
1. Or start the local server: `preview_start` with name `golf-caddie` (or `python3 -m http.server 8000` in the background).
2. Open http://localhost:8000/tests/all.html, wait for the green bar, and read `window.__all` → `{pass, fail, failures}`. All four suites (caddie, games, Raintree, stats & plans) must pass; today that's 514. Easiest: `tools/browser-tests/run.sh` (plus `e2e`, `solo`, `learn`, `bagui`, `edge`, `ui`; see its README).
3. For anything on screen: screenshots at 375 and 430 px wide (phone) and desktop, light and dark.
4. Add a check to the right `tests/*.js` file for every bug you fix.
- Node is **not** installed on this Mac; don't try `node` or `npm`.

## Rules
- Distances and the plays-like math are the product. Never change them without a test showing the before and after.
- Tournament mode must stay distance-only.
- Free data only (OpenStreetMap, Open-Meteo, USGS, Esri imagery, ntfy.sh relay). Ask before adding any service, signup or cost.
- After finishing, update the vault note above (status, decisions, dated) and suggest `/wrap`.
