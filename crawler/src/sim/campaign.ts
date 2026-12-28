import { BALANCE } from '../data/balance';
import { GRID } from '../data/config';
import { MODULES } from '../data/modules';
import { RESEARCH } from '../data/research';
import { ZONES, type Range } from '../data/zones';
import {
  addModule, hasDeck, hasSection, layoutStats, maxHp, moduleAt, moduleDef, openSections, startingLayout, type Layout, type PlacedModule,
} from './layout';
import type { RunReport } from './report';
import { hashSeed, Rng } from './rng';
import type { Sim } from './sim';
import type { ZoneSpec } from './zone';

/** What the player is told about one property of a zone: the number, a range, or nothing. */
export type Intel = { exact: number } | { from: number; to: number } | null;

export interface ZoneOption {
  name: string;
  spec: ZoneSpec;
  intel: { length: Intel; obstacles: Intel; horde: Intel; reward: Intel };
}

/** Everything that's saved between zones. Plain data only. */
export interface Campaign {
  version: 1;
  seed: string;
  /** Zones cleared so far. */
  depth: number;
  salvage: number;
  kills: number;
  layout: Layout;
  research: string[];
  options: ZoneOption[];
  /** Index into options once the player has committed to a zone. */
  chosen: number | null;
}

const C = BALANCE.campaign;

export function newCampaign(seed: string): Campaign {
  return {
    version: 1, seed, depth: 0, salvage: C.startingSalvage, kills: 0,
    layout: startingLayout(), research: [], options: zoneOptions(seed, 0), chosen: null,
  };
}

