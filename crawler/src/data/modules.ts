export type Role = 'weapon' | 'armour' | 'engine' | 'power' | 'storage' | 'cabin';

export interface WeaponDef {
  kind: 'projectile' | 'beam';
  /** Tiles. */
  range: number;
  /** Total firing arc in degrees, centred on the way the module faces. */
  arc: number;
  /** Enemies this close can be hit in any direction, so nothing is safe right next to the platform. Tiles. */
  closeRange: number;
  damage: number;
  /** Seconds between shots at full power. */
  cooldown: number;
  heatPerShot: number;
  /** Rounds per load. Leave out for weapons that never need reloading. */
  ammo?: number;
  /** Projectiles: tiles per second. */
  shotSpeed?: number;
  /** Projectiles: random spread in degrees, either way. */
  spread?: number;
  /** Beams: half-width in tiles. */
  width?: number;
  sound: string;
}

export interface ModuleDef {
  name: string;
  info: string;
  role: Role;
  sprite: string;
  /** Drawn on top of the module and turned towards the target. */
  turret?: string;
  cost: number;
  hp: number;
  weight: number;
  powerMade?: number;
  powerUsed?: number;
  /** Heat per second while running. */
  heat?: number;
  thrust?: number;
  salvageLimit?: number;
  /** The operator can collect ammo here. */
  ammoSource?: boolean;
  weapon?: WeaponDef;
  /** Chance of starting a fire when destroyed. */
  fireOnDestroyed?: number;
  /** Needs research before it can be bought. */
  locked?: boolean;
  /** Part of the starting section. Can't be bought, moved or dismantled. Losing it ends the game. */
  fixed?: boolean;
}

export const MODULES: Record<string, ModuleDef> = {
  cabin: {
    name: 'Control cabin',
    info: 'Lose it and the game is over. The operator is safe inside.',
    role: 'cabin', sprite: 'module.cabin',
    cost: 100, hp: 260, weight: 8, powerMade: 4, fixed: true,
  },
  gun: {
    name: 'Machine gun',
    info: 'Steady fire over a wide arc. The operator has to reload it.',
    role: 'weapon', sprite: 'module.gun', turret: 'turret.gun',
    cost: 30, hp: 110, weight: 6,
    weapon: {
      kind: 'projectile', range: 11, arc: 130, closeRange: 4.3, damage: 6, cooldown: 0.18, heatPerShot: 0.5,
      ammo: 130, shotSpeed: 24, spread: 3, sound: 'sfx.gun',
    },
  },
  laser: {
    name: 'Laser',
    info: 'Cuts through everything in a line. No ammo, but hungry and hot.',
    role: 'weapon', sprite: 'module.laser', turret: 'turret.laser',
    cost: 55, hp: 90, weight: 8, powerUsed: 7, locked: true,
    weapon: {
      kind: 'beam', range: 13, arc: 80, closeRange: 4.3, damage: 26, cooldown: 0.7, heatPerShot: 11,
      width: 0.3, sound: 'sfx.laser',
    },
  },
  armour: {
    name: 'Armour',
    info: 'Heavy plate that keeps the horde off what is behind it.',
    role: 'armour', sprite: 'module.armour',
    cost: 18, hp: 380, weight: 10,
  },
  engine: {
    name: 'Engine',
    info: 'Speed and turning. Weight works against it.',
    role: 'engine', sprite: 'module.engine',
    cost: 30, hp: 120, weight: 8, powerUsed: 6, heat: 4, thrust: 40, fireOnDestroyed: 0.4,
  },
  generator: {
    name: 'Generator',
    info: 'Powers engines and lasers. Runs hot and burns when it breaks.',
    role: 'power', sprite: 'module.generator',
    cost: 35, hp: 100, weight: 9, powerMade: 16, heat: 9, fireOnDestroyed: 0.9,
  },
  storage: {
    name: 'Storage',
    info: 'Holds more salvage. The operator collects ammo here.',
    role: 'storage', sprite: 'module.storage',
    cost: 20, hp: 120, weight: 5, salvageLimit: 120, ammoSource: true, fireOnDestroyed: 0.3,
  },
};

/** What a new game starts with. x and y are cells on the 9x9 grid; dir is 0 front, 1 right, 2 back, 3 left. */
export const STARTING_MODULES: { type: string; x: number; y: number; dir: number }[] = [
  { type: 'cabin', x: 4, y: 4, dir: 0 },
  { type: 'gun', x: 5, y: 3, dir: 3 },
  { type: 'gun', x: 5, y: 5, dir: 1 },
  { type: 'engine', x: 3, y: 4, dir: 0 },
  { type: 'generator', x: 3, y: 3, dir: 0 },
  { type: 'storage', x: 3, y: 5, dir: 0 },
];
