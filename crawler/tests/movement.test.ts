import { expect, it } from 'vitest';
import { STEPS_PER_SECOND } from '../src/data/config';
import { CostField } from '../src/sim/field';
import { startingLayout } from '../src/sim/layout';
import { Sim } from '../src/sim/sim';
import { generateZone } from '../src/sim/zone';
import { build, fullDeck, ZONE } from './helpers';

it('drives every platform size to the exit without touching obstacles', () => {
  for (const layout of [startingLayout(), fullDeck()]) {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = new Sim({ ...ZONE, seed, obstacles: 0.32, horde: 0 }, layout, { speed: 'full', target: 'nearest', repair: 'worst' });
      let touching = 0;
      while (!sim.outcome && sim.tick < 600 * STEPS_PER_SECOND) {
        sim.step();
        if (sim.tick % 10) continue;
        for (let c = 0; c < sim.deck.length; c++) {
          if (!sim.deck[c]) continue;
          const lx = (c % 9) - 4;
          const ly = Math.floor(c / 9) - 4;
          const tile = Math.floor(sim.worldY(lx, ly)) * sim.zone.w + Math.floor(sim.worldX(lx, ly));
          touching += sim.zone.solid[tile];
        }
      }
      expect(touching).toBe(0);
      expect(sim.outcome).toBe('cleared');
    }
  }
});

it('leads every reachable tile to the goal around obstacles', () => {
  const zone = generateZone({ ...ZONE, obstacles: 0.32 });
  const field = new CostField(zone.w, zone.h);
  for (let i = 0; i < field.cost.length; i++) field.cost[i] = zone.solid[i] ? 0 : 10;
  const goal = Math.floor(zone.routeY[60]) * zone.w + Math.floor(zone.routeX[60]);
  field.begin();
  field.addGoal(goal);
  field.solve();
  let blocked = 0;
  let lost = 0;
  for (let i = 0; i < field.cost.length; i += 7) {
    if (!field.reached(i)) continue;
    let at = i;
    for (let n = 0; at !== goal && n < 2000; n++) {
      at = field.downhill(at);
      blocked += zone.solid[at];
    }
    if (at !== goal) lost++;
  }
  expect(blocked).toBe(0);
  expect(lost).toBe(0);
});

it('keeps enemies out of obstacles and working modules, and surrounds the platform', () => {
  const sim = new Sim({ ...ZONE, horde: 500 }, build([], [['armour', 5, 4], ['armour', 3, 4], ['armour', 4, 3], ['armour', 4, 5], ['armour', 3, 3], ['armour', 5, 5], ['armour', 3, 5], ['armour', 5, 3]]));
  const sides = [0, 0, 0, 0];
  let inside = 0;
  for (let i = 0; i < 40 * STEPS_PER_SECOND && !sim.outcome; i++) {
    sim.step();
    const { horde } = sim;
    for (let e = 0; e < horde.count; e++) {
      const tile = Math.floor(horde.y[e]) * sim.zone.w + Math.floor(horde.x[e]);
      inside += sim.zone.solid[tile];
    }
  }
  for (let e = 0; e < sim.horde.count; e++) {
    const lx = sim.localX(sim.horde.x[e], sim.horde.y[e]);
    const ly = sim.localY(sim.horde.x[e], sim.horde.y[e]);
    const cell = sim.cellAt(lx, ly);
    if (cell >= 0 && Math.abs(lx) < 1.35 && Math.abs(ly) < 1.35) expect(sim.blocker[cell]).toBe(-1);
    if (Math.abs(lx) < 4 && Math.abs(ly) < 4) sides[Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 0 : 2) : ly > 0 ? 1 : 3]++;
  }
  expect(inside).toBe(0);
  console.log('Enemies next to the platform, front/right/back/left:', sides);
  expect(Math.min(...sides)).toBeGreaterThan(8);
});
