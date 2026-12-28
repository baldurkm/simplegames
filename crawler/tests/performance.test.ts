import { expect, it } from 'vitest';
import { Sim } from '../src/sim/sim';
import { fullDeck, ZONE } from './helpers';

it('stays well inside a 60 fps frame with more than 1,000 enemies', () => {
  const sim = new Sim({ ...ZONE, length: 210, horde: 1600 }, fullDeck(), { speed: 'slow', target: 'nearest', repair: 'worst' });
  while (sim.horde.count < 1200 && !sim.outcome && sim.tick < 6000) sim.step();
  const reached = sim.horde.count;
  let enemies = 0;
  let steps = 0;
  const start = performance.now();
  for (; steps < 600 && !sim.outcome; steps++) {
    sim.step();
    enemies += sim.horde.count;
  }
  const ms = (performance.now() - start) / steps;
  console.log(`Average ${Math.round(enemies / steps)} enemies, ${ms.toFixed(2)} ms per step`);
  expect(reached).toBeGreaterThan(1000);
  expect(ms).toBeLessThan(8);
});
