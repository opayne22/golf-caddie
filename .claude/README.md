# The Golf Caddie team (mods)

One **Chief in Command** you talk to, and nine specialist **mods** it hands work to. Each mod owns its own files, so two never work on the same thing.

```
                 you:  /chief add shot tracking
                                │
                   ┌──── Chief in Command ────┐   plans, picks mods, checks results,
                   │   (Opus, your main chat) │   asks you before publishing or spending
                   └────────────┬─────────────┘
     ┌──────────┬──────────┬────┴─────┬──────────┬──────────┐
  Research   Engine  →   UI/UX     Courses    Debugger    (in parallel when independent)
     └──────────┴──────────┴────┬─────┴──────────┘
                             Tester  →  Reviewer  →  Docs  →  (Release, only after your OK)
```

## How to use it
1. Open Claude Code in the project: `cd ~/Documents/"Golf Caddie" && claude`
2. Type **`/chief`** and what you want, in plain words. Examples:
   - `/chief the putt arrows are hard to see in dark mode`
   - `/chief what do the top 3 golf apps charge in 2027?`
   - `/chief add Golfshot-style shot tracking`
   - `/chief publish it` (it asks you to confirm first)
3. Want to see the plan before anything runs? Start with **`plan:`**, e.g. `/chief plan: add Wolf as a game`.
4. You can also call one mod directly: "use the caddie-ui mod to …".

## The mods
| Mod | Responsible for | Gets called when | Model · tools |
|---|---|---|---|
| **Chief in Command** (`/chief`) | Breaking your request down, picking mods, ordering them, checking their work, the one summary you read | Every request you give it | Opus · everything, plus starting mods |
| **caddie-research** | Facts from the web, with sources: competitor apps, prices, golf rules, handicap rules, free data sources, Safari limits | An answer from the web would change what gets built | Sonnet · web search and fetch, read-only |
| **caddie-ui** | How the app looks and feels on a phone: screens, CSS and the Raintree theme, hole pictures, wording, accessibility, light and dark mode, Home Screen setup | Anything you see or tap | Sonnet · edit, plus headless Chrome screenshots (and your Chrome when connected) |
| **caddie-engine** | How the app thinks: yardage and plays-like math, club pick, scorecard, stats and handicap, Free/Pro rules, the Games engine, money games, live sync, saved data | New behavior or changed numbers | Sonnet · edit, run checks |
| **caddie-courses** | Course data: built-in clubs, pars, tees, rating/slope, green shapes and slope maps, and the Python build tools | A new course, or a hole that's wrong or missing | Sonnet · edit, web, Python |
| **caddie-tester** | Running every check, adding missing ones, QA (phone sizes, offline, players joining and leaving) | After every code change and before every publish | Sonnet · edit tests only, run the browser |
| **caddie-debugger** | Finding why something's broken, the smallest fix, and a check so it never comes back | Something's wrong and nobody knows why | Opus · edit, run the browser |
| **caddie-reviewer** | A second pair of eyes: bugs, project rules, privacy (the repo is public), Games security, phone performance | Before publishing, and after big changes | Sonnet · read-only |
| **caddie-release** | Publishing safely: privacy scan, offline-cache bump, all checks, push, then checking the live site | **Only after you say yes** to publishing | Sonnet · git, run checks |
| **caddie-docs** | README, guides, notes for Claude, your vault note and Daily log, in plain words | At the end of any change worth knowing about | Sonnet · edit docs only |

### Why each one earns its place
- **Research** keeps facts and building apart, so builders get sourced answers instead of guesses.
- **UI/UX** vs **Engine**: the app already keeps screens (views, CSS) and logic (math, games) in separate files. One mod per side means a looks change can't quietly break the yardages.
- **Courses** gets its own mod because adding courses is the path to selling, it uses different tools (Python, OpenStreetMap, lidar), and every yardage depends on its data.
- **Tester** because "done" means tested: it owns the 376 self-checks and the 4-phone browser tests.
- **Debugger** gets the stronger model and a strict method, because guessing at fixes wastes the most time.
- **Reviewer** is read-only on purpose: fresh eyes that can't "fix" their way past a problem.
- **Release** because publishing is risky, repeated, and has exact steps (cache bump, checks, live check).
- **Docs** keeps your vault and the next Claude session in sync without builders writing essays.

## Safety built in
- Only the Chief starts mods; mods can't start each other, so no runaway chains.
- `git push` always asks you first (`.claude/settings.json`), even if a mod tries.
- The Chief asks before publishing, spending money, adding a service, or changing yardage math.
- Every mod reads the project's `CLAUDE.md` rules automatically.

## Fewer permission pop-ups (optional, your call)
Mods ask before running commands, like any Claude session. If you get tired of approving the same safe ones, add them once: in Claude Code type `/permissions` → **Allow** → add:
- `Bash(tools/browser-tests/run.sh *)`: runs the checks and screenshots (local only)
- `Bash(git status *)`, `Bash(git diff *)`, `Bash(git log *)`: read-only git
- `WebSearch` and `WebFetch`: for the Research mod

Leave `git push` alone: it always asks, on purpose.

## Files
- `.claude/skills/chief/SKILL.md`: the Chief
- `.claude/agents/caddie-*.md`: one file per mod (role, owned files, tools, model, report format)
- `.claude/settings.json`: the "ask before push" rule
- `tools/browser-tests/run.sh`: the one command every mod uses to run checks and take screenshots