export function zoneOptions(seed: string, depth: number): ZoneOption[] {
  const rng = new Rng(hashSeed(seed, 'options', depth));
  const count = rng.int(2, 3);
  const types = Object.keys(ZONES);
  const taken = new Set<string>();
  const hordeGrowth = power(C.hordeGrowth, depth);
  const rewardGrowth = power(C.rewardGrowth, depth);
  const options: ZoneOption[] = [];
  for (let i = 0; i < count; i++) {
    const type = rng.pick(types);
    const def = ZONES[type];
    let name = rng.pick(def.places);
    while (taken.has(name)) name = rng.pick(def.places);
    taken.add(name);
    // Riskier zones pay better, give or take.
    const at = (r: Range, t: number) => r[0] + (r[1] - r[0]) * t;
    const risk = (i + rng.next()) / count;
    const long = rng.next();
    const pay = Math.min(1, Math.max(0, risk * 0.7 + long * 0.3 + rng.range(-0.15, 0.15)));
    const spec: ZoneSpec = {
      type,
      seed: hashSeed(seed, 'zone', depth, i),
      length: Math.round(at(def.length, long)),
      obstacles: at(def.obstacles, rng.next()),
      horde: Math.round(at(def.horde, risk) * hordeGrowth),
      reward: Math.round(at(def.reward, pay) * rewardGrowth),
    };
    options.push({
      name, spec,
      intel: {
        length: scout(rng, spec.length, 10),
        obstacles: scout(rng, Math.round(spec.obstacles * 100), 5),
        horde: scout(rng, spec.horde, 10),
        reward: scout(rng, spec.reward, 5),
      },
    });
  }
  // Don't always list them from safest to riskiest.
  for (let i = options.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options;
}

function power(base: number, n: number): number {
  let v = 1;
  for (let i = 0; i < n; i++) v *= base;
  return v;
}

function scout(rng: Rng, value: number, round: number): Intel {
  const roll = rng.next();
  const from = Math.floor((value * rng.range(0.6, 0.95)) / round) * round;
  const to = Math.ceil((value * rng.range(1.05, 1.4)) / round) * round;
  if (roll < 0.4) return { exact: value };
  return roll < 0.8 ? { from, to } : null;
}

export function chosenZone(c: Campaign): ZoneOption | null {
  return c.chosen === null ? null : c.options[c.chosen];
}

// Prices.

export function sectionCost(c: Campaign): number {
  return C.sectionCost + C.sectionCostStep * (c.layout.sections.length - 1);
}

export function upgradeCost(m: PlacedModule): number {
  return Math.ceil(moduleDef(m.type).cost * m.level * C.upgradeShare);
}

export function repairCost(m: PlacedModule): number {
  return Math.ceil(moduleDef(m.type).cost * C.repairShare * (1 - m.hp / maxHp(m)));
}

export function refund(m: PlacedModule): number {
  return Math.floor(moduleDef(m.type).cost * C.refundShare * (m.hp / maxHp(m)));
}

export function salvageLimit(c: Campaign): number {
  return layoutStats(c.layout, 1).salvageLimit;
}

export function maxLevel(c: Campaign): number {
  return Math.max(1, ...c.research.map((id) => RESEARCH[id]?.maxLevel ?? 1));
}

export function unlocked(c: Campaign, type: string): boolean {
  const def = moduleDef(type);
  return !def.fixed && (!def.locked || c.research.some((id) => RESEARCH[id]?.unlocks === type));
}

// Actions. Each returns false and changes nothing if it isn't allowed.

function pay(c: Campaign, cost: number): boolean {
  if (c.salvage < cost) return false;
  c.salvage -= cost;
  return true;
}

function freeCell(c: Campaign, x: number, y: number): boolean {
  return hasDeck(c.layout, x, y) && !moduleAt(c.layout, x, y);
}

export function buyModule(c: Campaign, type: string, x: number, y: number, dir: number): boolean {
  if (!unlocked(c, type) || !freeCell(c, x, y) || !pay(c, MODULES[type].cost)) return false;
  addModule(c.layout, type, x, y, dir);
  return true;
}

export function moveModule(c: Campaign, m: PlacedModule, x: number, y: number): boolean {
  if (moduleDef(m.type).fixed || !freeCell(c, x, y)) return false;
  m.x = x;
  m.y = y;
  return true;
}

export function rotateModule(m: PlacedModule): void {
  m.dir = (m.dir + 1) % 4;
}

export function dismantle(c: Campaign, m: PlacedModule): boolean {
  if (moduleDef(m.type).fixed) return false;
  // Work out the refund first: losing storage can lower the limit.
  c.salvage += refund(m);
  c.layout.modules = c.layout.modules.filter((o) => o !== m);
  c.salvage = Math.min(c.salvage, salvageLimit(c));
  return true;
}

export function repairModule(c: Campaign, m: PlacedModule): boolean {
  if (m.hp >= maxHp(m) || !pay(c, repairCost(m))) return false;
  m.hp = maxHp(m);
  return true;
}

export function upgradeModule(c: Campaign, m: PlacedModule): boolean {
  if (m.hp <= 0 || m.level >= maxLevel(c) || !pay(c, upgradeCost(m))) return false;
  const missing = maxHp(m) - m.hp;
  m.level++;
  m.hp = maxHp(m) - missing;
  return true;
}

export function buySection(c: Campaign, sx: number, sy: number): boolean {
  if (hasSection(c.layout, sx, sy) || !openSections(c.layout).some(([x, y]) => x === sx && y === sy)) return false;
  if (!pay(c, sectionCost(c))) return false;
  c.layout.sections.push([sx, sy]);
  return true;
}

export function canResearch(c: Campaign, id: string): boolean {
  const r = RESEARCH[id];
  return !!r && !c.research.includes(id) && (!r.needs || c.research.includes(r.needs));
}

export function doResearch(c: Campaign, id: string): boolean {
  if (!canResearch(c, id) || !pay(c, RESEARCH[id].cost)) return false;
  c.research.push(id);
  return true;
}

export function chooseZone(c: Campaign, index: number): boolean {
  if (c.chosen !== null || !c.options[index]) return false;
  c.chosen = index;
  return true;
}

export interface Payout {
  reward: number;
  fromKills: number;
  /** Salvage that didn't fit in storage. */
  lost: number;
}

/** Applies a cleared run: damage carries over, salvage comes in and new zones are offered. */
export function finishZone(c: Campaign, sim: Sim, report: RunReport): Payout {
  const zone = chosenZone(c);
  if (!zone) throw new Error('No zone was chosen');
  for (const m of c.layout.modules) {
    const run = sim.modules.find((r) => r.id === m.id);
    if (run) m.hp = run.alive ? Math.max(1, Math.round(run.hp)) : 0;
  }
  const total = c.salvage + zone.spec.reward + report.salvage;
  // Losing storage never takes away salvage from before the run.
  const kept = Math.max(c.salvage, Math.min(total, salvageLimit(c)));
  const payout: Payout = { reward: zone.spec.reward, fromKills: report.salvage, lost: total - kept };
  c.salvage = kept;
  c.kills += report.kills;
  c.depth++;
  c.options = zoneOptions(c.seed, c.depth);
  c.chosen = null;
  return payout;
}

/** Basic checks on a loaded save, so a broken one starts fresh instead of crashing. */
export function isCampaign(v: unknown): v is Campaign {
  const c = v as Campaign;
  return (
    !!c && c.version === 1 && typeof c.seed === 'string' && typeof c.salvage === 'number' && Number.isInteger(c.depth) &&
    Array.isArray(c.research) && Array.isArray(c.options) && c.options.length > 0 && c.options.every((o) => !!ZONES[o?.spec?.type]) &&
    (c.chosen === null || !!c.options[c.chosen]) &&
    Array.isArray(c.layout?.sections) && Array.isArray(c.layout?.modules) &&
    c.layout.modules.some((m) => m.type === 'cabin') &&
    c.layout.modules.every((m) => !!MODULES[m.type] && m.x >= 0 && m.y >= 0 && m.x < GRID && m.y < GRID)
  );
}
