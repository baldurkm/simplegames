import { expect, it } from 'vitest';
import {
  buyModule, buySection, chooseZone, chosenZone, dismantle, doResearch, finishZone, isCampaign, moveModule, newCampaign, repairModule, salvageLimit, upgradeModule,
} from '../src/sim/campaign';
import { maxHp, moduleAt, outwardDir } from '../src/sim/layout';
import { makeReport } from '../src/sim/report';
import { Sim } from '../src/sim/sim';

it('offers the same two or three zones for the same seed', () => {
  for (const seed of ['a', 'b', 'c', 'd']) {
    const c = newCampaign(seed);
    expect(c).toEqual(newCampaign(seed));
    expect([2, 3]).toContain(c.options.length);
  }
  expect(newCampaign('a').options).not.toEqual(newCampaign('b').options);
});

it('only allows building where and when it should', () => {
  const c = newCampaign('a');
  const before = c.salvage;
  expect(buyModule(c, 'laser', 5, 4, 0)).toBe(false);
  expect(buyModule(c, 'cabin', 5, 4, 0)).toBe(false);
  expect(buyModule(c, 'gun', 3, 3, 0)).toBe(false);
  expect(buyModule(c, 'gun', 0, 0, 0)).toBe(false);
  expect(c.salvage).toBe(before);
  expect(buyModule(c, 'gun', 5, 4, 0)).toBe(true);
  expect(c.salvage).toBe(before - 30);
  expect(moveModule(c, moduleAt(c.layout, 5, 4)!, 4, 3)).toBe(true);
  expect(moveModule(c, moduleAt(c.layout, 4, 4)!, 5, 4)).toBe(false);
  expect(dismantle(c, moduleAt(c.layout, 4, 4)!)).toBe(false);
  expect(buySection(c, 0, 0)).toBe(false);
  expect(buySection(c, 2, 1)).toBe(true);
  expect(buyModule(c, 'armour', 8, 4, 0)).toBe(true);
  c.salvage = 0;
  expect(buyModule(c, 'armour', 7, 4, 0)).toBe(false);
});

it('unlocks modules and levels through research', () => {
  const c = newCampaign('a');
  c.salvage = 1000;
  const gun = c.layout.modules.find((m) => m.type === 'gun')!;
  expect(upgradeModule(c, gun)).toBe(false);
  expect(doResearch(c, 'mark3')).toBe(false);
  expect(doResearch(c, 'mark2')).toBe(true);
  expect(upgradeModule(c, gun)).toBe(true);
  expect(upgradeModule(c, gun)).toBe(false);
  expect(doResearch(c, 'laser')).toBe(true);
  expect(buyModule(c, 'laser', 5, 4, 0)).toBe(true);
});

it('carries damage and salvage over, within the storage limit', () => {
  const c = newCampaign('a');
  chooseZone(c, 0);
  expect(chooseZone(c, 1)).toBe(false);
  const sim = new Sim(chosenZone(c)!.spec, c.layout);
  const gun = c.layout.modules.find((m) => m.type === 'gun')!;
  const engine = c.layout.modules.find((m) => m.type === 'engine')!;
  sim.damageModule(sim.modules.find((m) => m.id === gun.id)!, 9999, 'Test', 0);
  sim.damageModule(sim.modules.find((m) => m.id === engine.id)!, 50, 'Test', 0);
  sim.salvage = 5000;
  sim.outcome = 'cleared';
  const payout = finishZone(c, sim, makeReport(sim));
  expect(gun.hp).toBe(0);
  expect(engine.hp).toBe(maxHp(engine) - 50);
  expect(c.salvage).toBe(salvageLimit(c));
  expect(payout.lost).toBeGreaterThan(0);
  expect(c.depth).toBe(1);
  expect(c.chosen).toBe(null);
  expect(repairModule(c, gun)).toBe(true);
  expect(gun.hp).toBe(maxHp(gun));
});

it('survives being saved and rejects broken saves', () => {
  const c = newCampaign('a');
  expect(isCampaign(JSON.parse(JSON.stringify(c)))).toBe(true);
  expect(isCampaign(null)).toBe(false);
  expect(isCampaign({ version: 1 })).toBe(false);
});

it('faces new weapons outward', () => {
  const { layout } = newCampaign('a');
  expect(outwardDir(layout, 5, 4)).toBe(0);
  expect(outwardDir(layout, 3, 4)).toBe(2);
  expect(outwardDir(layout, 4, 5)).toBe(1);
  expect(outwardDir(layout, 4, 3)).toBe(3);
});
