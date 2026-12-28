import { BALANCE } from '../data/balance';
import { CENTRE, DT, GRID, STEPS_PER_SECOND } from '../data/config';
import type { ModuleDef, Role } from '../data/modules';
import { Horde } from './horde';
import { driveStats, hasDeck, levelFactor, maxHp, moduleDef, type DriveStats, type Layout } from './layout';
import { atan2, clamp, cos, PI, sin, wrapAngle } from './math';
import { Operator } from './operator';
import { Rng } from './rng';
import { updateHeatAndFire } from './systems';
import { Weapons } from './weapons';
import { generateZone, type Zone, type ZoneSpec } from './zone';

export type Outcome = 'cleared' | 'operator' | 'platform';
export type SpeedOrder = keyof typeof BALANCE.drive.throttle;
export type TargetOrder = 'nearest' | 'boarders' | 'weakest' | 'crowds';
export type RepairOrder = 'worst' | Exclude<Role, 'storage'>;

export interface Orders {
  speed: SpeedOrder;
  target: TargetOrder;
  repair: RepairOrder;
}

export const DEFAULT_ORDERS: Orders = { speed: 'cruise', target: 'nearest', repair: 'worst' };

/** Orders are logged with the step they took effect on, so a run can be replayed. */
export interface OrderEntry extends Partial<Orders> {
  tick: number;
}

/** What the renderer and sound need to know. Nothing in the simulation depends on these. */
export type SimEvent =
  | { type: 'shot'; sound: string; x: number; y: number }
  | { type: 'beam'; sound: string; x: number; y: number; x2: number; y2: number }
  | { type: 'kill'; x: number; y: number }
  | { type: 'bite'; x: number; y: number }
  | { type: 'destroyed'; x: number; y: number }
  | { type: 'reload'; x: number; y: number };

export interface RunModule {
  id: number;
  type: string;
  def: ModuleDef;
  level: number;
  x: number;
  y: number;
  dir: number;
  cell: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  overheated: boolean;
  ammo: number;
  maxAmmo: number;
  cooldown: number;
  /** World angle of the last shot. */
  aim: number;
  damage: number;
  kills: number;
  /** Steps spent with no ammo. */
  dry: number;
}

export interface Loss {
  id: number;
  type: string;
  tick: number;
  cause: string;
}

/** Index into damageBySide. */
export const SIDES = ['Front', 'Right', 'Back', 'Left'] as const;

export class Sim {
  readonly zone: Zone;
  readonly rng: Rng;
  tick = 0;
  outcome: Outcome | null = null;
  orders: Orders;
  readonly orderLog: OrderEntry[] = [];
  onEvent: ((e: SimEvent) => void) | null = null;

  // Platform position now and one step ago.
  x: number;
  y: number;
  angle: number;
  px: number;
  py: number;
  pangle: number;
  c = 1;
  s = 0;
  pc = 1;
  ps = 0;
  routeIndex = 0;

  /** 1 where the platform has a cell. */
  readonly deck = new Uint8Array(GRID * GRID);
  /** Index of the working module on each cell, or -1. */
  readonly blocker = new Int16Array(GRID * GRID).fill(-1);
  readonly heat = new Float64Array(GRID * GRID);
  readonly fire = new Float64Array(GRID * GRID);
  readonly modules: RunModule[];
  readonly sectionCount: number;
  stats: DriveStats;

  readonly horde: Horde;
  readonly weapons: Weapons;
  readonly operator: Operator;

  kills = 0;
  salvage = 0;
  peakEnemies = 0;
  readonly losses: Loss[] = [];
  readonly damageBySide = [0, 0, 0, 0];
  readonly damageBySource: Record<string, number> = {};
  operatorDamage = 0;

  constructor(readonly spec: ZoneSpec, layout: Layout, orders: Orders = DEFAULT_ORDERS) {
    this.zone = generateZone(spec);
    this.rng = new Rng(spec.seed ^ 0x5bd1e995);
    this.orders = { ...orders };
    this.sectionCount = layout.sections.length;
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) this.deck[y * GRID + x] = hasDeck(layout, x, y) ? 1 : 0;

    this.modules = layout.modules.map((m) => {
      const def = moduleDef(m.type);
      const maxAmmo = Math.round((def.weapon?.ammo ?? 0) * levelFactor(m.level));
      return {
        id: m.id, type: m.type, def, level: m.level, x: m.x, y: m.y, dir: m.dir, cell: m.y * GRID + m.x,
        hp: m.hp, maxHp: maxHp(m), alive: m.hp > 0, overheated: false,
        ammo: maxAmmo, maxAmmo, cooldown: 0, aim: 0, damage: 0, kills: 0, dry: 0,
      };
    });
    this.modules.forEach((m, i) => {
      if (m.alive) this.blocker[m.cell] = i;
    });

    const { routeX, routeY } = this.zone;
    this.x = this.px = routeX[0];
    this.y = this.py = routeY[0];
    this.angle = this.pangle = atan2(routeY[4] - routeY[0], routeX[4] - routeX[0]);
    this.c = this.pc = cos(this.angle);
    this.s = this.ps = sin(this.angle);
    for (const m of this.modules) m.aim = this.angle + (m.dir * PI) / 2;

