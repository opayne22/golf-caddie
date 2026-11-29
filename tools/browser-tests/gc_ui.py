"""UI look check: welcome, Courses tab, hole screen (Approach + Green), and the satellite Map sheet, at phone and desktop sizes,
light and dark. Screenshots land in this folder as ui-<screen>-<size>.png. Run: tools/browser-tests/run.sh ui"""
import sys, time, json; sys.path.insert(0, sys.argv[1]); from cdp import B
D = sys.argv[1] + "/"
b = B()
def act(sel): b.js(f"document.querySelector({json.dumps(sel)}).click()"); time.sleep(.4)
VS = [(375, 812, False, True, "375"), (430, 932, False, True, "430"), (375, 812, True, True, "375-dark"), (430, 932, True, True, "430-dark"), (1280, 900, False, False, "desk"), (1280, 900, True, False, "desk-dark")]
for w, h, dark, m, tag in VS:
    b.size(w, h, m=m, dark=dark)
    b.nav("http://localhost:8000/?relay=local", 1)
    b.js("localStorage.clear()"); b.nav("http://localhost:8000/?relay=local", 1.5)
    b.shot(f"{D}ui-welcome-{tag}.png")
    act(".tab[data-view=courses]"); time.sleep(.6)
    b.shot(f"{D}ui-courses-{tag}.png")
    act(".tab[data-view=play]")
    act("[data-act=open-builtin][data-id=raintree-north]"); time.sleep(1.5)
    b.shot(f"{D}ui-hole-{tag}.png")
    if tag == "375":
        act("[data-act=mode][data-v=green]"); time.sleep(.6); b.shot(f"{D}ui-hole-green-{tag}.png")
        act("[data-act=mode][data-v=approach]"); time.sleep(.5)
        act("[data-act=map]"); time.sleep(5)
        print("map sheet:", b.js("({sheet: !!document.querySelector('#sheet-root .sheet'), leaflet: !!document.querySelector('#sheet-root .leaflet-container'), tiles: document.querySelectorAll('#sheet-root .leaflet-tile').length, loaded: document.querySelectorAll('#sheet-root .leaflet-tile-loaded').length})"))
        b.shot(f"{D}ui-map-{tag}.png")
print("errors:", b.errors)
