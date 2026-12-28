// ---------- CONFIG ----------
const COLS=40, ROWS=28, CELL=36;
const W=COLS*CELL, H=ROWS*CELL;
const VIEW_W=720, VIEW_H=520;
const EMPTY=0, WALL=1, TOWER=2, BUILDING=3, ROCK=4;
const HIT_T=0.09, BHIT_T=0.13, NODES=10;
const BASE_HP=320, GATHERER_HP=70;

const SPAWNS=[
  {x:6,y:0},{x:20,y:0},{x:33,y:0},
  {x:6,y:ROWS-1},{x:20,y:ROWS-1},{x:33,y:ROWS-1},
  {x:0,y:7},{x:0,y:20},{x:COLS-1,y:7},{x:COLS-1,y:20},
];

// Which border a spawn sits on, so profiles can restrict assaults to a subset
// of edges (e.g. a one-sided gauntlet vs a full surround).
function spawnEdgeOf(s){
  if(s.y===0)        return 'top';
  if(s.y===ROWS-1)   return 'bottom';
  if(s.x===0)        return 'left';
  if(s.x===COLS-1)   return 'right';
  return 'top';
}
function spawnsForEdges(edges){
  const set=new Set(edges);
  const out=SPAWNS.filter(s=>set.has(spawnEdgeOf(s)));
  return out.length?out:SPAWNS.slice();
}

// Layout profiles: each node is assigned one deterministically, giving it a
// distinct battlefield — a structured rock layout, a base position, a rough-
// terrain feature, and a biome palette. The generator interprets these with a
// seeded RNG (procedural-but-structured), so maps vary yet stay recognizable.
//   layout      — rock architecture: 'scatter' | 'lanes' | 'ring' | 'snake' | 'blobs'
//   rough       — rough-terrain feature: 'scatter' | 'river' | 'field'
//   roughCount  — rough tiles (slow + build-cost)
//   chokeCount  — vantage tiles (+30% tower range); placed at structural pinch points
//   base        — base position: 'center' | 'bottom' | 'top' | 'corner'
//   spawnEdges  — which borders enemies pour in from
//   theme       — biome palette key (see THEMES)
const MAP_PROFILES = {
  open:       { layout:'scatter', rough:'scatter', roughCount:26, chokeCount:2, base:'center', spawnEdges:['top','bottom','left','right'], theme:'slate' },
  crossroads: { layout:'lanes',   rough:'scatter', roughCount:16, chokeCount:6, base:'center', spawnEdges:['left','right'],               theme:'verdant' },
  gauntlet:   { layout:'snake',   rough:'field',   roughCount:30, chokeCount:5, base:'bottom', spawnEdges:['top'],                         theme:'volcanic' },
  fortress:   { layout:'ring',    rough:'scatter', roughCount:22, chokeCount:6, base:'center', spawnEdges:['top','bottom','left','right'], theme:'ashen' },
  islands:    { layout:'blobs',   rough:'river',   roughCount:14, chokeCount:8, base:'center', spawnEdges:['top','bottom','left','right'], theme:'ice' },
  wastes:     { layout:'scatter', rough:'river',   roughCount:12, chokeCount:6, base:'corner', spawnEdges:['top','bottom','left','right'], theme:'amber' },
};
const MAP_PROFILE_KEYS = Object.keys(MAP_PROFILES);

// Stable 32-bit hash of a string — used to seed a node's deterministic map.
function hashStr(str){
  let h=1779033703 ^ str.length;
  for(let i=0;i<str.length;i++){
    h=Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h=(h<<13)|(h>>>19);
  }
  return (h>>>0) || 1;
}

const COL = {
  bg:0x191c26, grid:0x353a52, choke:0x111928, rough:0x483722, node:0x2e2608,
  nodeRing:0xd97706, wall:0x505464, wallHi:0x6f748a, wallLo:0x363844,
  rock:0x60574e, rockHi:0x7b7062, rockLo:0x423c36,
  arrow:0x16a34a, pip:0xffffff, baseRing:0x44587e,
  base:0x0a1220, baseCore:0x16a34a, gather:0xd97706,
  spawn:0xe11d48, fieldPulse:0x2563eb, hpBg:0x000000, slowRing:0x38bdf8,
  good:0x10b981, mid:0xd97706, bad:0xdc2626, sel:0xffffff, white:0xffffff,
};

