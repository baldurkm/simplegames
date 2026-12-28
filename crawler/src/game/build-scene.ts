import Phaser from 'phaser';
import { assets } from '../assets/assets';
import { BALANCE } from '../data/balance';
import { CENTRE, GRID, SECTION_SIZE } from '../data/config';
import { MODULES } from '../data/modules';
import { RESEARCH } from '../data/research';
import { ZONES } from '../data/zones';
import * as K from '../sim/campaign';
import { hasDeck, layoutStats, levelFactor, maxHp, moduleAt, moduleDef, openSections, outwardDir, type PlacedModule } from '../sim/layout';
import { generateZone, type Zone } from '../sim/zone';
import { app } from './app';
import { Gait } from './gait';
import { LegsView } from './legs-view';
import { addDeck, addModuleView, cellPx, QUARTER } from './platform-view';
import { show } from './ui';

/** Screen space kept free for the bars at the top and bottom. */
const TOP = 60;
const BOTTOM = 170;

/** dir is null until the player turns it: the module then faces outward by itself. */
type Tool = { kind: 'buy'; type: string; dir: number | null } | { kind: 'move'; module: PlacedModule } | null;

export class BuildScene extends Phaser.Scene {
  private tool: Tool = null;
  private selected: PlacedModule | null = null;
  private hover = { x: -1, y: -1 };
  private platform!: Phaser.GameObjects.Container;
  private legs: LegsView | null = null;
  private overlay!: Phaser.GameObjects.Graphics;
  private ghost: Phaser.GameObjects.Image | null = null;
  private preview: Zone | null = null;
  private picking = false;

  constructor() {
    super('build');
  }

