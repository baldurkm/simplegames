import { CENTRE } from '../data/config';
import type { Campaign, Payout } from '../sim/campaign';
import { moduleDef } from '../sim/layout';
import type { RunReport, WeaponReport } from '../sim/report';
import { SIDES } from '../sim/sim';
import { clock, esc, show } from './ui';

export function showReport(r: RunReport, c: Campaign, payout: Payout | null, next: () => void): void {
  const title = { cleared: 'Zone cleared', operator: 'The operator died', platform: 'The platform was destroyed' }[r.outcome];
  const summary =
    r.outcome === 'cleared'
      ? `Crossed in ${clock(r.seconds)} with ${r.kills} kills. At most ${r.peakEnemies} enemies at once.`
      : `Lasted ${clock(r.seconds)} and got ${Math.floor(r.progress * 100)}% of the way through zone ${c.depth + 1}, with ${c.kills + r.kills} kills in total. Seed: ${esc(c.seed)}`;
  show(
    `<div class="screen"><div class="card">
      <h2 class="${r.outcome === 'cleared' ? 'good' : 'bad'}" style="font-size:28px">${title}</h2>
      <p class="dim" style="margin-top:4px">${summary}</p>
      ${payout ? `<p style="margin-top:12px"><span class="accent">+${payout.reward + payout.fromKills - payout.lost} salvage</span>
        <span class="dim">(${payout.reward} for the zone, ${payout.fromKills} from kills${payout.lost ? `, ${payout.lost} left behind because storage was full` : ''})</span></p>` : ''}
      <div class="cols">
        <div><h3>Destroyed</h3>${losses(r)}</div>
        <div><h3>Where damage came from</h3>${damage(r)}</div>
      </div>
      <h3>Weapons</h3>${weapons(r.weapons)}
      <button class="primary" style="margin-top:22px" data-do="next">${payout ? 'Back to building' : 'Back to the start'}</button>
    </div></div>`,
    { next },
  );
}

/** One line per module type, in the order they were first lost. */
function losses(r: RunReport): string {
  if (!r.losses.length) return '<p class="dim">Nothing.</p>';
  const groups = new Map<string, { count: number; first: number; causes: Set<string> }>();
  for (const l of r.losses) {
    const g = groups.get(l.type) ?? { count: 0, first: l.seconds, causes: new Set<string>() };
    g.count++;
    g.causes.add(l.cause);
    groups.set(l.type, g);
  }
  return `<dl class="stats">${[...groups]
    .map(([type, g]) => `<dt style="color:inherit">${moduleDef(type).name}${g.count > 1 ? ` × ${g.count}` : ''}</dt>
      <dd class="dim">${esc([...g.causes].join(', '))}, ${g.count > 1 ? 'first at ' : ''}${clock(g.first)}</dd>`)
    .join('')}</dl>`;
}

function damage(r: RunReport): string {
  const sources = Object.entries(r.damageBySource);
  if (r.operatorDamage >= 0.5) sources.push(['Operator hurt', r.operatorDamage]);
  if (!sources.length) return '<p class="dim">No damage taken.</p>';
  return bars([...SIDES.map((name, i): [string, number] => [name, r.damageBySide[i]]), ...sources]);
}

function bars(rows: [string, number][]): string {
  const top = Math.max(1, ...rows.map(([, v]) => v));
  return `<div class="bars">${rows
    .map(([name, v]) => `<span>${esc(name)}</span><div class="bar"><i style="width:${(v / top) * 100}%"></i></div><span>${Math.round(v)}</span>`)
    .join('')}</div>`;
}

function weapons(list: WeaponReport[]): string {
  if (!list.length) return '<p class="dim">No weapons.</p>';
  const total = Math.max(1, list.reduce((n, w) => n + w.damage, 0));
  return `<div class="scroll"><table><tr><th>Weapon</th><th>Damage</th><th>Share</th><th>Kills</th><th>Out of ammo</th></tr>${list
    .map(
      (w) => `<tr><td>${moduleDef(w.type).name}${w.level > 1 ? ` ${w.level}` : ''} <span class="dim">${place(w)}${w.destroyed ? ', destroyed' : ''}</span></td>
        <td>${Math.round(w.damage)}</td><td>${Math.round((w.damage / total) * 100)}%</td><td>${w.kills}</td><td>${moduleDef(w.type).weapon?.ammo ? `${Math.round(w.dry)} s` : '–'}</td></tr>`,
    )
    .join('')}</table></div>`;
}

/** Where a weapon sits, in words. */
function place(w: { x: number; y: number }): string {
  const along = w.x > CENTRE ? 'front' : w.x < CENTRE ? 'back' : '';
  const across = w.y > CENTRE ? 'right' : w.y < CENTRE ? 'left' : '';
  return [along, across].filter(Boolean).join(' ') || 'middle';
}
