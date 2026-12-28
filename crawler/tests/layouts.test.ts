import { describe, expect, it } from 'vitest';
import { LAYOUTS, run, ZONE } from './helpers';

describe('different layouts in the same zone', () => {
  const results = Object.entries(LAYOUTS).map(([name, layout]) => ({ name, ...run(layout) }));
  const by = (name: string) => results.find((r) => r.name === name)!;

  it('prints a comparison', () => {
    console.table(
      Object.fromEntries(
        results.map(({ name, sim, report }) => [name, {
          outcome: sim.outcome,
          seconds: Math.round(report.seconds),
          'route %': Math.round(report.progress * 100),
          kills: report.kills,
          peak: report.peakEnemies,
          lost: report.losses.length,
          'damage taken': Math.round(report.damageBySide.reduce((a, b) => a + b, 0)),
          operator: Math.round(sim.operator.hp),
          dry: Math.round(report.weapons.reduce((a, w) => a + w.dry, 0)),
          'max heat': Math.round(Math.max(...sim.heat)),
        }]),
      ),
    );
    expect(results.every((r) => r.sim.outcome !== null)).toBe(true);
  });

  it('gives every layout the same ground and route', () => {
    for (const r of results) {
      expect(r.sim.zone.solid).toEqual(results[0].sim.zone.solid);
      expect(r.sim.zone.routeY).toEqual(results[0].sim.zone.routeY);
    }
  });

  it('gives each layout a different result', () => {
    expect(new Set(results.map((r) => r.sim.checksum())).size).toBe(results.length);
  });

  it('rewards guns, and guns that cover every side', () => {
    expect(by('unarmed').report.kills).toBe(0);
    expect(by('unarmed').sim.outcome).not.toBe('cleared');
    expect(by('starting').report.kills).toBeGreaterThan(20);
    expect(by('two sections').report.kills).toBeGreaterThan(by('front guns only').report.kills);
  });

  it('credits all damage to a weapon', () => {
    for (const { report } of results) {
      expect(report.weapons.reduce((n, w) => n + w.kills, 0)).toBe(report.kills);
    }
  });

  it('uses the zone it was given', () => {
    expect(by('starting').sim.zone.spec).toEqual(ZONE);
  });
});
