/** Every tuning number that doesn't belong to one module, enemy or zone. */
export const BALANCE = {
  campaign: {
    startingSalvage: 90,
    salvageLimit: 160,
    sectionCost: 40,
    /** Added to the price for each section already bought. */
    sectionCostStep: 20,
    /** Share of a module's price to repair it from nothing. */
    repairShare: 0.6,
    /** Share of a module's price returned when it's dismantled at full health. */
    refundShare: 0.5,
    /** Upgrade price: module price x current level x this. */
    upgradeShare: 0.8,
    /** Each level adds this share to health, damage, ammo, power, thrust and storage. */
    levelBonus: 0.4,
    /** Growth from one zone to the next. */
    hordeGrowth: 1.38,
    rewardGrowth: 1.15,
  },
  drive: {
    sectionWeight: 10,
    /** Tiles per second without any engine. */
    crawlSpeed: 0.5,
    speedPerThrust: 1.5,
    maxSpeed: 3,
    /** Radians per second. */
    baseTurn: 0.16,
    turnPerThrust: 0.5,
    maxTurn: 0.9,
    lookAhead: 4,
    /** Share of engine output, power use and heat for each speed order. */
    throttle: { slow: 0.4, cruise: 0.7, full: 1 },
  },
  horde: {
    /** Tiles from the platform. */
    spawnNear: 34,
    spawnFar: 44,
    /** Enemies per second as a share of the zone's horde size. */
    spawnShare: 0.07,
    /** Seconds from one surge to the next. */
    surgePeriod: 24,
    /** Extra path cost per enemy already on a tile, out of 10 for open ground. Spreads the horde out. */
    crowdCost: 6,
  },
  heat: {
    shutdown: 100,
    restart: 60,
    /** Share passed to each neighbouring cell per second. */
    spread: 0.06,
    /** Share lost per second, and extra per open side. */
    cooling: 0.05,
    edgeCooling: 0.04,
    /** Chance per second that an overheated module catches fire. */
    fireChance: 0.12,
  },
  fire: {
    growth: 0.15,
    /** Damage per second at full strength. */
    damage: 9,
    operatorDamage: 8,
    heat: 10,
    /** Chance per second of spreading, at full strength. */
    spreadChance: 0.06,
    /** Strength lost per second on a cell with nothing left to burn. */
    burnOut: 0.2,
  },
  operator: {
    hp: 100,
    /** Tiles per second on open deck. Modules take twice as long to cross. */
    speed: 3,
    radius: 0.25,
    crates: 2,
    /** Reload when a weapon falls to this share of its ammo. */
    reloadBelow: 0.4,
    /** Seconds. */
    pickupTime: 0.6,
    /** Collecting ammo from the cabin when there's no storage. */
    slowPickupTime: 2.5,
    reloadTime: 0.7,
    /** Health per second. */
    repairRate: 16,
    /** Repairs during a run stop at this share of full health. */
    repairLimit: 0.7,
    /** Fire strength per second. */
    extinguishRate: 1.1,
  },
  /** Distance kept clear on each side of the route. The largest platform reaches 6.4 tiles from its centre. */
  routeClearance: 8.5,
};
