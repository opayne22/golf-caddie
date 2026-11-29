"""Screenshots of My Bag, the edit view, Green & putt, the pin picker and Play with Mark shot, plus the edge cases
(all clubs off, a club with no distance, an old saved bag, no learned shots, no GPS, no pin, no slope data).
Files land in this folder as ui2-<scene>-<size>.png. Run: tools/browser-tests/run.sh screens [scene,scene|all]"""
import sys, time, json; sys.path.insert(0, sys.argv[1]); from cdp import B
D = sys.argv[1] + "/"
WANT = sys.argv[2] if len(sys.argv) > 2 else "all"
b = B()
URL = "http://localhost:8000/?relay=local"
SIZES = [(320, 640, False, True, "320"), (375, 812, False, True, "375"), (430, 932, False, True, "430"), (375, 812, True, True, "375-dark"),
         (430, 932, True, True, "430-dark"), (1280, 900, False, False, "desk"), (1280, 900, True, False, "desk-dark")]
M_PER_DEG = 111320.0; YD = 0.9144
try: b.cmd("Browser.grantPermissions", permissions=["geolocation"])
except Exception as e: print("grant:", e)

def click(sel, wait=.4):
    ok = b.js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(!e)return false;e.click();return true}})()")
    time.sleep(wait); return ok
def act(name, **data):
    sets = "".join(f"e.dataset.{k}={json.dumps(str(v))};" for k, v in data.items())
    b.js(f"(()=>{{const e=document.createElement('button');e.dataset.act='{name}';{sets}document.body.appendChild(e);e.click();e.remove();}})()")
    time.sleep(.35)
S = lambda e: b.js("(()=>{const S=__caddie.S;return " + e + "})()")
def gps(dn_yd, acc=5.0):
    """Phone dn_yd yards north of hole 1's green middle (negative = short of it); None = no GPS at all."""
    if dn_yd is None:
        b.cmd("Emulation.setGeolocationOverride"); return
    g = S("S.course.holes[0].green.center")
    lat = g[0] + dn_yd * YD / M_PER_DEG
    b.cmd("Emulation.setGeolocationOverride", latitude=lat, longitude=g[1], accuracy=acc)
    b.wait(f"(()=>{{const p=__caddie.S.gps.pos;return p&&Math.abs(p[0]-({lat}))<1e-7}})()", 8); time.sleep(.3)

def fresh(ls=None, course=None, geo=True):
    """Clean phone (optionally with saved items), optionally opened on Raintree North / the demo."""
    b.nav(URL, .6); b.js("localStorage.clear()")
    for k, v in (ls or {}).items(): b.js(f"localStorage.setItem({json.dumps('gc.' + k)}, {json.dumps(json.dumps(v))})")
    if geo: b.cmd("Emulation.setGeolocationOverride", latitude=35.1, longitude=-80.9, accuracy=5)
    else: b.cmd("Emulation.setGeolocationOverride")
    b.nav(URL, 1.4)
    if course == "rt": click("[data-act=open-builtin][data-id=raintree-north]", 1.6)
    if course == "demo": click("[data-act=demo]", 1.8)
def tab(v): click(f".tab[data-view={v}]", .5)
def scroll_to(sel, block="start"):
    b.js(f"(()=>{{const e=document.querySelector({json.dumps(sel)});if(e)e.scrollIntoView({{block:{json.dumps(block)}}});window.scrollBy(0,-60);document.querySelector('#toast').classList.remove('show')}})()"); time.sleep(.5)

OLD_BAG = [{"id": i, "name": n, "carry": c, "on": True} for i, n, c in [("dr", "Driver", 230), ("3w", "3 Wood", 205), ("5w", "5 Wood", 190), ("4h", "4 Hybrid", 178),
           ("5i", "5 Iron", 168), ("6i", "6 Iron", 158), ("7i", "7 Iron", 148), ("8i", "8 Iron", 138), ("9i", "9 Iron", 128),
           ("pw", "Pitching Wedge", 115), ("gw", "Gap Wedge", 102), ("sw", "Sand Wedge", 88), ("lw", "Lob Wedge", 66)]]
def shots_ls():
    t = int(time.time() * 1000)
    mk = lambda ys: [{"yd": y, "at": t - i * 3600_000 * 5} for i, y in enumerate(ys)]
    return {"7i": mk([152, 149, 155, 151, 158, 147, 153, 150]), "5i": mk([171, 166]), "pw": mk([121, 119, 123]), "dr": mk([238, 241, 229, 236])}

SCENES = {}
def scene(f): SCENES[f.__name__[2:]] = f; return f

