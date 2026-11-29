#!/bin/bash
# One command for every check: starts a local server and headless Chrome, runs the self-checks (and optionally
# the browser tests), prints the results, and cleans up. Used by the Tester and UI/UX mods.
#   tools/browser-tests/run.sh            → all self-checks (tests/all.html), prints {"pass":…, "fail":…}
#   tools/browser-tests/run.sh e2e        → + 4-phone live game test (29 checks)
#   tools/browser-tests/run.sh solo       → + scorecard/stats/paywall test (29 checks, writes screenshots here)
#   tools/browser-tests/run.sh shots URL  → screenshots of one page at 375, 430 (light + dark) and desktop
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
VENV="$HERE/.venv"; PORT=8000; DBG=9333
[ -x "$VENV/bin/python3" ] || { python3 -m venv "$VENV" && "$VENV/bin/pip" -q install websocket-client >/dev/null; }
PROF="$(mktemp -d)"
cleanup() { kill $SRV $CHR 2>/dev/null || true; wait $SRV $CHR 2>/dev/null || true; sleep .5; rm -rf "$PROF" 2>/dev/null || true; }
trap cleanup EXIT
lsof -ti :$PORT >/dev/null 2>&1 && { echo "Port $PORT is busy (another server?). Stop it first."; exit 1; }
python3 "$HERE/serve.py" "$ROOT" >/dev/null 2>&1 & SRV=$!
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --remote-debugging-port=$DBG --user-data-dir="$PROF" --window-size=430,932 about:blank >/dev/null 2>&1 & CHR=$!
for i in $(seq 1 30); do curl -s "http://127.0.0.1:$DBG/json/version" >/dev/null 2>&1 && curl -s "http://localhost:$PORT/" >/dev/null 2>&1 && break; sleep .3; done
"$VENV/bin/python3" - "$HERE" <<'PY'
import sys, json, time; sys.path.insert(0, sys.argv[1]); from cdp import B
b = B(); b.nav("http://localhost:8000/tests/all.html?nc=%d" % time.time(), 1)
r = b.wait("window.__all", 90)
print(json.dumps(r if r else {"error": "self-checks did not finish in 90 s"}))
PY
case "${1:-}" in
  e2e)  "$VENV/bin/python3" "$HERE/gc_e2e.py" "$HERE" | tail -32 ;;
  solo) "$VENV/bin/python3" "$HERE/gc_solo.py" "$HERE" | tail -32 ;;
  ui)   "$VENV/bin/python3" "$HERE/gc_ui.py" "$HERE" | tail -32 ;;
  learn) "$VENV/bin/python3" "$HERE/gc_learn.py" "$HERE" | tail -40 ;;
  bagui) "$VENV/bin/python3" "$HERE/gc_bagui.py" "$HERE" | tail -60 ;;
  edge) "$VENV/bin/python3" "$HERE/gc_edge.py" "$HERE" | tail -120 ;;
  screens) "$VENV/bin/python3" "$HERE/gc_screens.py" "$HERE" "${2:-all}" ;;
  shots)
    "$VENV/bin/python3" - "$HERE" "${2:-http://localhost:8000/}" <<'PY'
import sys, time; sys.path.insert(0, sys.argv[1]); from cdp import B
b = B(); url = sys.argv[2]
for w, h, dark, m in [(375, 812, False, True), (430, 932, False, True), (375, 812, True, True), (430, 932, True, True), (1280, 900, False, False)]:
    b.size(w, h, m=m, dark=dark); b.nav(url, 2.5)
    name = f"{sys.argv[1]}/shot-{w}{'-dark' if dark else ''}.png"; b.shot(name); print(name)
print("errors:", b.errors)
PY
  ;;
esac
