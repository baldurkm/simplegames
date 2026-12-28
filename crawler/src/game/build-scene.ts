import Phaser from 'phaser';
import { assets } from '../assets/assets';
import { BALANCE } from '../data/balance';
import { CENTRE, GRID, SECTION_SIZE } from '../data/config';
import { MODULES } from '../data/modules';
import { RESEARCH } from '../data/research';
import * as K from '../sim/campaign';
import { hasDeck, layoutStats, levelFactor, maxHp, moduleAt, moduleDef, openSections, type PlacedModule } from '../sim/layout';
import { SIDES } from '../sim/sim';
import { generateZone, type Zone } from '../sim/zone';
import { app } from './app';
import { addDeck, addModuleView, cellPx, QUARTER } from './platform-view';
import { esc, show } from './ui';

const LEFT = 270;
const RIGHT = 330;

type Tool = { kind: 'buy'; type: string; dir: number } | { kind: 'move'; module: PlacedModule } | null;

export class BuildScene extends Phaser.Scene {
  private tool: Tool = null;
  private selected: PlacedModule | null = null;
  private hover = { x: -1, y: -1 };
  private platform!: Phaser.GameObjects.Container;
  private overlay!: Phaser.GameObjects.Graphics;
  private ghost: Phaser.GameObjects.Image | null = null;
  private preview: Zone | null = null;

  constructor() {
    super('build');
  }

