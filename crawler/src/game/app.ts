import type Phaser from 'phaser';
import { SAVE_KEY } from '../data/config';
import { finishZone, isCampaign, newCampaign, type Campaign } from '../sim/campaign';
import { makeReport } from '../sim/report';
import { DEFAULT_ORDERS, type Orders, type Sim } from '../sim/sim';
import { showReport } from './report-screen';
import { esc, show } from './ui';

/** The current game, its save, and moving between screens. */
class App {
  campaign!: Campaign;
  /** Kept from one run to the next. */
  orders: Orders = { ...DEFAULT_ORDERS };
  private game!: Phaser.Game;

  start(game: Phaser.Game): void {
    this.game = game;
    this.title();
  }

  save(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.campaign));
    } catch {
      // Storage can be full or blocked. The game still works, it just won't be remembered.
    }
  }

  private load(): Campaign | null {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
      return isCampaign(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  private clearSave(): void {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // Same as above.
    }
  }

  title(): void {
    const saved = this.load();
    const seed = Math.random().toString(36).slice(2, 8);
    show(
      `<div class="screen"><div class="card small stack">
        <h1>Crawler</h1>
        <p class="dim">Build a moving platform, then watch it fight its way through the horde.</p>
        ${saved ? `<button class="primary" data-do="continue">Continue at zone ${saved.depth + 1}</button>` : ''}
        <h3>New game</h3>
        <div class="row"><label for="seed">Seed</label><input id="seed" value="${esc(seed)}" maxlength="24" autocomplete="off" /></div>
        <button class="${saved ? '' : 'primary'}" data-do="new">Start a new game</button>
        ${saved ? '<p class="dim">This replaces your saved game.</p>' : ''}
        <button data-do="help">How to play</button>
      </div></div>`,
      {
        help: () => (document.getElementById('about') as HTMLDialogElement).showModal(),
        continue: () => {
          this.campaign = saved!;
          this.build();
        },
        new: () => {
          const typed = (document.getElementById('seed') as HTMLInputElement).value.trim();
          this.campaign = newCampaign(typed || seed);
          this.save();
          this.build();
        },
      },
    );
  }

  build(): void {
    this.switchTo('build');
  }

  launch(): void {
    this.save();
    this.switchTo('run');
  }

  finish(sim: Sim): void {
    const report = makeReport(sim);
    if (sim.outcome === 'cleared') {
      const payout = finishZone(this.campaign, sim, report);
      this.save();
      showReport(report, this.campaign, payout, () => this.build());
    } else {
      this.clearSave();
      showReport(report, this.campaign, null, () => {
        this.switchTo('idle');
        this.title();
      });
    }
  }

  private switchTo(key: string): void {
    for (const s of this.game.scene.getScenes(true)) if (s.scene.key !== key) s.scene.stop();
    this.game.scene.start(key);
  }
}

export const app = new App();
