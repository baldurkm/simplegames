import Phaser from 'phaser';
import { assets } from '../assets/assets';
import { BALANCE } from '../data/balance';
import { CENTRE, DT, GRID, MAX_VIEW_TILES, TIME_SCALES } from '../data/config';
import { ZONES } from '../data/zones';
import { chosenZone } from '../sim/campaign';
import { wrapAngle } from '../sim/math';
import { Sim, type Orders, type SimEvent } from '../sim/sim';
import { app } from './app';
import { DebugOverlay } from './debug';
import { addDeck, addModuleView, cellPx, type ModuleView } from './platform-view';
import { clock, el, esc, show } from './ui';

const DEPTH = { ground: 0, route: 1, rock: 2, deck: 4, enemy: 5, modules: 6, shot: 8, effect: 9 };
const ORDERS: { key: keyof Orders; label: string; choices: [value: string, text: string][] }[] = [
  { key: 'speed', label: 'Speed', choices: [['slow', 'Slow'], ['cruise', 'Cruise'], ['full', 'Full']] },
  { key: 'target', label: 'Shoot first', choices: [['nearest', 'Nearest'], ['boarders', 'Boarders'], ['weakest', 'Weakest'], ['crowds', 'Crowds']] },
  { key: 'repair', label: 'Repair first', choices: [['worst', 'Worst damage'], ['weapon', 'Weapons'], ['armour', 'Armour'], ['engine', 'Engines'], ['power', 'Generators'], ['cabin', 'Cabin']] },
];

/** Images that are reused instead of created and destroyed. */
class Pool {
  private readonly items: Phaser.GameObjects.Image[] = [];
  private used = 0;
  constructor(private readonly scene: Phaser.Scene, private readonly name: string, private readonly depth: number) {}

  reset(): void {
    this.used = 0;
  }
  take(): Phaser.GameObjects.Image {
    let img = this.items[this.used];
    if (!img) {
      img = assets.image(this.scene, this.name).setDepth(this.depth);
      this.items.push(img);
    }
    this.used++;
    if (!img.visible) img.setVisible(true);
    return img;
  }
  hideRest(): void {
    for (let i = this.used; i < this.items.length && this.items[i].visible; i++) this.items[i].setVisible(false);
  }
}

interface Effect {
  name: string;
  x: number;
  y: number;
  age: number;
}
interface Beam {
  x: number;
  y: number;
  length: number;
  angle: number;
  age: number;
}

const BEAM_TIME = 0.12;

export class RunScene extends Phaser.Scene {
  private sim!: Sim;
  private debug!: DebugOverlay;
  private paused = false;
  private timeScale = 1;
  private owed = 0;
  private stepMs = 0;
  private hudAge = 0;
  private ended = false;

  private deck!: Phaser.GameObjects.Container;
  private top!: Phaser.GameObjects.Container;
  private status!: Phaser.GameObjects.Graphics;
  private tracks: Phaser.GameObjects.Image[] = [];
  private views: (ModuleView & { alive: boolean })[] = [];
  private fires: Phaser.GameObjects.Image[] = [];
  private operator!: Phaser.GameObjects.Image;
  private enemies: Pool[] = [];
  private rocks!: Pool;
  private shots!: Pool;
  private beamPool!: Pool;
  private effectPools: Record<string, Pool> = {};
  private effects: Effect[] = [];
  private beams: Beam[] = [];
  private rockView = '';
  private travelled = 0;
  private playTime = 0;

  constructor() {
    super('run');
  }

