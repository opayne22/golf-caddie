import sys, json, time
sys.path.insert(0, sys.argv[1]); from cdp import B
S = sys.argv[1] + "/"
BASE = "http://localhost:8000/"
R = []
def check(l, c, d=""): R.append(("PASS" if c else "FAIL", l, "" if c else str(d)[:240]))
b = B(); b.size(375, 812)
b.nav(BASE + "?profile=solo&relay=local", 1)
b.js("['gc.rounds','gc.card','gc.round','gc.settings'].forEach(k=>localStorage.removeItem(k))")
# Two finished rounds already in history (90 and 88 at Raintree North, White tees 70.8/127) so the 3rd gives an index.
b.js("""import('/js/scorecard.js').then(R => {
  const pars = [4,4,3,5,4,4,3,5,4,4,4,3,5,4,4,3,5,4];
  const mk = (extra, days) => { let r = R.newRound({ courseId: 'raintree-north', courseName: 'Raintree · North', tee: 'White', pars, rating: 70.8, slope: 127, date: new Date(Date.now() - days*864e5) });
    pars.forEach((p, i) => { r = R.setHole(r, i + 1, { s: p + (i < extra ? 2 : 1) - (i < extra ? 1 : 0), putts: 2, fw: i % 2 ? 'hit' : 'left' }); }); return { ...r, finished: true }; };
  localStorage.setItem('gc.rounds', JSON.stringify([mk(0, 3), mk(0, 10)]));
})""")
b.nav(BASE + "?profile=solo&relay=local", 1.5)
b.js("window.confirm = () => true")
def act(sel): b.js(f"document.querySelector({json.dumps(sel)}).click()"); time.sleep(.25)
def txt(sel="#view"): return b.js(f"document.querySelector({json.dumps(sel)})?.innerText || ''")
act(".tab[data-view=play]"); act("[data-act=open-builtin][data-id=raintree-north]"); time.sleep(1.2)
check("Raintree North opens on hole 1 with the score box", "YOUR SCORE" in txt(".scorebox").upper())
check("strokes start at par", b.js("document.querySelector('.sb-val').textContent") == str(b.js("window.__caddie.S.course.holes[0].par")))
for _ in range(20): act("[data-act=sc-step][data-d='-1']")
check("strokes can't go below 1", b.js("document.querySelector('.sb-val').textContent") == "1")
check("…and putts above the score are disabled", b.js("document.querySelector('[data-act=sc-putts][data-v=\"2\"]').disabled"))
act("[data-act=sc-step][data-d='1']"); act("[data-act=sc-step][data-d='1']"); act("[data-act=sc-step][data-d='1']")
b.shot(S + "gc-play-scorebox-375.png", full=True)

pars = b.js("window.__caddie.S.course.holes.map(h=>h.par)")
plan = [p + (1 if i % 3 == 0 else 0) for i, p in enumerate(pars)]  # bogey every 3rd hole
for i, want in enumerate(plan):
    n = i + 1
    if n == 5:
        act("[data-act=next]"); continue   # skip hole 5 for now (a missing score)
    cur = int(b.js("document.querySelector('.sb-val').textContent"))
    for _ in range(abs(want - cur)): act(f"[data-act=sc-step][data-d='{1 if want > cur else -1}']")
    act("[data-act=sc-putts][data-v='2']")
    if pars[i] > 3: act("[data-act=sc-fw][data-v=hit]" if n % 2 else "[data-act=sc-fw][data-v=right]")
    act("[data-act=sc-save]")
    if n == 6:
        check("saving moves to the next hole", b.js("window.__caddie.S.holeIdx") == 6)
        check("running total shows on the score box", "thru 5" in txt(".scorebox"), txt(".scorebox")[:80])
