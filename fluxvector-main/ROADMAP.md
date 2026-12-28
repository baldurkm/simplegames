# Flux Vector — Release Roadmap

## What's Shipped

- Combat engine: 7 base towers, 14 evolved variants, 6 enemy types, all damage types (burn, slow, root, chain, pierce, splash, armor strip), pathfinding
- Campaign: 3-act graph (16 nodes), dynamic wave generation, 10 node modifier types, echo earning, run/meta persistence via localStorage
- Economy: dual-resource system (Flux ⬡ + Shards ◆), interest, gatherers, wave bonuses
- Research lab: tower unlock + evolution UI, flux-gated research
- Perk shop: 15 perks across 3 tiers, 3 active per run, echo-funded
- Main menu: Campaign / Quick Play / Endless / Stats
- Stats screen: runs, completions, best endless wave, lifetime echoes
- Visual design: per-type tower shapes + static details + idle animations, composite enemy silhouettes
- SFX stage 1: base tower fire (pulse, lance, field, mortar, barrier), enemy deaths (light, armored, tank), base hit, gatherer hum

---

## Milestone 1 — Audio Completion

### SFX Stage 1: First implementation
- [ ] Wire `lattice 1.wav` — file exists in `sfx/` but is not loaded or played anywhere

### SFX Stage 2: Evolved Tower Sounds

The base tower families are covered. These evolved towers and the void/hex families are currently silent.


- [x] Void / Singularity — new file needed; deep, charged single-shot feel
- [x] Entropy — can share void sound or get a distinct degraded/corrosive variant
- [x] Tesla — arc/crackle sound, chain feel; new file
- [x] Scattergun — can share pulse sound with wider detune spread, or get a distinct burst file
- [x] Pierce — can share lance sound or get a tighter, penetrating variant

### SFX Stage 3: Game Events & UI

No event or UI sounds exist yet.

- [ ] Wave start sting (short, anticipatory)
- [x] Ominous hum when enemies appear, increasing in intensity based on difficulty
- [ ] Wave cleared / node complete sting
- [ ] Run victory fanfare
- [ ] Run defeat / stronghold overrun sting
- [x] Research unlock click
- [x] Perk purchase click
- [x] UI button click (shared across menus)

---

## Milestone 2 — Bug Fixes

- [ ] **Conductor stacking bug** — multiple Conductor towers overwrite `e.conductMul` on the same enemy instead of stacking; second Conductor has no additional effect
- [x] **Entropy armor strip floor** — `permanentArmorStrip` has no minimum; can theoretically strip past 0 into negative armor (which would heal enemies when hit)
- [ ] **Endless mode plateau** — wave composition `progress` is capped at `waveIdx/6`, so enemy mix stops evolving after wave 6; budget still scales but composition freezes
- [ ] **Vanguard modifier** — when brute is not in the act's enemy mix (Act 1), the modifier always falls back to tank; should pick the heaviest available unit for that act

---

## Milestone 3 — Balance Pass

Do a full playtest run before touching numbers. These are the areas most likely to need tuning:

- [ ] **Act 1 opening feel** — 10 waves per node with 250◆/100⬡ start; verify the first node teaches the game without being a brick wall
- [ ] **Economy pacing** — interest cap (60⬡/wave), wave shard bonus (20◆), and sell refund (50%) are all on the tight side; check if repositioning feels too punishing
- [ ] **Act 3 Colossus** — 3200 HP with 20 armor is a massive outlier; verify a reasonable tower setup can kill it before it reaches the base
- [ ] **Endless mode depth** — play to wave 20+ and check that the difficulty curve stays interesting after wave 6 composition plateau is fixed
- [ ] **Perk pricing** — after a few full campaign runs, verify the echo economy lets players reach Tier 2/3 perks at a satisfying pace

---

## Milestone 4 — UX Polish

- [ ] **Settings screen** — master volume slider, SFX / music toggles; this becomes important once more sounds are added
- [x] **How-to-play reference** — one overlay screen covering: resources, wave flow, research/evolution, echoes/perks; doesn't need to be a full tutorial, just enough for a new player to not be lost

---

## Milestone 4b — Mobile port

- [ ] Make sure the game works on mobile devices.

---

## Milestone 5 — Release Prep

- [ ] **Favicon** — none currently set
- [ ] **Open Graph meta tags** — `og:title`, `og:description`, `og:image`; needed for links to show a preview when shared
- [ ] **Cross-browser test** — Chrome, Firefox, Safari, Edge; focus on audio (Web Audio API behaviour varies) and canvas rendering
- [ ] **Performance audit** — pathfinding (BFS runs on every build change), particle spike on Colossus death (40 particles), enemy targeting loop (no spatial index); verify no stutter on a full Act 3 board
- [ ] **Final playtest** — full campaign run, endless to wave 20+, quick play; focus on feel, not just correctness