# ---------- My Bag ----------
@scene
def s_bag(): fresh(); tab("bag")
@scene
def s_bag_edit(): fresh(); tab("bag"); click("[data-fold-toggle='club-7i']"); scroll_to("[data-fold-toggle='club-7i']")
@scene
def s_bag_learned(): fresh({"shots": shots_ls()}); tab("bag")
@scene
def s_bag_learned_edit(): fresh({"shots": shots_ls()}); tab("bag"); click("[data-fold-toggle='club-7i']"); scroll_to("[data-fold-toggle='club-7i']")
@scene
def s_bag_notinbag_open(): fresh(); tab("bag"); click("[data-fold-toggle='bag-more']"); scroll_to("[data-fold-toggle='bag-more']")
@scene
def s_bag_old(): fresh({"bag": OLD_BAG}); tab("bag"); click("[data-fold-toggle='bag-more']"); scroll_to("[data-fold-toggle='bag-more']")
@scene
def s_bag_alloff():
    fresh({"bag": [{**c, "on": False} for c in OLD_BAG]}); tab("bag")
@scene
def s_bag_zero():
    fresh(); tab("bag")
    b.js("(()=>{const S=__caddie.S;S.bag=S.bag.map(c=>c.id==='7i'?{...c,carry:0}:c.id==='8i'?{...c,carry:''}:c);__caddie.render()})()"); time.sleep(.3)
    scroll_to("[data-id='7i']", "center")

# ---------- Play: pin picker, Mark shot ----------
def play(gdn=-150, ls=None): fresh(ls, "rt"); gps(gdn)
@scene
def s_play(): play()
@scene
def s_pin_none(): play(); scroll_to(".pin-card")
@scene
def s_pin_set():
    play()
    b.js("""(()=>{const w=document.querySelector('.green-wrap[data-act=green-tap]');const r=w.getBoundingClientRect();
      const e=new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*0.58,clientY:r.top+r.height*0.40});w.dispatchEvent(e)})()"""); time.sleep(.5)
    scroll_to(".pin-card")
@scene
def s_mark_idle(): play(); scroll_to(".markbar", "center")
@scene
def s_mark_chooser(): play(); click("[data-fold-toggle='mark']"); scroll_to(".markbar", "center")
@scene
def s_mark_open():
    play(); act("mark-shot"); gps(-92); scroll_to(".markbar", "center")
@scene
def s_mark_open_chooser():
    play(); act("mark-shot"); gps(-92); click("[data-fold-toggle='mark']"); scroll_to(".markbar", "center")
@scene
def s_mark_nogps(): fresh(None, "rt", geo=False); time.sleep(1.2); scroll_to(".markbar", "center")
@scene
def s_mark_weakgps(): play(); gps(-150, acc=40); scroll_to(".markbar", "center")
@scene
def s_mark_free():
    fresh({"settings": {"previewPlan": "free"}}, "rt"); gps(-150); scroll_to(".markbar", "center")
@scene
def s_mark_tourney():
    fresh({"settings": {"tournament": True}}, "rt"); gps(-150); scroll_to(".markbar", "center")
@scene
def s_mark_demo(): fresh(None, "demo"); scroll_to(".pin-card")

# ---------- Green & putt ----------
@scene
def s_green(): play(-5); click("[data-act=mode][data-v=green]", .8)
@scene
def s_green_noball(): play(-150); click("[data-act=mode][data-v=green]", .8)
@scene
def s_green_pin():  # pin placed by tapping; ball on gps
    play(-20); click("[data-act=mode][data-v=green]", .8)
@scene
def s_green_tourney():
    fresh({"settings": {"tournament": True}}, "rt"); gps(-5); click("[data-act=mode][data-v=green]", .8)
@scene
def s_green_noslope():
    fresh(None, "demo"); click("[data-act=mode][data-v=green]", .8)
    b.js("(()=>{const S=__caddie.S,g=S.course.holes[S.holeIdx].green.center;S.putt.ball=[g[0]-0.00005,g[1]+0.00003];S.putt.src='tap';__caddie.render()})()"); time.sleep(.5)

order = list(SCENES) if WANT == "all" else WANT.split(",")
for name in order:
    for w, h, dark, m, tag in SIZES:
        if tag == "320" and name not in ("bag_learned_edit", "green", "mark_open_chooser", "pin_set", "green_noball"): continue
        if tag.startswith("desk") and name not in ("bag", "bag_edit", "bag_learned_edit", "green", "pin_set", "mark_open", "mark_chooser"): continue
        b.size(w, h, m=m, dark=dark)
        try:
            SCENES[name]()
        except Exception as e:
            print("SCENE FAILED", name, tag, str(e)[:200]); continue
        p = f"{D}ui2-{name}-{tag}.png"; b.shot(p)
    print("done", name)
print("errors:", b.errors[:5])
