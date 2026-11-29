"""Builds data/raintree.json: Raintree Country Club's North and South courses, ready to play.

  python3 -I tools/build_raintree.py dem     # 1) download green elevation grids (USGS 3DEP, ~12 s each, cached)
  python3 -I tools/build_raintree.py         # 2) assemble data/raintree.json and print a quality report

Sources: hole lines, greens and tee boxes from OpenStreetMap (© OpenStreetMap contributors, ODbL),
pars/handicaps/yardages from the scorecards in raintree_scorecards.py, green heights from USGS 3DEP (public domain).
To refresh the map data, delete tools/cache/osm-raintree-area.json and run again (it re-downloads).
"""
import json, math, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from raintree_scorecards import NORTH, SOUTH, OSM_HOLES  # noqa: E402
from tiff import read_f32_tiff  # noqa: E402

CACHE = os.path.join(HERE, 'cache')
OUT = os.path.join(HERE, '..', 'data', 'raintree.json')
UA = {'User-Agent': 'golf-caddie-builder/1.0'}
BBOX = (35.0650, -80.8045, 35.0965, -80.7750)  # south, west, north, east (Raintree plus a margin)


def load_osm():
    path = os.path.join(CACHE, 'osm-raintree-area.json')
    if not os.path.exists(path):
        s, w, n, e = BBOX
        url = f'https://api.openstreetmap.org/api/0.6/map.json?bbox={w},{s},{e},{n}'
        os.makedirs(CACHE, exist_ok=True)
        open(path, 'wb').write(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read())
    return json.load(open(path))['elements']


EL = load_osm()
NODES = {e['id']: (e['lat'], e['lon']) for e in EL if e['type'] == 'node'}
WAYS = {e['id']: e for e in EL if e['type'] == 'way'}


def geom(w):
    pts = [NODES[i] for i in w['nodes'] if i in NODES]
    return pts


def dist(a, b):
    dy = (b[0] - a[0]) * 111195
    dx = (b[1] - a[1]) * 111195 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def area_centroid(poly):
    o = poly[0]
    k = 111195 * math.cos(math.radians(o[0]))
    pts = [((p[1] - o[1]) * k, (p[0] - o[0]) * 111195) for p in poly]
    a = cx = cy = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        f = x1 * y2 - x2 * y1
        a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f
    if abs(a) < 1e-9:
        return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))
    cx /= 3 * a; cy /= 3 * a
    return (o[0] + cy / 111195, o[1] + cx / k)


def inside(pt, poly):
    x, y = pt[1], pt[0]
    c = False
    for i in range(len(poly)):
        y1, x1 = poly[i]
        y2, x2 = poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def bearing(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    return (math.degrees(math.atan2(math.sin(dl) * math.cos(p2), math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl))) + 360) % 360


def dest(a, brg, m):
    R = 6371008.8
    d = m / R
    t = math.radians(brg)
    p1, l1 = math.radians(a[0]), math.radians(a[1])
    p2 = math.asin(math.sin(p1) * math.cos(d) + math.cos(p1) * math.sin(d) * math.cos(t))
    l2 = l1 + math.atan2(math.sin(t) * math.sin(d) * math.cos(p1), math.cos(d) - math.sin(p1) * math.sin(p2))
    return (math.degrees(p2), math.degrees(l2))


GREENS = {wid: geom(w) for wid, w in WAYS.items() if w.get('tags', {}).get('golf') == 'green'}
TEES = {wid: area_centroid(geom(w)) for wid, w in WAYS.items() if w.get('tags', {}).get('golf') == 'tee' and len(w['nodes']) > 3}


def green_for(line):
    end = line[-1]
    for gid, poly in GREENS.items():
        if inside(end, poly):
            return gid, 'inside'
    best = min(GREENS, key=lambda g: dist(end, area_centroid(GREENS[g])))
    return best, f'nearest ({dist(end, area_centroid(GREENS[best])):.0f} m)'


def path_back(line, center, yards):
    """The point `yards` back from the green center along the hole line (extended past its start if needed)."""
    pts = [center] + list(reversed(line[:-1]))
    left = yards / 1.0936
    for a, b in zip(pts, pts[1:]):
        seg = dist(a, b)
        if seg >= left:
            return dest(a, bearing(a, b), left)
        left -= seg
    a, b = pts[-2], pts[-1]
    return dest(b, bearing(a, b), left)


def play_len(tee, line, center):
    best = None
    for k in range(1, len(line)):
        path = [tee] + line[k:-1] + [center]
        cand = sum(dist(a, b) for a, b in zip(path, path[1:]))
        best = cand if best is None else min(best, cand)
    return best * 1.0936


