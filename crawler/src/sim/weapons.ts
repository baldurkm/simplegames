import { CENTRE, DT, MAX_SHOTS } from '../data/config';
import type { WeaponDef } from '../data/modules';
import { levelFactor } from './layout';
import { atan2, cos, PI, sin } from './math';
import type { RunModule, Sim } from './sim';

const RAD = PI / 180;

export class Weapons {
  // Projectiles in flight.
  count = 0;
  readonly x = new Float32Array(MAX_SHOTS);
  readonly y = new Float32Array(MAX_SHOTS);
  readonly vx = new Float32Array(MAX_SHOTS);
  readonly vy = new Float32Array(MAX_SHOTS);
  private readonly life = new Float32Array(MAX_SHOTS);
  private readonly damage = new Float32Array(MAX_SHOTS);
  private readonly owner = new Uint16Array(MAX_SHOTS);
  /** Enemies already hit by the current beam. */
  private hits: number[] = [];

  constructor(private readonly sim: Sim) {}

  step(): void {
    this.moveShots();
    const { sim } = this;
    for (let i = 0; i < sim.modules.length; i++) {
      const m = sim.modules[i];
      const w = m.def.weapon;
      if (!w || !m.alive) continue;
      if (w.ammo && m.ammo <= 0) {
        m.dry++;
        continue;
      }
      if (m.overheated) continue;
      if (m.cooldown > 0) {
        m.cooldown -= DT * (m.def.powerUsed ? sim.stats.power : 1);
        continue;
      }
      if (!this.fire(i, m, w)) m.cooldown = 0.1;
    }
  }

  private fire(index: number, m: RunModule, w: WeaponDef): boolean {
    const { sim } = this;
    const lx = m.x - CENTRE;
    const ly = m.y - CENTRE;
    const x = sim.worldX(lx, ly);
    const y = sim.worldY(lx, ly);
    const target = this.findTarget(x, y, sim.angle + (m.dir * PI) / 2, w);
    if (target < 0) return false;

    const { horde } = sim;
    let dx = horde.x[target] - x;
    let dy = horde.y[target] - y;
    if (w.shotSpeed) {
      const lead = Math.sqrt(dx * dx + dy * dy) / w.shotSpeed;
      dx += horde.vx[target] * lead;
      dy += horde.vy[target] * lead;
    }
    let angle = atan2(dy, dx);
    m.aim = angle;
    m.cooldown += w.cooldown;
    sim.heat[m.cell] += w.heatPerShot;
    if (w.ammo) m.ammo--;
    const damage = w.damage * levelFactor(m.level);
    if (w.kind === 'beam') {
      this.beam(m, w, x, y, cos(angle), sin(angle), damage);
      return true;
    }
    angle += sim.rng.range(-1, 1) * (w.spread ?? 0) * RAD;
    if (this.count < MAX_SHOTS) {
      const k = this.count++;
      const speed = w.shotSpeed ?? 20;
      this.x[k] = x;
      this.y[k] = y;
      this.vx[k] = cos(angle) * speed;
      this.vy[k] = sin(angle) * speed;
      this.life[k] = w.range / speed;
      this.damage[k] = damage;
      this.owner[k] = index;
    }
    sim.onEvent?.({ type: 'shot', sound: w.sound, x, y });
    return true;
  }

