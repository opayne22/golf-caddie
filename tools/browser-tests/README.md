# Browser tests (end to end)

These drive real Chrome (headless) through the app like a person would. They need Python with `websocket-client` (`pip install websocket-client`) and Google Chrome.

1. Serve the app: `python3 tools/browser-tests/serve.py ~/Documents/"Golf Caddie"` (a test server that doesn't drop connections when several "phones" load at once).
2. Start Chrome: `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=9333 --user-data-dir=/tmp/gc-chrome about:blank &`
3. Run: `python3 tools/browser-tests/gc_e2e.py tools/browser-tests` (4 phones, one live game: 29 checks) and `python3 tools/browser-tests/gc_solo.py tools/browser-tests` (scorecard, stats, handicap, Free vs Pro: 29 checks). Screenshots land in this folder.

Easiest is `tools/browser-tests/run.sh` (starts everything for you). Extra modes: `e2e`, `solo`, `learn` (Mark shot / pins wiring), `bagui` (taps through My Bag, Mark shot, the pin picker and Green & putt, and checks every tap target is 44 px or more: 46 checks), and `screens [scene,scene|all]` (screenshots `ui2-<scene>-<size>.png` of those screens and their edge cases at 320/375/430 px and desktop, light and dark).

Games use `?relay=local` here, so nothing goes to the public relay.
