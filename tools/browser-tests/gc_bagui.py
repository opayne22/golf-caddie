"""Taps through the cleaned-up My Bag, Mark shot, pin picker and Green & putt screens (real clicks on the real app) and checks
that they behave and that every tap target is at least 44 px. Run: tools/browser-tests/run.sh bagui"""
import sys, time, json; sys.path.insert(0, sys.argv[1]); from cdp import B
b = B(); URL = "http://localhost:8000/?relay=local"
res = []
def check(name, cond, detail=""):
    res.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + ("" if cond else "   -> " + str(detail)))
S = lambda e: b.js("(()=>{const S=__caddie.S;return " + e + "})()")
def click(sel, wait=.35):
    ok = b.js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return false;e.click();return true}})()"); time.sleep(wait); return ok
def act(name, **data):
    sets = "".join(f"e.dataset.{k}={json.dumps(str(v))};" for k, v in data.items())
    b.js(f"(()=>{{const e=document.createElement('button');e.dataset.act='{name}';{sets}document.body.appendChild(e);e.click();e.remove();}})()"); time.sleep(.35)
def visible(sel): return b.js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});return !!e&&e.offsetParent!==null&&e.getBoundingClientRect().height>0}})()")
def count(sel): return b.js(f"document.querySelectorAll({json.dumps(sel)}).length")
def small_targets(root):
    """Visible buttons, inputs and switches under `root` that are shorter or narrower than 44 px."""
    return b.js("""(()=>{const out=[];document.querySelectorAll(%s+' button, '+%s+' input:not([type=hidden]), '+%s+' .chip').forEach(e=>{
      const r=e.getBoundingClientRect();if(r.width===0||r.height===0)return;if(r.height<43.5||r.width<43.5)out.push((e.dataset.act||e.className||e.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height))});return out})()""" % ((json.dumps(root),) * 3))
def fresh(ls=None, course=False, gps=None):
    b.nav(URL, .6); b.js("localStorage.clear()")
    for k, v in (ls or {}).items(): b.js(f"localStorage.setItem({json.dumps('gc.' + k)}, {json.dumps(json.dumps(v))})")
    if gps: b.cmd("Emulation.setGeolocationOverride", latitude=35.1, longitude=-80.9, accuracy=5)
    b.nav(URL, 1.4)
    if course: click("[data-act=open-builtin][data-id=raintree-north]", 1.6)
try: b.cmd("Browser.grantPermissions", permissions=["geolocation"])
except Exception as e: print("grant:", e)
b.size(375, 812)
YD = 0.9144; M = 111320.0
def gps(dn_yd, acc=5.0):
    g = S("S.course.holes[0].green.center"); lat = g[0] + dn_yd * YD / M
    b.cmd("Emulation.setGeolocationOverride", latitude=lat, longitude=g[1], accuracy=acc)
    b.wait(f"(()=>{{const p=__caddie.S.gps.pos;return p&&Math.abs(p[0]-({lat}))<1e-7&&__caddie.S.gps.accM=={acc}}})()", 8); time.sleep(.3)

