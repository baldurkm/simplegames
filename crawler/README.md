# Crawler

A top-down roguelike. You build a platform on eight walking legs, then watch it march through the horde.
TypeScript, Phaser 4 and Vite.

## Running it

```sh
npm install
npm run dev      # development server, opens crawler.html
npm test         # simulation, layout comparison, campaign and data tests
npm run build    # type-checks and writes dist/
```

Browsers can't run TypeScript, so `crawler.html` in this folder only works through `npm run dev`.
To publish, build and upload the contents of `dist/` to any folder. The page is `dist/crawler.html`.
It has to be served by a web server; opening the file directly doesn't work.

## Controls

| Build | |
|---|---|
| Click | Place, select, or add a section |
| R | Turn the weapon |
| Esc or right click | Stop placing or deselect |

| Run | |
|---|---|
| Space | Pause |
| 1, 2, 3 | 1×, 2×, 4× speed |
| ` | Debug overlay: fps, enemy count and flow field |

## Layout

- `src/data/` – modules, enemies, zones, research and balance values
- `src/sim/` – the simulation. No Phaser and no browser code, so tests can run it on its own
- `src/assets/` – manifest loading and generated placeholders
- `src/game/` – Phaser scenes, HTML panels, debug overlay and saves
- `public/assets/` – `manifest.json` and your art and audio
- `tests/` – automated tests

The simulation runs in fixed steps of 1/60 second and measures everything in tiles. The same seed,
layout and orders always give the same result. To keep it that way, code in `src/sim/` must take
random numbers from `sim.rng` and trigonometry from `math.ts`, not from `Math`.

## Adding art and sound

Put files in `public/assets/` and point to them in `public/assets/manifest.json`:

```json
"enemy.biter": {
  "file": "enemies/biter.png",
  "frameWidth": 16, "frameHeight": 16,
  "frames": 4, "fps": 10,
  "anchor": [0.5, 0.5],
  "scale": 0.75
}
```

- `tileSize` at the top is the number of image pixels per tile. It's the only place the tile size is set.
- `file: null`, or a file that can't be loaded, uses a generated placeholder. The console says which files failed.
- Things that turn (enemies, turrets, bullets, beams, legs, the operator) should face right in the image.
- Obstacle frames are used as random variations, not as an animation.
- Sprite size never affects gameplay. Hitboxes are `radius` in `src/data/enemies.ts`, in tiles.

## Adding modules and enemies

Add an entry to `src/data/modules.ts` or `src/data/enemies.ts`. For enemies, also list the new type
under a zone's `enemies` in `src/data/zones.ts`. A locked module needs an entry in
`src/data/research.ts` that unlocks it. No other code has to change, and a sprite without a manifest
entry gets a placeholder.

Entries combine existing behaviour: projectile or beam weapons, armour, power, thrust, storage and
melee enemies. A new kind of behaviour needs code in `src/sim/`.

## Credits

Interface font: Jersey 10, SIL Open Font License 1.1, from `@fontsource/jersey-10`.
