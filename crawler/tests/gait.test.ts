import { expect, it } from 'vitest';
import { GRID } from '../src/data/config';
import { Gait } from '../src/game/gait';
import { hasDeck, type Layout } from '../src/sim/layout';
import { DEFAULT_ORDERS, Sim } from '../src/sim/sim';
import { build, fullDeck, LAYOUTS, ZONE } from './helpers';

const SHAPES: Record<string, Layout> = {
  starting: LAYOUTS.starting,
  long: build([[0, 1], [2, 1]], []),
  cross: build([[0, 1], [2, 1], [1, 0], [1, 2]], []),
  lopsided: build([[2, 1], [2, 0]], []),
  full: fullDeck(),
};

for (const [name, layout] of Object.entries(SHAPES)) {
  it(`walks a route on eight legs without sliding or overstretching: ${name}`, () => {
    // The speed of the starting platform is enough here; only the shape matters.
    const sim = new Sim({ ...ZONE, horde: 0 }, structuredClone(LAYOUTS.starting), DEFAULT_ORDERS);
    const gait = new Gait((x, y) => x >= 0 && y >= 0 && x < GRID && y < GRID && hasDeck(layout, x, y), sim.x, sim.y, sim.angle);
    expect(gait.legs.length).toBe(8);
    const full = gait.upper + gait.lower;
    let stretch = 0;
    let slides = 0;
    let fewestDown = 8;
    let steps = 0;
    while (!sim.outcome && sim.tick < 60 * 200) {
      sim.step();
      const before = gait.legs.map((l) => ({ ...l }));
      gait.walk(sim.x, sim.y, sim.angle);
      let down = 0;
      gait.legs.forEach((leg, i) => {
        const { hipX, hipY } = gait.joints(leg);
        stretch = Math.max(stretch, Math.hypot(leg.footX - hipX, leg.footY - hipY) / full);
        if (leg.lift > 0) return;
        down++;
        if (before[i].lift > 0) steps++;
        else if (leg.footX !== before[i].footX || leg.footY !== before[i].footY) slides++;
      });
      fewestDown = Math.min(fewestDown, down);
    }
    expect(slides).toBe(0);
    expect(fewestDown).toBeGreaterThanOrEqual(4);
    expect(steps).toBeGreaterThan(100);
    expect(stretch).toBeLessThanOrEqual(1.02);
  });
}