// Biome palettes — a profile's theme overrides the ground/terrain/grid colours
// (merged over COL at level start as scene.pal). Structures (walls, rock, base,
// towers, enemies) keep their global colours so they stay readable everywhere.
//   bg      — camera background
//   grid    — grid lines
//   rough   — rough terrain fill
//   choke   — choke/vantage tile fill
//   floor / floorLo / floorHi — the three flagstone floor tones
const THEMES = {
  slate:    { bg:0x191c26, grid:0x353a52, rough:0x483722, choke:0x111928, floor:0x2c3044, floorLo:0x282c3e, floorHi:0x32364c },
  volcanic: { bg:0x1a0f0b, grid:0x53291c, rough:0x5e2a12, choke:0x2a0f10, floor:0x351d18, floorLo:0x2c1712, floorHi:0x40241c },
  ice:      { bg:0x0d1622, grid:0x2c4258, rough:0x2c4c57, choke:0x0f2230, floor:0x1e2d3a, floorLo:0x192634, floorHi:0x273746 },
  verdant:  { bg:0x0e1a12, grid:0x2c412f, rough:0x33501f, choke:0x0f1e14, floor:0x1e2e23, floorLo:0x19271f, floorHi:0x26362b },
  ashen:    { bg:0x141419, grid:0x38383f, rough:0x3d3833, choke:0x141417, floor:0x2a2a30, floorLo:0x25252a, floorHi:0x323238 },
  amber:    { bg:0x1a150a, grid:0x4d3a1c, rough:0x604612, choke:0x1e1607, floor:0x352c18, floorLo:0x2c2412, floorHi:0x40341c },
};

const CFG = {
  startFlux:80, startShards:250, interestRate:0.08, interestCap:60,
  sellRefund:0.5, roughExtra:6, roughSlow:0.6, chokeRange:1.3,
  wallCost:5, gatherCost:60,
  fluxTickRate:2, fluxTickInterval:5, gathererFluxBonus:5,
  waveShardBonus:20,
};

