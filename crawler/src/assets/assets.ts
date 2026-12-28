import Phaser from 'phaser';
import { completeManifest, type Manifest, type SpriteEntry } from './manifest';
import { paintPlaceholder, placeholderSound } from './placeholders';

const FOLDER = 'assets/';

/** The only place that knows about files. Everything else asks for game names. */
class Assets {
  private manifest!: Manifest;
  private readonly icons = new Map<string, string>();
  private readonly lastPlayed = new Map<string, number>();

  /** Pixels per tile. */
  get tile(): number {
    return this.manifest.tileSize;
  }

  sprite(name: string): SpriteEntry {
    return this.manifest.sprites[name];
  }

  loadManifest(scene: Phaser.Scene): void {
    scene.load.json('manifest', `${FOLDER}manifest.json`);
  }

  loadFiles(scene: Phaser.Scene): void {
    this.manifest = completeManifest(scene.cache.json.get('manifest') ?? { tileSize: 16, sprites: {}, sounds: {} });
    for (const [name, e] of Object.entries(this.manifest.sprites)) {
      if (e.file) scene.load.spritesheet(name, FOLDER + e.file, { frameWidth: e.frameWidth, frameHeight: e.frameHeight });
    }
    for (const [name, e] of Object.entries(this.manifest.sounds)) if (e.file) scene.load.audio(name, FOLDER + e.file);
  }

  /** Runs after loading: whatever is still missing gets a placeholder. */
  fillGaps(scene: Phaser.Scene): void {
    for (const [name, e] of Object.entries(this.manifest.sprites)) {
      if (scene.textures.exists(name)) {
        // A sheet with fewer frames than promised would show blanks.
        const frames = scene.textures.get(name).frameTotal - 1;
        if (frames < e.frames) {
          console.warn(`${name}: the manifest says ${e.frames} frames, but ${e.file} has ${frames}`);
          e.frames = Math.max(1, frames);
        }
        continue;
      }
      if (e.file) console.warn(`${name}: couldn't load ${e.file}, using a placeholder`);
      const texture = scene.textures.createCanvas(name, e.frameWidth * e.frames, e.frameHeight)!;
      paintPlaceholder(texture.getContext(), name, e);
      for (let i = 0; i < e.frames; i++) texture.add(i, 0, i * e.frameWidth, 0, e.frameWidth, e.frameHeight);
      texture.refresh();
    }
    const context = (scene.sound as Phaser.Sound.WebAudioSoundManager).context as AudioContext | undefined;
    if (!context) return;
    for (const [name, e] of Object.entries(this.manifest.sounds)) {
      if (scene.cache.audio.exists(name)) continue;
      if (e.file) console.warn(`${name}: couldn't load ${e.file}, using a placeholder`);
      scene.cache.audio.add(name, placeholderSound(context, name));
    }
  }

  image(scene: Phaser.Scene, name: string, x = 0, y = 0): Phaser.GameObjects.Image {
    const e = this.sprite(name);
    return scene.add.image(x, y, name, 0).setOrigin(...e.anchor).setScale(e.scale);
  }

  /** Animation frame for a time in seconds. offset keeps groups out of step. */
  frame(name: string, seconds: number, offset = 0): number {
    const e = this.sprite(name);
    return e.fps > 0 ? Math.floor(seconds * e.fps + offset) % e.frames : 0;
  }

  /** First frames drawn on top of each other as one tile-sized image address, for the HTML panels. */
  icon(scene: Phaser.Scene, ...names: string[]): string {
    const key = names.join();
    let url = this.icons.get(key);
    if (!url) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = this.tile;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      for (const name of names) {
        const e = this.sprite(name);
        const f = scene.textures.getFrame(name, 0)!;
        const w = f.cutWidth * e.scale;
        const h = f.cutHeight * e.scale;
        const image = f.source.image as CanvasImageSource;
        ctx.drawImage(image, f.cutX, f.cutY, f.cutWidth, f.cutHeight, this.tile / 2 - w * e.anchor[0], this.tile / 2 - h * e.anchor[1], w, h);
      }
      url = canvas.toDataURL();
      this.icons.set(key, url);
    }
    return url;
  }

  play(scene: Phaser.Scene, name: string): void {
    const now = performance.now();
    // Many guns fire at once. One sound every 50 ms is plenty.
    if (now - (this.lastPlayed.get(name) ?? -1000) < 50 || !scene.cache.audio.exists(name)) return;
    this.lastPlayed.set(name, now);
    scene.sound.play(name, { volume: this.manifest.sounds[name].volume });
  }
}

export const assets = new Assets();
