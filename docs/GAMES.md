# Games tab: live group scoring (ScoreLynx-style)

A separate **Games** tab where a group creates or joins a game on the course and watches scores update live on every phone. It doesn't use or need the Play tab or any watch app. The only thing it borrows is pars from a course already saved on the phone, and only if you pick one.

```
  Owen's phone              free relay (ntfy.sh)              Gus's phone
 ┌────────────┐  signed msg  ┌──────────────────┐  live feed  ┌────────────┐
 │ outbox ────┼─────────────►│ stamps the time, │────────────►│ checks the │
 │ (survives  │              │ keeps 12 hours   │             │ signature, │
 │  no signal)│◄─────────────┤                  │◄────────────┤ replays    │
 └────────────┘  live feed   └──────────────────┘  signed msg └────────────┘
        Every phone replays the same signed messages in the same order → same leaderboard
```

## How it works, in one paragraph
A game is a list of signed messages: create, join, score, sign card, end. Each phone has its own private signing key, which never leaves the phone. Each message carries the sender's signature, a number (1, 2, 3…) and a link to that phone's previous message. The relay passes messages along and adds a timestamp. Every phone replays all messages in the same agreed order, so every phone ends up with exactly the same scores and money, and no phone acts as the "server" that could be quietly edited.

---

## Feature comparison