const TOWERS = {
  // ---- base towers (act 1) ----
  pulse:{ name:"Pulse", cost:40, color:0x0d9488, shape:"circle",
    base:{range:2.4, rate:0.40, dmg:8}, up:[], upLabel:"" },
  lance:{ name:"Lance", cost:70, color:0xd97706, shape:"triangle", unlockCost:35,
    base:{range:4.2, rate:1.5, dmg:26}, up:[], upLabel:"" },
  field:{ name:"Field", cost:55, color:0x2563eb, shape:"hex", unlockCost:30,
    base:{range:2.1, rate:0.9, dmg:3, slow:0.6, slowDur:0.9}, up:[], upLabel:"" },
  // ---- base towers (act 2) ----
  mortar:{ name:"Mortar", cost:90, color:0xea580c, shape:"triangle", unlockCost:50,
    base:{range:3.8, rate:2.2, dmg:55, splashR:1.2}, up:[], upLabel:"" },
  barrier:{ name:"Barrier", cost:65, color:0x7c3aed, shape:"hex", unlockCost:40,
    base:{range:2.5, rate:3.5, dmg:1, rootDur:1.5, rootCap:350}, up:[], upLabel:"" },
  // ---- base towers (act 3) ----
  void:{ name:"Void", cost:130, color:0x6d28d9, shape:"circle", unlockCost:65,
    base:{range:3.0, rate:3.5, dmg:85}, up:[], upLabel:"" },
  lattice:{ name:"Lattice", cost:80, color:0xca8a04, shape:"hex", unlockCost:55,
    base:{range:2.0, rate:999, dmg:0, aura:0.15, fluxBonus:1}, up:[], upLabel:"" },
  // ---- evolved: pulse ----
  scattergun:{ name:"Scattergun", cost:120, color:0x0d9488, shape:"circle",
    base:{range:2.4, rate:0.55, dmg:5, spread:3}, up:[], upLabel:"" },
  rapidpulse:{ name:"Rapid Pulse", cost:120, color:0x06b6d4, shape:"circle",
    base:{range:2.0, rate:0.15, dmg:6}, up:[], upLabel:"" },
  // ---- evolved: lance ----
  siege:{ name:"Siege", cost:170, color:0xc2410c, shape:"triangle",
    base:{range:6.0, rate:3.0, dmg:100}, up:[], upLabel:"" },
  pierce:{ name:"Pierce", cost:170, color:0xb45309, shape:"triangle",
    base:{range:5.0, rate:1.3, dmg:45}, up:[], upLabel:"" },
  // ---- evolved: field ----
  cryo:{ name:"Cryo", cost:135, color:0x7dd3fc, shape:"hex",
    base:{range:2.6, rate:1.0, dmg:2, slow:0.20, slowDur:2.0}, up:[], upLabel:"" },
  tesla:{ name:"Tesla", cost:155, color:0xfbbf24, shape:"hex",
    base:{range:2.3, rate:0.65, dmg:18, chainRange:1.8, chainCount:2}, up:[], upLabel:"" },
  // ---- evolved: mortar ----
  napalm:{ name:"Napalm", cost:200, color:0xdc2626, shape:"triangle",
    base:{range:3.8, rate:2.2, dmg:55, splashR:1.5, burnDps:8, burnDur:3.0}, up:[], upLabel:"" },
  cluster:{ name:"Cluster", cost:200, color:0xea580c, shape:"triangle",
    base:{range:3.8, rate:2.2, dmg:25, splashR:0.6, subCount:4}, up:[], upLabel:"" },
  // ---- evolved: barrier ----
  cage:{ name:"Cage", cost:155, color:0x9333ea, shape:"hex",
    base:{range:2.8, rate:3.5, dmg:1, rootDur:2.8, rootCap:650}, up:[], upLabel:"" },
  conductor:{ name:"Conductor", cost:175, color:0xc026d3, shape:"hex",
    base:{range:2.5, rate:3.5, dmg:1, rootDur:1.5, rootCap:350, conductBonus:1.5}, up:[], upLabel:"" },
  // ---- evolved: void ----
  singularity:{ name:"Singularity", cost:270, color:0x7c3aed, shape:"circle",
    base:{range:3.0, rate:2.0, dmg:110}, up:[], upLabel:"" },
  entropy:{ name:"Entropy", cost:270, color:0x5b21b6, shape:"circle",
    base:{range:3.0, rate:3.5, dmg:85}, up:[], upLabel:"" },
  // ---- evolved: lattice ----
  resonance:{ name:"Resonance", cost:180, color:0xd97706, shape:"hex",
    base:{range:3.0, rate:999, dmg:0, aura:0.25, fluxBonus:1}, up:[], upLabel:"" },
  matrix:{ name:"Matrix", cost:180, color:0xca8a04, shape:"hex",
    base:{range:2.0, rate:999, dmg:0, aura:0.15, fluxBonus:2}, up:[], upLabel:"" },
};

const UPGRADE_TREE = {
  pulse:[
    {type:'scattergun', name:'Scattergun', desc:'Fires simultaneously at up to 3 enemies in range', cost:70, fluxCost:10, researchCost:80},
    {type:'rapidpulse', name:'Rapid Pulse', desc:'Extreme fire rate with lighter shots',             cost:70, fluxCost:10, researchCost:80},
  ],
  lance:[
    {type:'siege',  name:'Siege',  desc:'Enormous range and crushing damage, very slow fire rate',  cost:85, fluxCost:15, researchCost:120},
    {type:'pierce', name:'Pierce', desc:'Shots punch through every enemy in line',                  cost:85, fluxCost:15, researchCost:100},
  ],
  field:[
    {type:'cryo',  name:'Cryo',  desc:'Deep freeze — stronger slow with longer duration',    cost:70, fluxCost:10, researchCost:80},
    {type:'tesla', name:'Tesla', desc:'Chain lightning arcs to nearby enemies on hit',       cost:85, fluxCost:15, researchCost:120},
  ],
  mortar:[
    {type:'napalm',  name:'Napalm',  desc:'Rounds leave a burning patch, 8 dmg/s for 3s',   cost:95, fluxCost:15, researchCost:100},
    {type:'cluster', name:'Cluster', desc:'Impact splits into 4 sub-munitions',              cost:95, fluxCost:15, researchCost:110},
  ],
  barrier:[
    {type:'cage',      name:'Cage',      desc:'Extended root (2.8s), wider radius, holds far more mass', cost:75, fluxCost:15, researchCost:90},
    {type:'conductor', name:'Conductor', desc:'Rooted enemies take 150% damage from all towers', cost:95, fluxCost:15, researchCost:120},
  ],
  void:[
    {type:'singularity', name:'Singularity', desc:'Faster rate with heavier damage',         cost:120, fluxCost:20, researchCost:130},
    {type:'entropy',     name:'Entropy',     desc:'Shots strip 2 armor permanently per hit', cost:120, fluxCost:20, researchCost:150},
  ],
  lattice:[
    {type:'resonance', name:'Resonance', desc:'+25% fire rate aura, 3-cell radius',          cost:85, fluxCost:15, researchCost:100},
    {type:'matrix',    name:'Matrix',    desc:'Generates +2 Flux per tick instead of +1',    cost:85, fluxCost:15, researchCost:110},
  ],
};

