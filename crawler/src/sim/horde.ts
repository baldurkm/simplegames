import { BALANCE } from '../data/balance';
import { CENTRE, DT, GRID, MAX_ENEMIES } from '../data/config';
import { ENEMIES } from '../data/enemies';
import { ZONES } from '../data/zones';
import { CostField } from './field';
import { SpatialHash } from './hash';
import { cos, sin, TAU } from './math';
import type { Sim } from './sim';

/** Width of the flow field window around the platform. The field covers the zone's full height. */
const FIELD_WIDTH = 100;
/** The platform's own field has a border of ground tiles around the grid. */
const BORDER = 2;
const DECK_FIELD = GRID + BORDER * 2;
const DECK_REACH = DECK_FIELD / 2;
/** Neighbours pushed apart per enemy and step. Enough to look solid, and keeps packed crowds cheap. */
const MAX_PUSHES = 10;

export class Horde {
  count = 0;
  readonly x = new Float32Array(MAX_ENEMIES);
  readonly y = new Float32Array(MAX_ENEMIES);
  /** Position one step ago, for smooth drawing. */
  readonly px = new Float32Array(MAX_ENEMIES);
  readonly py = new Float32Array(MAX_ENEMIES);
  readonly vx = new Float32Array(MAX_ENEMIES);
  readonly vy = new Float32Array(MAX_ENEMIES);
  readonly hp = new Float32Array(MAX_ENEMIES);
  readonly pace = new Float32Array(MAX_ENEMIES);
  readonly cooldown = new Float32Array(MAX_ENEMIES);
  readonly kind = new Uint8Array(MAX_ENEMIES);
  /** 1 while standing on the platform. */
  readonly aboard = new Uint8Array(MAX_ENEMIES);

  readonly types: { id: string; weight: number }[];
  readonly defs;
  readonly hash: SpatialHash;
  readonly field: CostField;
  /** Left edge of the field window, in tiles. */
  fieldX = 0;
  fieldVersion = 0;
  readonly deckField = new CostField(DECK_FIELD, DECK_FIELD);
  /** Enemies standing on each platform cell. */
  readonly boarders = new Uint16Array(GRID * GRID);

  private readonly deckCrowd = new Uint16Array(DECK_FIELD * DECK_FIELD);
  private spawnDebt = 0;
  private lastTileX = -1;
  private lastTileY = -1;
  private fieldAge = 0;

  constructor(private readonly sim: Sim) {
    const { zone } = sim;
    this.types = ZONES[zone.spec.type].enemies.map((e) => ({ id: e.type, weight: e.weight }));
    this.defs = this.types.map((t) => {
      const def = ENEMIES[t.id];
      if (!def) throw new Error(`Unknown enemy type: ${t.id}`);
      return def;
    });
    this.hash = new SpatialHash(zone.w, zone.h, MAX_ENEMIES);
    this.field = new CostField(Math.min(FIELD_WIDTH, zone.w), zone.h);
  }

  step(): void {
    this.hash.build(this.x, this.y, this.count);
    this.updateFields();
    this.spawn();
    this.move();
    this.sim.peakEnemies = Math.max(this.sim.peakEnemies, this.count);
  }

  private updateFields(): void {
    const { sim } = this;
    if (sim.zone.spec.horde <= 0) return;
    const tx = Math.floor(sim.x);
    const ty = Math.floor(sim.y);
    if (tx !== this.lastTileX || ty !== this.lastTileY || ++this.fieldAge >= 20) {
      this.lastTileX = tx;
      this.lastTileY = ty;
      this.fieldAge = 0;
      this.updateZoneField(tx);
    }
    if (sim.tick % 6 === 0) this.updateDeckField();
  }

