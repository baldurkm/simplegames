// ---------- CAMPAIGN ----------
const Campaign = {
  meta: null,   // { echoes:0, unlockedPerks:[] }
  run:  null,   // run state; null when not in a run

  // ---- init ----
  init() {
    this.meta = this.loadMeta() || { echoes:0, unlockedPerks:[] };
    const m = this.meta;
    if(!m.campaignRuns)     m.campaignRuns=0;
    if(!m.campaignCompleted)m.campaignCompleted=0;
    if(!m.quickPlayRuns)    m.quickPlayRuns=0;
    if(!m.endlessRuns)      m.endlessRuns=0;
    if(!m.bestEndlessWave)  m.bestEndlessWave=0;
    if(!m.lifetimeEchoes)   m.lifetimeEchoes=0;
    const saved = this.loadRun();
    if (saved) { this.run = saved; }
    showMainMenu();
  },

  // ---- run lifecycle ----
  startRun() {
    showPerkSelection(perks => Campaign.startRunWithPerks(perks), 'campaign');
  },

  startRunWithPerks(activePerks) {
    this.meta.campaignRuns++;
    this.saveMeta();
    const hasP = id => activePerks.includes(id);
    const extraFlux   = hasP('extraFlux')   ? 30  : 0;
    const extraShards = hasP('extraShards') ? 50  : 0;
    const baseFlux    = hasP('overcharge')  ? CFG.startFlux   * 2 : CFG.startFlux;
    const baseShards  = hasP('warBonds')    ? CFG.startShards * 2 : CFG.startShards;
    const initResearch = [];
    const allTypes = Object.values(UPGRADE_TREE).flat().map(e => e.type);
    if (hasP('singularityProto')) {
      const shuffled = allTypes.slice().sort(() => Math.random() - 0.5);
      initResearch.push(shuffled[0], shuffled[1]);
    } else if (hasP('preResearch')) {
      initResearch.push(allTypes[Math.floor(Math.random() * allTypes.length)]);
    }
    this.run = {
      act: 1,
      nodeId: null,
      completedNodeIds: [],
      researched: initResearch,
      echoesThisRun: 0,
      activePerks,
      startFlux:   baseFlux  + extraFlux,
      startShards: baseShards + extraShards,
      graph: this.generateGraph(),
    };
    this.saveRun();
    this.showMap();
  },

  selectNode(id) {
    if (!this.run) return;
    const node = this.findNode(id);
    if (!node || (node.status !== 'available' && node.status !== 'current')) return;
    node.status = 'current';
    this.run.nodeId = id;
    this.saveRun();

    const cfg = ACT_CONFIG[node.act];
    const cacheBonus = (node.modifier && node.modifier.id === 'cache') ? 80 : 0;
    const lc = {
      levelWaves:      this.generateNodeWaves(node),
      startFlux:       this.run.startFlux,
      startShards:     this.run.startShards + cacheBonus,
      availableTowers: cfg.towers,
      keepResearch:    new Set(this.run.researched),
      keepUnlocked:    new Set(this.run.unlockedTowers || ['pulse']),
      nodeId:          id,
      nodeKind:        node.kind,
      echoReward:      cfg.echoReward[node.kind],
      mapProfile:      node.mapProfile,
      mapParams:       MAP_PROFILES[node.mapProfile] || MAP_PROFILES.open,
      mapSeed:         node.mapSeed,
      perks: {
        sellRefund:       this.hasPerk('salvageProtocol') ? 0.65 : CFG.sellRefund,
        interestCap:      this.hasPerk('compounding')     ? 100  : CFG.interestCap,
        waveShardsBonus:  this.hasPerk('surplus')         ? 35   : CFG.waveShardBonus,
        fireRateMul:      this.hasPerk('overclock')       ? 0.9  : 1.0,
        armorPen:         this.hasPerk('armorAnalysis')   ? 3    : 0,
        shardMagnet:      this.hasPerk('shardMagnet')     ? 2    : 0,
        scavenger:        this.hasPerk('scavenger'),
        roughExtra:       this.hasPerk('adaptiveGrid')    ? 0    : CFG.roughExtra,
        waveHeal:         this.hasPerk('repairProtocol')  ? 0.20 : 0.10,
      },
      modifier: node.modifier || null,
    };
    hideCampaignMap();
    scene.resetGame(lc);
    setMsg('Defend the stronghold — ' + node.waveCount + ' waves incoming.');
  },

  completeNode(id) {
    if (!this.run) return;
    const node = this.findNode(id);
    if (!node) return;
    node.status = 'done';
    this.run.completedNodeIds.push(id);
    this.run.researched = Array.from(scene.researched);
    this.run.unlockedTowers = Array.from(scene.unlockedTowers);
    const baseEchoes = ACT_CONFIG[node.act].echoReward[node.kind];
    let echoes = this.hasPerk('echoResonance') ? Math.round(baseEchoes * 1.25) : baseEchoes;
    if (node.modifier) {
      if (node.modifier.echoMul)   echoes = Math.round(echoes * node.modifier.echoMul);
      if (node.modifier.echoBonus) echoes += node.modifier.echoBonus;
    }
    this.run.echoesThisRun += echoes;
    this.meta.echoes += echoes;
    this.meta.lifetimeEchoes += echoes;
    this.saveMeta();
    this.unlockNextNodes(node);
    this.run.nodeId = null;

    // Final boss of act 3 = run victory
    if (node.act === 3 && node.kind === 'boss') {
      this.meta.campaignCompleted++;
      this.saveMeta();
      this.clearRun();
      showOverlay(
        'Victory!',
        'All three acts cleared. The campaign is won. ' + echoes + ' ◇ earned.',
        'Main Menu', false,
        () => showMainMenu()
      );
      return;
    }
    this.saveRun();
    showNodeComplete(echoes);
  },

  failRun() {
    if (!this.run) return;
    const echoes = this.run.echoesThisRun;  // already committed to meta.echoes per node
    const nodes  = this.run.completedNodeIds.length;
    this.clearRun();
    showRunEnd(echoes, nodes);
  },

  showMap() {
    if(scene){ scene.flux = 0; scene.shards = 0; syncUI(); }
    const actNames = { 1:'Act I — The Breach', 2:'Act II — The Surge', 3:'Act III — The Tide' };
    document.getElementById('campaignActLabel').textContent =
      actNames[this.run.act] || ('Act ' + this.run.act);
    document.getElementById('campaignEchoes').textContent = this.meta.echoes + ' ◇';
    document.getElementById('campaignMap').style.display = 'flex';
    renderCampaignMap();
  },

  unlockNextNodes(node) {
    const act = this.run.graph.acts[node.act - 1];
    for (const [sRow, sCol, dRow, dCol] of act.edges) {
      if (sRow === node.row && sCol === node.col) {
        const target = act.rows[dRow][dCol];
        if (target.status === 'locked') target.status = 'available';
      }
    }
    // After boss: advance act counter and unlock first row of next act
    if (node.kind === 'boss' && node.act < 3) {
      this.run.act = node.act + 1;
      for (const n of this.run.graph.acts[node.act].rows[0]) {
        n.status = 'available';
      }
    }
  },

  findNode(id) {
    if (!this.run) return null;
    for (const act of this.run.graph.acts)
      for (const row of act.rows)
        for (const node of row)
          if (node.id === id) return node;
    return null;
  },

  hasPerk(id) {
    // During a run, check active perks only. Outside a run, always false.
    return !!(this.run && this.run.activePerks && this.run.activePerks.includes(id));
  },

  hasUnlocked(id) {
    return this.meta && this.meta.unlockedPerks.includes(id);
  },

  buyPerk(id) {
    const perk = ECHO_PERKS.find(p => p.id === id);
    if (!perk || this.hasUnlocked(id)) return false;
    if (this.meta.echoes < perk.cost) return false;
    this.meta.echoes -= perk.cost;
    this.meta.unlockedPerks.push(id);
    this.saveMeta();
    return true;
  },

  // ---- graph generation ----
  generateGraph() {
    return { acts: [this.generateAct(1), this.generateAct(2), this.generateAct(3)] };
  },

  generateAct(num) {
    const rowPools = {
      1: [[2,2,2,1],[3,2,2,1],[2,3,2,1],[2,2,3,1]],
      2: [[2,2,2,2,1],[2,3,2,2,1],[3,2,2,2,1],[2,2,3,2,1],[2,3,3,2,1]],
      3: [[2,2,2,2,2,1],[2,3,2,2,2,1],[3,2,2,2,2,1],[2,2,3,2,2,1],[2,2,2,3,2,1]],
    };
    const rowCounts = rowPools[num][Math.floor(Math.random()*rowPools[num].length)];
    const total     = rowCounts.length;
    const eliteRow  = total - 2;
    const eliteCol  = Math.floor(Math.random() * rowCounts[eliteRow]);
    const cfg       = ACT_CONFIG[num];
    const rows = rowCounts.map((count, ri) =>
      Array.from({ length: count }, (_, ci) => {
        const isLast   = ri === total - 1;
        const isElite  = !isLast && ri === eliteRow && ci === eliteCol;
        const kind     = isLast ? 'boss' : isElite ? 'elite' : 'combat';
        const modifier = (kind === 'combat' && Math.random() < 0.5)
          ? NODE_MODIFIERS[Math.floor(Math.random() * NODE_MODIFIERS.length)]
          : null;
        const xJitter  = (Math.random() - 0.5) * 0.6;
        const id       = num+'-'+ri+'-'+ci;
        // Deterministic per-node map: seed + profile derived from the node id, so
        // a node always plays the same battlefield shape. Boss nodes are pinned
        // to a readable layout so the climax stays legible.
        const mapSeed    = hashStr(id);
        const mapProfile = isLast ? 'fortress'
                                  : MAP_PROFILE_KEYS[mapSeed % MAP_PROFILE_KEYS.length];
        return {
          id,
          act:        num, row: ri, col: ci, kind,
          waveCount:  cfg.waveCount,
          echoReward: cfg.echoReward[kind],
          modifier, xJitter, mapProfile, mapSeed,
          status:     (num === 1 && ri === 0) ? 'available' : 'locked',
        };
      })
    );
    return { actNum: num, rows, edges: this.generateEdges(rows) };
  },

  generateEdges(rows) {
    const edges = [];
    for (let ri = 0; ri < rows.length - 1; ri++) {
      const src = rows[ri], dst = rows[ri + 1];
      const reached = new Set();
      for (let si = 0; si < src.length; si++) {
        const primary = Math.floor(Math.random() * dst.length);
        edges.push([ri, si, ri + 1, primary]);
        reached.add(primary);
        if (dst.length > 1 && Math.random() < 0.4) {
          let sec;
          do { sec = Math.floor(Math.random() * dst.length); } while (sec === primary);
          edges.push([ri, si, ri + 1, sec]);
          reached.add(sec);
        }
      }
      // Ensure every destination is reachable
      for (let di = 0; di < dst.length; di++) {
        if (!reached.has(di)) {
          const randomSrc = Math.floor(Math.random() * src.length);
          edges.push([ri, randomSrc, ri + 1, di]);
        }
      }
    }
    return edges;
  },

  // ---- wave generation ----
  generateNodeWaves(node) {
    const cfg   = ACT_CONFIG[node.act];
    const total = node.waveCount;
    const waves = [];
    for (let w = 0; w < total; w++) {
      const isLast = w === total - 1;
      if (isLast && node.kind === 'boss') {
        waves.push(cfg.bossWave.map(g => ({ ...g })));
      } else if (isLast && node.kind === 'elite') {
        waves.push(cfg.eliteWave.map(g => ({ ...g })));
      } else {
        const progress = total > 2 ? Math.min(w / (total - 2), 1) : 0;
        waves.push(this._buildCombatWave(cfg, w, progress, node.modifier));
      }
    }
    return waves;
  },

  _buildCombatWave(cfg, waveIdx, progress, mod) {
    const scale = cfg.enemyScale;

    // Budget grows with progress: gentle early, accelerating (progress^2) into the finale.
    const baseBudget = WAVE_SCALING.budBase
                     * (1 + progress * WAVE_SCALING.budLin + progress * progress * WAVE_SCALING.budSurge);

    // Specter Swarm: replace entire wave with specters
    if (mod && mod.id === 'specterSwarm') {
      const budget = baseBudget * scale;
      const n = Math.max(3, Math.round(budget * 1.2 / THREAT_WEIGHT['specter']));
      return [{ t: 'specter', n, gap: GAP_BY_TYPE['specter'] || 0.35 }];
    }

    // Dense: inflate wave budget by 30%
    const denseMul = (mod && mod.id === 'dense') ? 1.3 : 1.0;
    // Surge: inflate wave budget by 35%
    const surgeMul = (mod && mod.id === 'surge') ? 1.35 : 1.0;
    const budget = baseBudget * scale * denseMul * surgeMul;

    // Protect early waves from heavy enemies — progress<0.25 covers the first 2 waves in a 10-wave node
    const eligibleMix = progress < 0.25
      ? Object.fromEntries(Object.entries(cfg.enemyMix).filter(([k]) => THREAT_WEIGHT[k] <= 2))
      : cfg.enemyMix;
    const dominant = this._weightedRandom(eligibleMix);
    const baseN    = Math.max(1, Math.round(budget / THREAT_WEIGHT[dominant]));
    // Smooth cap on heavy enemies — prevents sudden flood when they first unlock.
    // ceil(progress * 4): 1 at progress=0.25, 2 at 0.5, 3 at 0.75, 4 at 1.0
    const effectiveN = THREAT_WEIGHT[dominant] > 2
      ? Math.min(baseN, Math.max(1, Math.ceil(progress * WAVE_SCALING.heavyCapRamp)))
      : baseN;
    const wave     = [{ t: dominant, n: effectiveN, gap: GAP_BY_TYPE[dominant] || 0.5 }];

    // Secondary: smooth probability ramp
    if (Math.random() < progress * WAVE_SCALING.secondaryChance) {
      const secondary = this._weightedRandom(eligibleMix, dominant);
      const secN = Math.max(1, Math.round(budget * 0.45 / THREAT_WEIGHT[secondary]));
      wave.push({ t: secondary, n: secN, gap: GAP_BY_TYPE[secondary] || 0.5,
        delay: 2 + Math.random() * 2 });
    }

    // Vanguard: add 1 extra tank or brute from wave index 2 onward
    if (mod && mod.id === 'vanguard' && waveIdx >= 2) {
      const vType = cfg.enemyMix.brute ? (Math.random() < 0.5 ? 'brute' : 'tank') : 'tank';
      wave.push({ t: vType, n: 1, gap: GAP_BY_TYPE[vType], delay: 1 + Math.random() });
    }

    return wave;
  },

  _weightedRandom(weights, exclude = null) {
    let total = 0;
    for (const [k, v] of Object.entries(weights)) if (k !== exclude) total += v;
    let r = Math.random() * total;
    for (const [k, v] of Object.entries(weights)) {
      if (k === exclude) continue;
      r -= v;
      if (r <= 0) return k;
    }
    return Object.keys(weights).find(k => k !== exclude) || Object.keys(weights)[0];
  },

  // ---- persistence ----
  saveRun() {
    if (!this.run) return;
    try { localStorage.setItem('mazetd_run', JSON.stringify(this.run)); } catch(e) {}
  },
  loadRun() {
    try { const s = localStorage.getItem('mazetd_run'); return s ? JSON.parse(s) : null; }
    catch(e) { return null; }
  },
  clearRun() {
    this.run = null;
    try { localStorage.removeItem('mazetd_run'); } catch(e) {}
  },
  saveMeta() {
    try { localStorage.setItem('mazetd_meta', JSON.stringify(this.meta)); } catch(e) {}
  },
  loadMeta() {
    try { const s = localStorage.getItem('mazetd_meta'); return s ? JSON.parse(s) : null; }
    catch(e) { return null; }
  },
};
