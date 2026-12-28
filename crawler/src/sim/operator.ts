import { BALANCE } from '../data/balance';
import { CENTRE, DT, GRID } from '../data/config';
import { CostField } from './field';
import type { RunModule, Sim } from './sim';

export type Job = 'idle' | 'fire' | 'pickup' | 'reload' | 'repair';

/** More urgent jobs interrupt less urgent ones. */
const URGENCY: Record<Job, number> = { idle: 0, repair: 1, reload: 2, pickup: 2, fire: 3 };

/** Moves around the platform and works on neighbouring cells. */
export class Operator {
  /** Platform-local tiles. */
  x = 0;
  y = 0;
  hp = BALANCE.operator.hp;
  crates = 0;
  job: Job = 'idle';
  /** Cell being worked on. */
  target = 0;
  /** Seconds spent on the current pickup or reload. */
  private work = 0;
  private readonly field = new CostField(GRID, GRID);

  constructor(private readonly sim: Sim) {}

  get cellX(): number {
    return Math.floor(this.x + CENTRE + 0.5);
  }
  get cellY(): number {
    return Math.floor(this.y + CENTRE + 0.5);
  }
  get cell(): number {
    return this.cellY * GRID + this.cellX;
  }
  /** Bites can't reach the operator inside the cabin. */
  get sheltered(): boolean {
    return this.moduleOn(this.cell)?.def.role === 'cabin';
  }

  hurt(amount: number): void {
    this.hp -= amount;
    this.sim.operatorDamage += amount;
  }

  step(): void {
    const burning = this.sim.fire[this.cell];
    if (burning > 0) this.hurt(burning * BALANCE.fire.operatorDamage * DT);
    if (this.job === 'idle' || this.finished() || this.sim.tick % 15 === 0) this.think();
    const near = Math.max(Math.abs((this.target % GRID) - this.cellX), Math.abs(Math.floor(this.target / GRID) - this.cellY)) <= 1;
    if (near && this.job !== 'idle') this.doWork();
    else this.walk();
  }

  private moduleOn(cell: number): RunModule | undefined {
    const i = this.sim.blocker[cell];
    return i < 0 ? undefined : this.sim.modules[i];
  }

  /** True once there's nothing left to do, or enemies have made it too dangerous. */
  private finished(): boolean {
    const { sim } = this;
    const m = this.moduleOn(this.target);
    if (this.overrun(this.target)) return true;
    switch (this.job) {
      case 'fire': return sim.fire[this.target] <= 0;
      case 'repair': return !m || m.hp >= m.maxHp * BALANCE.operator.repairLimit;
      case 'reload': return !m || this.crates <= 0 || m.ammo >= m.maxAmmo * 0.9;
      case 'pickup': return !m || this.crates > 0;
      default: return true;
    }
  }

  private think(): void {
    const [job, target] = this.chooseJob();
    if (job === this.job && target === this.target) return this.plan();
    // Finish the current job unless something more urgent comes up.
    if (!this.finished() && URGENCY[job] <= URGENCY[this.job]) return this.plan();
    this.job = job;
    this.target = target;
    this.work = 0;
    this.plan();
  }

