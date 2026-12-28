import '@fontsource/jersey-10/400.css';
import Phaser from 'phaser';
import { assets } from '../assets/assets';
import { app } from './app';
import { BuildScene } from './build-scene';
import { RunScene } from './run-scene';

class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }
  preload(): void {
    assets.loadManifest(this);
  }
  create(): void {
    assets.loadFiles(this);
    this.load.once('complete', () => {
      assets.fillGaps(this);
      this.scene.start('idle');
      app.start(this.game);
    });
    this.load.start();
  }
}

/** Empty backdrop behind the title screen. */
class IdleScene extends Phaser.Scene {
  constructor() {
    super('idle');
  }
}

new Phaser.Game({
  type: Phaser.WEBGL,
  parent: 'game',
  backgroundColor: '#3a3226',
  pixelArt: true,
  banner: false,
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: [BootScene, IdleScene, BuildScene, RunScene],
});
