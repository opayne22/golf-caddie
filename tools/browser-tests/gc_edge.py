"""Edge cases for the cleaned-up screens: empty / junk saved data, old saved bags, no GPS, a course with no slope data,
Tournament mode and a 320 px screen. Real clicks on the real app. Run: tools/browser-tests/run.sh edge"""
import sys, time, json; sys.path.insert(0, sys.argv[1]); from cdp import B
b = B(); URL = "http://localhost:8000/?relay=local"
res = []
def check(name, cond, detail=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + ("" if cond else "   -> " + str(detail)))
S = lambda e: b.js("(()=>{const S=__caddie.S;return " + e + "})()")
def click(sel, wait=.35):
    ok = b.js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return false;e.click();return true}})()"); time.sleep(wait); return ok
def visible(sel): return b.js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});return !!e&&e.offsetParent!==null&&e.getBoundingClientRect().height>0}})()")
def text(): return b.js("document.querySelector('#view').innerText")
def junk_words():
    t = text()
    return [w for w in ("NaN", "undefined", "Infinity", "[object", "null") if w in t]
def overflow():
    """Elements whose text/content sticks out past the screen edge, and sideways page scroll."""
    return b.js("""(()=>{const W=document.documentElement.clientWidth,out=[];
      if(document.documentElement.scrollWidth>W+1)out.push('page scrolls sideways '+document.documentElement.scrollWidth+'>'+W);
      document.querySelectorAll('#view *').forEach(e=>{const r=e.getBoundingClientRect();if(r.width===0||r.height===0)return;
        if(e.closest('.gm-wrap,.green-wrap,.leaflet-container,svg,canvas'))return;
        if(r.right>W+1||r.left<-1)out.push((e.className||e.tagName)+' '+Math.round(r.left)+'..'+Math.round(r.right))});
      return [...new Set(out)].slice(0,6)})()""")
def raw_set(k, v): b.js(f"localStorage.setItem({json.dumps('gc.' + k)}, {json.dumps(v)})")
def fresh(ls=None, raw=None, course=False, gps=None):
    b.nav(URL, .6); b.js("localStorage.clear()")
    for k, v in (ls or {}).items(): raw_set(k, json.dumps(v))
    for k, v in (raw or {}).items(): raw_set(k, v)
    if gps is not None: b.cmd("Emulation.setGeolocationOverride", latitude=gps[0], longitude=gps[1], accuracy=5)
    b.errors.clear(); b.nav(URL, 1.4)
    if course: click("[data-act=open-builtin][data-id=raintree-north]", 1.6)
def tab(v): click(f".tab[data-view={v}]", .5)
def clean(name):
    check(name + ": no JS errors", not b.errors, b.errors[:2]); check(name + ": no NaN / undefined / null on screen", not junk_words(), junk_words())

# ---------- no GPS (permission denied) ----------
try: b.cmd("Browser.setPermission", permission={"name": "geolocation"}, setting="denied")
except Exception as e: print("permission:", e)
b.size(375, 812)
fresh({}, course=True)
check("no GPS: Play screen loads with the hole and a position message", visible(".hole-head, .hole-header, .card.hero") and S("!!S.course"))
check("no GPS: Mark shot row does not crash on tap", (click(".markbar [data-act=mark-shot]"), True)[1] and not b.errors, b.errors[:2])
clean("no GPS Play")
click("[data-act=mode][data-v=green]", .8)
check("no GPS: Green & putt opens", visible(".read-hero, .read, .green-big, .gm-wrap"), text()[:120])
clean("no GPS Green & putt")
tab("bag"); clean("no GPS My Bag")

# ---------- GPS on Raintree for the rest ----------
try: b.cmd("Browser.setPermission", permission={"name": "geolocation"}, setting="granted")
except Exception as e: print("grant:", e)
b.nav(URL, .6); b.js("localStorage.clear()")
b.nav(URL, 1.4); click("[data-act=open-builtin][data-id=raintree-north]", 1.6)
g = S("S.course.holes[0].green.center"); CID = S("S.course.id")
POS = (g[0] - 150 * 0.9144 / 111320.0, g[1])

# ---------- all clubs off ----------
alloff = [{"id": i, "name": n, "carry": 150, "on": False} for i, n in [("dr", "Driver"), ("7i", "7 Iron"), ("pw", "Pitching Wedge")]]
fresh({"bag": alloff}, course=True, gps=POS); time.sleep(1.2)
check("all clubs off: Play offers 'Add your clubs' instead of a pick", "Add your clubs" in text(), text()[:200])
check("all clubs off: Play shows no club name in the pick area", count := (b.js("document.querySelectorAll('.club .club-name').length") == 0))
click(".markbar [data-fold-toggle=mark].mark-club")
chips = b.js("document.querySelectorAll('.mark-clubs .club-chip').length")
check("all clubs off: Mark shot chooser opens without crashing (chips: %s)" % chips, not b.errors, b.errors[:2])
click(".markbar [data-act=mark-shot]")
check("all clubs off: Mark shot tap does not crash", not b.errors, b.errors[:2])
clean("all clubs off Play")
tab("bag"); check("all clubs off: My Bag shows the 'turn on a club' warning", "Turn on at least one club" in text())
clean("all clubs off My Bag")
tab("play"); click("[data-act=mode][data-v=green]", .8); clean("all clubs off Green & putt")

