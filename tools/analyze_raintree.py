"""Quality check of Raintree holes in the cached OpenStreetMap data (no changes, just a report)."""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from raintree_scorecards import NORTH, SOUTH, OSM_HOLES

d = json.load(open(os.path.join(os.path.dirname(__file__), 'cache', 'osm-raintree-area.json')))['elements']
N = {e['id']: (e['lat'], e['lon']) for e in d if e['type'] == 'node'}
W = {e['id']: e for e in d if e['type'] == 'way'}
def dist(a, b):
    dy = (b[0] - a[0]) * 111195; dx = (b[1] - a[1]) * 111195 * math.cos(math.radians(a[0])); return math.hypot(dx, dy)
def geom(w): return [N[i] for i in w['nodes'] if i in N]
def centroid(p): return (sum(x for x, _ in p) / len(p), sum(y for _, y in p) / len(p))
def inside(pt, poly):
    x, y = pt[1], pt[0]; c = False
    for i in range(len(poly)):
        y1, x1 = poly[i]; y2, x2 = poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
greens = {wid: geom(w) for wid, w in W.items() if w.get('tags', {}).get('golf') == 'green'}
tees = {wid: geom(w) for wid, w in W.items() if w.get('tags', {}).get('golf') == 'tee'}
for course, card in (('north', NORTH), ('south', SOUTH)):
    print(f'== {course}')
    for i, wid in enumerate(OSM_HOLES[course]):
        w = W[wid]; t = w['tags']; line = geom(w)
        L = sum(dist(a, b) for a, b in zip(line, line[1:])) * 1.0936
        end = line[-1]
        g_in = [g for g, p in greens.items() if inside(end, p)]
        g_near = sorted(((dist(end, centroid(p)), g) for g, p in greens.items()))[:1]
        par_ok = int(t.get('par', 0)) == card['par'][i]
        white = card['tees']['White'][i]
        flag = '' if abs(L - white) / white < 0.10 else '  <-- length off'
        print(f"{i+1:2d} par {t.get('par')}{'' if par_ok else '!'} line {L:4.0f}yd card(W) {white} pts {len(line)} green {'inside '+str(g_in[0]) if g_in else 'near %.0fm %s' % g_near[0]}{flag}")

# ---- Tee boxes: match each scorecard tee to a mapped tee box by yardage ----
def play_len(tee_pt, line):
    """Yards from a tee box to the green along the hole line (straight to the line's next turn, then along it)."""
    best = None
    for k in range(1, len(line)):
        rest = sum(dist(a, b) for a, b in zip(line[k:], line[k + 1:]))
        cand = dist(tee_pt, line[k]) + rest
        best = cand if best is None else min(best, cand)
    return best * 1.0936
def match_tees(line, card, i):
    start = line[0]
    near = [(tid, centroid(p)) for tid, p in tees.items() if dist(centroid(p), start) < 160]
    out = {}
    for name, yards in card['tees'].items():
        y = yards[i]
        scored = sorted((abs(play_len(c, line) - y), tid, c) for tid, c in near)
        if scored and scored[0][0] <= max(12, 0.06 * y):
            out[name] = (scored[0][1], round(play_len(scored[0][2], line)), round(scored[0][0]))
    return out
if __name__ == '__main__':
    for course, card in (('north', NORTH), ('south', SOUTH)):
        print(f'== tees {course}')
        for i, wid in enumerate(OSM_HOLES[course]):
            m = match_tees(geom(W[wid]), card, i)
            print(f"{i+1:2d}", '  '.join(f"{n}:{v[1]}(±{v[2]})" for n, v in m.items()) or 'NONE', '' if 'White' in m else '  <-- no White tee')