  create(): void {
    const chosen = chosenZone(app.campaign)!;
    this.sim = new Sim(chosen.spec, app.campaign.layout, app.orders);
    this.sim.onEvent = (e) => this.onEvent(e);
    this.paused = false;
    this.timeScale = 1;
    this.owed = this.stepMs = this.travelled = this.playTime = 0;
    this.hudAge = 1;
    this.ended = false;
    this.rockView = '';
    this.effects = [];
    this.beams = [];

    const { sim } = this;
    const { zone } = sim;
    const t = assets.tile;
    const def = ZONES[chosen.spec.type];

    const ground = assets.sprite(def.ground);
    // The ground carries on past the zone, so its edge is never in view.
    const past = MAX_VIEW_TILES;
    this.add.tileSprite(-past * t, -past * t, (zone.w + past * 2) * t, (zone.h + past * 2) * t, def.ground, 0).setOrigin(0).setTileScale(ground.scale).setDepth(DEPTH.ground);
    const route = this.add.graphics().setDepth(DEPTH.route);
    route.fillStyle(0xe8c15a, 0.4);
    for (let i = 0; i < zone.routeX.length; i += 2) route.fillRect(zone.routeX[i] * t - t / 8, zone.routeY[i] * t - t / 8, t / 4, t / 4);
    const last = zone.routeX.length - 1;
    assets.image(this, 'exit', zone.routeX[last] * t, zone.routeY[last] * t).setDepth(DEPTH.route);

    this.rocks = new Pool(this, def.obstacle, DEPTH.rock);
    this.enemies = sim.horde.defs.map((d) => new Pool(this, d.sprite, DEPTH.enemy));
    this.shots = new Pool(this, 'bullet', DEPTH.shot);
    this.beamPool = new Pool(this, 'beam', DEPTH.shot);
    this.effectPools = { puff: new Pool(this, 'puff', DEPTH.effect), blast: new Pool(this, 'blast', DEPTH.effect) };

    this.deck = this.add.container().setDepth(DEPTH.deck);
    this.top = this.add.container().setDepth(DEPTH.modules);
    this.tracks = addDeck(this, this.deck, (x, y) => x >= 0 && y >= 0 && x < GRID && y < GRID && sim.deck[y * GRID + x] === 1);
    this.views = sim.modules.map((m) => ({ ...addModuleView(this, m.alive ? this.top : this.deck, m), alive: m.alive }));
    this.fires = [];
    for (let c = 0; c < GRID * GRID; c++) this.fires.push(assets.image(this, 'fire', cellPx(c % GRID), cellPx(Math.floor(c / GRID))).setVisible(false));
    this.operator = assets.image(this, 'operator');
    this.status = this.add.graphics();
    this.top.add([this.operator, ...this.fires, this.status]);

    this.fit();
    this.scale.on('resize', this.fit, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fit, this));
    this.showHud(chosen.name);
    this.debug = new DebugOverlay(this);

