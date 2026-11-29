# Raintree Country Club (home club)

Raintree's **North** and **South** courses are built into the app. There's nothing to download: open the app and tap North or South.

```
 Home club card ──► Course (North / South) ──► Hole (arrows, swipe, or tap "Hole 7" for the list)
                                                 │
                         ┌───────────────────────┴───────────────────────┐
                    Approach                                      Green & putt
           yards, wind, slope, club, aim             slope map → place ball (tap / walk / GPS)
                                                     → putt length, up/downhill, break, aim, pace
```

## What's built in
| | North | South |
|---|---|---|
| Holes | 18, all with a green outline, hole line and all 4 tees | 18, same |
| Par | 72 (5-4-4-4-3-4-5-4-3 / 4-5-4-5-3-4-4-3-4) | 72 (4-3-5-5-3-4-5-3-4 / 4-3-5-4-4-3-4-5-4) |
| Tees | Blue 6,653 · White 6,247 · Gold 5,928 · Red 5,029 | Blue 6,918 · White 6,451 · Gold 5,850 · Red 5,191 |
| Handicap (stroke index) | From the scorecard | From the scorecard |
| Green slope maps | 18 | 18 |

**Where it came from:**
- Hole lines, greens and tee boxes: OpenStreetMap (© contributors, ODbL).
- Pars, handicaps and yardages: GolfPass scorecards (North #9949, South #9932), checked 2026-11-28.
- Green heights: USGS 3DEP 1-meter elevation (public domain).

**What was wrong before, and is fixed:**
- Searching "Raintree" downloaded one blended course: North and South mixed together, plus 14 holes from neighboring courses.
- Five hole lines start at a different tee than the scorecard: North 9, South 2, 12, 15 and 18.
- Only about half the tees exist on the map.

Each scorecard tee is now matched to a mapped tee box when one is within 10 yards. Otherwise the tee is placed along the hole at the card yardage. Every hole now shows the right yardage for your tees.

## Green reading
- **Slope map:** each green is drawn from the 1-meter height map. Lighter is higher, arrows point downhill, and steeper arrows are yellow. The picture turns so you're looking from your ball, or from the fairway before you place one.
- **Putt read:** the app rolls a virtual ball over that surface. It uses your green speed (Stimpmeter) and real rolling-ball physics. It finds the start line and pace that hole the putt and would finish about 16 inches past. It shows:
  - the length in feet, and how many inches uphill or downhill
  - which way it breaks
  - where to aim (in cups, plus a yellow start line and ring on the map)
  - "hit it like X ft on a flat green"
- **Break strength** (My Bag, default 100%): if the reads break more or less than you see, turn it down or up.
- Warnings show on steep spots (over 4% around the hole) and on "tricky reads" where no clean line exists.

## Walk your putt
Tap **Walk my putt**, tap **Start** at your ball, walk to the hole, and tap **Stop**. The motion sensor counts your steps, and steps × your step length = feet, about ±5%. The iPhone asks once for Motion permission. If that's off or the phone has no sensor, tap **Count steps myself** and tap + for each step. **Measure** your step once (My Bag › My step) by walking a known distance.

## Edge cases handled
- No GPS or location off: yards from your tees, and the green view still works by tapping the ball spot.
- Poor GPS (worse than ±12 m): the app won't guess your ball spot on the green, and asks you to tap or walk it.
- Walking onto a green switches to Green & putt once per hole. Your choice sticks after that.
- A course that isn't built in still works the old way (download, or tap greens to set up holes), with a flat green and distance-only putts.

## Rebuilding the data
```bash
cd ~/Documents/"Golf Caddie" && python3 -I tools/build_raintree.py dem && python3 -I tools/build_raintree.py
```
The first command downloads green heights (about 7 minutes, then cached). The second writes `data/raintree.json` and prints a report for all 36 holes. Scorecards live in `tools/raintree_scorecards.py`. Adding another club means one more scorecard file and course list, not new app code.

## Tests
`tests/raintree.html` has 56 checks:
- both courses and all 36 holes: pars, handicaps, every tee, greens, slope maps
- every hole on the Play screen
- green reading on test greens with known slopes (flat, uphill, downhill, left and right break, green speed, break strength, noisy data)
- 108 putts across all 36 real greens
- the step counter on simulated walking

The other suites still pass: 130 caddie checks and 110 games checks.

## Known limits
- **Greens may read steep.** The height map shows about 3% typical slope on Raintree's greens, with some spots over 4%. Many modern greens are 1–3%. The survey may predate rebuilds, or the green outlines on the map may include some bank. Directions (which way it breaks) are the most trustworthy part. The amounts need checking on the course; use Break strength to tune.
- **Pin positions** aren't known. Tap the flag on the green map each day.
- **Phone GPS is ±10–15 ft**, which is why putts are measured by walking or tapping, not GPS.