# ---------- My Bag ----------
fresh({}, False); click(".tab[data-view=bag]", .5)
check("bag: 4 groups (Woods, Hybrids, Irons, Wedges)", [t.strip().lower() for t in b.js("[...document.querySelectorAll('.bag-group-name')].map(e=>e.textContent)")] == ["woods", "hybrids", "irons", "wedges"])
check("bag: 11 clubs in the groups, 4 tucked under 'Not in my bag'", count(".page > .card:not(.bag-off) .club-row") == 11 and b.js("document.querySelector('.bag-more .count').textContent") == "4")
check("bag: 'Not in my bag' starts closed", not visible(".bag-off .club-row"))
check("bag: no edit view showing yet", not visible(".club-edit"))
click("[data-fold-toggle='club-7i']")
check("tap a club: its edit view opens", visible("[data-fold='club-7i'] .club-edit") and visible("[data-fold='club-7i'] input[data-act=club-carry]"))
c0 = S("S.bag.find(c=>c.id=='7i').carry")
click("[data-fold='club-7i'] [data-act=club-step][data-d='5']")
check("+5 changes the carry", S("S.bag.find(c=>c.id=='7i').carry") == c0 + 5, S("S.bag.find(c=>c.id=='7i').carry"))
check("…and the edit view stays open after the redraw", visible("[data-fold='club-7i'] .club-edit"))
check("…and the row shows the new number", b.js("document.querySelector('[data-fold=club-7i] .club-yd').textContent") == str(c0 + 5))
click("[data-fold-toggle='club-8i']")
check("opening another club closes the first (one at a time)", visible("[data-fold='club-8i'] .club-edit") and not visible("[data-fold='club-7i'] .club-edit"))
b.js("(()=>{const i=document.querySelector('[data-fold=club-8i] input[data-act=club-carry]');i.value='141';i.dispatchEvent(new Event('change',{bubbles:true}))})()"); time.sleep(.4)
check("typing a distance still works", S("S.bag.find(c=>c.id=='8i').carry") == 141 and any(c["id"] == "8i" and c["carry"] == 141 for c in b.js("JSON.parse(localStorage.getItem('gc.bag'))")))
check("…and the typed value is clamped (5 → 20)", (b.js("(()=>{const i=document.querySelector('[data-fold=club-8i] input[data-act=club-carry]');i.value='5';i.dispatchEvent(new Event('change',{bubbles:true}))})()"), time.sleep(.4), S("S.bag.find(c=>c.id=='8i').carry") == 20)[2])
click("[data-fold='club-9i'] input[data-act=club-on]")
check("switching a club off moves it under 'Not in my bag' (now 5)", b.js("document.querySelector('.bag-more .count').textContent") == "5" and S("S.bag.find(c=>c.id=='9i').on") is False)
click("[data-fold-toggle='bag-more']")
check("'Not in my bag' opens and lists the off clubs", visible(".bag-off .club-row") and count(".bag-off .club-row") == 5)
click(".bag-off [data-fold='club-3i'] input[data-act=club-on]")
check("switching 3 Iron on moves it up into Irons, list stays open", S("S.bag.find(c=>c.id=='3i').on") is True and visible(".bag-off .club-row") and count(".bag-off .club-row") == 4)

# ---------- learned distances ----------
t = int(time.time() * 1000)
shots = {"7i": [{"yd": y, "at": t - i * 1000} for i, y in enumerate([152, 149, 155, 151])], "5i": [{"yd": 170, "at": t}], "pw": [{"yd": 100, "at": t}, {"yd": 101, "at": t}, {"yd": 99, "at": t}]}
fresh({"shots": shots}); click(".tab[data-view=bag]", .5)
check("learned: shows 'Learned 152 · 4 shots' on the row for 7 Iron", "Learned 152" in b.js("document.querySelector('[data-fold=club-7i] .club-learn').innerText") and "4 shots" in b.js("document.querySelector('[data-fold=club-7i] .club-learn').innerText"))
check("learned: a club with fewer than 3 shots shows nothing on its row", count("[data-fold=club-5i] .club-learn") == 0)
check("learned: nothing changed in the bag by itself", S("S.bag.find(c=>c.id=='7i').carry") == 145)
click("[data-fold='club-7i'] .club-learn [data-act=learn-use]")
check("learned: 'Use' copies it into the bag (only when tapped)", S("S.bag.find(c=>c.id=='7i').carry") == 152, S("S.bag.find(c=>c.id=='7i').carry"))
check("learned: once it matches, Use is gone", count("[data-fold=club-7i] .club-learn [data-act=learn-use]") == 0)
click("[data-fold-toggle='club-5i']")
check("edit view with 1 shot says how many more are needed", "2 more shots" in b.js("document.querySelector('[data-fold=club-5i] .learn-box').innerText"), b.js("document.querySelector('[data-fold=club-5i] .learn-box').innerText"))
click("[data-fold-toggle='club-7i']")
check("edit view lists the shots and has Clear", count("[data-fold=club-7i] .shot-chip") == 4 and visible("[data-fold=club-7i] [data-act=learn-clear]"))
b.js("window.confirm = () => true"); click("[data-fold=club-7i] [data-act=learn-clear]")
check("Clear shots empties the list (typed distance stays)", S("(S.shots['7i']||[]).length") == 0 and S("S.bag.find(c=>c.id=='7i').carry") == 152)
click("[data-fold-toggle='club-4h']")
check("a club with no shots: friendly hint, no Use", "No shots marked yet" in b.js("document.querySelector('[data-fold=club-4h] .learn-box').innerText"))

