import { STEPS_PER_SECOND } from '../src/data/config';
import { addModule, startingLayout, type Layout } from '../src/sim/layout';
import { makeReport, type RunReport } from '../src/sim/report';
import { DEFAULT_ORDERS, Sim, type Orders } from '../src/sim/sim';
import type { ZoneSpec } from '../src/sim/zone';

export const ZONE: ZoneSpec = { type: 'badlands', seed: 12345, length: 150, obstacles: 0.2, horde: 110, reward: 80 };

/** Sections, then rows of the 9x9 grid from left side to right side; columns run back to front. */
export function build(sections: [number, number][], modules: [type: string, x: number, y: number, dir?: number, level?: number][]): Layout {
  const layout = startingLayout();
  layout.modules = layout.modules.filter((m) => m.type === 'cabin');
  layout.sections = [[1, 1], ...sections];
  for (const [type, x, y, dir = 0, level = 1] of modules) addModule(layout, type, x, y, dir, level);
  return layout;
}

export const LAYOUTS: Record<string, Layout> = {
  starting: startingLayout(),
  unarmed: build([], [['engine', 3, 4], ['generator', 3, 3], ['storage', 3, 5]]),
  'front guns only': build([], [['gun', 5, 3, 0], ['gun', 5, 5, 0], ['engine', 3, 4], ['generator', 3, 3], ['storage', 3, 5]]),
  'four-way guns': build([], [['gun', 5, 4, 0], ['gun', 4, 5, 1], ['gun', 3, 4, 2], ['gun', 4, 3, 3], ['engine', 3, 3], ['generator', 3, 5], ['storage', 5, 5]]),
  'two sections': build([[2, 1]], [
    ['gun', 8, 3, 0], ['gun', 8, 5, 0], ['gun', 6, 3, 3], ['gun', 6, 5, 1], ['gun', 3, 5, 1], ['gun', 3, 3, 3],
    ['engine', 3, 4], ['engine', 5, 4], ['generator', 4, 3], ['storage', 4, 5], ['armour', 8, 4],
  ]),
};

export function fullDeck(): Layout {
  const sections: [number, number][] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) if (x !== 1 || y !== 1) sections.push([x, y]);
  const modules: [string, number, number, number, number][] = [];
  for (let y = 0; y < 9; y++) {
    for (let x = 0; x < 9; x++) {
      const edge = Math.min(x, y, 8 - x, 8 - y);
      const dir = x === 8 ? 0 : y === 8 ? 1 : x === 0 ? 2 : 3;
      if (edge === 0 && (x + y) % 2 === 0) modules.push(['gun', x, y, dir, 2]);
      else if (edge === 0) modules.push(['armour', x, y, 0, 2]);
      else if (edge === 1 && (x + y) % 2 === 0) modules.push([(x + y) % 4 ? 'storage' : 'engine', x, y, 0, 2]);
      else if (edge === 2 && (x + y) % 4 === 1) modules.push(['generator', x, y, 0, 2]);
    }
  }
  return build(sections, modules);
}

export function run(layout: Layout, spec: ZoneSpec = ZONE, orders: Partial<Orders> = {}, limit = 600): { sim: Sim; report: RunReport } {
  const sim = new Sim(spec, structuredClone(layout), { ...DEFAULT_ORDERS, ...orders });
  while (!sim.outcome && sim.tick < limit * STEPS_PER_SECOND) sim.step();
  return { sim, report: makeReport(sim) };
}