const WAVE_SCALING = {
  // All ramps are keyed to PROGRESS through a level (0 = wave 1, 1 = final wave),
  // not raw wave index, so every act reaches a comparable finale regardless of length.

  // Per-enemy HP ramp: 1x early -> hpPeak at the final wave. hpCurve>1 back-loads it
  // so the first ~half of a level stays gentle and difficulty accelerates late.
  hpPeak:  3,     // final-wave enemies have 4x the HP of wave-1 enemies
  hpCurve: 1.8,   // exponent on progress (higher = more back-loaded)

  // Count / budget curve for generated combat waves: budget grows with progress.
  budBase:   5,   // wave-1 budget
  budLin:    2.5, // + progress * this
  budSurge:  3,   // + progress^2 * this  (concentrates count growth in the back half)
  secondaryChance: 0.75, // probability a second enemy group is added (scaled by progress)
  heavyCapRamp: 8,       // heavy-enemy count cap = ceil(progress * this)

  // Finale surge — last wave of a combat/quick-play level, and every 10th endless wave.
  finaleMul: 2.0,        // ~2x the enemy count of a normal late wave
  maxEnemies: 300,       // hard per-wave headcount cap (performance / visual sanity)

  // Spawn density: gaps between spawns shrink as progress rises, so late waves pour in
  // fast enough to overwhelm the towers instead of trickling in single file.
  spawnRamp:  0.6,   // gaps shrink by up to this fraction at progress=1 (0.6 => 40% of base)
  spawnCurve: 1.5,   // exponent on progress for the spawn-rate ramp
  finaleGap:  0.6,   // extra gap multiplier on finale/surge waves (stacks with spawnRamp)
};

const GAP_BY_TYPE    = { runner:0.45, tank:1.2, swarm:0.55, brute:1.5, specter:0.35, colossus:5.0 };
// Relative durability vs a typical mid-act build; used to normalize wave counts so a
// "tank wave" doesn't have the same headcount as a "runner wave".
const THREAT_WEIGHT  = { runner:1, swarm:1.3, tank:3, brute:8, specter:1.5, colossus:40 };

const ACT_CONFIG = {
  1: {
    waveCount: 10, enemyScale: 1.0,
    towers: ['wall','gather','pulse','lance','field'],
    enemyMix: { runner:0.5, tank:0.3, swarm:0.2 },
    bossWave:  [{ t:'tank', n:18, gap:0.55 }, { t:'runner', n:20, gap:0.4, delay:3 }],
    eliteWave: [{ t:'tank', n:10, gap:0.75 }, { t:'swarm', n:16, gap:0.5, delay:1 }, { t:'runner', n:14, gap:0.45, delay:3 }],
    echoReward: { combat:6, elite:10, boss:18 },
  },
  2: {
    waveCount: 12, enemyScale: 1.25,
    towers: ['wall','gather','pulse','lance','field','mortar','barrier'],
    enemyMix: { runner:0.3, tank:0.25, swarm:0.2, brute:0.15, specter:0.1 },
    bossWave:  [{ t:'brute', n:8, gap:1.2 }, { t:'runner', n:12, gap:0.4, delay:3 }],
    eliteWave: [{ t:'brute', n:4, gap:1.5 }, { t:'tank', n:6, gap:1.0, delay:2 }],
    echoReward: { combat:10, elite:16, boss:30 },
  },
  3: {
    waveCount: 18, enemyScale: 1.6,
    towers: ['wall','gather','pulse','lance','field','mortar','barrier','void','lattice'],
    enemyMix: { runner:0.25, tank:0.2, swarm:0.2, brute:0.15, specter:0.1, colossus:0.1 },
    bossWave:  [{ t:'colossus', n:3, gap:5.0 }, { t:'brute', n:10, gap:1.0, delay:4 }],
    eliteWave: [{ t:'colossus', n:1, gap:0 }, { t:'specter', n:16, gap:0.3, delay:2 }],
    echoReward: { combat:16, elite:24, boss:60 },
  },
};

