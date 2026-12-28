import { BALANCE } from '../data/balance';
import { CENTRE, GRID, SECTION_SIZE, SECTIONS } from '../data/config';
import { MODULES, STARTING_MODULES, type ModuleDef } from '../data/modules';
import { clamp } from './math';

export interface PlacedModule {
  id: number;
  type: string;
  /** Cell on the platform grid. x runs from back to front, y from left to right. */
  x: number;
  y: number;
  /** 0 front, 1 right, 2 back, 3 left. */
  dir: number;
  level: number;
  /** 0 is a wreck: it leaves its cell open until it's rebuilt. */
  hp: number;
}

export interface Layout {
  /** Section positions, 0 to SECTIONS - 1 each way. */
  sections: [x: number, y: number][];
  modules: PlacedModule[];
  nextId: number;
}

export function moduleDef(type: string): ModuleDef {
  const def = MODULES[type];
  if (!def) throw new Error(`Unknown module type: ${type}`);
  return def;
}

export function levelFactor(level: number): number {
  return 1 + BALANCE.campaign.levelBonus * (level - 1);
}

export function maxHp(m: { type: string; level: number }): number {
  return Math.round(moduleDef(m.type).hp * levelFactor(m.level));
}

export function startingLayout(): Layout {
  const middle = Math.floor(SECTIONS / 2);
  const layout: Layout = { sections: [[middle, middle]], modules: [], nextId: 1 };
  for (const m of STARTING_MODULES) addModule(layout, m.type, m.x, m.y, m.dir);
  return layout;
}

export function addModule(layout: Layout, type: string, x: number, y: number, dir: number, level = 1): PlacedModule {
  const m: PlacedModule = { id: layout.nextId++, type, x, y, dir, level, hp: maxHp({ type, level }) };
  layout.modules.push(m);
  return m;
}

export function hasSection(layout: Layout, sx: number, sy: number): boolean {
  return layout.sections.some(([x, y]) => x === sx && y === sy);
}

export function hasDeck(layout: Layout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= GRID || y >= GRID) return false;
  return hasSection(layout, Math.floor(x / SECTION_SIZE), Math.floor(y / SECTION_SIZE));
}

export function moduleAt(layout: Layout, x: number, y: number): PlacedModule | undefined {
  return layout.modules.find((m) => m.x === x && m.y === y);
}

/** The way a new weapon should face: towards the closest edge, and between equals the side with fewer weapons. */
export function outwardDir(layout: Layout, x: number, y: number): number {
  const step = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let best = 0;
  let bestScore = Infinity;
  // Front and back first, since the starting weapons cover the sides.
  for (const dir of [0, 2, 1, 3]) {
    let cells = 0;
    while (hasDeck(layout, x + step[dir][0] * (cells + 1), y + step[dir][1] * (cells + 1))) cells++;
    const facing = layout.modules.filter((m) => m.dir === dir && moduleDef(m.type).weapon).length;
    const score = cells * 100 + facing;
    if (score < bestScore) {
      bestScore = score;
      best = dir;
    }
  }
  return best;
}

/** Free section positions that share an edge with the platform. */
export function openSections(layout: Layout): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < SECTIONS; y++) {
    for (let x = 0; x < SECTIONS; x++) {
      if (hasSection(layout, x, y)) continue;
      if (hasSection(layout, x - 1, y) || hasSection(layout, x + 1, y) || hasSection(layout, x, y - 1) || hasSection(layout, x, y + 1)) {
        out.push([x, y]);
      }
    }
  }
  return out;
}

export interface DriveStats {
  weight: number;
  powerMade: number;
  powerUsed: number;
  /** Share of the needed power that's available, up to 1. */
  power: number;
  speed: number;
  turn: number;
  salvageLimit: number;
}

export interface StatModule {
  def: ModuleDef;
  level: number;
  /** Working, so not destroyed or shut down by heat. */
  running: boolean;
  alive: boolean;
}

/** Shared by the build screen and the simulation, so the numbers shown are the ones used. */
export function driveStats(sectionCount: number, modules: readonly StatModule[], throttle: number): DriveStats {
  const d = BALANCE.drive;
  let weight = sectionCount * d.sectionWeight;
  let powerMade = 0;
  let powerUsed = 0;
  let thrust = 0;
  let salvageLimit = BALANCE.campaign.salvageLimit;
  for (const { def, level, running, alive } of modules) {
    if (!alive) continue;
    weight += def.weight;
    const f = levelFactor(level);
    salvageLimit += Math.round((def.salvageLimit ?? 0) * f);
    if (!running) continue;
    const load = def.role === 'engine' ? throttle : 1;
    powerMade += (def.powerMade ?? 0) * f;
    powerUsed += (def.powerUsed ?? 0) * load;
    thrust += (def.thrust ?? 0) * f * load;
  }
  const power = powerUsed > powerMade ? powerMade / powerUsed : 1;
  const push = (thrust * power) / weight;
  return {
    weight, powerMade, powerUsed, power, salvageLimit,
    speed: clamp(d.crawlSpeed + d.speedPerThrust * push, 0, d.maxSpeed),
    turn: clamp(d.baseTurn + d.turnPerThrust * push, 0, d.maxTurn),
  };
}

export function layoutStats(layout: Layout, throttle: number): DriveStats {
  const list = layout.modules.map((m) => ({ def: moduleDef(m.type), level: m.level, running: m.hp > 0, alive: m.hp > 0 }));
  return driveStats(layout.sections.length, list, throttle);
}

/** Cell to platform-local tiles, with the cabin at 0,0. */
export function cellToLocal(c: number): number {
  return c - CENTRE;
}