def tee_spots(line, center, card, i):
    """Each scorecard tee: a mapped tee box if one matches within 10 yd, else a spot at the card yardage along the hole."""
    out, how = {}, {}
    near = [(tid, c) for tid, c in TEES.items() if dist(c, line[0]) < 160]
    for name, yards in card['tees'].items():
        y = yards[i]
        scored = sorted((abs(play_len(c, line, center) - y), tid, c) for tid, c in near)
        if scored and scored[0][0] <= 10:
            out[name] = scored[0][2]
            how[name] = 'mapped tee box'
        else:
            out[name] = path_back(line, center, y)
            how[name] = 'placed at card yardage'
    return out, how


# ---------------- Green elevation (USGS 3DEP 1 m) ----------------

def green_box(poly, pad_m=4):
    lats = [p[0] for p in poly]; lons = [p[1] for p in poly]
    lat0 = sum(lats) / len(lats)
    dlat = pad_m / 111195
    dlon = pad_m / (111195 * math.cos(math.radians(lat0)))
    s, n, w, e = min(lats) - dlat, max(lats) + dlat, min(lons) - dlon, max(lons) + dlon
    wm = (e - w) * 111195 * math.cos(math.radians(lat0))
    hm = (n - s) * 111195
    return s, w, n, e, max(8, min(90, round(wm))), max(8, min(90, round(hm)))


def fetch_dem(gid, poly):
    path = os.path.join(CACHE, 'dem', f'{gid}.tif')
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return 'cached'
    s, w, n, e, cols, rows = green_box(poly)
    q = urllib.parse.urlencode({
        'bbox': f'{w},{s},{e},{n}', 'bboxSR': 4326, 'imageSR': 4326, 'size': f'{cols},{rows}',
        'format': 'tiff', 'pixelType': 'F32', 'noDataInterpretation': 'esriNoDataMatchAny',
        'interpolation': 'RSP_BilinearInterpolation', 'compression': 'None', 'f': 'image',
    })
    url = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?' + q
    for attempt in range(4):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
            if data[:2] in (b'II', b'MM'):
                os.makedirs(os.path.dirname(path), exist_ok=True)
                open(path, 'wb').write(data)
                return 'downloaded'
        except Exception as ex:  # server busy: wait and retry
            err = ex
        time.sleep(5 * (attempt + 1))
    return f'FAILED ({err if "err" in locals() else "bad data"})'


def plane_fit(grid, box, poly):
    """Least-squares plane over the cells inside the green: slope % and the compass direction it falls toward."""
    s, w, n, e = box[:4]
    rows, cols = len(grid), len(grid[0])
    lat0 = (s + n) / 2
    mx = (e - w) * 111195 * math.cos(math.radians(lat0)) / cols
    my = (n - s) * 111195 / rows
    pts = []
    for r in range(rows):
        for c in range(cols):
            lat = n - (r + 0.5) * (n - s) / rows
            lon = w + (c + 0.5) * (e - w) / cols
            if inside((lat, lon), poly) and grid[r][c] is not None and grid[r][c] > -1000:
                pts.append((c * mx, -r * my, grid[r][c]))
    if len(pts) < 6:
        return None
    sx = sum(p[0] for p in pts); sy = sum(p[1] for p in pts); sz = sum(p[2] for p in pts)
    k = len(pts)
    xm, ym, zm = sx / k, sy / k, sz / k
    sxx = sum((p[0] - xm) ** 2 for p in pts); syy = sum((p[1] - ym) ** 2 for p in pts)
    sxy = sum((p[0] - xm) * (p[1] - ym) for p in pts)
    sxz = sum((p[0] - xm) * (p[2] - zm) for p in pts); syz = sum((p[1] - ym) * (p[2] - zm) for p in pts)
    det = sxx * syy - sxy ** 2
    a = (sxz * syy - syz * sxy) / det  # dz/dx (east)
    b = (syz * sxx - sxz * sxy) / det  # dz/dy (north)
    slope = math.hypot(a, b) * 100
    downhill = (math.degrees(math.atan2(-a, -b)) + 360) % 360
    resid = math.sqrt(sum((p[2] - (zm + a * (p[0] - xm) + b * (p[1] - ym))) ** 2 for p in pts) / k)
    zs = [p[2] for p in pts]
    return {'slopePct': round(slope, 2), 'downhillDeg': round(downhill), 'reliefCm': round((max(zs) - min(zs)) * 100), 'roughnessCm': round(resid * 100, 1), 'cells': k}


# ---------------- Assemble ----------------

