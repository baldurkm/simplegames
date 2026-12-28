import { BALANCE } from '../data/balance';
import { GRID } from '../data/config';
import type { Sim } from './sim';

const change = new Float64Array(GRID * GRID);

/** Heat spreads between neighbouring cells, then overheating and fires follow from it. */
export function updateHeatAndFire(sim: Sim, dt: number): void {
  const { heat, fire, deck, modules } = sim;
  const H = BALANCE.heat;
  const F = BALANCE.fire;
  const throttle = BALANCE.drive.throttle[sim.orders.speed];

  for (const m of modules) {
    if (!m.alive || m.overheated || !m.def.heat) continue;
    heat[m.cell] += m.def.heat * (m.def.role === 'engine' ? throttle : 1) * dt;
  }

  for (let cell = 0; cell < deck.length; cell++) {
    if (!deck[cell]) continue;
    let flow = 0;
    let open = 0;
    for (let k = 0; k < 4; k++) {
      const n = neighbour(cell, k);
      if (n < 0 || !deck[n]) open++;
      else flow += heat[n] - heat[cell];
    }
    change[cell] = (flow * H.spread - heat[cell] * (H.cooling + open * H.edgeCooling)) * dt;
  }
  for (let cell = 0; cell < deck.length; cell++) if (deck[cell]) heat[cell] += change[cell];

  for (const m of modules) {
    if (!m.alive) continue;
    const t = heat[m.cell];
    if (!m.overheated && t >= H.shutdown) m.overheated = true;
    else if (m.overheated && t <= H.restart) m.overheated = false;
    if (m.overheated && fire[m.cell] === 0 && sim.rng.next() < H.fireChance * dt) fire[m.cell] = 0.2;
  }

  for (let cell = 0; cell < deck.length; cell++) {
    if (fire[cell] <= 0) continue;
    const i = sim.blocker[cell];
    if (i < 0) {
      fire[cell] = Math.max(0, fire[cell] - F.burnOut * dt);
    } else {
      fire[cell] = Math.min(1, fire[cell] + F.growth * dt);
      heat[cell] += F.heat * fire[cell] * dt;
      sim.damageModule(modules[i], F.damage * fire[cell] * dt, 'Fire', -1);
    }
    const n = neighbour(cell, Math.floor(sim.rng.next() * 4));
    if (n >= 0 && sim.blocker[n] >= 0 && fire[n] === 0 && sim.rng.next() < F.spreadChance * fire[cell] * dt) fire[n] = 0.15;
  }
}

function neighbour(cell: number, k: number): number {
  const x = cell % GRID;
  if (k === 0) return x < GRID - 1 ? cell + 1 : -1;
  if (k === 1) return cell + GRID < GRID * GRID ? cell + GRID : -1;
  if (k === 2) return x > 0 ? cell - 1 : -1;
  return cell - GRID;
}
