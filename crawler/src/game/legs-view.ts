import type Phaser from 'phaser';
import { assets } from '../assets/assets';
import type { Gait } from './gait';

/** Draws a gait's legs. Lower legs go under the enemies, upper legs over them. */
export class LegsView {
  private readonly parts: Record<'shin' | 'foot' | 'lower' | 'upper' | 'knee', Phaser.GameObjects.Image>[];

  constructor(scene: Phaser.Scene, private readonly gait: Gait, low: number, high: number) {
    this.parts = gait.legs.map(() => ({
      shin: assets.image(scene, 'leg.shin').setDepth(low),
      foot: assets.image(scene, 'leg.foot').setDepth(low),
      lower: assets.image(scene, 'leg.lower').setDepth(low),
      upper: assets.image(scene, 'leg.upper').setDepth(high),
      knee: assets.image(scene, 'leg.joint').setDepth(high),
    }));
    this.draw();
  }

  draw(): void {
    const t = assets.tile;
    const between = (img: Phaser.GameObjects.Image, x: number, y: number, x2: number, y2: number) => {
      img.setPosition(x * t, y * t).setRotation(Math.atan2(y2 - y, x2 - x));
      img.displayWidth = Math.hypot(x2 - x, y2 - y) * t;
    };
    this.gait.legs.forEach((leg, i) => {
      const p = this.parts[i];
      const { hipX, hipY, kneeX, kneeY, ankleX, ankleY, tipX, tipY } = this.gait.joints(leg);
      between(p.upper, hipX, hipY, kneeX, kneeY);
      between(p.lower, kneeX, kneeY, ankleX, ankleY);
      between(p.shin, ankleX, ankleY, tipX, tipY);
      // A raised foot is closer to the camera.
      p.foot.setPosition(tipX * t, tipY * t).setRotation(p.shin.rotation).setScale(assets.sprite('leg.foot').scale * (1 + leg.lift * 0.2));
      p.knee.setPosition(kneeX * t, kneeY * t).setRotation(p.upper.rotation);
    });
  }

  destroy(): void {
    for (const p of this.parts) for (const img of Object.values(p)) img.destroy();
  }
}