def build():
    out = {'version': 1, 'builtAt': time.strftime('%Y-%m-%d'), 'sources': {
        'map': '© OpenStreetMap contributors (ODbL)', 'scorecards': 'GolfPass (North 9949, South 9932), checked 2026-11-28',
        'greens': 'USGS 3DEP 1 m elevation (public domain). Shows the green as surveyed; later rebuilds or reshaping are not reflected.'},
        'club': {'id': 'raintree', 'name': 'Raintree Country Club', 'city': 'Charlotte, NC', 'courses': []}, 'greens': {}}
    report = []
    used_greens = set()
    for key, card, nice in (('north', NORTH, 'North'), ('south', SOUTH, 'South')):
        holes = []
        for i, wid in enumerate(OSM_HOLES[key]):
            line = geom(WAYS[wid])
            gid, match = green_for(line)
            poly = GREENS[gid]
            center = area_centroid(poly)
            if gid in used_greens:
                report.append(f'{nice} {i+1}: green {gid} already used by another hole!')
            used_greens.add(gid)
            spots, how = tee_spots(line, center, card, i)
            osm_par = int(WAYS[wid]['tags'].get('par', 0))
            if osm_par != card['par'][i]:
                report.append(f'{nice} {i+1}: map par {osm_par} vs card {card["par"][i]} (card used)')
            holes.append({
                'n': i + 1, 'label': str(i + 1), 'par': card['par'][i], 'si': card['hcp'][i],
                'yards': {t: card['tees'][t][i] for t in card['tees']},
                'tees': {t: [round(p[0], 7), round(p[1], 7)] for t, p in spots.items()},
                'teeSource': how,
                'tee': [round(spots['White'][0], 7), round(spots['White'][1], 7)],
                'line': [[round(p[0], 7), round(p[1], 7)] for p in [spots['White']] + line[1:-1] + [center]],
                'green': {'id': f'w{gid}', 'center': [round(center[0], 7), round(center[1], 7)],
                          'outline': [[round(p[0], 7), round(p[1], 7)] for p in (poly[:-1] if poly[0] == poly[-1] else poly)]},
                'greenMatch': match,
            })
            # Green heights
            box = green_box(poly)
            tif = os.path.join(CACHE, 'dem', f'{gid}.tif')
            if os.path.exists(tif):
                grid = read_f32_tiff(tif)
                flat = [v for r in grid for v in r if v is not None and v > -1000]
                base = min(flat)
                cm = [[(round((v - base) * 100) if v is not None and v > -1000 else None) for v in r] for r in grid]
                fit = plane_fit(grid, box, poly)
                out['greens'][f'w{gid}'] = {'s': box[0], 'w': box[1], 'n': box[2], 'e': box[3], 'rows': len(grid), 'cols': len(grid[0]),
                                            'baseM': round(base, 2), 'cm': cm, 'fit': fit}
            else:
                report.append(f'{nice} {i+1}: no elevation data for green {gid} yet')
        center = (sum(h['green']['center'][0] for h in holes) / 18, sum(h['green']['center'][1] for h in holes) / 18)
        out['club']['courses'].append({
            'id': f'raintree-{key}', 'name': f'Raintree · {nice}', 'short': nice, 'center': [round(center[0], 6), round(center[1], 6)],
            'source': 'builtin', 'par': sum(card['par']),
            'teeSets': [{'name': t, 'yards': sum(card['tees'][t]), 'rating': card['ratings'][t][0], 'slope': card['ratings'][t][1]} for t in card['tees']],
            'holes': holes, 'spareGreens': [],
        })
    json.dump(out, open(OUT, 'w'), separators=(',', ':'))
    print(f'Wrote {os.path.relpath(OUT)} ({os.path.getsize(OUT)//1024} KB): {sum(len(c["holes"]) for c in out["club"]["courses"])} holes, {len(out["greens"])} green height maps')
    for c in out['club']['courses']:
        for h in c['holes']:
            f = out['greens'].get(h['green']['id'], {}).get('fit')
            mapped = sum(1 for v in h['teeSource'].values() if v == 'mapped tee box')
            print(f"{c['short']:5} {h['n']:2d} par {h['par']} si {h['si']:2d} W {h['yards']['White']:3d}  green {h['greenMatch']:6}  tees mapped {mapped}/4  "
                  + (f"slope {f['slopePct']:.1f}% toward {f['downhillDeg']:3d}°  relief {f['reliefCm']} cm  roughness {f['roughnessCm']} cm" if f else 'NO GREEN DATA'))
    for r in report:
        print('NOTE:', r)


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'dem':
        jobs = []
        for key in ('north', 'south'):
            for wid in OSM_HOLES[key]:
                gid, _ = green_for(geom(WAYS[wid]))
                jobs.append((gid, GREENS[gid]))
        with ThreadPoolExecutor(3) as ex:
            for (gid, _), res in zip(jobs, ex.map(lambda j: fetch_dem(*j), jobs)):
                print(gid, res, flush=True)
    else:
        build()