  private updateZoneField(tx: number): void {
    const { sim, field, hash } = this;
    const { zone } = sim;
    this.fieldX = Math.max(0, Math.min(zone.w - field.w, tx - (field.w >> 1)));
    for (let y = 0; y < field.h; y++) {
      for (let x = 0; x < field.w; x++) {
        const c = y * zone.w + x + this.fieldX;
        field.cost[y * field.w + x] = zone.solid[c] ? 0 : 10 + Math.min(12, hash.count(c)) * BALANCE.horde.crowdCost;
      }
    }
    field.begin();
    for (let cell = 0; cell < sim.deck.length; cell++) {
      if (!sim.deck[cell]) continue;
      const lx = (cell % GRID) - CENTRE;
      const ly = Math.floor(cell / GRID) - CENTRE;
      const x = Math.floor(sim.worldX(lx, ly)) - this.fieldX;
      const y = Math.floor(sim.worldY(lx, ly));
      if (x >= 0 && y >= 0 && x < field.w && y < field.h) field.addGoal(y * field.w + x);
    }
    field.solve();
    field.buildVectors();
    this.fieldVersion++;
  }

  /** On and next to the platform, enemies head for the nearest module or the operator. */
  private updateDeckField(): void {
    const { sim, deckField, deckCrowd } = this;
    for (let i = 0; i < deckField.cost.length; i++) deckField.cost[i] = 10 + Math.min(12, deckCrowd[i]) * BALANCE.horde.crowdCost;
    deckField.begin();
    for (const m of sim.modules) {
      if (!m.alive) continue;
      const i = (m.y + BORDER) * DECK_FIELD + m.x + BORDER;
      deckField.cost[i] = 0;
      deckField.addGoal(i);
    }
    const o = sim.operator;
    if (!o.sheltered) deckField.addGoal((o.cellY + BORDER) * DECK_FIELD + o.cellX + BORDER);
    deckField.solve();
    deckField.buildVectors();
  }

  private spawn(): void {
    const { sim } = this;
    const B = BALANCE.horde;
    const limit = Math.min(sim.zone.spec.horde, MAX_ENEMIES);
    // Surges rise and fall in a straight line between 0.1 and 1.9 times the usual rate.
    const phase = (sim.seconds / B.surgePeriod) % 1;
    const surge = 0.1 + 3.6 * (phase < 0.5 ? phase : 1 - phase);
    this.spawnDebt += limit * B.spawnShare * surge * DT;
    while (this.spawnDebt >= 1) {
      this.spawnDebt--;
      if (this.count < limit) this.spawnOne();
    }
  }

  private spawnOne(): void {
    const { sim, field } = this;
    const B = BALANCE.horde;
    for (let attempt = 0; attempt < 12; attempt++) {
      const a = sim.rng.range(0, TAU);
      const r = sim.rng.range(B.spawnNear, B.spawnFar);
      const x = sim.x + cos(a) * r;
      const y = sim.y + sin(a) * r;
      const fx = Math.floor(x) - this.fieldX;
      if (fx < 0 || y < 0 || fx >= field.w || y >= field.h) continue;
      const f = Math.floor(y) * field.w + fx;
      if (field.cost[f] === 0 || !field.reached(f)) continue;
      this.add(x, y, this.pickType());
      return;
    }
  }

  private pickType(): number {
    let total = 0;
    for (const t of this.types) total += t.weight;
    let roll = this.sim.rng.range(0, total);
    for (let i = 0; i < this.types.length; i++) {
      roll -= this.types[i].weight;
      if (roll < 0) return i;
    }
    return 0;
  }

  private add(x: number, y: number, kind: number): void {
    const i = this.count++;
    const def = this.defs[kind];
    this.x[i] = this.px[i] = x;
    this.y[i] = this.py[i] = y;
    this.vx[i] = this.vy[i] = 0;
    this.hp[i] = def.hp;
    this.kind[i] = kind;
    this.pace[i] = this.sim.rng.range(0.85, 1.15);
    this.cooldown[i] = this.sim.rng.range(0, def.attackCooldown);
    this.aboard[i] = 0;
  }

