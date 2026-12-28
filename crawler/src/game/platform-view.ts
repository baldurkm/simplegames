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

/** Adds deck plates. */
export function addDeck(scene: Phaser.Scene, layer: Phaser.GameObjects.Container, hasDeck: (x: number, y: number) => boolean): void {
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (hasDeck(x, y)) layer.add(assets.image(scene, 'deck', cellPx(x), cellPx(y)));
    }
  }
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