  private chooseJob(): [Job, number] {
    const { sim } = this;
    const O = BALANCE.operator;
    const nearestTo = (cells: number[]) => cells.reduce((best, c) => (best < 0 || this.distance(c) < this.distance(best) ? c : best), -1);

    const fires: number[] = [];
    for (let c = 0; c < sim.fire.length; c++) if (sim.fire[c] > 0 && !this.overrun(c)) fires.push(c);
    if (fires.length) return ['fire', nearestTo(fires)];

    let empty: RunModule | undefined;
    for (const m of sim.modules) {
      if (!m.alive || !m.maxAmmo || m.ammo > m.maxAmmo * O.reloadBelow || this.overrun(m.cell)) continue;
      if (!empty || m.ammo / m.maxAmmo < empty.ammo / empty.maxAmmo) empty = m;
    }
    if (empty) {
      if (this.crates > 0) return ['reload', empty.cell];
      const stores = sim.modules.filter((m) => m.alive && m.def.ammoSource && !this.overrun(m.cell)).map((m) => m.cell);
      return ['pickup', stores.length ? nearestTo(stores) : this.cabinCell()];
    }

    let worst: RunModule | undefined;
    let worstScore = Infinity;
    for (const m of sim.modules) {
      if (!m.alive || m.hp >= m.maxHp * (O.repairLimit - 0.05) || this.overrun(m.cell)) continue;
      const score = m.hp / m.maxHp + (m.def.role === sim.orders.repair ? 0 : 1);
      if (score < worstScore) {
        worstScore = score;
        worst = m;
      }
    }
    if (worst) return ['repair', worst.cell];
    return ['idle', this.cabinCell()];
  }

  private cabinCell(): number {
    return CENTRE * GRID + CENTRE;
  }

  private distance(cell: number): number {
    const dx = (cell % GRID) - CENTRE - this.x;
    const dy = Math.floor(cell / GRID) - CENTRE - this.y;
    return dx * dx + dy * dy;
  }

  /** Enemies have climbed onto this cell or a neighbouring one. The cabin always counts as safe. */
  private overrun(cell: number): boolean {
    if (cell === this.cabinCell()) return false;
    const cx = cell % GRID;
    const cy = Math.floor(cell / GRID);
    for (let y = Math.max(0, cy - 1); y <= Math.min(GRID - 1, cy + 1); y++) {
      for (let x = Math.max(0, cx - 1); x <= Math.min(GRID - 1, cx + 1); x++) if (this.sim.horde.boarders[y * GRID + x]) return true;
    }
    return false;
  }

  /** Finds the way to the target, around fires and boarders where possible. */
  private plan(): void {
    const { sim, field } = this;
    for (let c = 0; c < field.cost.length; c++) {
      if (!sim.deck[c]) field.cost[c] = 0;
      else field.cost[c] = Math.min(180, (sim.blocker[c] >= 0 ? 20 : 10) + (sim.fire[c] > 0 ? 60 : 0) + sim.horde.boarders[c] * 50);
    }
    field.begin();
    field.addGoal(this.target);
    field.solve();
  }

  private walk(): void {
    const here = this.cell;
    if (here === this.target) {
      this.moveTo(here);
      return;
    }
    const next = this.field.downhill(here);
    if (next >= 0) this.moveTo(next);
  }

  private moveTo(cell: number): void {
    const dx = (cell % GRID) - CENTRE - this.x;
    const dy = Math.floor(cell / GRID) - CENTRE - this.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const step = BALANCE.operator.speed * (this.sim.blocker[this.cell] >= 0 ? 0.5 : 1) * DT;
    if (d <= step) {
      this.x += dx;
      this.y += dy;
    } else {
      this.x += (dx / d) * step;
      this.y += (dy / d) * step;
    }
  }

  private doWork(): void {
    const { sim } = this;
    const O = BALANCE.operator;
    const m = this.moduleOn(this.target);
    if (this.job === 'fire') {
      sim.fire[this.target] = Math.max(0, sim.fire[this.target] - O.extinguishRate * DT);
    } else if (this.job === 'repair' && m) {
      m.hp = Math.max(m.hp, Math.min(m.maxHp * O.repairLimit, m.hp + O.repairRate * DT));
    } else if (this.job === 'pickup' && m) {
      this.work += DT;
      if (this.work >= (m.def.ammoSource ? O.pickupTime : O.slowPickupTime)) this.crates = O.crates;
    } else if (this.job === 'reload' && m) {
      this.work += DT;
      if (this.work >= O.reloadTime) {
        m.ammo = m.maxAmmo;
        this.crates--;
        this.work = 0;
        sim.onEvent?.({ type: 'reload', x: sim.worldX(this.x, this.y), y: sim.worldY(this.x, this.y) });
      }
    }
  }
}
