import { expect, it } from 'vitest';
import { GRID } from '../src/data/config';
import { Gait } from '../src/game/gait';
import { hasDeck, type Layout } from '../src/sim/layout';
import { DEFAULT_ORDERS, Sim } from '../src/sim/sim';
import { build, fullDeck, LAYOUTS, ZONE } from './helpers';

type Point = [number, number];
const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
const cross = (a: Point, b: Point, c: Point, d: Point) => turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b);

const SHAPES: Record<string, Layout> = {
  starting: LAYOUTS.starting,
  long: build([[0, 1], [2, 1]], []),
  cross: build([[0, 1], [2, 1], [1, 0], [1, 2]], []),
  lopsided: build([[2, 1], [2, 0]], []),
  full: fullDeck(),
};

for (const [name, layout] of Object.entries(SHAPES)) {
  it(`walks a route on eight legs without sliding, overstretching or crossing: ${name}`, () => {
    // The speed of the starting platform is enough here; only the shape matters.
    const sim = new Sim({ ...ZONE, horde: 0 }, structuredClone(LAYOUTS.starting), DEFAULT_ORDERS);
    const gait = new Gait((x, y) => x >= 0 && y >= 0 && x < GRID && y < GRID && hasDeck(layout, x, y), sim.x, sim.y, sim.angle);
    expect(gait.legs.length).toBe(8);
    let stretch = 0;
    let slides = 0;
    let crossings = 0;
    let fewestDown = 8;
    let steps = 0;
    while (!sim.outcome && sim.tick < 60 * 200) {
      sim.step();
      const before = gait.legs.map((l) => ({ ...l }));
      gait.walk(sim.x, sim.y, sim.angle);
      let down = 0;
      const lines = gait.legs.map((leg): Point[] => {
        const j = gait.joints(leg);
        return [[j.hipX, j.hipY], [j.kneeX, j.kneeY], [j.ankleX, j.ankleY], [j.tipX, j.tipY]];
      });
      for (let a = 0; a < 8; a++) {
        for (let b = a + 1; b < 8; b++) {
          for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if (cross(lines[a][i], lines[a][i + 1], lines[b][k], lines[b][k + 1])) crossings++;
        }
      }
      gait.legs.forEach((leg, i) => {
        const { hipX, hipY } = gait.joints(leg);
        stretch = Math.max(stretch, Math.hypot(leg.footX - hipX, leg.footY - hipY) / gait.reach);
        if (leg.lift > 0) return;
        down++;
        if (before[i].lift > 0) steps++;
        else if (leg.footX !== before[i].footX || leg.footY !== before[i].footY) slides++;
      });
      fewestDown = Math.min(fewestDown, down);
    }
    expect(slides).toBe(0);
    expect(crossings).toBe(0);
    expect(fewestDown).toBeGreaterThanOrEqual(4);
    expect(steps).toBeGreaterThan(100);
    expect(stretch).toBeLessThan(1.25);
  });
}
