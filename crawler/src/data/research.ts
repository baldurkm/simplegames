export interface ResearchDef {
  name: string;
  info: string;
  cost: number;
  /** Research that has to be finished first. */
  needs?: string;
  unlocks?: string;
  maxLevel?: number;
}

export const RESEARCH: Record<string, ResearchDef> = {
  laser: { name: 'Laser', info: 'Lets you buy lasers.', cost: 60, unlocks: 'laser' },
  mark2: { name: 'Mark 2', info: 'Upgrade modules to level 2.', cost: 80, maxLevel: 2 },
  mark3: { name: 'Mark 3', info: 'Upgrade modules to level 3.', cost: 200, needs: 'mark2', maxLevel: 3 },
};