const NODE_MODIFIERS = [
  // Difficulty — harder waves, bonus echo reward
  { id:'hardened',     name:'Hardened',      color:'#9a5c10', echoMul:1.5,  desc:'+3 armor on all enemies' },
  { id:'reinforced',   name:'Reinforced',    color:'#8a3a10', echoMul:1.4,  desc:'All enemies have +30% HP' },
  { id:'dense',        name:'Dense',         color:'#7a2020', echoMul:1.35, desc:'30% more enemies per wave' },
  { id:'rapidAssault', name:'Rapid Assault', color:'#a02020', echoMul:1.3,  desc:'Next wave auto-starts after 8s' },
  { id:'vanguard',     name:'Vanguard',      color:'#802828', echoMul:1.3,  desc:'Extra Tank or Brute per wave (from wave 3)' },
  { id:'specterSwarm', name:'Specter Swarm', color:'#3050a0', echoMul:1.25, desc:'All enemies replaced with Specters' },
  // Economy modifiers
  { id:'interference', name:'Interference',  color:'#5a3090', echoMul:1.2,  desc:'Gatherer Flux output halved' },
  { id:'surge',        name:'Surge',         color:'#906010', echoMul:1.0,  desc:'+60% wave shards, +35% wave budget' },
  // Bonus nodes
  { id:'cache',        name:'Cache',         color:'#1a7a30', echoMul:1.0,  desc:'Start with +80◆ extra shards' },
  { id:'windfall',     name:'Windfall',      color:'#1a6a50', echoBonus:8,  desc:'+8◇ bonus echoes on completion' },
];

const ECHO_PERKS = [
  // Tier 1
  { id:'extraFlux',        tier:1, name:'Flux Cache',          desc:'Start each node with +30 Flux',                          cost:20 },
  { id:'extraShards',      tier:1, name:'Shard Reserve',       desc:'Start each node with +50 Shards',                        cost:20 },
  { id:'salvageProtocol',  tier:1, name:'Salvage Protocol',    desc:'Sell refund increased from 50% to 65%',                  cost:25 },
  { id:'shardMagnet',      tier:1, name:'Shard Magnet',        desc:'Each enemy kill awards +2 bonus Shards',                 cost:25 },
  { id:'preResearch',      tier:1, name:'Field Notes',         desc:'Begin each run with 1 random research unlock',           cost:30 },
  // Tier 2
  { id:'repairProtocol',   tier:2, name:'Repair Protocol',      desc:'Wave-end building repair increased from 10% to 20% HP', cost:50 },
  { id:'overclock',        tier:2, name:'Overclock',           desc:'All towers fire 10% faster',                             cost:45 },
  { id:'armorAnalysis',    tier:2, name:'Armor Analysis',      desc:'All tower attacks ignore 3 points of enemy armor',       cost:45 },
  { id:'surplus',          tier:2, name:'Surplus',             desc:'Wave clear shard bonus increased from 20 to 35',         cost:40 },
  { id:'compounding',      tier:2, name:'Compounding',         desc:'Flux interest cap raised from 60 to 100 per wave',       cost:50 },
  { id:'echoResonance',    tier:2, name:'Echo Resonance',      desc:'Earn 25% more Echoes from all nodes',                   cost:60 },
  // Tier 3
  { id:'overcharge',       tier:3, name:'Overcharge',          desc:'Starting Flux doubled to 160 each node',                 cost:80 },
  { id:'warBonds',         tier:3, name:'War Bonds',           desc:'Starting Shards doubled to 500 each node',               cost:80 },
  { id:'singularityProto', tier:3, name:'Singularity Protocol',desc:'Begin each run with 2 random research unlocks',         cost:75 },
  { id:'scavenger',        tier:3, name:'Scavenger',           desc:'Killing blows on enemies below 25% HP award 50% more Shards', cost:85 },
  { id:'adaptiveGrid',     tier:3, name:'Adaptive Grid',       desc:'Rough terrain no longer adds to construction cost',     cost:90 },
];

