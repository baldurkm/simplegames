import type Phaser from 'phaser';
import { assets } from '../assets/assets';
import type { Sim } from '../sim/sim';
import { el } from './ui';

/** Shows fps, counts and the flow field. Toggled with the ` key. */
export class DebugOverlay {
  private on = false;
  private readonly arrows: Phaser.GameObjects.Graphics;
  private drawn = -1;

  constructor(private readonly scene: Phaser.Scene) {
    this.arrows = scene.add.graphics().setDepth(20);
  }

  toggle(): void {
    this.on = !this.on;
    this.drawn = -1;
    this.arrows.clear();
    const box = document.getElementById('debug');
    if (box) box.hidden = !this.on;
  }

  update(sim: Sim, stepMs: number, timeScale: number): void {
    if (!this.on || !document.getElementById('debug')) return;
    el('debug').textContent = [
      `fps        ${this.scene.game.loop.actualFps.toFixed(0)}`,
      `enemies    ${sim.horde.count} of ${sim.zone.spec.horde}`,
      `shots      ${sim.weapons.count}`,
      `sim step   ${stepMs.toFixed(2)} ms x ${timeScale}`,
      `step no.   ${sim.tick}`,
      `zone seed  ${sim.zone.spec.seed}`,
      `operator   ${sim.operator.job}`,
      `max heat   ${Math.max(...sim.heat).toFixed(0)}`,
    ].join('\n');
    if (sim.horde.fieldVersion !== this.drawn) this.drawField(sim);
  }

  private drawField(sim: Sim): void {
    const { horde } = sim;
    const { field } = horde;
    this.drawn = horde.fieldVersion;
    const t = assets.tile;
    const cam = this.scene.cameras.main;
    const halfW = cam.width / cam.zoom / t / 2;
    const halfH = cam.height / cam.zoom / t / 2;
    const g = this.arrows.clear();
    g.lineStyle(1, 0x7ff0e6, 0.55);
    g.beginPath();
    for (let y = Math.max(0, Math.floor(sim.y - halfH)); y < Math.min(field.h, sim.y + halfH); y++) {
      for (let x = Math.max(horde.fieldX, Math.floor(sim.x - halfW)); x < Math.min(horde.fieldX + field.w, sim.x + halfW); x++) {
        const i = y * field.w + x - horde.fieldX;
        if (field.vx[i] === 0 && field.vy[i] === 0) continue;
        const cx = (x + 0.5) * t;
        const cy = (y + 0.5) * t;
        const dx = field.vx[i] * t * 0.35;
        const dy = field.vy[i] * t * 0.35;
        g.moveTo(cx - dx, cy - dy);
        g.lineTo(cx + dx, cy + dy);
        g.lineTo(cx + dx * 0.3 - dy * 0.5, cy + dy * 0.3 + dx * 0.5);
      }
    }
    g.strokePath();
  }
}