check("after hole 18 the round summary opens", "Round summary" in txt("#sheet-root"))
act("[data-act=sc-open]")
check("the card shows hole 5 as missing (·)", b.js("[...document.querySelectorAll('.sc-table')][0].querySelectorAll('tbody tr')[1].querySelectorAll('td')[5].innerText.trim()") == "·")
b.shot(S + "gc-card-sheet-375.png")
act("[data-act=sc-goto][data-n='5']"); time.sleep(.3)
check("tapping hole 5 on the card goes back to it", b.js("window.__caddie.S.holeIdx") == 4)
act("[data-act=sc-putts][data-v='2']"); act("[data-act=sc-save]"); time.sleep(.3)
check("saving the missing hole moves on (to 6, already saved)", b.js("window.__caddie.S.holeIdx") == 5)
check("all 18 holes on the card now", b.js("Object.keys(window.__caddie.S.card.holes).length") == 18)
total = sum(plan)
act("[data-act=sc-open]"); act("[data-act=sc-finish]")
fin = txt("#sheet-root")
check(f"summary shows the score ({total})", str(total) in fin, fin[:120])
check("summary shows a differential and the new index", "Score differential" in fin and "→" in fin, fin[-200:])
b.shot(S + "gc-finish-375.png")
act("[data-act=sc-finish-ok]"); time.sleep(.4)
check("saving the round goes to Stats", b.js("window.__caddie.S.view") == "stats")
idx = b.js("document.querySelector('.hcp-card .big').textContent")
# Expected: diffs (113/127)*(score-70.8): 90 → 17.1 (×2), this round → lowest 1 − 2
exp = round(min(17.1, round((113/127)*(total-70.8), 1)) - 2, 1)
check(f"handicap index appears after 3 rounds (expected {exp})", idx.startswith(str(exp)), idx)
st = txt()
check("stats tiles: avg score, putts 36, fairways, greens", all(w in st.upper() for w in ["AVG SCORE", "36", "FAIRWAYS", "GREENS"]))
check("Pro stats show (beta: everything unlocked)", "SCORING BY PAR" in st.upper() and "SCRAMBLING" in st.upper())
check("trend chart is drawn full width", b.js("document.querySelector('svg.trend').getBoundingClientRect().width") > 250)
check("the card is cleared after saving", b.js("window.__caddie.S.card") is None)
b.shot(S + "gc-stats-375.png", full=True)

# ---------------- Free vs Pro ----------------
act("[data-act=go-plans]")
check("plans page shows prices and both lists", "$29.99" in txt() and "Free, forever" in txt() and "Pro adds" in txt())
b.shot(S + "gc-plans-375.png", full=True)
act("[data-act=plan-preview][data-v=free]")
act("[data-act=go-stats]")
check("as Free: Pro stats are replaced by an upgrade card", "Try Caddie Pro" in txt() and "Scoring by par" not in txt())
check("as Free: handicap and basic stats still show", "Handicap index" in txt().title() or "HANDICAP INDEX" in txt().upper())
act(".tab[data-view=play]"); time.sleep(.6)
pt = txt()
check("as Free: Play shows plain yards with a Pro note (no plays-like, no club)", "Caddie Pro" in pt and "PLAYS LIKE" not in pt.upper(), pt[:200])
b.shot(S + "gc-play-free-375.png")
act("[data-act=mode][data-v=green]")
check("as Free: Green & putt shows an upgrade card", "Try Caddie Pro" in txt())
act("[data-act=mode][data-v=approach]")
act(".tab[data-view=games]"); act("[data-act=g-new]")
act("[data-act=g-set][data-k=mode][data-v=locked]")
check("as Free: Locked mode can't be picked", b.js("window.__caddie.games.draft.mode") == "friendly")
b.js("const i=document.querySelector('[data-act=g-toggle][data-k=nassauOn]'); i.checked=true; i.dispatchEvent(new Event('change',{bubbles:true}))"); time.sleep(.2)
check("as Free: Nassau can't be switched on", b.js("window.__caddie.games.draft.nassauOn") is False)
b.js("const d=window.__caddie.games.draft; d.players=Array.from({length:9},(_,i)=>({name:'P'+i,hcp:'',card:Math.floor(i/4)+1,team:''}))")
act("[data-act=g-create]")
check("as Free: more than 8 players is refused with a clear message", "more than 8 players" in txt())
act("[data-act=g-home]")
act(".tab[data-view=stats]"); act("[data-act=go-plans]"); act("[data-act=plan-preview][data-v='']")
act(".tab[data-view=play]"); time.sleep(.5)
check("back to normal: plays-like is back", "PLAYS LIKE" in txt().upper() and "Caddie Pro" not in txt())

# ---------------- screenshots: sizes and dark mode ----------------
for w, h, dark in [(430, 932, False), (375, 812, True), (430, 932, True)]:
    b.size(w, h, dark=dark)
    for v in ["play", "stats"]:
        act(f".tab[data-view={v}]"); time.sleep(.5)
        b.shot(S + f"gc-{v}-{w}{'-dark' if dark else ''}.png")
b.size(375, 812)
check("no JavaScript errors", not b.errors, b.errors)
for r in R: print(*r)
print(sum(r[0] == "PASS" for r in R), "/", len(R), "passed")
