import sys, json, time, urllib.request
sys.path.insert(0, sys.argv[1]); from cdp import B
S = sys.argv[1] + "/"
BASE = "http://localhost:8000/"
results = []
RETRIES = []
def check(label, cond, detail=""): results.append(("PASS" if cond else "FAIL", label, "" if cond else str(detail)[:200]))

def phone(profile, extra=""):
    # Each phone gets its own window, so headless Chrome treats every phone as visible (background tabs get put to sleep).
    import websocket as W
    bw = W.create_connection(json.load(urllib.request.urlopen("http://127.0.0.1:9333/json/version"))["webSocketDebuggerUrl"])
    bw.send(json.dumps({"id": 1, "method": "Target.createTarget", "params": {"url": "about:blank", "newWindow": True, "background": False}}))
    tid = json.loads(bw.recv())["result"]["targetId"]; bw.close()
    t = next(x for x in json.load(urllib.request.urlopen("http://127.0.0.1:9333/json")) if x["id"] == tid)
    b = B.__new__(B)
    import websocket
    b.ws = websocket.create_connection(t["webSocketDebuggerUrl"], timeout=60); b.i = 0; b.errors = []; b.tid = t["id"]
    b.cmd("Page.enable"); b.cmd("Runtime.enable"); b.cmd("Network.enable"); b.cmd("Network.setCacheDisabled", cacheDisabled=True)
    b.size(390, 844)
    front(b)
    url = f"{BASE}?profile={profile}&relay=local{extra}"
    b.nav(url, 1)
    if not b.wait("typeof window.__caddie === 'object' && !!window.__caddie.games.identity", 12):
        RETRIES.append(profile); b.cmd("Page.reload"); time.sleep(1); b.wait("typeof window.__caddie === 'object' && !!window.__caddie.games.identity", 15)
    time.sleep(.8)
    b.js("window.confirm = () => true")
    return b

G = "window.__caddie.games"
def front(b):
    # Headless Chrome puts background tabs to sleep; bring this "phone" to the front before using it.
    if getattr(b, "tid", None): urllib.request.urlopen(f"http://127.0.0.1:9333/json/activate/{b.tid}").read()
    try: b.cmd("Page.setWebLifecycleState", state="active")
    except Exception: pass
def tab(b, v): front(b); b.js(f"document.querySelector('.tab[data-view={v}]').click()"); time.sleep(.3)
def act(b, sel): front(b); b.js(f"document.querySelector({json.dumps(sel)}).click()"); time.sleep(.35)
def view(b): front(b); return b.js("document.querySelector('#view').innerText")

# fresh shared relay + profiles
first = B(); first.nav(BASE, 1); first.js("Object.keys(localStorage).filter(k=>k.startsWith('gc')).forEach(k=>localStorage.removeItem(k))")

A = phone("a")
# ---------------- create a game on phone A ----------------
tab(A, "games"); act(A, "[data-act=g-new]")
A.js("""const d = window.__caddie.games.draft; d.name='Saturday skins'; d.players=[{name:'Owen',hcp:'',card:1,team:''},{name:'Gus',hcp:'',card:1,team:''},{name:'Dave',hcp:'',card:2,team:''}]; d.skinsOn=true; d.skinsPer=2; d.nassauOn=true; d.nassauPer=5;""")
act(A, "[data-act=g-create]"); time.sleep(1.5)
code = A.js(f"{G}.session?.gameId")
check("phone A created a game", bool(code), code)
check("…and lands on its Score tab", A.js(f"{G}.tab") == "score")

Bp = phone("b", f"#join={code}"); time.sleep(1)
act(Bp, "[data-act=g-claim][data-seat=p2]"); time.sleep(.5)
check("phone B joined by link and took Gus", Bp.js(f"{G}.session.mySeat") == "p2")
Cp = phone("c", f"#join={code}"); time.sleep(1)
act(Cp, "[data-act=g-claim][data-seat=p3]"); time.sleep(.5)
check("phone C joined and took Dave", Cp.js(f"{G}.session.mySeat") == "p3")