  private move(): void {
    const { sim, field, deckField, deckCrowd, hash, x, y, vx, vy } = this;
    const { zone } = sim;
    this.boarders.fill(0);
    deckCrowd.fill(0);

    for (let i = 0; i < this.count; i++) {
      const def = this.defs[this.kind[i]];
      let wx = x[i];
      let wy = y[i];
      this.px[i] = wx;
      this.py[i] = wy;

      // Ride along with the platform.
      if (this.aboard[i]) {
        const ox = wx - sim.px;
        const oy = wy - sim.py;
        const lx = ox * sim.pc + oy * sim.ps;
        const ly = oy * sim.pc - ox * sim.ps;
        wx = sim.worldX(lx, ly);
        wy = sim.worldY(lx, ly);
      }

      // Pick a direction from the platform's field when close, or the zone's field.
      let lx = sim.localX(wx, wy);
      let ly = sim.localY(wx, wy);
      const near = Math.abs(lx) < DECK_REACH && Math.abs(ly) < DECK_REACH;
      let dx = 0;
      let dy = 0;
      if (near) {
        const f = Math.floor(ly + DECK_REACH) * DECK_FIELD + Math.floor(lx + DECK_REACH);
        deckCrowd[f]++;
        const fx = deckField.vx[f];
        const fy = deckField.vy[f];
        dx = fx * sim.c - fy * sim.s;
        dy = fx * sim.s + fy * sim.c;
      } else {
        const fx = Math.floor(wx) - this.fieldX;
        if (fx < 0 || fx >= field.w) {
          // Left behind. It makes room for a new one, and pays nothing.
          this.hp[i] = -1;
          continue;
        }
        const f = Math.min(field.h - 1, Math.max(0, Math.floor(wy))) * field.w + fx;
        dx = field.vx[f];
        dy = field.vy[f];
      }
      const speed = def.speed * this.pace[i];
      vx[i] += (dx * speed - vx[i]) * 0.2;
      vy[i] += (dy * speed - vy[i]) * 0.2;
      let mx = vx[i] * DT;
      let my = vy[i] * DT;

      // Push apart from neighbours.
      const cx = Math.min(zone.w - 1, Math.max(0, Math.floor(wx)));
      const cy = Math.min(zone.h - 1, Math.max(0, Math.floor(wy)));
      let pushes = 0;
      for (let ny = Math.max(0, cy - 1); ny <= Math.min(zone.h - 1, cy + 1) && pushes < MAX_PUSHES; ny++) {
        const from = hash.start[ny * zone.w + Math.max(0, cx - 1)];
        const to = hash.start[ny * zone.w + Math.min(zone.w - 1, cx + 1) + 1];
        for (let k = from; k < to && pushes < MAX_PUSHES; k++) {
          const j = hash.items[k];
          if (j === i || this.hp[j] <= 0) continue;
          const ox = wx - x[j];
          const oy = wy - y[j];
          const gap = def.radius + this.defs[this.kind[j]].radius;
          const d2 = ox * ox + oy * oy;
          if (d2 >= gap * gap) continue;
          pushes++;
          if (d2 < 1e-6) {
            mx += i < j ? 0.02 : -0.02;
            continue;
          }
          const d = Math.sqrt(d2);
          const p = ((gap - d) * 0.3) / d;
          mx += ox * p;
          my += oy * p;
        }
      }
      const len = Math.sqrt(mx * mx + my * my);
      if (len > 0.2) {
        mx *= 0.2 / len;
        my *= 0.2 / len;
      }

      // Obstacles stop each direction separately, so enemies slide along them.
      const sx = wx + mx;
      if (sx > 0.5 && sx < zone.w - 0.5 && !this.solidAt(sx + (mx > 0 ? def.radius : -def.radius), wy)) wx = sx;
      const sy = wy + my;
      if (sy > 0.5 && sy < zone.h - 0.5 && !this.solidAt(wx, sy + (my > 0 ? def.radius : -def.radius))) wy = sy;

      // Working modules are solid. Touching one means biting it.
      let bite = -1;
      if (near) {
        lx = sim.localX(wx, wy);
        ly = sim.localY(wx, wy);
        let nearest = def.radius + def.reach;
        const gx = Math.floor(lx + CENTRE + 0.5);
        const gy = Math.floor(ly + CENTRE + 0.5);
        for (let my2 = gy - 1; my2 <= gy + 1; my2++) {
          for (let mx2 = gx - 1; mx2 <= gx + 1; mx2++) {
            if (mx2 < 0 || my2 < 0 || mx2 >= GRID || my2 >= GRID) continue;
            const b = sim.blocker[my2 * GRID + mx2];
            if (b < 0) continue;
            const ox = lx - (mx2 - CENTRE);
            const oy = ly - (my2 - CENTRE);
            const ax = Math.abs(ox);
            const ay = Math.abs(oy);
            if (ax < 0.5 && ay < 0.5) {
              // The module drove over it: shove it out of the closest side.
              if (ax > ay) lx += (ox < 0 ? -1 : 1) * (0.5 + def.radius - ax);
              else ly += (oy < 0 ? -1 : 1) * (0.5 + def.radius - ay);
              bite = b;
              nearest = 0;
              continue;
            }
            const ex = ax > 0.5 ? (ax - 0.5) * (ox < 0 ? -1 : 1) : 0;
            const ey = ay > 0.5 ? (ay - 0.5) * (oy < 0 ? -1 : 1) : 0;
            const d = Math.sqrt(ex * ex + ey * ey);
            if (d < nearest) {
              nearest = d;
              bite = b;
            }
            if (d < def.radius) {
              const p = (def.radius - d) / d;
              lx += ex * p;
              ly += ey * p;
            }
          }
        }
        wx = sim.worldX(lx, ly);
        wy = sim.worldY(lx, ly);
      }
      x[i] = wx;
      y[i] = wy;

      const cell = near ? sim.cellAt(lx, ly) : -1;
      this.aboard[i] = cell >= 0 ? 1 : 0;
      if (cell >= 0) this.boarders[cell]++;

      if (this.cooldown[i] > 0) this.cooldown[i] -= DT;
      if (near && this.cooldown[i] <= 0) this.attack(i, lx, ly, bite);
    }
  }