  private findTarget(x: number, y: number, facing: number, w: WeaponDef): number {
    const { horde, zone, orders } = this.sim;
    const { hash } = horde;
    const fx = cos(facing);
    const fy = sin(facing);
    const edge = cos((w.arc / 2) * RAD);
    let best = -1;
    let bestScore = Infinity;
    const x0 = Math.max(0, Math.floor(x - w.range));
    const x1 = Math.min(zone.w - 1, Math.floor(x + w.range));
    const y0 = Math.max(0, Math.floor(y - w.range));
    const y1 = Math.min(zone.h - 1, Math.floor(y + w.range));
    for (let ty = y0; ty <= y1; ty++) {
      for (let k = hash.start[ty * zone.w + x0], end = hash.start[ty * zone.w + x1 + 1]; k < end; k++) {
        const j = hash.items[k];
        if (horde.hp[j] <= 0) continue;
        const dx = horde.x[j] - x;
        const dy = horde.y[j] - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > w.range || (d > w.closeRange && dx * fx + dy * fy < edge * d)) continue;
        let score = d;
        if (orders.target === 'boarders') score += horde.aboard[j] ? 0 : 1000;
        else if (orders.target === 'weakest') score += horde.hp[j] * 100;
        else if (orders.target === 'crowds') score -= hash.count(hash.index(horde.x[j], horde.y[j])) * 100;
        if (score < bestScore && this.clearLine(x, y, dx, dy, d)) {
          bestScore = score;
          best = j;
        }
      }
    }
    return best;
  }

  private solid(x: number, y: number): boolean {
    const { zone } = this.sim;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    return tx < 0 || ty < 0 || tx >= zone.w || ty >= zone.h || zone.solid[ty * zone.w + tx] === 1;
  }

  private clearLine(x: number, y: number, dx: number, dy: number, d: number): boolean {
    const steps = Math.ceil(d * 2);
    for (let s = 1; s < steps; s++) if (this.solid(x + (dx * s) / steps, y + (dy * s) / steps)) return false;
    return true;
  }

  private beam(m: RunModule, w: WeaponDef, x: number, y: number, c: number, s: number, damage: number): void {
    const { sim } = this;
    this.hits.length = 0;
    let length = 0;
    while (length < w.range) {
      length += 0.5;
      const bx = x + c * length;
      const by = y + s * length;
      if (this.solid(bx, by)) break;
      this.eachNear(bx, by, (j) => {
        const ox = sim.horde.x[j] - x;
        const oy = sim.horde.y[j] - y;
        const across = Math.abs(ox * s - oy * c);
        if (ox * c + oy * s > 0 && across < (w.width ?? 0.2) + sim.horde.defs[sim.horde.kind[j]].radius && !this.hits.includes(j)) this.hits.push(j);
        return false;
      });
    }
    for (const j of this.hits) this.hit(m, j, damage);
    sim.onEvent?.({ type: 'beam', sound: w.sound, x, y, x2: x + c * length, y2: y + s * length });
  }

  /** Visits living enemies in the tiles around a point until the callback returns true. */
  private eachNear(x: number, y: number, visit: (j: number) => boolean): void {
    const { horde, zone } = this.sim;
    const { hash } = horde;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let ty = Math.max(0, cy - 1); ty <= Math.min(zone.h - 1, cy + 1); ty++) {
      const end = hash.start[ty * zone.w + Math.min(zone.w - 1, cx + 1) + 1];
      for (let k = hash.start[ty * zone.w + Math.max(0, cx - 1)]; k < end; k++) {
        const j = hash.items[k];
        if (horde.hp[j] > 0 && visit(j)) return;
      }
    }
  }

  private hit(m: RunModule, j: number, damage: number): number {
    const before = this.sim.kills;
    const dealt = this.sim.horde.hurt(j, damage);
    m.damage += dealt;
    m.kills += this.sim.kills - before;
    return dealt;
  }

  private moveShots(): void {
    const { sim } = this;
    const { horde } = sim;
    for (let i = this.count - 1; i >= 0; i--) {
      const x = (this.x[i] += this.vx[i] * DT);
      const y = (this.y[i] += this.vy[i] * DT);
      this.life[i] -= DT;
      let gone = this.life[i] <= 0 || this.solid(x, y);
      if (!gone) {
        this.eachNear(x, y, (j) => {
          const dx = horde.x[j] - x;
          const dy = horde.y[j] - y;
          const r = horde.defs[horde.kind[j]].radius + 0.12;
          if (dx * dx + dy * dy > r * r) return false;
          // Damage left over after a kill carries on into the next enemy.
          this.damage[i] -= this.hit(sim.modules[this.owner[i]], j, this.damage[i]);
          gone = this.damage[i] < 0.01;
          return gone;
        });
      }
      if (!gone) continue;
      const last = --this.count;
      for (const list of [this.x, this.y, this.vx, this.vy, this.life, this.damage, this.owner]) list[i] = list[last];
    }
  }
}
