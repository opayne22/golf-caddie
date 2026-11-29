"""Learn-my-club-distances and saved-pin check, driven through the real app with a fake GPS (Raintree North, hole 1).
Tests the wiring in js/main.js (Mark, nothing saved by walking or changing hole, junk ignored, use this, clear, reload, pins). Run: tools/browser-tests/run.sh learn"""
import sys, time, json; sys.path.insert(0, sys.argv[1]); from cdp import B
b = B(); URL = "http://localhost:8000/?relay=local"
res = []
def check(name, cond, detail=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + ("" if cond else "   -> " + str(detail)))
def act(name, **data):
    """Click a throwaway button with data-act (goes through the real click handler)."""
    attrs = "".join(f' data-{k}="{v}"' for k, v in data.items())
    b.js(f"(()=>{{const e=document.createElement('button');e.id='tmp-act';e.dataset.act='{name}';{''.join(f'e.dataset.{k}={json.dumps(str(v))};' for k, v in data.items())}document.body.appendChild(e);e.click();e.remove();}})()")
    time.sleep(.35)
S = lambda e: b.js("(()=>{const S=__caddie.S;return " + e + "})()")

M_PER_DEG = 111320.0
def gps(dn_m, acc=5.0):
    """Put the phone dn_m meters north of the hole-1 green middle (negative = short of it)."""
    g = S("S.course.holes[0].green.center")
    lat, lon = g[0] + dn_m / M_PER_DEG, g[1]
    b.cmd("Emulation.setGeolocationOverride", latitude=lat, longitude=lon, accuracy=acc)
    ok = b.wait(f"(()=>{{const p=__caddie.S.gps.pos;return p&&Math.abs(p[0]-({lat}))<1e-7&&__caddie.S.gps.accM=={acc}}})()", 8)
    time.sleep(.2)
    return ok
YD = 0.9144  # meters per yard

b.size(430, 932)
b.nav(URL, 1); b.js("localStorage.clear()")
try: b.cmd("Browser.grantPermissions", permissions=["geolocation"])
except Exception as e: print("grant:", e)
b.cmd("Emulation.setGeolocationOverride", latitude=35.1, longitude=-80.9, accuracy=5)
b.nav(URL, 1.5)
b.js("document.querySelector('[data-act=open-builtin][data-id=raintree-north]').click()"); time.sleep(1.5)
check("round open on Raintree North", S("S.course && S.course.id") and S("S.course.holes.length") >= 9)
S0 = S("S.course.holes[0].green.center")
# tee shot spot: 150 yds short of the green middle
check("fake GPS arrives", gps(-180 * YD))
m = b.js("__caddie.markModel()")
check("markModel: available, GPS ready, nothing open", m["available"] and m["gpsReady"] and m["open"] is None, m)
check("markModel: club defaults to the caddie's pick", m["clubId"] and S("S.pickId") == m["clubId"], m)
club = m["clubId"]
check("markModel lists the bag clubs (no putter)", len(m["clubs"]) == 15, len(m["clubs"]))
carry0 = S(f"S.bag.find(c=>c.id=='{club}').carry")
bag0 = json.dumps(S("S.bag"))

# --- shot 1: mark, walk 140 yds (to 40 yds short of the green), mark again ---
act("mark-shot")
check("Mark opens a shot", S("!!S.mark") and S("S.mark.clubId") == club)
check("…and it is saved on the phone", b.js("!!localStorage.getItem('gc.mark')"))
gps(-40 * YD)
check("markModel.open shows the yards walked so far", abs(b.js("__caddie.markModel().open.yards") - 140) <= 2, b.js("__caddie.markModel().open"))
act("mark-shot")
n = S(f"(S.shots['{club}']||[]).length")
yd = S(f"(S.shots['{club}']||[{{}}]).slice(-1)[0].yd")
check("second Mark ends shot 1: ~140 yds saved", n == 1 and abs(yd - 140) <= 1, (n, yd))
check("a new shot is open", S("!!S.mark"))
check("saved shots are on the phone", b.js(f"(JSON.parse(localStorage.getItem('gc.shots'))['{club}']||[]).length") == 1)

# --- junk: 10 yds, then poor GPS ---
gps(-50 * YD)
act("mark-shot")  # ends the open one: 10 yds walked -> too short, ignored
check("a 10-yd 'shot' is ignored", S(f"S.shots['{club}'].length") == 1)
gps(-60 * YD, acc=30)
before = S("S.mark && S.mark.at")
act("mark-shot")
check("poor GPS (30 m): Mark refused, open shot untouched", S("S.mark && S.mark.at") == before and S(f"S.shots['{club}'].length") == 1)
check("markModel says GPS not ready at 30 m", b.js("__caddie.markModel().gpsReady") is False)
act("mark-cancel")
check("cancel clears the open shot", S("S.mark") is None and not b.js("localStorage.getItem('gc.mark')"))