  private attack(i: number, lx: number, ly: number, bite: number): void {
    const { sim } = this;
    const def = this.defs[this.kind[i]];
    const o = sim.operator;
    const reach = def.radius + def.reach + BALANCE.operator.radius;
    const hitsOperator = !o.sheltered && (o.x - lx) * (o.x - lx) + (o.y - ly) * (o.y - ly) < reach * reach;
    if (!hitsOperator && bite < 0) return;
    this.cooldown[i] = def.attackCooldown;
    if (hitsOperator) o.hurt(def.damage);
    else {
      const side = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 0 : 2) : ly > 0 ? 1 : 3;
      sim.damageModule(sim.modules[bite], def.damage, def.name, side);
    }
    sim.onEvent?.({ type: 'bite', x: this.x[i], y: this.y[i] });
  }

  private solidAt(wx: number, wy: number): boolean {
    const { zone } = this.sim;
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);
    return tx >= 0 && ty >= 0 && tx < zone.w && ty < zone.h && zone.solid[ty * zone.w + tx] === 1;
  }

  /** Returns the damage dealt. The enemy stays in the arrays until the end of the step. */
  hurt(i: number, amount: number): number {
    if (this.hp[i] <= 0) return 0;
    const dealt = Math.min(amount, this.hp[i]);
    this.hp[i] -= amount;
    if (this.hp[i] <= 0) {
      this.sim.kills++;
      this.sim.salvage += this.defs[this.kind[i]].salvage;
      this.sim.onEvent?.({ type: 'kill', x: this.x[i], y: this.y[i] });
    }
    return dealt;
  }

  /** Fills each gap with the last enemy, so the arrays stay packed. */
  removeDead(): void {
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.hp[i] > 0) continue;
      const last = --this.count;
      if (i === last) continue;
      for (const list of [this.x, this.y, this.px, this.py, this.vx, this.vy, this.hp, this.pace, this.cooldown, this.kind, this.aboard]) list[i] = list[last];
    }
  }
}