    const keys = this.input.keyboard!;
    keys.on('keydown-SPACE', () => this.togglePause());
    keys.on('keydown-BACKTICK', () => this.debug.toggle());
    ['ONE', 'TWO', 'THREE'].forEach((k, i) => keys.on(`keydown-${k}`, () => this.setTimeScale(TIME_SCALES[i])));
  }

  private fit(): void {
    this.cameras.main.setZoom(Math.max(1, Math.ceil(this.scale.width / (MAX_VIEW_TILES * assets.tile))));
    this.rockView = '';
  }

  update(_time: number, delta: number): void {
    const { sim } = this;
    if (!this.paused && !sim.outcome) {
      const seconds = Math.min(delta / 1000, 0.1) * this.timeScale;
      this.owed += seconds;
      this.playTime += seconds;
      const start = performance.now();
      let steps = 0;
      while (this.owed >= DT && !sim.outcome) {
        this.owed -= DT;
        sim.step();
        steps++;
        // On a slow computer the game slows down instead of freezing.
        if (performance.now() - start > 40) this.owed = 0;
      }
      if (steps) this.stepMs += ((performance.now() - start) / steps - this.stepMs) * 0.05;
    }
    const real = Math.min(delta / 1000, 0.1) * (this.paused ? 0 : this.timeScale);
    this.draw(sim.outcome ? 1 : this.owed / DT, real);
    this.debug.update(sim, this.stepMs, this.timeScale);

    if (sim.outcome && !this.ended) {
      this.ended = true;
      assets.play(this, sim.outcome === 'cleared' ? 'sfx.clear' : 'sfx.lost');
      this.time.delayedCall(sim.outcome === 'cleared' ? 500 : 1400, () => app.finish(sim));
    }
  }

  private onEvent(e: SimEvent): void {
    if (e.type === 'shot') assets.play(this, e.sound);
    else if (e.type === 'beam') {
      assets.play(this, e.sound);
      const dx = e.x2 - e.x;
      const dy = e.y2 - e.y;
      this.beams.push({ x: e.x, y: e.y, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx), age: 0 });
    } else if (e.type === 'kill') {
      if (this.effects.length < 300) this.effects.push({ name: 'puff', x: e.x, y: e.y, age: 0 });
    } else if (e.type === 'destroyed') {
      this.effects.push({ name: 'blast', x: e.x, y: e.y, age: 0 });
      assets.play(this, 'sfx.explode');
    } else if (e.type === 'bite') assets.play(this, 'sfx.bite');
    else assets.play(this, 'sfx.reload');
  }

  /** a is how far we are between the last two simulation steps. */
  private draw(a: number, dt: number): void {
    const { sim, playTime } = this;
    const t = assets.tile;
    const mix = (from: number, to: number) => from + (to - from) * a;
    const x = mix(sim.px, sim.x) * t;
    const y = mix(sim.py, sim.y) * t;
    const angle = sim.pangle + wrapAngle(sim.angle - sim.pangle) * a;
    const cam = this.cameras.main;
    cam.centerOn(x, y);
    const halfW = cam.width / cam.zoom / 2 + t;
    const halfH = cam.height / cam.zoom / 2 + t;

    this.deck.setPosition(x, y).setRotation(angle);
    this.top.setPosition(x, y).setRotation(angle);
    this.drawPlatform(angle, dt);
    this.drawRocks(x, y, halfW, halfH);

    // The simulation keeps enemies packed, so this is one pass over plain arrays.
    const { horde } = sim;
    for (const pool of this.enemies) pool.reset();
    for (let i = 0; i < horde.count; i++) {
      const ex = mix(horde.px[i], horde.x[i]) * t;
      const ey = mix(horde.py[i], horde.y[i]) * t;
      if (Math.abs(ex - x) > halfW || Math.abs(ey - y) > halfH) continue;
      const kind = horde.kind[i];
      const img = this.enemies[kind].take();
      img.x = ex;
      img.y = ey;
      const vx = horde.vx[i];
      const vy = horde.vy[i];
      if (vx * vx + vy * vy > 0.2) img.rotation = Math.atan2(vy, vx);
      const frame = String(assets.frame(horde.defs[kind].sprite, playTime, i));
      if (img.frame.name !== frame) img.setFrame(Number(frame), false, false);
    }
    for (const pool of this.enemies) pool.hideRest();

    const { weapons } = sim;
    this.shots.reset();
    for (let i = 0; i < weapons.count; i++) {
      this.shots.take().setPosition(weapons.x[i] * t, weapons.y[i] * t).setRotation(Math.atan2(weapons.vy[i], weapons.vx[i]));
    }
    this.shots.hideRest();

    this.beamPool.reset();
    this.beams = this.beams.filter((b) => (b.age += dt) < BEAM_TIME);
    for (const b of this.beams) {
      const img = this.beamPool.take().setPosition(b.x * t, b.y * t).setRotation(b.angle).setAlpha(1 - b.age / BEAM_TIME);
      img.displayWidth = b.length * t;
    }
    this.beamPool.hideRest();

    for (const pool of Object.values(this.effectPools)) pool.reset();
    this.effects = this.effects.filter((e) => {
      const s = assets.sprite(e.name);
      e.age += dt;
      const frame = Math.floor(e.age * (s.fps || 12));
      if (frame >= s.frames) return false;
      this.effectPools[e.name].take().setPosition(e.x * t, e.y * t).setFrame(frame, false, false);
      return true;
    });
    for (const pool of Object.values(this.effectPools)) pool.hideRest();

    this.hudAge += this.game.loop.delta / 1000;
    if (this.hudAge > 0.1) {
      this.hudAge = 0;
      this.drawStatus();
      this.updateHud();
    }
  }

  private drawPlatform(angle: number, dt: number): void {
    const { sim } = this;
    const t = assets.tile;
    if (!sim.outcome) this.travelled += sim.stats.speed * dt;
    const track = assets.sprite('track');
    const trackFrame = Math.floor(this.travelled * 8) % track.frames;
    for (const img of this.tracks) img.setFrame(track.frames - 1 - trackFrame, false, false);

    sim.modules.forEach((m, i) => {
      const view = this.views[i];
      if (view.alive && !m.alive) {
        view.base.destroy();
        view.turret?.destroy();
        this.views[i] = { ...addModuleView(this, this.deck, m), alive: false };
        return;
      }
      if (!m.alive) return;
      view.turret?.setRotation(m.aim - angle);
      const frame = m.overheated ? 0 : assets.frame(m.def.sprite, this.playTime);
      if (view.base.frame.name !== String(frame)) view.base.setFrame(frame, false, false);
    });
    for (let c = 0; c < this.fires.length; c++) {
      const img = this.fires[c];
      const strength = sim.fire[c];
      img.setVisible(strength > 0);
      if (strength > 0) img.setFrame(assets.frame('fire', this.playTime, c), false, false).setScale(assets.sprite('fire').scale * (0.5 + strength * 0.6));
    }
    const o = sim.operator;
    const walking = Math.abs(o.x * t - this.operator.x) + Math.abs(o.y * t - this.operator.y) > 0.01;
    if (walking) this.operator.setRotation(Math.atan2(o.y * t - this.operator.y, o.x * t - this.operator.x));
    this.operator.setPosition(o.x * t, o.y * t).setFrame(walking ? assets.frame('operator', this.playTime) : 0, false, false);
  }

  /** Only obstacles on screen get an image, and only when the view reaches a new tile. */
  private drawRocks(x: number, y: number, halfW: number, halfH: number): void {
    const { zone } = this.sim;
    const t = assets.tile;
    const x0 = Math.max(0, Math.floor((x - halfW) / t));
    const x1 = Math.min(zone.w - 1, Math.ceil((x + halfW) / t));
    const y0 = Math.max(0, Math.floor((y - halfH) / t));
    const y1 = Math.min(zone.h - 1, Math.ceil((y + halfH) / t));
    const view = `${x0},${x1},${y0},${y1}`;
    if (view === this.rockView) return;
    this.rockView = view;
    const { frames } = assets.sprite(ZONES[zone.spec.type].obstacle);
    this.rocks.reset();
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (zone.solid[ty * zone.w + tx]) this.rocks.take().setPosition((tx + 0.5) * t, (ty + 0.5) * t).setFrame((tx * 7 + ty * 13) % frames, false, false);
      }
    }
    this.rocks.hideRest();
  }

  /** Heat glow, plus health and ammo bars. */
  private drawStatus(): void {
    const { sim } = this;
    const t = assets.tile;
    const g = this.status.clear();
    for (let c = 0; c < GRID * GRID; c++) {
      if (!sim.deck[c] || sim.heat[c] < 50) continue;
      g.fillStyle(0xff4a1c, Math.min(0.6, (sim.heat[c] - 50) / 85)).fillRect(((c % GRID) - CENTRE - 0.5) * t, (Math.floor(c / GRID) - CENTRE - 0.5) * t, t, t);
    }
    const bar = (cx: number, cy: number, share: number, colour: number) => {
      g.fillStyle(0x0d0f11).fillRect(cx - t * 0.44, cy, t * 0.88, t * 0.13);
      g.fillStyle(colour).fillRect(cx - t * 0.44, cy, t * 0.88 * share, t * 0.13);
    };
    for (const m of sim.modules) {
      if (!m.alive) continue;
      if (m.hp < m.maxHp) bar(cellPx(m.x), cellPx(m.y) + t * 0.32, m.hp / m.maxHp, m.hp > m.maxHp / 2 ? 0x8fbf6a : 0xef6b51);
      if (m.maxAmmo) bar(cellPx(m.x), cellPx(m.y) - t * 0.46, m.ammo / m.maxAmmo, 0xe8c15a);
    }
  }

  private showHud(zoneName: string): void {
    const meter = (id: string, label: string, kind = '') => `<div class="meter"><span>${label}</span><div class="bar ${kind}"><i id="${id}"></i></div></div>`;
    show(
      `<div class="hud">
        <div class="meter grow"><span>${esc(zoneName)}</span><div class="bar"><i id="progress"></i></div></div>
        ${meter('cabin', 'Cabin', 'good')}${meter('operator', 'Operator', 'cool')}
        <span id="numbers"></span>
        <div class="choices"><button data-do="pause" id="pause">Pause</button>${TIME_SCALES.map((s) => `<button data-do="time" data-arg="${s}">${s}×</button>`).join('')}</div>
      </div>
      <div class="paused" id="paused" hidden>Paused</div>
      <div class="debug" id="debug" hidden></div>
      <div class="orders">${ORDERS.map((o) => `<div class="choices"><span>${o.label}</span>${o.choices.map(([v, text]) => `<button data-do="${o.key}" data-arg="${v}">${text}</button>`).join('')}</div>`).join('')}</div>`,
      {
        pause: () => this.togglePause(),
        time: (s) => this.setTimeScale(Number(s)),
        ...Object.fromEntries(ORDERS.map(({ key }) => [key, (value: string) => this.order({ [key]: value } as Partial<Orders>)])),
      },
    );
    this.markButtons();
  }

  private order(change: Partial<Orders>): void {
    this.sim.order(change);
    app.orders = { ...this.sim.orders };
    this.markButtons();
  }

  private togglePause(): void {
    this.paused = !this.paused;
    this.markButtons();
  }

  private setTimeScale(s: number): void {
    this.timeScale = s;
    this.paused = false;
    this.markButtons();
  }

  private markButtons(): void {
    const on: Record<string, string> = { ...this.sim.orders, time: String(this.timeScale) };
    document.querySelectorAll<HTMLElement>('#ui [data-arg]').forEach((b) => b.classList.toggle('on', on[b.dataset.do!] === b.dataset.arg));
    el('pause').textContent = this.paused ? 'Resume' : 'Pause';
    el('paused').hidden = !this.paused;
  }

  private updateHud(): void {
    // The report has replaced the HUD.
    if (!document.getElementById('numbers')) return;
    const { sim } = this;
    const cabin = sim.modules.find((m) => m.def.role === 'cabin')!;
    const fill = (id: string, share: number) => (el(id).style.transform = `scaleX(${Math.max(0, share)})`);
    fill('progress', sim.progress);
    fill('cabin', cabin.hp / cabin.maxHp);
    fill('operator', sim.operator.hp / BALANCE.operator.hp);
    const { powerMade, powerUsed } = sim.stats;
    el('numbers').innerHTML =
      `${clock(sim.seconds)} &nbsp; ${sim.kills} kills &nbsp; +${Math.floor(sim.salvage)} salvage &nbsp; ` +
      `<span class="${powerUsed > powerMade ? 'bad' : ''}">Power ${Math.round(powerUsed)}/${Math.round(powerMade)}</span>`;
  }
}