const ENEMY = {
  runner:  { name:"Runner",   color:0xdc2626, hp:26,   speed:1.55, armor:0,  reward:3,   r:7,  shape:"diamond", atk:3,  atkInt:0.7 },
  tank:    { name:"Tank",     color:0xb91c1c, hp:150,  speed:0.72, armor:4,  reward:9,   r:11, shape:"square",  atk:14, atkInt:1.0 },
  swarm:   { name:"Swarm",    color:0xe11d48, hp:40,   speed:1.15, armor:0,  reward:4,   r:9,  shape:"circle",  split:2, atk:2, atkInt:0.55 },
  brute:   { name:"Brute",    color:0x7c3aed, hp:320,  speed:0.55, armor:12, reward:18,  r:13, shape:"square",  atk:22, atkInt:1.4 },
  specter: { name:"Specter",  color:0x7dd3fc, hp:60,   speed:2.40, armor:0,  reward:8,   r:7,  shape:"diamond", atk:4,  atkInt:0.5, ignoresRough:true },
  colossus:{ name:"Colossus", color:0x991b1b, hp:3200, speed:0.30, armor:20, reward:120, r:18, shape:"square",  atk:60, atkInt:2.0, rangedAtk:true, rangedRange:2.5, rangedDmg:25, rangedInt:3.0 },
};

const WAVES = [
  [{t:"runner",n:8,gap:0.8}],
  [{t:"runner",n:12,gap:0.65}],
  [{t:"runner",n:8,gap:0.6},{t:"tank",n:2,gap:1.6,delay:2}],
  [{t:"swarm",n:8,gap:0.9}],
  [{t:"runner",n:16,gap:0.5},{t:"tank",n:3,gap:1.4,delay:1}],
  [{t:"swarm",n:12,gap:0.7},{t:"runner",n:10,gap:0.4,delay:3}],
  [{t:"tank",n:6,gap:1.2}],
  [{t:"runner",n:22,gap:0.4},{t:"swarm",n:10,gap:0.6,delay:2}],
  [{t:"tank",n:5,gap:1.1},{t:"swarm",n:14,gap:0.5,delay:1},{t:"runner",n:16,gap:0.35,delay:3}],
  [{t:"tank",n:9,gap:0.9},{t:"runner",n:26,gap:0.3,delay:2},{t:"swarm",n:16,gap:0.45,delay:5}],
  [{t:"runner",n:20,gap:0.4},{t:"tank",n:6,gap:1.0,delay:1}],
  [{t:"swarm",n:18,gap:0.5},{t:"tank",n:6,gap:1.1,delay:2}],
  [{t:"tank",n:12,gap:0.8}],
  [{t:"runner",n:30,gap:0.3},{t:"swarm",n:16,gap:0.5,delay:2}],
  [{t:"tank",n:8,gap:0.9},{t:"runner",n:24,gap:0.3,delay:1},{t:"swarm",n:18,gap:0.45,delay:4}],
  [{t:"swarm",n:26,gap:0.4},{t:"tank",n:8,gap:1.0,delay:2}],
  [{t:"tank",n:14,gap:0.7},{t:"runner",n:20,gap:0.35,delay:2}],
  [{t:"runner",n:34,gap:0.28},{t:"tank",n:10,gap:0.9,delay:2},{t:"swarm",n:20,gap:0.45,delay:4}],
  [{t:"tank",n:16,gap:0.7},{t:"swarm",n:24,gap:0.4,delay:1},{t:"runner",n:28,gap:0.3,delay:3}],
  [{t:"tank",n:20,gap:0.6},{t:"runner",n:40,gap:0.25,delay:2},{t:"swarm",n:28,gap:0.4,delay:5}],
];
