import { STEPS_PER_SECOND } from '../data/config';
import type { Outcome, Sim } from './sim';

export interface WeaponReport {
  type: string;
  level: number;
  x: number;
  y: number;
  damage: number;
  kills: number;
  /** Seconds without ammo. */
  dry: number;
  destroyed: boolean;
}

export interface RunReport {
  outcome: Outcome;
  seconds: number;
  progress: number;
  kills: number;
  peakEnemies: number;
  /** Salvage from kills, before the storage limit. */
  salvage: number;
  losses: { type: string; seconds: number; cause: string }[];
  damageBySide: number[];
  damageBySource: Record<string, number>;
  operatorDamage: number;
  weapons: WeaponReport[];
}

export function makeReport(sim: Sim): RunReport {
  return {
    outcome: sim.outcome ?? 'cleared',
    seconds: sim.seconds,
    progress: sim.progress,
    kills: sim.kills,
    peakEnemies: sim.peakEnemies,
    salvage: Math.floor(sim.salvage),
    losses: sim.losses.map((l) => ({ type: l.type, seconds: l.tick / STEPS_PER_SECOND, cause: l.cause })),
    damageBySide: [...sim.damageBySide],
    damageBySource: { ...sim.damageBySource },
    operatorDamage: sim.operatorDamage,
    weapons: sim.modules
      .filter((m) => m.def.weapon && (m.alive || m.damage > 0 || sim.losses.some((l) => l.id === m.id)))
      .map((m) => ({ type: m.type, level: m.level, x: m.x, y: m.y, damage: m.damage, kills: m.kills, dry: m.dry / STEPS_PER_SECOND, destroyed: !m.alive }))
      .sort((a, b) => b.damage - a.damage),
  };
}