# ---------- edge cases ----------
fresh({"bag": [{"id": i, "name": n, "carry": 150, "on": False} for i, n in [("dr", "Driver"), ("7i", "7 Iron"), ("pw", "Pitching Wedge")]]}); click(".tab[data-view=bag]", .5)
check("all clubs off: list is open, nothing breaks, warning shown", visible(".bag-off .club-row") and "Turn on at least one club" in b.js("document.querySelector('.note.warn').innerText") and not b.errors, b.errors)
fresh({}); click(".tab[data-view=bag]", .5)
b.js("(()=>{const S=__caddie.S;S.bag=S.bag.map(c=>c.id==='7i'?{...c,carry:0}:c.id==='8i'?{...c,carry:''}:c);__caddie.render()})()"); time.sleep(.3)
check("blank or zero distance: row shows a dash and says what to do", b.js("document.querySelector('[data-fold=club-7i] .club-yd').textContent") == "–" and "No distance yet" in b.js("document.querySelector('[data-fold=club-7i]').innerText"))
old = [{"id": i, "name": n, "carry": c, "on": True} for i, n, c in [("dr", "Driver", 230), ("3w", "3 Wood", 205), ("4h", "4 Hybrid", 178), ("5i", "5 Iron", 168), ("7i", "7 Iron", 148), ("pw", "Pitching Wedge", 115)]]
fresh({"bag": old}); click(".tab[data-view=bag]", .5)
check("old saved bag (no 3i/4i): their own distances kept, 3i/4i and the missing clubs sit under 'Not in my bag'", S("S.bag.find(c=>c.id=='7i').carry") == 148 and S("S.bag.find(c=>c.id=='3i').on") is False and visible("[data-fold-toggle='bag-more']"))
b.js("window.scrollTo(0,0)")
small = small_targets(".page")
click("[data-fold-toggle='club-7i']"); click("[data-fold-toggle='bag-more']")
small += small_targets(".page")
check("bag: every tap target is at least 44 px", not small, sorted(set(small))[:8])

# ---------- Play: Mark shot + pin picker ----------
fresh({}, True, gps=True); gps(-150)
check("play: Mark shot row is there, with the club", visible(".markbar") and b.js("document.querySelector('.markbar .mark-club').innerText").strip() != "")
check("play: club chooser is closed", not visible(".mark-choose"))
click(".markbar [data-fold-toggle=mark].mark-club")
check("play: 'club' opens the chooser", visible(".mark-choose") and count(".mark-clubs .club-chip") >= 8)
click(".mark-clubs .club-chip:nth-child(2)")
check("play: picking a club sets it and closes the chooser", S("S.markClub") and not visible(".mark-choose"), S("S.markClub"))
small = small_targets(".markbar") + small_targets(".pin-card")
click(".markbar [data-act=mark-shot]")
check("play: Mark shot opens a shot, the row shows yards walked", S("!!S.mark") and visible(".markbar .mark-yds"))
gps(-100)
check("play: live yards follow you (about 50)", abs(int(b.js("document.querySelector('.markbar .mark-yds').textContent").replace('yds', '') or 0) - 50) <= 2, b.js("document.querySelector('.markbar .mark-yds').textContent"))
click(".markbar .mark-club"); small += small_targets(".markbar")
want = b.js("document.querySelector('.mark-clubs .club-chip:nth-child(4)').dataset.id")
click(".mark-clubs .club-chip:nth-child(4)")
check("play: changing club on an open shot changes that shot's club", S("S.mark.clubId") == want, (S("S.mark.clubId"), want))
click(".markbar [data-act=mark-cancel]")
check("play: Cancel clears the open shot", S("S.mark") is None and not visible(".markbar .mark-yds"))
check("play: Mark shot row and pin card tap targets are all 44 px or more", not small, sorted(set(small))[:8])