# ---------------- scores flow in live ----------------
# A scores Owen 3 (birdie) and Gus 4 on hole 1. Owen's stepper: par 4 → 3.
A.js("document.querySelector('[data-act=g-step][data-seat=p1][data-d=\"-1\"]').click()"); time.sleep(.2)
A.js("document.querySelector('[data-act=g-step][data-seat=p2][data-d=\"1\"]').click(); document.querySelector('[data-act=g-step][data-seat=p2][data-d=\"-1\"]').click()"); time.sleep(.2)
t0 = time.time(); act(A, "[data-act=g-save]")
act(Cp, "[data-act=g-save]")  # Dave par on hole 1
act(Bp, "[data-act=g-tab][data-v=live]")
data = Bp.wait(f"!!({G}.session.state.scores.p1[1] && {G}.session.state.scores.p2[1] && {G}.session.state.scores.p3[1])", 8)
check(f"phone B received all 3 hole-1 scores (in {time.time()-t0:.1f}s, incl. test-tab wake-up)", data)
ok = Bp.wait("document.querySelectorAll('.lv tbody tr').length === 3 && [...document.querySelectorAll('.lv tbody tr')].every(tr => tr.querySelectorAll('.lv-s').length >= 1)", 3)
check("…and its Live grid shows them without a refresh", ok, Bp.js("[...document.querySelectorAll('.lv tbody tr')].map(t=>t.innerText.replace(/\s+/g,' ').slice(0,40)).join(' | ')"))
# Live latency with both phones awake: phone A saves hole 2 for Owen, phone B's grid updates.
front(Bp); t1 = time.time()
A.js(f"{G}.hole = 2"); A.js("window.__caddie.render()"); act(A, "[data-act=g-save]")
front(Bp)
fast = Bp.wait(f"!!{G}.session.state.scores.p1[2] && [...document.querySelectorAll('.lv tbody tr')].some(tr => tr.innerText.includes('Owen') && tr.querySelectorAll('.lv-s').length >= 2)", 5)
check(f"a new score shows on another phone's grid in {time.time()-t1:.1f}s", fast)
check("…and the new cell flashes", Bp.js("!!document.querySelector('.lv td.fresh')"))
check("leader (Owen, birdie) is on top with −1", Bp.js("document.querySelector('.lv tbody tr .lv-name').textContent") == "Owen" and Bp.js("document.querySelector('.lv tbody tr td.c3').textContent") == "-1")
check("birdie is drawn as a circle", Bp.js("!!document.querySelector('.lv .lv-s.birdie')"))
check("grid has 18 holes + Out/In/Tot", Bp.js("document.querySelectorAll('.lv-hole th').length") == 3 + 18 + 3)
Bp.shot(S + "gc-live-phone.png")

# ---------------- lost connection ----------------
Cp.js(f"{G}.relay.setOffline(true)"); time.sleep(.3)
act(Cp, "[data-act=g-save]")  # Dave hole 2 while offline
check("phone C offline: score saved on the phone, waiting to send", Cp.js(f"{G}.session.pending") >= 1)
act(Cp, "[data-act=g-tab][data-v=live]")
check("phone C's Live tab says there's no connection", "No connection" in view(Cp))
Cp.shot(S + "gc-live-offline.png")
time.sleep(.8)
check("phone A doesn't have Dave's hole 2 yet (missing score shows empty)", A.js(f"{G}.session.state.scores.p3[2]") is None)
Cp.js(f"{G}.relay.setOffline(false)"); Cp.js(f"{G}.session.flush()")
arrived = A.wait(f"{G}.session.state.scores.p3[2]?.s === 4", 10)
check("back online: Dave's hole 2 reaches phone A on its own", arrived)
check("…and phone C's outbox is empty", Cp.wait(f"{G}.session.pending === 0", 5))