    this.stats = this.computeStats();
    this.horde = new Horde(this);
    this.weapons = new Weapons(this);
    this.operator = new Operator(this);
  }

  /** Share of the route covered. */
  get progress(): number {
    return this.routeIndex / (this.zone.routeX.length - 1);
  }

  get seconds(): number {
    return this.tick / STEPS_PER_SECOND;
  }

  order(change: Partial<Orders>): void {
    this.orders = { ...this.orders, ...change };
    this.orderLog.push({ tick: this.tick, ...change });
  }

  step(): void {
    if (this.outcome) return;
    if (this.tick % 6 === 0) {
      updateHeatAndFire(this, DT * 6);
      this.stats = this.computeStats();
    }
    this.drive();
    this.horde.step();
    this.weapons.step();
    this.operator.step();
    this.horde.removeDead();
    this.tick++;
    if (this.operator.hp <= 0) this.outcome = 'operator';
    else if (!this.outcome && this.routeIndex >= this.zone.routeX.length - 2) this.outcome = 'cleared';
  }

  private computeStats(): DriveStats {
    const list = this.modules.map((m) => ({ def: m.def, level: m.level, alive: m.alive, running: m.alive && !m.overheated }));
    return driveStats(this.sectionCount, list, BALANCE.drive.throttle[this.orders.speed]);
  }

  private drive(): void {
    this.px = this.x;
    this.py = this.y;
    this.pangle = this.angle;
    this.pc = this.c;
    this.ps = this.s;

    const { routeX, routeY } = this.zone;
    const last = routeX.length - 1;
    const distSq = (i: number) => (routeX[i] - this.x) * (routeX[i] - this.x) + (routeY[i] - this.y) * (routeY[i] - this.y);
    while (this.routeIndex < last && distSq(this.routeIndex + 1) <= distSq(this.routeIndex)) this.routeIndex++;

    const aim = Math.min(last, this.routeIndex + BALANCE.drive.lookAhead);
    const off = wrapAngle(atan2(routeY[aim] - this.y, routeX[aim] - this.x) - this.angle);
    const turn = this.stats.turn * DT;
    this.angle = wrapAngle(this.angle + clamp(off, -turn, turn));
    this.c = cos(this.angle);
    this.s = sin(this.angle);
    // Slow down for bends, so a clumsy platform stays on the route.
    const speed = this.stats.speed * clamp(1 - Math.abs(off) / 0.9, 0.1, 1) * DT;
    this.x += this.c * speed;
    this.y += this.s * speed;
  }

  // Platform-local tiles have the cabin at 0,0, x forward and y to the right.
  localX(wx: number, wy: number): number {
    return (wx - this.x) * this.c + (wy - this.y) * this.s;
  }
  localY(wx: number, wy: number): number {
    return (wy - this.y) * this.c - (wx - this.x) * this.s;
  }
  worldX(lx: number, ly: number): number {
    return this.x + lx * this.c - ly * this.s;
  }
  worldY(lx: number, ly: number): number {
    return this.y + lx * this.s + ly * this.c;
  }

  /** Grid cell under a local point, or -1 when it's off the platform. */
  cellAt(lx: number, ly: number): number {
    const x = Math.floor(lx + CENTRE + 0.5);
    const y = Math.floor(ly + CENTRE + 0.5);
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return -1;
    const cell = y * GRID + x;
    return this.deck[cell] ? cell : -1;
  }

  /** side is an index into SIDES, or -1 for damage from the platform itself. */
  damageModule(m: RunModule, amount: number, source: string, side: number): void {
    if (!m.alive) return;
    const dealt = Math.min(amount, m.hp);
    m.hp -= dealt;
    this.damageBySource[source] = (this.damageBySource[source] ?? 0) + dealt;
    if (side >= 0) this.damageBySide[side] += dealt;
    if (m.hp > 0) return;

    m.alive = false;
    this.blocker[m.cell] = -1;
    this.losses.push({ id: m.id, type: m.type, tick: this.tick, cause: source });
    const lx = m.x - CENTRE;
    const ly = m.y - CENTRE;
    this.onEvent?.({ type: 'destroyed', x: this.worldX(lx, ly), y: this.worldY(lx, ly) });
    if (m.def.fireOnDestroyed && this.rng.next() < m.def.fireOnDestroyed) this.fire[m.cell] = Math.max(this.fire[m.cell], 0.6);
    if (m.def.role === 'cabin') this.outcome = 'platform';
  }

  /** Changes if anything about the run differs. Used to check that replays match. */
  checksum(): number {
    let h = 2166136261;
    const floats = new Float64Array(1);
    const bytes = new Uint8Array(floats.buffer);
    const add = (v: number) => {
      floats[0] = v;
      for (let i = 0; i < 8; i++) h = Math.imul(h ^ bytes[i], 16777619);
    };
    [this.tick, this.x, this.y, this.angle, this.rng.state, this.kills, this.salvage, this.operator.hp, this.operator.x, this.operator.y].forEach(add);
    for (const m of this.modules) [m.hp, m.ammo, m.damage, m.kills].forEach(add);
    for (let i = 0; i < this.heat.length; i++) {
      add(this.heat[i]);
      add(this.fire[i]);
    }
    add(this.horde.count);
    for (let i = 0; i < this.horde.count; i++) {
      add(this.horde.x[i]);
      add(this.horde.y[i]);
      add(this.horde.hp[i]);
    }
    return h >>> 0;
  }
}