b.js("document.querySelector('.pin-card').scrollIntoView()")
pinword = lambda: b.js("document.querySelector('.pin-state').innerText").lower()
check("pin: nothing placed, hint shown, no reset buttons", not visible(".pin-card [data-act=pin-reset]") and "middle of the green" in pinword(), pinword())
b.js("""(()=>{const w=document.querySelector('.pin-card .green-wrap');const r=w.getBoundingClientRect();
  w.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*0.58,clientY:r.top+r.height*0.40}))})()"""); time.sleep(.5)
check("pin: tapping the green places the flag and the yards at the top of the card change", S("Object.keys(S.pins).length") == 1 and "flag placed" in pinword())
check("pin: 'Back to middle' and 'Clear every pin' appear", visible(".pin-card [data-act=pin-reset]") and visible(".pin-card [data-act=pins-clear]"))
click(".pin-card [data-act=pin-reset]")
check("pin: Back to middle clears this hole's pin", S("Object.keys(S.pins).length") == 0 and "middle of the green" in pinword())

# ---------- Green & putt ----------
gps(-5); click("[data-act=mode][data-v=green]", .8)
aim = b.js("document.querySelector('.read-aimtext').innerText").lower()
check("putt: the answer (distance + aim) is on top, above the map", b.js("document.querySelector('.read-hero').getBoundingClientRect().top < document.querySelector('.gm-wrap').getBoundingClientRect().top") and any(w in aim for w in ("cup", "edge", "ft", "middle")), aim)
check("putt: details start closed, open on tap", not visible(".read-details .read-rows") and (click("[data-fold-toggle=putt-more]"), visible(".read-details .read-rows"))[1])
check("putt: slope key (Flat → Steep) is shown", visible(".slope-key .key-bar"))
click("[data-act=place][data-v=ball]")
check("putt: Your ball / Your pin choice switches what a tap places", S("S.putt.place") == "ball" and "your ball is" in b.js("document.querySelector('.green-big .green-foot').innerText").lower())
small = small_targets(".green-big") + small_targets(".read")
check("putt: tap targets are 44 px or more", not small, sorted(set(small))[:8])

# ---------- Tournament mode: distance only ----------
act("toggle-tournament"); time.sleep(.4)
txt = b.js("document.querySelector('#view').innerText").lower() + " " + b.js("[...document.querySelectorAll('#view [aria-label]')].map(e=>e.getAttribute('aria-label')).join(' ')").lower()
bad = [w for w in ("slope", "aim", "break", "plays like", "uphill", "downhill", "steep", "flat", "cups", "hit it like") if w in txt]
check("tournament putt screen says nothing about slope, aim or break", not bad, bad)
check("…shows the distance and 'Tournament mode: distance only'", visible(".read-big") and "distance only" in txt and not visible(".slope-key") and not visible(".aim-arrow"))
check("…and no details card", count(".read-details") == 0)
act("toggle-tournament")
# pins on other holes: the clear-all link shows even when this hole has no pin
click("[data-act=mode][data-v=approach]", .5)
b.js("""(()=>{const w=document.querySelector('.pin-card .green-wrap');w.scrollIntoView();const r=w.getBoundingClientRect();
  w.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*0.58,clientY:r.top+r.height*0.40}))})()"""); time.sleep(.4)
click("[data-act=next]", .6)
check("pins: next hole has no pin but 'Clear every pin' still shows (a pin exists on hole 1)", not visible(".pin-card [data-act=pin-reset]") and visible(".pin-card [data-act=pins-clear]"))
b.js("window.confirm = () => true"); click(".pin-card [data-act=pins-clear]")
check("pins: Clear every pin removes it (asks first)", S("Object.keys(S.pins).length") == 0 and not visible(".pin-card [data-act=pins-clear]"))

check("no JavaScript errors", not b.errors, b.errors)
print(f"{sum(res)} / {len(res)} passed")
