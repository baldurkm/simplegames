# Flux Vector — Game Description

## One-liner
A browser-based tower defense roguelite where each run takes you through a branching campaign map across three acts, earning permanent unlocks between runs.

## Overview
Flux Vector is a strategic tower defense game with roguelite meta-progression. Players build and upgrade defensive towers on a grid to stop waves of enemies from reaching their stronghold. Between waves, interest accrues on held resources — rewarding patience and economic planning as much as combat optimization.

Runs are structured as a branching campaign map: each node is a self-contained battle with its own wave composition, and players choose their own path through each act. Completing a node unlocks adjacent paths forward. Dying ends the run but banks Echoes (◇) — a persistent currency used to permanently unlock perks that carry into future runs.

## Core Loop
1. **Build** — place towers and walls on a grid before and between waves
2. **Defend** — survive procedurally-generated enemy waves
3. **Earn** — collect Shards (◆) from kills and Flux (⬡) from gatherer towers and interest
4. **Unlock** — spend Flux to research tower evolutions mid-run
5. **Progress** — clear a node, choose your next path on the campaign map
6. **Grow** — spend Echoes in the perk shop to permanently strengthen future runs

## Campaign Structure
Three acts, each with 4–6 node levels drawn from a randomized layout. Each act introduces new tower types and harder enemy compositions.

- **Act I — The Breach**: Foundational towers (Pulse, Lance, Field), light enemies, 10 waves per node
- **Act II — The Surge**: Mortar and Barrier unlock, armored and fast enemies enter, 12 waves per node
- **Act III — The Tide**: Void and Lattice unlock, Colossus-class enemies, 18 waves per node

Each node can carry a modifier (e.g. *Hardened* — all enemies gain armor, *Windfall* — bonus Echoes on clear) that adjusts difficulty and reward. Elite and boss nodes cap each act with fixed, harder wave compositions.

## Towers
7 base tower types across three families, each with 2 researchable evolutions — 21 total:

- **Circle family**: Pulse (rapid hitscan), → Scattergun (multi-target), Rapidpulse (extreme fire rate)
- **Triangle family**: Lance (long-range), → Siege (extreme range/damage), Pierce (piercing shots); Mortar (AoE), → Napalm (burn splash), Cluster (submunitions)
- **Hex family**: Field (slow), → Cryo (deep freeze), Tesla (chain lightning); Barrier (root), → Cage (extended root), Conductor (rooted enemies take bonus damage); Lattice (fire-rate aura), → Resonance, Matrix (stronger auras + flux generation); Void (high damage), → Singularity, Entropy (armor strip)

Non-combat buildings: Wall (pathing blocker) and Gatherer (passive Flux income during waves).

## Enemies
6 enemy types with distinct behaviors: Runner (fast, fragile), Swarm (splits on death), Tank (armored), Brute (heavily armored), Specter (ignores terrain penalties), Colossus (boss-class with ranged attack).

## Meta-Progression
15 permanent perks across 3 tiers, purchased with Echoes between runs. Examples: *Overclock* (all towers fire 10% faster), *Armor Analysis* (ignore 3 armor on all hits), *Echo Resonance* (+25% Echoes earned), *War Bonds* (double starting Shards).

Up to 3 perks may be activated per run.

## Game Modes
- **Campaign** — full 3-act run with meta-progression
- **Quick Play** — single standalone battle, all towers available
- **Endless** — infinite scaling waves, high-score tracking

## Platform & Tech
Browser-based (HTML/CSS/JS), built with Phaser 3. No installation required. Runs at 720×520px canvas. Save data stored in localStorage.
