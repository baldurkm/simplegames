import type Phaser from 'phaser';
import { assets } from '../assets/assets';
import { CENTRE, GRID } from '../data/config';
import type { ModuleDef } from '../data/modules';

export const QUARTER = Math.PI / 2;

export interface ModuleView {
  base: Phaser.GameObjects.Image;
  turret: Phaser.GameObjects.Image | null;
}

/** Pixels from the cabin to a cell's centre. */
export function cellPx(c: number): number {
  return (c - CENTRE) * assets.tile;
}

/** Adds deck plates and tracks. Returns the tracks, so they can be animated. */
export function addDeck(scene: Phaser.Scene, layer: Phaser.GameObjects.Container, hasDeck: (x: number, y: number) => boolean): Phaser.GameObjects.Image[] {
  const tracks: Phaser.GameObjects.Image[] = [];
  const plates: Phaser.GameObjects.Image[] = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (!hasDeck(x, y)) continue;
      plates.push(assets.image(scene, 'deck', cellPx(x), cellPx(y)));
      for (const side of [-1, 1]) {
        if (!hasDeck(x, y + side)) tracks.push(assets.image(scene, 'track', cellPx(x), cellPx(y) + side * assets.tile * 0.7));
      }
    }
  }
  layer.add([...tracks, ...plates]);
  return tracks;
}

export function addModuleView(
  scene: Phaser.Scene, layer: Phaser.GameObjects.Container, m: { def: ModuleDef; x: number; y: number; dir: number; alive: boolean },
): ModuleView {
  const base = assets.image(scene, m.alive ? m.def.sprite : 'wreck', cellPx(m.x), cellPx(m.y));
  layer.add(base);
  let turret: Phaser.GameObjects.Image | null = null;
  if (m.alive && m.def.turret) {
    turret = assets.image(scene, m.def.turret, cellPx(m.x), cellPx(m.y)).setRotation(m.dir * QUARTER);
    layer.add(turret);
  }
  return { base, turret };
}