# ---------- bad distances ----------
bad = [{"id": "dr", "name": "Driver", "carry": "", "on": True}, {"id": "3w", "name": "3 Wood", "carry": 0, "on": True},
       {"id": "7i", "name": "7 Iron", "carry": -40, "on": True}, {"id": "8i", "name": "8 Iron", "carry": "abc", "on": True},
       {"id": "9i", "name": "9 Iron", "carry": None, "on": True}, {"id": "pw", "name": "Pitching Wedge", "carry": 1e9, "on": True},
       {"id": "gw", "name": "Gap Wedge", "carry": "110", "on": "yes"}]
fresh({"bag": bad}, course=True, gps=POS); time.sleep(1.2)
carries = S("S.bag.map(c=>c.carry)")
check("bad distances: every club ends up with a real positive number", all(isinstance(c, (int, float)) and c > 0 for c in carries), carries)
check("bad distances: blank, 0, -40 and 'abc' fall back to the typical distance", S("[S.bag.find(c=>c.id=='dr').carry,S.bag.find(c=>c.id=='3w').carry,S.bag.find(c=>c.id=='7i').carry,S.bag.find(c=>c.id=='8i').carry]") == [220, 200, 145, 135], S("S.bag.map(c=>c.id+':'+c.carry).join(' ')"))
check("bad distances: a text number '110' is read as 110, and a non-true/false 'on' falls back", S("S.bag.find(c=>c.id=='gw').carry") == 110 and S("typeof S.bag.find(c=>c.id=='gw').on") == "boolean")
print("INFO  pw carry after load:", S("S.bag.find(c=>c.id=='pw').carry"))
clean("bad distances Play"); tab("bag"); clean("bad distances My Bag")
check("bad distances: My Bag overflow", not overflow(), overflow())

# ---------- the oldest saved bag (first build: 13 clubs, no 3i/4i) ----------
old = [{"id": i, "name": n, "carry": c, "on": o} for i, n, c, o in [("dr", "Driver", 220, True), ("3w", "3 Wood", 200, True), ("5w", "5 Wood", 185, False),
       ("4h", "4 Hybrid", 175, True), ("5i", "5 Iron", 165, True), ("6i", "6 Iron", 155, True), ("7i", "7 Iron", 145, True), ("8i", "8 Iron", 135, True),
       ("9i", "9 Iron", 125, True), ("pw", "Pitching Wedge", 113, True), ("gw", "Gap Wedge", 100, True), ("sw", "Sand Wedge", 85, True), ("lw", "Lob Wedge", 65, False)]]
old[7]["carry"] = 139  # the player's own number
fresh({"bag": old}, course=True, gps=POS); time.sleep(1.2)
check("oldest bag: 15 clubs now, 3i and 4i present and OFF, own 8 Iron (139) kept", S("S.bag.length") == 15 and S("S.bag.find(c=>c.id=='3i').on") is False and S("S.bag.find(c=>c.id=='4i').on") is False and S("S.bag.find(c=>c.id=='8i').carry") == 139)
check("oldest bag: Play still picks a club", S("!!document.querySelector('.club .club-name')") if False else b.js("!!document.querySelector('.club .club-name')"))
clean("oldest bag Play"); tab("bag"); clean("oldest bag My Bag")
# oldest of all: bag saved as a plain list of names/numbers, or an object
for label, junk in [("list of numbers", [150, 140, 130]), ("object keyed by id", {"dr": 230, "7i": 150}), ("empty list", []), ("string", "abc"), ("number", 5), ("list of nulls", [None, 3, "x"])]:
    fresh({"bag": junk}, course=True, gps=POS); time.sleep(.8)
    check(f"saved bag is a {label}: falls back to the standard bag, no crash", S("S.bag.length") == 15 and S("S.bag.filter(c=>c.on).length") == 11 and not b.errors, b.errors[:2])