# ---------------- late joiner ----------------
act(A, "[data-act=g-tab][data-v=more]")
A.js("const f=document.querySelector('form[data-act=g-add]'); f.name.value='Eve'; f.card.value='2'; f.requestSubmit()"); time.sleep(1)
D = phone("d", f"#join={code}"); time.sleep(1)
eve = D.js(f"Object.values({G}.session.state.seats).find(p=>p.name==='Eve')?.seat")
check("organizer added Eve mid-round; a 4th phone sees her", bool(eve))
act(D, f"[data-act=g-claim][data-seat={eve}]"); time.sleep(.4)
check("…the late joiner got the whole game so far (Dave's 2 holes)", D.js(f"Object.keys({G}.session.state.scores.p3).length") == 2)
act(D, "[data-act=g-save]")
check("Eve's first score shows on phone B's grid", Bp.wait("[...document.querySelectorAll('.lv tbody tr')].some(tr => tr.innerText.includes('Eve') && tr.querySelector('.lv-s'))", 6))

# ---------------- leaving mid-round ----------------
act(Cp, "[data-act=g-tab][data-v=score]")
act(Cp, "[data-act=g-wd]"); time.sleep(.6)
check("Dave withdrew from his own phone", Cp.js(f"!!{G}.session.state.seats.p3.wd"))
wd_row = Bp.wait("[...document.querySelectorAll('.lv tbody tr.wd')].some(tr => tr.innerText.includes('Dave') && tr.innerText.includes('WD'))", 6)
check("phone B's grid moves Dave to the bottom as WD", wd_row and Bp.js("[...document.querySelectorAll('.lv tbody tr')].at(-1).innerText.includes('Dave')"))
check("after withdrawing, phone C switches to the Live board", Cp.js(f"{G}.tab") == "live")
act(Cp, "[data-act=g-tab][data-v=score]")
check("…and its Score tab says he withdrew", "withdrew" in view(Cp))

# ---------------- money tab with Nassau ----------------
act(Bp, "[data-act=g-tab][data-v=money]")
mv = view(Bp)
check("Money tab shows Nassau (front, back, overall) and skins", "Nassau" in mv and "Front 9" in mv and "Skins" in mv, mv[:200])
Bp.shot(S + "gc-money-phone.png", full=True)

# ---------------- Play tab ↔ game link ----------------
tab(A, "play"); A.js("document.querySelector('[data-act=open-builtin]').click()"); time.sleep(1.5)
A.js("window.__caddie.gotoHole(2)"); time.sleep(.3)  # hole 3
check("Play tab score box says the score also goes to the live game", "Also goes to" in A.js("document.querySelector('.scorebox').innerText"))
A.js("document.querySelector('[data-act=sc-step][data-d=\"-1\"]').click()"); time.sleep(.2)
par3 = A.js("window.__caddie.S.course.holes[2].par")
act(A, "[data-act=sc-save]")
got = Bp.wait(f"{G}.session.state.scores.p1[3]?.s === {par3 - 1}", 6)
check("a score saved on the Play tab lands in the live game on another phone", got)
check("…Play moved on to hole 4", A.js("window.__caddie.S.holeIdx") == 3)
tab(A, "games"); act(A, "[data-act=g-tab][data-v=score]")
A.js(f"{G}.hole = 4"); A.js("window.__caddie.render()"); time.sleep(.2)
act(A, "[data-act=g-save]")
check("a score entered on the Games tab for yourself lands on your Play scorecard", A.js("window.__caddie.S.card?.holes?.[4]?.s") is not None)

errs = {n: p.errors for n, p in [("A", A), ("B", Bp), ("C", Cp), ("D", D)] if p.errors}
check("no JavaScript errors on any phone", not errs, errs)
print("page loads that needed a retry (test browser):", RETRIES)
for r in results: print(*r)
print(sum(r[0] == "PASS" for r in results), "/", len(results), "passed")
