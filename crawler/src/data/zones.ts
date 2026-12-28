export type Range = [min: number, max: number];

export interface ZoneDef {
  name: string;
  ground: string;
  obstacle: string;
  /** One is picked for each zone on offer. */
  places: string[];
  enemies: { type: string; weight: number }[];
  /** Tiles from one end to the other. */
  length: Range;
  /** Share of the ground covered by obstacles, before the route is cleared. */
  obstacles: Range;
  /** Most enemies alive at once in the first zone. */
  horde: Range;
  /** Salvage for getting through the first zone. */
  reward: Range;
}

export const ZONES: Record<string, ZoneDef> = {
  badlands: {
    name: 'Badlands', ground: 'ground.badlands', obstacle: 'rock.badlands',
    places: ['Dry Wash', 'Bone Flats', 'Split Mesa', 'Rust Basin', 'The Narrows', 'Cinder Shelf', 'Old Quarry', 'Salt Teeth', 'Low Pass', 'Red Shelf'],
    enemies: [{ type: 'biter', weight: 1 }],
    length: [130, 210],
    obstacles: [0.1, 0.32],
    horde: [70, 130],
    reward: [50, 95],
  },
};

export const ZONE_HEIGHT = 96;