# ---------- corrupt JSON in bag / pins / marks / shots ----------
fresh(raw={"bag": "{not json", "pins." + CID: "][", "mark": "{{{", "shots": "oops", "round": "nope", "settings": "{", "card": "x", "rounds": "{", "recent": "<<"}, course=True, gps=POS); time.sleep(1.2)
check("corrupt JSON everywhere: app loads and Play works", S("!!S.course") and visible(".card.hero"), text()[:150])
check("corrupt JSON: standard bag is used", S("S.bag.length") == 15)
clean("corrupt JSON Play"); tab("bag"); clean("corrupt JSON My Bag")
tab("play"); click("[data-act=mode][data-v=green]", .8); clean("corrupt JSON Green & putt")
# valid JSON but the wrong shape
fresh({"pins." + CID: [1, 2], "mark": 5, "shots": [1], "round": 7, "settings": "hi", "card": 3, "rounds": {"a": 1}, "recent": {"a": 1}}, course=True, gps=POS); time.sleep(1.2)
check("wrong-shape JSON (pins list, mark 5, shots list, recent object…): app loads", S("!!S.course") and not b.errors, b.errors[:3])
clean("wrong-shape JSON Play")
fresh({"pins." + CID: {"day": "2000-1-1", "spots": {"0": "x"}}}, course=True, gps=POS)
check("stale/junk pin entry is ignored", S("Object.keys(S.pins).length") == 0 and not b.errors, b.errors[:2])
fresh({"pins." + CID: {"day": time.strftime("%Y-") + str(int(time.strftime("%m"))) + "-" + str(int(time.strftime("%d"))), "spots": {"0": [None, 3], "1": "x", "2": [1, 2, 3], "abc": [35.1, -80.9]}}}, course=True, gps=POS)
check("junk pin spots for today are skipped without a crash", not b.errors, b.errors[:2])
clean("junk pins Play")

# ---------- demo course: not Raintree, no GPS, no slope data ----------
fresh({})
click("[data-act=demo]", 2.5)
check("demo: Play loads", S("!!S.course && S.demo"))
click("[data-act=mode][data-v=green]", .9)
check("demo: Green & putt opens without a crash", not b.errors, b.errors[:2]); clean("demo Green & putt")
print("INFO  demo green screen:", text()[:260].replace("\n", " | "))
check("demo: Green & putt says it is distance only (no slope map) and shows no slope key", "no slope map" in text().lower() and not visible(".slope-key"))
tab("bag"); clean("demo My Bag")

# ---------- Tournament mode ----------
fresh({"settings": {"tournament": True, "onboarded": True}}, course=True, gps=POS); time.sleep(1.2)
t = text().lower().replace("wind, slope and clubs are hidden", "")  # the Rule 4.3 badge itself names them
bad_w = [w for w in ("plays like", "wind", "uphill", "downhill", "slope", "aim ", "club-name") if w in t]
check("tournament Play: distance only (no plays-like, wind, slope, aim)", not bad_w and visible(".hero .big"), bad_w)
check("tournament Play: no club pick line", b.js("document.querySelectorAll('.club .club-name').length") == 0)
click(".markbar .mark-club"); check("tournament Play: Mark shot row works", not b.errors, b.errors[:2])
clean("tournament Play")
click("[data-act=mode][data-v=green]", .8)
t = text().lower() + " " + b.js("[...document.querySelectorAll('#view [aria-label]')].map(e=>e.getAttribute('aria-label')).join(' ')").lower()
bad_w = [w for w in ("slope", "aim", "break", "uphill", "downhill", "steep", "flat") if w in t]
check("tournament Green & putt: distance only", not bad_w and not visible(".slope-key"), bad_w)
clean("tournament Green & putt")

# ---------- 320 px wide, light and dark ----------
for dark in (False, True):
    b.size(320, 640, dark=dark); tag = "320 " + ("dark" if dark else "light")
    fresh({"bag": old}, course=True, gps=POS); time.sleep(1.3)
    o = overflow(); check(tag + ": Play has nothing sticking out", not o, o)
    b.shot(f"{sys.argv[1]}/edge-play-320{'-dark' if dark else ''}.png", full=True)
    click("[data-act=mode][data-v=green]", .9)
    o = overflow(); check(tag + ": Green & putt has nothing sticking out", not o, o)
    click("[data-fold-toggle=putt-more]"); o = overflow(); check(tag + ": Green & putt details open: nothing sticking out", not o, o)
    b.shot(f"{sys.argv[1]}/edge-green-320{'-dark' if dark else ''}.png", full=True)
    tab("bag"); click("[data-fold-toggle='club-7i']"); click("[data-fold-toggle='bag-more']")
    o = overflow(); check(tag + ": My Bag (club open, off clubs open) has nothing sticking out", not o, o)
    cut = b.js("[...document.querySelectorAll('.club-nm')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent.trim())")
    check(tag + ": no club name is cut off with '...' on My Bag", not cut, cut)
    b.shot(f"{sys.argv[1]}/edge-bag-320{'-dark' if dark else ''}.png", full=True)
    check(tag + ": no JS errors", not b.errors, b.errors[:2])

check("no JavaScript errors at the very end", not b.errors, b.errors)
print(f"{sum(res)} / {len(res)} passed")