# --- shots 2 and 3 (130 and 160 yds), then 'use this' ---
for dist in (130, 160):
    gps(-(dist + 40) * YD); act("mark-club", id=club); act("mark-shot")
    gps(-40 * YD); act("mark-shot"); act("mark-cancel")
check("3 shots saved for the club", S(f"S.shots['{club}'].length") == 3, S(f"S.shots['{club}']"))
rows = b.js("(()=>{const c=__caddie.S;return c.shots})()")
learned = round(sum(s["yd"] for s in S(f"S.shots['{club}']")) / 3)
check("bag distance NOT changed by learning", S(f"S.bag.find(c=>c.id=='{club}').carry") == carry0 and json.dumps(S("S.bag")) == bag0)
act("learn-use", id=club)
check(f"'use this' copies the learned {learned} into the bag", S(f"S.bag.find(c=>c.id=='{club}').carry") == learned, S(f"S.bag.find(c=>c.id=='{club}').carry"))
check("…and it is saved in the saved bag", any(c["id"] == club and c["carry"] == learned for c in b.js("JSON.parse(localStorage.getItem('gc.bag'))")))

# --- walking up to the green saves NOTHING (a shot is only saved by tapping Mark where the ball is) ---
gps(-150 * YD); act("mark-club", id=club); act("mark-shot")
for d in (-110, -60, -25, -5, 8):  # several GPS ticks toward and onto the green (the last two are inside 30 m)
    gps(d * YD if d < 0 else d)
time.sleep(.5)
check("walking up to the green: nothing saved (still 3), shot still open", S(f"S.shots['{club}'].length") == 3 and S("!!S.mark"), (S(f"S.shots['{club}'].length"), S("S.mark")))
# changing hole with the shot open cancels it, saves nothing, and says so
def toasts_quiet():
    """Toasts queue up, so wait until the on-screen one has gone before triggering the one under test."""
    quiet = 0
    for _ in range(100):  # quiet = hidden on 3 looks in a row (a queued message can appear a moment after the last one hides)
        quiet = 0 if b.js("document.querySelector('#toast').classList.contains('show')") else quiet + 1
        if quiet >= 3: return
        time.sleep(.3)
toasts_quiet()
b.js("__caddie.gotoHole(1)"); time.sleep(.5)
check("changing hole cancels the open shot (nothing saved, none open, gone from the phone)", S(f"S.shots['{club}'].length") == 3 and S("S.mark") is None and not b.js("localStorage.getItem('gc.mark')"), (S(f"S.shots['{club}'].length"), S("S.mark")))
check("…and a toast says 'Shot not saved'", "Shot not saved" in b.js("document.querySelector('#toast').textContent"), b.js("document.querySelector('#toast').textContent"))
b.js("__caddie.gotoHole(0)"); time.sleep(.4)
check("back on hole 1, still 3 shots", S("S.holeIdx") == 0 and S(f"S.shots['{club}'].length") == 3)
# changing hole with NO open shot says nothing about a shot
toasts_quiet()
b.js("__caddie.gotoHole(1)"); time.sleep(.4)
check("changing hole with nothing open: no 'Shot not saved' toast", not b.js("(()=>{const t=document.querySelector('#toast');return t.classList.contains('show')&&t.textContent.includes('Shot not saved')})()"))  # the text stays in the box after it hides, so look at whether it is shown
b.js("__caddie.gotoHole(0)"); time.sleep(.4)

# --- a GPS fix with no accuracy number: refused, and the message never says NaN ---
toasts_quiet()
b.js("__caddie.S.gps = {...__caddie.S.gps, accM: undefined}"); act("mark-shot")
t = b.js("document.querySelector('#toast').textContent")
check("GPS with no accuracy: Mark refused, no 'NaN' in the message", S("S.mark") is None and "NaN" not in t and "GPS" in t, t)
gps(-150 * YD)

# --- a mark that is still open survives a reload ---
gps(-120 * YD); act("mark-club", id=club); act("mark-shot")
b.nav(URL, 2.0)
check("reload: shots kept", S(f"(S.shots['{club}']||[]).length") == 3)
check("reload: the open shot is kept (same course)", S("!!S.mark") and S("S.mark.holeIdx") == 0)
check("reload: bag value kept", S(f"S.bag.find(c=>c.id=='{club}').carry") == learned)

