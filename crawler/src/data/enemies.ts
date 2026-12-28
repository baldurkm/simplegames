export interface EnemyDef {
  name: string;
  sprite: string;
  /** Hitbox radius in tiles, separate from the sprite size. Keep it at 0.45 or less. */
  radius: number;
  hp: number;
  /** Tiles per second. */
  speed: number;
  damage: number;
  /** Seconds between bites. */
  attackCooldown: number;
  /** How far past its hitbox it can bite, in tiles. */
  reach: number;
  salvage: number;
}

export const ENEMIES: Record<string, EnemyDef> = {
  biter: {
    name: 'Biter', sprite: 'enemy.biter',
    radius: 0.3, hp: 10, speed: 3.6, damage: 1.6, attackCooldown: 0.9, reach: 0.15, salvage: 0.07,
  },
};