  create(): void {
    this.tool = null;
    this.selected = null;
    this.preview = null;
    this.ghost = null;
    this.picking = false;
    const { type } = app.campaign.options[0].spec;
    const ground = ZONES[type].ground;
    const size = 200 * assets.tile;
    this.add.tileSprite(0, 0, size, size, ground, 0).setTileScale(assets.sprite(ground).scale).setTint(0xb0a89c);
    this.platform = this.add.container().setDepth(2);
    this.legs = null;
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

  /** Centres the platform between the two bars at a whole-number zoom. */
  private fit(): void {
    const { width, height } = this.scale;
    const room = Math.min(width, height - TOP - BOTTOM);
    const zoom = Math.max(1, Math.floor(room / ((GRID + 0.8) * assets.tile)));
    this.cameras.main.setZoom(zoom).centerOn(0, (BOTTOM - TOP) / 2 / zoom);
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
      if (K.buyModule(c, this.tool.type, x, y, this.tool.dir ?? outwardDir(c.layout, x, y))) {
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
      this.tool.dir = ((this.tool.dir ?? outwardDir(app.campaign.layout, this.hover.x, this.hover.y)) + 1) % 4;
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
    const deckAt = (x: number, y: number) => hasDeck(layout, x, y);
    addDeck(this, this.platform, deckAt);
    this.legs?.destroy();
    this.legs = new LegsView(this, new Gait(deckAt), 1, 1);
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
      g.lineStyle(1, 0xffffff).strokeRect(cellPx(this.selected.x) - t / 2, cellPx(this.selected.y) - t / 2, t, t);
      if (!this.tool) this.drawArc(this.selected.type, this.selected.x, this.selected.y, this.selected.dir);
    }
    if (!hasDeck(layout, x, y)) return;
    const here = moduleAt(layout, x, y);
    const moving = this.tool?.kind === 'move' ? this.tool.module : null;
    const type = this.tool?.kind === 'buy' ? this.tool.type : moving?.type;
    if (type) {
      const dir = this.tool?.kind === 'buy' ? (this.tool.dir ?? outwardDir(layout, x, y)) : moving!.dir;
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
    g.fillStyle(0xffffff, 0.16).lineStyle(1, 0xffffff, 0.8);
    g.beginPath();
    g.moveTo(cellPx(x), cellPx(y));
    g.arc(cellPx(x), cellPx(y), assets.tile * (w.closeRange + 1.5), facing - half, facing + half);
    g.closePath();
    g.fillPath();
    g.strokePath();
    // Anything inside this circle can be hit, whichever way the weapon faces.
    g.lineStyle(1, 0xffffff, 0.35).strokeCircle(cellPx(x), cellPx(y), assets.tile * w.closeRange);
  }

  private drawPanels(): void {
    const c = app.campaign;
    const zone = K.chosenZone(c);
    show(
      `${this.topBar()}
       ${zone ? `<div class="route"><canvas id="map"></canvas><span>Route: ${zone.name}</span></div>` : ''}
       <div class="dock">
         ${this.selected ? this.moduleBar(this.selected) : `<p class="tip" id="tip">${this.tip()}</p>`}
         <div class="tiles">${this.tiles()}</div>
         <button class="go" data-do="${zone ? 'launch' : 'pick'}">${zone ? `Start zone ${c.depth + 1}` : 'Choose zone'}</button>
       </div>
       ${this.picking ? this.zonePicker() : ''}`,
      {
        buy: (type) => {
          const same = this.tool?.kind === 'buy' && this.tool.type === type;
          this.tool = same ? null : { kind: 'buy', type, dir: null };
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
          this.selected = null;
          this.refresh();
        },
        dismantle: () => {
          if (!this.selected || !K.dismantle(c, this.selected)) return;
          this.selected = null;
          this.done();
        },
        pick: () => {
          this.tool = null;
          this.selected = null;
          this.picking = true;
          this.refresh();
        },
        back: () => {
          this.picking = false;
          this.refresh();
        },
        choose: (i) => {
          this.picking = false;
          if (K.chooseZone(c, Number(i))) this.done();
        },
        launch: () => app.launch(),
        // TEMPORARY, for testing: remove this and its button in topBar().
        cheat: () => {
          c.salvage += 1000;
          this.done();
        },
      },
    );
    // Pointing at a button explains it in the line above.
    document.querySelectorAll<HTMLElement>('[data-tip]').forEach((b) => {
      const say = (text: string) => {
        const tip = document.getElementById('tip');
        if (tip) tip.textContent = text;
      };
      b.onmouseenter = () => say(b.dataset.tip!);
      b.onmouseleave = () => say(this.tip());
    });
    this.drawMap();
  }

  private tip(): string {
    const { layout } = app.campaign;
    if (this.tool?.kind === 'buy') {
      const def = MODULES[this.tool.type];
      return `Click a free cell to place the ${def.name.toLowerCase()}.${def.weapon ? ' R turns it.' : ''} Esc to stop.`;
    }
    if (this.tool?.kind === 'move') return 'Click a free cell to move it there. Esc to stop.';
    return openSections(layout).length ? `Click + to add more deck for ${K.sectionCost(app.campaign)}. The platform walks to the right.` : 'Click a module to change it. The platform walks to the right.';
  }

  private topBar(): string {
    const c = app.campaign;
    const s = layoutStats(c.layout, BALANCE.drive.throttle.full);
    const repairs = c.layout.modules.reduce((n, m) => n + K.repairCost(m), 0);
    const short = s.powerUsed > s.powerMade;
    return `<div class="top">
      <span class="money">Salvage ${c.salvage}<small>/${K.salvageLimit(c)}</small></span>
      <span>Weight ${s.weight}</span>
      <span>Speed ${s.speed.toFixed(1)}</span>
      <span class="${short ? 'bad' : ''}">Power ${Math.round(s.powerUsed)}/${Math.round(s.powerMade)}${short ? ' (too little)' : ''}</span>
      <button data-do="cheat">Admin: +1000 salvage</button>
      ${repairs ? `<button data-do="repairAll" ${c.salvage ? '' : 'disabled'}>Repair all: ${repairs}</button>` : ''}
    </div>`;
  }

  /** Modules to buy, then research. A locked module's button researches it. */
  private tiles(): string {
    const c = app.campaign;
    const tile = (act: string, arg: string, on: boolean, off: boolean, tip: string, picture: string, name: string, price: string) =>
      `<button class="tile ${on ? 'on' : ''}" data-do="${act}" data-arg="${arg}" data-tip="${tip}" ${off ? 'aria-disabled="true"' : ''}>${picture}<b>${name}</b><span>${price}</span></button>`;
    const picture = (type: string) => {
      const def = MODULES[type];
      return `<img src="${assets.icon(this, def.sprite, ...(def.turret ? [def.turret] : []))}" alt="" />`;
    };
    const modules = Object.entries(MODULES)
      .filter(([type]) => K.unlocked(c, type))
      .map(([type, def]) => tile('buy', type, this.tool?.kind === 'buy' && this.tool.type === type, c.salvage < def.cost, `${def.info} ${this.numbers(type, 1)}`, picture(type), def.name, String(def.cost)));
    const research = Object.entries(RESEARCH)
      .filter(([id]) => K.canResearch(c, id))
      .map(([id, r]) => tile('research', id, false, c.salvage < r.cost, `Research: ${r.info}`, r.unlocks ? picture(r.unlocks) : '<i>+</i>', r.name, `Research ${r.cost}`).replace('class="tile', 'class="tile research'));
    return modules.join('') + research.join('');
  }

  private numbers(type: string, level: number): string {
    const def = moduleDef(type);
    const f = levelFactor(level);
    const w = def.weapon;
    const parts = [`Weight ${def.weight}`];
    if (def.powerMade) parts.push(`makes ${Math.round(def.powerMade * f)} power`);
    if (def.powerUsed) parts.push(`uses ${def.powerUsed} power`);
    const heat = w ? w.heatPerShot / w.cooldown : def.heat;
    if (heat) parts.push(`heat ${Math.round(heat)}`);
    if (w) parts.push(`damage ${Math.round((w.damage * f) / w.cooldown)}/s`);
    return `${parts.join(', ')}.`;
  }

  private moduleBar(m: PlacedModule): string {
    const c = app.campaign;
    const def = moduleDef(m.type);
    const repair = K.repairCost(m);
    const upgrade = K.upgradeCost(m);
    return `<div class="picked">
      <span><b>${def.name}${m.level > 1 ? ` ${m.level}` : ''}</b> ${m.hp > 0 ? `${Math.round(m.hp)}/${maxHp(m)} health` : 'destroyed'}. ${this.numbers(m.type, m.level)}</span>
      ${m.hp < maxHp(m) ? `<button data-do="repair" ${c.salvage < repair ? 'disabled' : ''}>${m.hp > 0 ? 'Repair' : 'Rebuild'}: ${repair}</button>` : ''}
      ${m.level < K.maxLevel(c) && m.hp > 0 ? `<button data-do="upgrade" ${c.salvage < upgrade ? 'disabled' : ''}>Upgrade: ${upgrade}</button>` : ''}
      ${def.weapon ? '<button data-do="rotate">Turn</button>' : ''}
      ${def.fixed ? '' : `<button data-do="move">Move</button><button data-do="dismantle">Sell: +${K.refund(m)}</button>`}
    </div>`;
  }

  private zonePicker(): string {
    const intel = (v: K.Intel, unit = '') => (!v ? '?' : 'exact' in v ? `${v.exact}${unit}` : `${v.from}-${v.to}${unit}`);
    const zones = app.campaign.options.map(
      (o, i) => `<button class="zone" data-do="choose" data-arg="${i}"><b>${o.name}</b>
        <span>Horde</span><span>${intel(o.intel.horde)}</span>
        <span>Length</span><span>${intel(o.intel.length)}</span>
        <span>Rocks</span><span>${intel(o.intel.obstacles, '%')}</span>
        <span>Reward</span><span>${intel(o.intel.reward)}</span></button>`,
    );
    return `<div class="screen"><div class="picker"><h2>Where to next?</h2><div class="zones">${zones.join('')}</div>
      <p>You can't change your mind, but you can keep building once you've seen the route.</p>
      <button data-do="back">Back</button></div></div>`;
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
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    zone.routeX.forEach((x, i) => ctx.lineTo(x * 2, zone.routeY[i] * 2));
    ctx.stroke();
  }
}
