import { expect, it } from 'vitest';
import manifest from '../public/assets/manifest.json';
import { usedNames } from '../src/assets/manifest';
import { ENEMIES } from '../src/data/enemies';
import { MODULES } from '../src/data/modules';
import { RESEARCH } from '../src/data/research';
import { ZONES } from '../src/data/zones';

it('lists every name the game uses in the manifest', () => {
  const { sprites, sounds } = usedNames();
  expect(sprites.filter((n) => !(n in manifest.sprites))).toEqual([]);
  expect(sounds.filter((n) => !(n in manifest.sounds))).toEqual([]);
});

it('has no broken references between data files', () => {
  for (const z of Object.values(ZONES)) for (const e of z.enemies) expect(ENEMIES[e.type]).toBeDefined();
  for (const r of Object.values(RESEARCH)) {
    if (r.unlocks) expect(MODULES[r.unlocks]?.locked).toBe(true);
    if (r.needs) expect(RESEARCH[r.needs]).toBeDefined();
  }
  for (const [id, m] of Object.entries(MODULES)) {
    if (m.locked) expect(Object.values(RESEARCH).some((r) => r.unlocks === id)).toBe(true);
  }
  // Collisions only check neighbouring one-tile buckets.
  for (const e of Object.values(ENEMIES)) expect(e.radius).toBeLessThanOrEqual(0.45);
});