# --- tournament mode: logging allowed, pick untouched ---
act("toggle-tournament")
check("tournament mode on: no club pick (distance only)", S("S.settings.tournament") and S("S.pickId") is None)
gps(-40 * YD); act("mark-shot")  # open shot began 120 yds short: 80 yds
check("tournament: Mark still logs the shot (80 yds)", S(f"S.shots['{club}'].length") == 4 and S(f"S.shots['{club}'].slice(-1)[0].yd") in (79, 80, 81), S(f"S.shots['{club}']"))
check("tournament: markModel flags it, club follows the last one", b.js("__caddie.markModel().tournament") is True and b.js("__caddie.markModel().open.clubId") == club)
check("tournament: nothing changed the bag", S(f"S.bag.find(c=>c.id=='{club}').carry") == learned)
act("mark-cancel"); act("toggle-tournament")

# --- clear shots (confirm is auto-accepted here) ---
b.js("window.confirm = () => true")
act("learn-clear", id=club)
check("clear shots for a club empties just that club", S(f"S.shots['{club}']") is None)
check("…bag distance stays", S(f"S.bag.find(c=>c.id=='{club}').carry") == learned)

# --- demo: marking is off ---
b.js("localStorage.setItem('gc.round', JSON.stringify({courseId:'demo',holeIdx:0,demo:true}))"); b.nav(URL, 2.5)
check("demo: Mark not available", b.js("__caddie.markModel().available") is False)
act("mark-shot")
check("demo: no shot opened", S("S.mark") is None)

# --- pins ---
b.nav(URL, 0.3); b.js("localStorage.removeItem('gc.round')"); b.nav(URL, 1.2)
b.js("document.querySelector('[data-act=open-builtin][data-id=raintree-north]').click()"); time.sleep(1.5)
gps(-150 * YD)
g = S("S.course.holes[0].green.center"); cid = S("S.course.id")
day = b.js("(()=>{const d=new Date();return `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`})()")
pin = [g[0] + 6 / M_PER_DEG, g[1]]
b.js(f"localStorage.setItem('gc.pins.{cid}', JSON.stringify({{day:'{day}',spots:{{'0':{json.dumps(pin)},'5':[0,0]}}}}))")
b.nav(URL, 2.0)
check("reload: today's pin comes back on the hole", S("S.pins[0]") and abs(S("S.pins[0][0]") - pin[0]) < 1e-9, S("S.pins"))
check("…a pin far from its green is dropped", S("S.pins[5]") is None)
words = lambda: b.js("document.querySelector('#view').innerText").lower()  # the screen shows some labels in capitals
check("Play measures 'to the pin'", "to the pin" in words())
act("pin-reset")
check("reset pin → back to the middle", S("S.pins[0]") is None and "to the middle" in words() and "to the pin" not in words())
check("…and the saved pin is gone from the phone", b.js(f"!(JSON.parse(localStorage.getItem('gc.pins.{cid}')||'{{}}').spots||{{}})[0]"))
g1 = S("S.course.holes[1].green.center")
b.js(f"localStorage.setItem('gc.pins.{cid}', JSON.stringify({{day:'{day}',spots:{{'0':{json.dumps(pin)},'1':{json.dumps([g1[0] + 5 / M_PER_DEG, g1[1]])}}}}}))"); b.nav(URL, 2.0)
check("two pins saved for today come back", S("Object.keys(S.pins).length") == 2, S("S.pins"))
b.js("window.__asked = []; window.confirm = (m) => { window.__asked.push(m); return false; }")  # the page was reloaded: stub again, say No first
act("pins-clear")
check("'Clear every pin' asks first, and No keeps both pins", b.js("window.__asked.length") == 1 and "2 pins" in b.js("window.__asked[0]") and S("Object.keys(S.pins).length") == 2, b.js("window.__asked"))
b.js("window.confirm = () => true")
act("pins-clear")
check("'reset all pins' clears every hole, on screen and on the phone", S("Object.keys(S.pins).length") == 0 and b.js(f"localStorage.getItem('gc.pins.{cid}')") is None)
b.js(f"localStorage.setItem('gc.pins.{cid}', JSON.stringify({{day:'2001-1-1',spots:{{'0':{json.dumps(pin)}}}}}))"); b.nav(URL, 2.0)
check("a pin saved on another day is not used", S("S.pins[0]") is None)

check("no JavaScript errors", not b.errors, b.errors)
print(f"{sum(res)} / {len(res)} passed")