ScoreLynx is now **ScoreLynxPro**, a free iPhone app (v1.4.4, updated Nov 2026). Its old website, scorelynx.com, no longer exists, so the [App Store listing](https://apps.apple.com/us/app/scorelynxpro/id1552917844) and its version history were the source.

| ScoreLynxPro feature | Built? | Notes |
|---|---|---|
| Create a game for your group | ✅ | Name, 9/18 holes, pars (standard or from a saved course), players, handicaps, cards, side games |
| Join a game | ✅ | 16-character code or a share link; pick "which player are you?" |
| Groups with passwords | ↔️ Different | No accounts or groups. The game code *is* the password: 80 random bits, practically unguessable |
| Scorecards per foursome ("Scorer") | ✅ | "Cards." One phone per card can score everyone; players with their own phone enter their own |
| Score entry with auto-advance to the next hole | ✅ | Big − / + steppers, defaults to par, moves to the next hole after saving |
| Live leaderboard | ✅ **Rebuilt** | **Live** tab: every player in one grid (holes across, Out/In/Tot, birdie circles, bogey squares, stroke dots), new scores flash. About 0.4 s phone to phone in testing |
| Player leaves mid-round | ✅ **New** | Withdraw (player or organizer): shows WD, drops out of positions and payouts, skins and Nassau carry on |
| Position change arrows (green up / red down) | ✅ | Compared with the last time you looked at the board |
| Stroke play, net | ✅ | Gross or net (handicaps) |
| Stableford | ✅ | Gross or net points |
| Team games | ✅ partly | Team best ball leaderboard. Scramble and foursomes/fourball formats not built |
| Nassau | ✅ **New** | Stroke-play Nassau: front 9, back 9 and overall, gross or net; ties push. Match play with presses is still to do |
| Yellow Ball, Take40, Take10 | ❌ Skipped | Niche team formats; easy to add later on the same engine |
| Skins, with carryovers | ✅ | Gross or net, $ per skin, ties carry |
| Junk (greenie, sandy, poley…) with $ per junk | ✅ | Greenie, sandy, birdie, poley, chip-in |
| Game and skins payouts | ✅ | Entry-fee pot (winner takes all, 60/30/10, 50/30/20) + **settle up**: the fewest payments to square everyone |
| Spectator / "Watcher" mode | ✅ | Anyone with the code can watch live without joining |
| Web version for non-iPhone players | ✅ | The whole app *is* web, so it works on Android and computers too |
| Clone / delete games (admin) | ↔️ | You can remove a game from your phone; no cloning yet |
| Voice score entry | ❌ Skipped | Safari's speech recognition is unreliable; hard to make trustworthy for a money game |
| Wind with yardage effect | ✅ elsewhere | Already in the Play tab (kept separate, as you asked) |
| Winning-odds notifications, lock-screen live widget | ❌ Skipped | Need a native app and push notifications (Xcode, Apple account) |
| Announcements, helper overlays | ❌ Skipped | Not needed; the screens explain themselves |
| **Locked mode / anti-cheat** | ✅ **New** | Not in ScoreLynxPro's listing. See below |

## Cash game / tournament mode ("🔒 Locked")

**Anti-cheat measures I chose:**

| Measure | What it stops |
|---|---|
| **Rules sealed into the game code.** The code is made from a fingerprint of the rules. | Changing the stakes, players, handicaps or format after creating: a different rule set gives a different code, so phones ignore it. Editing the original makes its signature fail |
| **Organizer presses Start.** No scoring before it; no new players after it. | Adding a ringer or changing the field mid-round |
| **Every message signed by the phone that sent it.** | Faking someone else's scores, and a message changed in transit (thrown out and listed as a problem) |
| **Each phone numbers and chains its own messages.** | Rewriting or deleting your own earlier messages, sending two versions to different people, replaying old messages, or copying them into another game |
| **You can only score your own card.** | A player on another card entering your scores |
| **No quiet edits.** A changed score needs a written reason everyone sees, and the full history is kept. | Sneaky "oh I had a 4 not a 5" changes |
| **Clashes are flagged, never overwritten.** If two people enter different numbers without a reason, the first stands, both are shown with ⚠, and that hole waits. | Racing to enter your own better number |
| **Settling a clash also needs a reason.** | Settling a dispute quietly |
| **Times come from the relay, not the phones.** | Changing your phone's clock to reorder events |
| **Card signing.** The player and one playing partner sign the exact scores (the organizer signs for someone playing alone). After that the card can't change, even with a reason. | Changing a card after the round |
| **Money stays "not final"** until the game is ended and every card is signed, with no open disputes. | Paying out on a disputed round |
| **Full public log** of everything that happened, on every phone. | Arguments about who changed what, and when |

Friendly mode keeps the log and signatures but lets anyone in the game enter or fix any score.

**Gaps that remain (be honest with your group):**
1. **Nobody can stop someone lying about their actual score on the course.** The app makes every number and change visible and requires a partner to sign; it can't see the ball. Same as a paper card.
2. **A whole card can collude.** If everyone on a card agrees to lie, signing doesn't help. Spread people across cards for money games.
3. **Phone = identity.** Anyone holding your unlocked phone can enter scores as you. The organizer can "free up" a player for a new phone, and that's logged.
4. **The relay is a free public service** (ntfy.sh) with no uptime promise, and it keeps a game for 12 hours. If it's down, phones keep scoring offline and catch up later. Each phone keeps its own full copy. A determined troublemaker who has the code could flood the game with junk messages; they'd be rejected (unsigned or not in the game), but could hit the relay's limits.
5. **Relay limits:** about 250 messages per day per internet connection, and a phone sends about 20 per round. Phones on the same Wi-Fi share that limit; a 40-player event on one clubhouse Wi-Fi could hit it.
6. **Handicaps use a default stroke index** (odd holes first) unless the stroke index is known. Fine for friendly net games, not exact for official net events.
7. **No server double-checks the rules.** Every phone checks everything itself, which is strong, but a modified app could *show* a different number on its own screen. It can't change what everyone else sees.
8. **Late joiners in a locked game** can take an existing spot any time, but new players can't be added after Start. That's by design.

## Edge cases handled
- **Dropped connection:** scores save on the phone first ("Offline · 3 waiting"), then send in order when the signal is back. They also survive closing the app.
- **Joining late:** the relay replays the whole game so far, then live updates continue.
- **Conflicting entries:** flagged as a clash (locked) or logged as an edit (friendly); every phone reaches the same result.
- **Same moment, out of order, duplicates:** the agreed order and per-phone numbering make the result identical no matter what order messages arrive in.
- **Two quick taps:** messages are queued so they never get the same number.
- **Wrong or typo'd code:** cleaned up (spaces, dashes, lowercase), or a clear "can't find that game" after 12 seconds.
- **Private browsing:** a warning that games won't be saved after the tab closes.

## How to run it
- **On your Mac:** `cd ~/Documents/"Golf Caddie" && python3 -m http.server 8000`, then open http://localhost:8000 and tap **Games**.
- **Try it with several "phones" on one computer:** open http://localhost:8000/?profile=gus in a second tab. Each `profile` gets its own key and saved games. This is for testing only.
- **Self-checks:** http://localhost:8000/tests/games.html should say **All 110 games tests passed** (and http://localhost:8000/tests/ the original 130).
- **On real phones:** once published, open the live site, tap **Games › Start a game**, then **Share** the link in your group chat.

## Test results (2026-11-28)
- **110 of 110** game self-checks pass. They cover signing and tamper detection, engine rules (joining, friendly edits, locked-mode limits, sealed rules, forged games, tampering, duplicates, out-of-order and same-moment messages, gaps, late joiners, card signing, disputes, ending), scoring formats (handicap strokes, Stableford, ties, skins and carryovers, junk, pot split with ties, settle up, team best ball) and live sync (join by code, live updates, offline outbox, clashing offline entries, late joiner, restart with unsent scores, double taps).
- **130 of 130** original caddie checks still pass.
- **A real game over the live relay with three "phones"** (Owen organizing, Gus, and Dave joining late):
  - Join by link and by typed code worked in under a second.
  - Scores arrived on the other phone in about 0.2 seconds.
  - A quiet edit was blocked in the app, and a tampered app's edit was flagged as a clash on every phone.
  - The clash was settled with a logged reason.
  - With Gus's signal cut, his two holes waited and then sent in 0.2 seconds when it returned.
  - Dave joined after 18 holes were in and got the full history.
  - All cards were signed, and the organizer ended the game. Money came out final and identical on all three phones (Dave pays Owen $88, Dave pays Gus $10, checked by hand).
- **Bugs found and fixed while testing:**
  - The relay's message ID was breaking every signature.
  - A reopened game wasn't re-verified (and could overwrite its saved copy).
  - A start-up crash stopped a phone from sending.
  - Same-millisecond messages could be applied after "Game ended".
  - Settling a clash didn't require a reason.
  - Saving a hole entered par for card-mates who have their own phone (that would have caused false clashes).