  create(): void {
    this.tool = null;
    this.selected = null;
    this.preview = null;
    this.ghost = null;
    this.platform = this.add.container();
    this.overlay = this.add.graphics().setDepth(5);
    this.fit();
    this.scale.on('resize', this.fit, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fit, this));

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.point(p));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.point(p);
      if (p.rightButtonDown()) this.cancel();
      else this.click();
    });
    this.input.mouse?.disableContextMenu();
    const keys = this.input.keyboard!;
    keys.on('keydown-R', () => this.rotate());
    keys.on('keydown-ESC', () => this.cancel());
    this.refresh();
  }

  /** Centres the platform between the two panels at a whole-number zoom. */
  private fit(): void {
    const { width, height } = this.scale;
    const room = Math.min(width - LEFT - RIGHT, height - 90);
    const zoom = Math.max(1, Math.floor(room / ((GRID + 1) * assets.tile)));
    this.cameras.main.setZoom(zoom).centerOn((RIGHT - LEFT) / 2 / zoom, 0);
  }

  private point(p: Phaser.Input.Pointer): void {
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    const x = Math.floor(w.x / assets.tile + CENTRE + 0.5);
    const y = Math.floor(w.y / assets.tile + CENTRE + 0.5);
    if (x === this.hover.x && y === this.hover.y) return;
    this.hover = { x, y };
    this.drawOverlay();
  }

  private click(): void {
    const c = app.campaign;
    const { x, y } = this.hover;
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return this.cancel();
    if (!hasDeck(c.layout, x, y)) {
      if (!this.tool && K.buySection(c, Math.floor(x / SECTION_SIZE), Math.floor(y / SECTION_SIZE))) this.done();
      return;
    }
    const here = moduleAt(c.layout, x, y);
    if (this.tool?.kind === 'buy' && !here) {
      if (K.buyModule(c, this.tool.type, x, y, this.tool.dir)) {
        if (c.salvage < MODULES[this.tool.type].cost) this.tool = null;
        this.done();
      }
    } else if (this.tool?.kind === 'move' && !here) {
      if (K.moveModule(c, this.tool.module, x, y)) {
        this.tool = null;
        this.done();
      }
    } else {
      this.tool = null;
      this.selected = here ?? null;
      this.refresh();
    }
  }

  private done(): void {
    assets.play(this, 'sfx.build');
    app.save();
    this.refresh();
  }

  private cancel(): void {
    this.tool = null;
    this.selected = null;
    this.refresh();
  }

  private rotate(): void {
    if (this.tool?.kind === 'buy') {
      this.tool.dir = (this.tool.dir + 1) % 4;
      this.drawOverlay();
    } else {
      const m = this.tool?.kind === 'move' ? this.tool.module : this.selected;
      if (!m) return;
      K.rotateModule(m);
      app.save();
      this.refresh();
    }
  }

  private refresh(): void {
    this.drawPlatform();
    this.drawOverlay();
    this.drawPanels();
  }

  private drawPlatform(): void {
    const { layout } = app.campaign;
    this.platform.removeAll(true);
    addDeck(this, this.platform, (x, y) => hasDeck(layout, x, y));
    for (const [sx, sy] of openSections(layout)) {
      const at = (s: number) => cellPx(s * SECTION_SIZE + (SECTION_SIZE - 1) / 2);
      const plus = assets.image(this, 'section.add', at(sx), at(sy));
      if (app.campaign.salvage < K.sectionCost(app.campaign)) plus.setAlpha(0.35);
      this.platform.add(plus);
    }
    for (const m of layout.modules) addModuleView(this, this.platform, { ...m, def: moduleDef(m.type), alive: m.hp > 0 });
  }

  private drawOverlay(): void {
    const g = this.overlay.clear();
    const t = assets.tile;
    this.ghost?.destroy();
    this.ghost = null;
    const { layout } = app.campaign;

    for (const m of layout.modules) {
      const full = maxHp(m);
      if (m.hp <= 0 || m.hp >= full) continue;
      g.fillStyle(0x0d0f11).fillRect(cellPx(m.x) - t * 0.44, cellPx(m.y) + t * 0.3, t * 0.88, t * 0.14);
      g.fillStyle(m.hp / full > 0.5 ? 0x8fbf6a : 0xef6b51).fillRect(cellPx(m.x) - t * 0.44, cellPx(m.y) + t * 0.3, (t * 0.88 * m.hp) / full, t * 0.14);
    }

    const { x, y } = this.hover;
    if (this.selected) {
      g.lineStyle(1, 0xe8c15a).strokeRect(cellPx(this.selected.x) - t / 2, cellPx(this.selected.y) - t / 2, t, t);
      if (!this.tool) this.drawArc(this.selected.type, this.selected.x, this.selected.y, this.selected.dir);
    }
    if (!hasDeck(layout, x, y)) return;
    const here = moduleAt(layout, x, y);
    const moving = this.tool?.kind === 'move' ? this.tool.module : null;
    const type = this.tool?.kind === 'buy' ? this.tool.type : moving?.type;
    if (type) {
      const dir = this.tool?.kind === 'buy' ? this.tool.dir : moving!.dir;
      const def = moduleDef(type);
      const free = !here;
      this.ghost = assets.image(this, def.sprite, cellPx(x), cellPx(y)).setAlpha(0.75).setDepth(4);
      if (!free) this.ghost.setTint(0xff6655);
      g.lineStyle(1, free ? 0x8fbf6a : 0xef6b51).strokeRect(cellPx(x) - t / 2, cellPx(y) - t / 2, t, t);
      if (free) this.drawArc(type, x, y, dir);
    } else {
      g.lineStyle(1, 0xffffff, 0.5).strokeRect(cellPx(x) - t / 2, cellPx(y) - t / 2, t, t);
      if (here && !this.selected) this.drawArc(here.type, x, y, here.dir);
    }
  }

  /** The angle is exact. The length is cut to fit the screen; real ranges are in the panel. */
  private drawArc(type: string, x: number, y: number, dir: number): void {
    const w = moduleDef(type).weapon;
    if (!w) return;
    const half = ((w.arc / 2) * Math.PI) / 180;
    const facing = dir * QUARTER;
    const g = this.overlay;
    g.fillStyle(0xe8c15a, 0.14).lineStyle(1, 0xe8c15a, 0.7);
    g.beginPath();
    g.moveTo(cellPx(x), cellPx(y));
    g.arc(cellPx(x), cellPx(y), assets.tile * 4, facing - half, facing + half);
    g.closePath();
    g.fillPath();
    g.strokePath();
  }

  private drawPanels(): void {
    const c = app.campaign;
    const scroll = [...document.querySelectorAll('.panel')].map((p) => p.scrollTop);
    show(
      `<section class="panel left">${this.buildPanel()}</section>
       <p class="front">Front is to the right</p>
       <p class="hint">${this.hint()}</p>
       <section class="panel right">${this.selected ? this.modulePanel(this.selected) : this.platformPanel()}${this.zonePanel()}</section>`,
      {
        buy: (type) => {
          const same = this.tool?.kind === 'buy' && this.tool.type === type;
          this.tool = same ? null : { kind: 'buy', type, dir: 0 };
          this.selected = null;
          this.refresh();
        },
        research: (id) => K.doResearch(c, id) && this.done(),
        repairAll: () => {
          let any = false;
          for (const m of c.layout.modules) any = K.repairModule(c, m) || any;
          if (any) this.done();
        },
        repair: () => this.selected && K.repairModule(c, this.selected) && this.done(),
        upgrade: () => this.selected && K.upgradeModule(c, this.selected) && this.done(),
        rotate: () => this.rotate(),
        move: () => {
          if (this.selected) this.tool = { kind: 'move', module: this.selected };
          this.refresh();
        },
        dismantle: () => {
          if (!this.selected || !K.dismantle(c, this.selected)) return;
          this.selected = null;
          this.done();
        },
        close: () => this.cancel(),
        choose: (i) => K.chooseZone(c, Number(i)) && this.done(),
        launch: () => app.launch(),
      },
    );
    document.querySelectorAll('.panel').forEach((p, i) => (p.scrollTop = scroll[i] ?? 0));
    this.drawMap();
  }

  private hint(): string {
    if (this.tool?.kind === 'buy') return `Click a free cell to place the ${MODULES[this.tool.type].name.toLowerCase()}. R turns it, Esc stops.`;
    if (this.tool?.kind === 'move') return 'Click a free cell to move it there. Esc stops.';
    if (openSections(app.campaign.layout).length) return `Click a module to change it. Click an outlined area to add a section for ${K.sectionCost(app.campaign)} salvage.`;
    return 'Click a module to change it.';
  }

  private buildPanel(): string {
    const c = app.campaign;
    const modules = Object.entries(MODULES)
      .filter(([type]) => K.unlocked(c, type))
      .map(([type, def]) => {
        const on = this.tool?.kind === 'buy' && this.tool.type === type;
        return `<button class="item ${on ? 'on' : ''}" data-do="buy" data-arg="${type}" ${c.salvage < def.cost ? 'disabled' : ''}>
          <img src="${assets.icon(this, def.sprite, ...(def.turret ? [def.turret] : []))}" alt="" /><b>${def.name}</b><span>${def.cost}</span><small>${def.info}</small></button>`;
      });
    const research = Object.entries(RESEARCH)
      .filter(([id]) => !c.research.includes(id))
      .map(([id, r]) => {
        const waiting = !K.canResearch(c, id);
        return `<button class="item plain" data-do="research" data-arg="${id}" ${waiting || c.salvage < r.cost ? 'disabled' : ''}>
          <b>${r.name}</b><span>${r.cost}</span><small>${waiting ? `Needs ${RESEARCH[r.needs!].name} first.` : r.info}</small></button>`;
      });
    return `<h2>Zone ${c.depth + 1}</h2>
      <p class="salvage accent">${c.salvage} <span class="dim" style="font-size:14px">of ${K.salvageLimit(c)} salvage</span></p>
      <h3>Modules</h3><div class="stack">${modules.join('')}</div>
      <h3>Research</h3><div class="stack">${research.join('') || '<p class="dim">Everything is researched.</p>'}</div>
      <p class="dim" style="margin-top:18px">Seed: ${esc(c.seed)}</p>`;
  }

  private platformPanel(): string {
    const c = app.campaign;
    const s = layoutStats(c.layout, BALANCE.drive.throttle.full);
    const damaged = c.layout.modules.filter((m) => m.hp < maxHp(m));
    const cost = damaged.reduce((n, m) => n + K.repairCost(m), 0);
    return `<h2>Platform</h2>
      <dl class="stats" style="margin-top:8px">
        <dt>Top speed</dt><dd>${s.speed.toFixed(1)} tiles/s</dd>
        <dt>Turning</dt><dd>${Math.round((s.turn * 180) / Math.PI)}°/s</dd>
        <dt>Weight</dt><dd>${s.weight}</dd>
        <dt>Power made</dt><dd>${Math.round(s.powerMade)}</dd>
        <dt>Power needed</dt><dd class="${s.powerUsed > s.powerMade ? 'bad' : ''}">${Math.round(s.powerUsed)}</dd>
      </dl>
      ${s.powerUsed > s.powerMade ? '<p class="bad" style="margin-top:6px">Not enough power. Engines and lasers will run slowly at full speed.</p>' : ''}
      ${damaged.length ? `<button style="margin-top:10px" data-do="repairAll">Repair what I can afford (all: ${cost})</button>` : ''}`;
  }

  private modulePanel(m: PlacedModule): string {
    const c = app.campaign;
    const def = moduleDef(m.type);
    const f = levelFactor(m.level);
    const rows: [string, string][] = [['Health', m.hp > 0 ? `${Math.round(m.hp)} of ${maxHp(m)}` : 'Destroyed'], ['Weight', String(def.weight)]];
    if (def.powerMade) rows.push(['Power made', String(Math.round(def.powerMade * f))]);
    if (def.powerUsed) rows.push(['Power needed', String(def.powerUsed)]);
    if (def.heat) rows.push(['Heat', `${def.heat}/s`]);
    if (def.thrust) rows.push(['Thrust', String(Math.round(def.thrust * f))]);
    if (def.salvageLimit) rows.push(['Salvage space', String(Math.round(def.salvageLimit * f))]);
    const w = def.weapon;
    if (w) {
      rows.push(['Faces', SIDES[m.dir]], ['Range', `${w.range} tiles`], ['Firing arc', `${w.arc}°`], ['Damage', `${Math.round((w.damage * f) / w.cooldown)}/s${w.kind === 'beam' ? ' to each enemy hit' : ''}`]);
      rows.push(['Heat', `${Math.round(w.heatPerShot / w.cooldown)}/s firing`]);
      if (w.ammo) rows.push(['Ammo', String(Math.round(w.ammo * f))]);
    }
    const repair = K.repairCost(m);
    const upgrade = K.upgradeCost(m);
    const top = K.maxLevel(c);
    return `<div class="row"><h2>${def.name}${m.level > 1 ? `, level ${m.level}` : ''}</h2><button data-do="close">Close</button></div>
      <p class="dim" style="margin:4px 0 8px">${def.info}</p>
      <dl class="stats">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <div class="choices" style="margin-top:12px">
        ${m.hp < maxHp(m) ? `<button data-do="repair" ${c.salvage < repair ? 'disabled' : ''}>${m.hp > 0 ? 'Repair' : 'Rebuild'} (${repair})</button>` : ''}
        ${m.level < top && m.hp > 0 ? `<button data-do="upgrade" ${c.salvage < upgrade ? 'disabled' : ''}>Upgrade (${upgrade})</button>` : ''}
        ${w ? '<button data-do="rotate">Turn (R)</button>' : ''}
        ${def.fixed ? '' : `<button data-do="move">Move</button><button data-do="dismantle">Dismantle (+${K.refund(m)})</button>`}
      </div>`;
  }

  private zonePanel(): string {
    const c = app.campaign;
    const intel = (v: K.Intel, unit = '') => (!v ? '<span class="dim">Unknown</span>' : 'exact' in v ? `${v.exact}${unit}` : `${v.from} to ${v.to}${unit}`);
    const facts = (o: K.ZoneOption) => `<dl class="stats">
        <dt>Length</dt><dd>${intel(o.intel.length, ' tiles')}</dd>
        <dt>Largest horde</dt><dd>${intel(o.intel.horde)}</dd>
        <dt>Obstacles</dt><dd>${intel(o.intel.obstacles, '%')}</dd>
        <dt>Salvage reward</dt><dd>${intel(o.intel.reward)}</dd></dl>`;
    const chosen = K.chosenZone(c);
    if (chosen) {
      return `<h3>Next: ${chosen.name}</h3><canvas class="map" id="map"></canvas>
        <p class="dim" style="margin:6px 0 10px">The platform follows the yellow line from left to right. You can still change the layout.</p>
        ${facts(chosen)}
        <button class="primary" style="width:100%;margin-top:14px" data-do="launch">Start the run</button>`;
    }
    return `<h3>Choose the next zone</h3><p class="dim">You can't switch after choosing. You'll see the route and can still change the layout.</p>
      ${c.options.map((o, i) => `<div style="margin-top:14px"><div class="row" style="margin-bottom:4px"><b>${o.name}</b><button data-do="choose" data-arg="${i}">Choose</button></div>${facts(o)}</div>`).join('')}`;
  }

  private drawMap(): void {
    const canvas = document.getElementById('map') as HTMLCanvasElement | null;
    const chosen = K.chosenZone(app.campaign);
    if (!canvas || !chosen) return;
    const zone = (this.preview ??= generateZone(chosen.spec));
    canvas.width = zone.w * 2;
    canvas.height = zone.h * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#6b5a43';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#382f28';
    for (let i = 0; i < zone.solid.length; i++) if (zone.solid[i]) ctx.fillRect((i % zone.w) * 2, Math.floor(i / zone.w) * 2, 2, 2);
    ctx.strokeStyle = '#ffd75e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    zone.routeX.forEach((x, i) => ctx.lineTo(x * 2, zone.routeY[i] * 2));
    ctx.stroke();
  }
}
