import { describe, expect, it } from 'vitest';
import { STEPS_PER_SECOND } from '../src/data/config';
import { atan2, cos, sin } from '../src/sim/math';
import { Sim } from '../src/sim/sim';
import { startingLayout } from '../src/sim/layout';
import { LAYOUTS, run, ZONE } from './helpers';

describe('repeatability', () => {
  const orders = [
    { at: 300, speed: 'full' as const },
    { at: 900, target: 'crowds' as const },
    { at: 1500, repair: 'weapon' as const, speed: 'slow' as const },
  ];
  const play = (seed: number, list = orders) => {
    const sim = new Sim({ ...ZONE, seed }, LAYOUTS['two sections']);
    while (!sim.outcome && sim.tick < 3000) {
      for (const { at, ...change } of list) if (at === sim.tick) sim.order(change);
      sim.step();
    }
    return sim;
  };

  it('gives the same result for the same seed, layout and orders', () => {
    const a = play(7);
    const b = play(7);
    expect(a.horde.count).toBeGreaterThan(0);
    expect(b.checksum()).toBe(a.checksum());
    // Replaying the log gives the same run too.
    const c = play(7, a.orderLog.map(({ tick, ...change }) => ({ at: tick, ...change })) as typeof orders);
    expect(c.checksum()).toBe(a.checksum());
  });

  it('changes with the seed or the orders', () => {
    const a = play(7).checksum();
    expect(play(8).checksum()).not.toBe(a);
    expect(play(7, orders.slice(1)).checksum()).not.toBe(a);
  });

  it('is not affected by someone watching', () => {
    const quiet = new Sim(ZONE, startingLayout());
    const watched = new Sim(ZONE, startingLayout());
    let events = 0;
    watched.onEvent = () => events++;
    for (let i = 0; i < 1800; i++) {
      quiet.step();
      watched.step();
    }
    expect(events).toBeGreaterThan(0);
    expect(watched.checksum()).toBe(quiet.checksum());
  });
});

it('has accurate trigonometry', () => {
  for (let a = -10; a < 10; a += 0.013) {
    expect(sin(a)).toBeCloseTo(Math.sin(a), 6);
    expect(cos(a)).toBeCloseTo(Math.cos(a), 6);
    expect(atan2(sin(a), cos(a))).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a)), 6);
  }
});

it('has the operator reload, repair and put out fires', () => {
  const sim = new Sim({ ...ZONE, horde: 0 }, startingLayout());
  const gun = sim.modules.find((m) => m.type === 'gun')!;
  const engine = sim.modules.find((m) => m.type === 'engine')!;
  gun.ammo = 0;
  engine.hp = 20;
  sim.fire[sim.modules.find((m) => m.type === 'storage')!.cell] = 0.3;
  for (let i = 0; i < 20 * STEPS_PER_SECOND; i++) sim.step();
  expect(Math.max(...sim.fire)).toBe(0);
  expect(gun.ammo).toBe(gun.maxAmmo);
  expect(engine.hp).toBeGreaterThanOrEqual(engine.maxHp * 0.69);
});

it('can hit an enemy touching any side of the starting platform', () => {
  for (const [lx, ly] of [[-1.9, 0], [-1.9, 1.4], [-1.9, -1.4], [1.9, 0], [0, 1.9], [0, -1.9]]) {
    const sim = new Sim({ ...ZONE, horde: 0 }, startingLayout());
    const { horde } = sim;
    horde.count = 1;
    horde.x[0] = sim.worldX(lx, ly);
    horde.y[0] = sim.worldY(lx, ly);
    horde.hp[0] = 10;
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.kills).toBe(1);
  }
});

it('ends the run when the cabin or the operator is lost', () => {
  const a = new Sim(ZONE, startingLayout());
  a.damageModule(a.modules.find((m) => m.type === 'cabin')!, 9999, 'Test', 0);
  a.step();
  expect(a.outcome).toBe('platform');
  const b = new Sim(ZONE, startingLayout());
  b.operator.hurt(9999);
  b.step();
  expect(b.outcome).toBe('operator');
});

it('gives a report that adds up', () => {
  const { sim, report } = run(LAYOUTS.starting);
  const bites = report.damageBySource.Biter ?? 0;
  expect(report.damageBySide.reduce((a, b) => a + b, 0)).toBeCloseTo(bites, 3);
  expect(report.losses.length).toBe(sim.modules.filter((m) => !m.alive).length);
});
