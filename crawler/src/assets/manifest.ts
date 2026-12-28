import { ENEMIES } from '../data/enemies';
import { MODULES } from '../data/modules';
import { ZONES } from '../data/zones';

export interface SpriteEntry {
  /** Path inside the assets folder, or null to use a placeholder. Frames run left to right, then down. */
  file: string | null;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  /** Animation speed. 0 for a still image. */
  fps: number;
  /** Point that sits on the object's position, from 0,0 (top left) to 1,1 (bottom right). */
  anchor: [x: number, y: number];
  /** 1 draws one image pixel as one tile pixel. */
  scale: number;
}

export interface SoundEntry {
  file: string | null;
  volume: number;
}

export interface Manifest {
  /** Image pixels per tile. The only place the tile size is set. */
  tileSize: number;
  sprites: Record<string, SpriteEntry>;
  sounds: Record<string, SoundEntry>;
}

/** Names used directly by game code. The rest come from the data files. */
export const FIXED_SPRITES = ['exit', 'deck', 'leg.upper', 'leg.lower', 'leg.shin', 'leg.joint', 'leg.foot', 'wreck', 'section.add', 'operator', 'bullet', 'beam', 'fire', 'puff', 'blast'];
export const FIXED_SOUNDS = ['sfx.bite', 'sfx.explode', 'sfx.reload', 'sfx.build', 'sfx.clear', 'sfx.lost'];

export function usedNames(): { sprites: string[]; sounds: string[] } {
  const sprites = new Set(FIXED_SPRITES);
  const sounds = new Set(FIXED_SOUNDS);
  for (const m of Object.values(MODULES)) {
    sprites.add(m.sprite);
    if (m.turret) sprites.add(m.turret);
    if (m.weapon) sounds.add(m.weapon.sound);
  }
  for (const e of Object.values(ENEMIES)) sprites.add(e.sprite);
  for (const z of Object.values(ZONES)) sprites.add(z.ground).add(z.obstacle);
  return { sprites: [...sprites], sounds: [...sounds] };
}

/** Adds default entries for anything the data uses but the manifest doesn't list. */
export function completeManifest(m: Manifest): Manifest {
  const { sprites, sounds } = usedNames();
  const t = m.tileSize;
  for (const name of sprites) m.sprites[name] ??= { file: null, frameWidth: t, frameHeight: t, frames: 1, fps: 0, anchor: [0.5, 0.5], scale: 1 };
  for (const name of sounds) m.sounds[name] ??= { file: null, volume: 0.2 };
  return m;
}
