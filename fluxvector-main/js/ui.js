// ---------- UI SOUND EFFECTS ----------
// Lightweight HTML5-audio layer for menu/interaction sounds (independent of the
// Phaser game audio in scene.js). Keyed clips; arrays are chosen at random.
const UI_SFX_FILES = {
  click:    ['sfx/ui/click.ogg'],
  error:    ['sfx/ui/error.ogg'],
  evolve:   ['sfx/ui/evolve 1.ogg','sfx/ui/evolve 2.ogg','sfx/ui/evolve 3.ogg','sfx/ui/evolve 4.ogg'],
  pause:    ['sfx/ui/pause menu.ogg'],
  unlock:   ['sfx/ui/research 1.ogg'],   // tower unlocked
  research: ['sfx/ui/research 2.ogg'],   // tower evolution researched
  sell:     ['sfx/ui/sell.ogg'],
  select:   ['sfx/ui/select 1.ogg','sfx/ui/select 2.ogg'], // picking a build tool
  place:    ['sfx/ui/place.ogg'],        // placing on the grid
  clickBong:['sfx/ui/click bong.ogg'],   // perk/upgrade selection cards
};
const UI_SFX_VOL = { click:0.40, error:0.50, evolve:0.60, pause:0.50, unlock:0.55, research:0.55, sell:0.50, select:0.45, place:0.50, clickBong:0.50 };
const _uiSfxCache = {};
for(const [k,paths] of Object.entries(UI_SFX_FILES)){
  _uiSfxCache[k] = paths.map(p=>{ const a=new Audio(p); a.preload='auto'; a.volume=UI_SFX_VOL[k]??0.5; return a; });
}
function playUI(name){
  const arr=_uiSfxCache[name]; if(!arr||!arr.length) return;
  const base = arr.length===1 ? arr[0] : arr[Math.floor(Math.random()*arr.length)];
  // Clone so rapid/overlapping plays don't cut each other off
  const node=base.cloneNode(); node.volume=base.volume;
  node.play().catch(()=>{});
}
// General menu clicks — fire on any enabled button inside a menu/popup, except
// controls that already have a dedicated sound (sell / evolve / research).
const _UI_MENU_SCOPE = '#mainMenu,#pauseMenu,#overlay,#campaignMap,#perkShop,#perkSelection,'
  +'#howToPlayScreen,#statsScreen,#nodeCompleteScreen,#runEndScreen,#techPopup,#upgradePopup,#confirmPopup';
document.addEventListener('pointerdown', e=>{
  const btn=e.target.closest('button');
  if(!btn || btn.disabled || !btn.closest(_UI_MENU_SCOPE)) return;
  if(btn.matches('.upgradeOption, .techResearchBtn, .techUnlockBtn')) return; // dedicated sfx
  playUI('click');
}, true);

// ---------- DOM CONTROLS ----------
const TOOLBTNS={
  wall:'bWall', pulse:'bPulse', lance:'bLance', field:'bField',
  gather:'bGather', sell:'bSell',
  mortar:'bMortar', barrier:'bBarrier', void:'bVoid', lattice:'bLattice',
};
// Reverse map (button id -> tool key) so syncUI can tell which build tool a
// button drives when deciding whether to keep it clickable / auto-deselect.
const TOOLBTNS_REV=Object.fromEntries(Object.entries(TOOLBTNS).map(([k,v])=>[v,k]));
function selectTool(t){
  if(!scene) return;
  scene.tool=t; scene.selected=null; scene.staticDirty=true;
  Object.entries(TOOLBTNS).forEach(([k,id])=>document.getElementById(id).classList.toggle('sel',k===t));
  document.getElementById('selCard').style.display='none';
  // Surface the tool's description in the message line — on touch there is no
  // hover, so this replaces the desktop tooltip.
  const tip=document.getElementById(TOOLBTNS[t])?.getAttribute('data-tooltip');
  if(tip) setMsg(tip);
}
function deselectTool(){
  if(!scene) return;
  scene.tool=null; scene.selected=null; scene.staticDirty=true;
  Object.values(TOOLBTNS).forEach(id=>document.getElementById(id).classList.remove('sel'));
  document.getElementById('selCard').style.display='none';
  hideUpgradePopup();
}
function renderSelPanel(){
  const t=scene.selected; const card=document.getElementById('selCard');
  if(!t){ card.style.display='none'; return; }
  const def=TOWERS[t.type]; card.style.display='block';
  document.getElementById('selTitle').textContent=def.name;
  const choke=scene.terrain[t.y][t.x]===1;
  const rng=(t.range*(choke?CFG.chokeRange:1)).toFixed(1);
  let rows=`<div class="row">Damage <b>${t.dmg}</b></div>
    <div class="row">Range <b>${rng}${choke?' ✦':''}</b></div>
    <div class="row">Fire / s <b>${(1/t.rate).toFixed(2)}</b></div>`;
  if(t.slow!==undefined) rows+=`<div class="row">Slow <b>${Math.round((1-t.slow)*100)}%</b></div>`;
  if(t.chainCount) rows+=`<div class="row">Chain <b>${t.chainCount} targets</b></div>`;
  if(t.spread) rows+=`<div class="row">Targets <b>${t.spread}</b></div>`;
  if(t.rootDur) rows+=`<div class="row">Root <b>${t.rootDur}s</b></div>`;
  if(t.rootCap) rows+=`<div class="row">Hold capacity <b>${t.rootCap} HP</b></div>`;
  if(t.fluxBonus) rows+=`<div class="row">Flux / tick <b>+${t.fluxBonus} ⬡</b></div>`;
  document.getElementById('selPanel').innerHTML=rows;
  const upBtn=document.getElementById('upgradeBtn');
  upBtn.style.display=UPGRADE_TREE[t.type]?'':'none';
}
function syncUI(){
  if(!scene) return;
  document.getElementById('sFlux').textContent=scene.flux;
  document.getElementById('sShards').textContent=scene.shards;
  document.getElementById('sBase').textContent=Math.max(0,Math.ceil(scene.baseRef.hp));
  const endless=scene.endlessMode;
  const totalWaves=endless ? null : (scene.levelWaves ? scene.levelWaves.length : WAVES.length);
  document.getElementById('sWave').textContent=endless
    ? (scene.waveIdx+1)+' / ∞'
    : Math.min(scene.waveIdx+1,totalWaves)+'/'+totalWaves;
  const gathererCount=Object.values(scene.buildings).filter(b=>b.kind==='gatherer').length;
  document.getElementById('sGath').textContent=gathererCount;
  document.getElementById('sRate').textContent=CFG.fluxTickRate+gathererCount*CFG.gathererFluxBonus;
  if(!scene.inWave) document.getElementById('sDps').textContent=0;
  const sb=document.getElementById('startBtn');
  sb.disabled=scene.inWave||scene.gameOver||(!endless&&scene.waveIdx>=totalWaves);
  sb.textContent=scene.inWave?'Wave in progress…':((!endless&&scene.waveIdx>=totalWaves)?'Complete':'Wave '+(scene.waveIdx+1));
  const avail=scene.availableTowers; // null = all available
  const towerBtns=[
    ['bWall',    null,      null,      ()=>scene.flux<CFG.wallCost],
    ['bPulse',   'pulse',   '40 ◆',   ()=>scene.shards<TOWERS.pulse.cost],
    ['bLance',   'lance',   '70 ◆',   ()=>scene.shards<TOWERS.lance.cost],
    ['bField',   'field',   '55 ◆',   ()=>scene.shards<TOWERS.field.cost],
    ['bGather',  null,      null,      ()=>scene.flux<CFG.gatherCost],
    ['bMortar',  'mortar',  '90 ◆',   ()=>scene.shards<TOWERS.mortar.cost],
    ['bBarrier', 'barrier', '65 ◆',   ()=>scene.shards<TOWERS.barrier.cost],
    ['bVoid',    'void',    '130 ◆',  ()=>scene.shards<TOWERS['void'].cost],
    ['bLattice', 'lattice', '80 ◆',   ()=>scene.shards<TOWERS.lattice.cost],
  ];
  for(const [id, towerKey, costText, cannotAfford] of towerBtns){
    const el=document.getElementById(id); if(!el) continue;
    const actLocked=towerKey && avail && !avail.includes(towerKey);
    el.style.display=actLocked?'none':'';
    if(actLocked) continue;
    const needsUnlock=towerKey && TOWERS[towerKey]?.unlockCost && scene.unlockedTowers && !scene.unlockedTowers.has(towerKey);
    const costSpan=el.querySelector('.bcost');
    if(needsUnlock){
      el.disabled=true;
      if(costSpan) costSpan.textContent='🔒 '+TOWERS[towerKey].unlockCost+' ⬡';
    } else {
      const broke=cannotAfford();
      const toolName=TOOLBTNS_REV[id];
      // If resources drop below this tool's cost while it's the active build
      // tool, auto-deselect it so the player isn't left holding an unbuildable
      // tool.
      if(broke && toolName && scene.tool===toolName) deselectTool();
      // Keep the button enabled while it's the active tool so it can always be
      // clicked to deselect — a disabled button swallows clicks, which is what
      // previously blocked unselecting when out of resources.
      el.disabled=broke && scene.tool!==toolName;
      if(costSpan && costText) costSpan.textContent=costText;
    }
  }
  if(scene.selected) renderSelPanel();
  const canPause = !scene.gameOver && (scene.currentNodeId || scene.waveIdx > 0 || scene.inWave);
  document.getElementById('pauseBtn').style.display = canPause ? 'block' : 'none';
}
function setMsg(s){ const m=document.getElementById('msg'); m.textContent=s; m.classList.remove('warn'); }
function warn(s){ const m=document.getElementById('msg'); m.textContent=s; m.classList.add('warn'); if(scene) scene.msgTimer=2; playUI('error'); }
let _overlayBtnCallback=null;
function showOverlay(title,text,btnText='Play Again',showCampaignBtn=false,onBtn=null){
  _overlayBtnCallback=onBtn;
  document.getElementById('ovTitle').textContent=title;
  document.getElementById('ovText').textContent=text;
  document.getElementById('ovBtn').textContent=btnText;
  document.getElementById('campaignBtn').style.display=showCampaignBtn?'':'none';
  document.getElementById('overlay').style.display='flex';
  setInGameUIVisible(false);
}
function hideOverlay(){ document.getElementById('overlay').style.display='none'; }
// The in-game HUD (resource topbar + build/control panel) only matters while a
// level is actually being played. Shown by resetGame() on level start; hidden
// by every menu / interstitial / terminal screen below.
function setInGameUIVisible(v){
  document.getElementById('topbar').style.display = v ? '' : 'none';
  document.getElementById('panel').style.display  = v ? '' : 'none';
  // Showing/hiding the HUD changes the board's flex size; Phaser has no parent
  // ResizeObserver, so nudge the ScaleManager once the layout has settled.
  if(scene && scene.scale) requestAnimationFrame(()=>scene.scale.refresh());
}

// ---- pause menu ----
function showPauseMenu(){
  if(!scene||scene.gameOver) return;
  scene.gamePaused=true;
  playUI('pause');
  const inCampaign=!!(scene.currentNodeId);
  document.getElementById('pauseMenuBtn').textContent=
    inCampaign?'Save & Exit to Menu':'Quit to Main Menu';
  document.getElementById('pauseAbandonBtn').style.display=inCampaign?'':'none';
  document.getElementById('pauseMenu').style.display='flex';
}
function hidePauseMenu(){
  if(scene) scene.gamePaused=false;
  document.getElementById('pauseMenu').style.display='none';
}

// ---- main menu ----
function showMainMenu(){
  const hasRun=!!(Campaign.run);
  document.getElementById('mmCampaignTitle').textContent=hasRun?'Resume Campaign':'Campaign Mode';
  document.getElementById('mmCampaignSub').textContent=hasRun
    ?'Act '+Campaign.run.act+' in progress — pick up where you left off'
    :'3-act run · earn echoes · unlock perks';
  const echoes=Campaign.meta?Campaign.meta.echoes:0;
  const bal=document.getElementById('mmEchoBalance');
  bal.textContent=echoes>0?'◇ '+echoes+' Echoes available':'';
  document.getElementById('mainMenu').style.display='flex';
  setInGameUIVisible(false);
  hideLoadingScreen();
}
function hideMainMenu(){ document.getElementById('mainMenu').style.display='none'; }

// Fade out the boot loading screen (removed from the DOM after the transition).
function hideLoadingScreen(){
  const el=document.getElementById('loadingScreen');
  if(!el||el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  setTimeout(()=>el.remove(), 450);
}

// ---- how to play ----
function showHowToPlay(){ document.getElementById('howToPlayScreen').style.display='flex'; }
function hideHowToPlay(){ document.getElementById('howToPlayScreen').style.display='none'; }

// ---- stats ----
function showStats(){
  const m=Campaign.meta||{};
  document.getElementById('statsContent').innerHTML=[
    ['Campaign runs started', m.campaignRuns||0],
    ['Campaign runs completed', m.campaignCompleted||0],
    ['Quick Play sessions', m.quickPlayRuns||0],
    ['Endless runs', m.endlessRuns||0],
    ['Best Endless wave', m.bestEndlessWave||'—'],
    ['Total ◇ Echoes earned', m.lifetimeEchoes||0],
    ['Current ◇ balance', m.echoes||0],
  ].map(([l,v])=>`<div class="statsRow"><span>${l}</span><span>${v}</span></div>`).join('');
  document.getElementById('statsScreen').style.display='flex';
}
function hideStats(){ document.getElementById('statsScreen').style.display='none'; }

// ---- quick play / endless starters ----
function _buildPerks(perks){
  const has=id=>perks.includes(id);
  return{
    sellRefund:      has('salvageProtocol')?0.65:CFG.sellRefund,
    interestCap:     has('compounding')    ?100 :CFG.interestCap,
    waveShardsBonus: has('surplus')        ?35  :CFG.waveShardBonus,
    fireRateMul:     has('overclock')      ?0.9 :1.0,
    armorPen:        has('armorAnalysis')  ?3   :0,
    shardMagnet:     has('shardMagnet')    ?2   :0,
    scavenger:       has('scavenger'),
    roughExtra:      has('adaptiveGrid')   ?0   :CFG.roughExtra,
  };
}
function _buildStartResources(perks){
  const has=id=>perks.includes(id);
  return{
    startFlux:  (has('overcharge')?CFG.startFlux*2:CFG.startFlux)  +(has('extraFlux')  ?30:0),
    startShards:(has('warBonds')  ?CFG.startShards*2:CFG.startShards)+(has('extraShards')?50:0),
  };
}
function startQuickPlayWithPerks(activePerks){
  if(Campaign.meta){Campaign.meta.quickPlayRuns=(Campaign.meta.quickPlayRuns||0)+1;Campaign.saveMeta();}
  const res=_buildStartResources(activePerks);
  scene.resetGame({...res, perks:_buildPerks(activePerks), modifier:null});
  setMsg('Quick Play — survive all waves. Good luck.');
}
function startEndlessWithPerks(activePerks){
  if(Campaign.meta){Campaign.meta.endlessRuns=(Campaign.meta.endlessRuns||0)+1;Campaign.saveMeta();}
  const res=_buildStartResources(activePerks);
  const firstWave=Campaign._buildCombatWave(ACT_CONFIG[3],0,0,null);
  scene.resetGame({...res, perks:_buildPerks(activePerks), modifier:null,
    endlessMode:true, levelWaves:[firstWave]});
  setMsg('Endless mode — waves never stop. How far can you go?');
}

// ---- perk selection ----
const MAX_ACTIVE_PERKS = 3;
let _perkSelection = new Set();
let _perkSelOnStart = null;

function showPerkSelection(onStart, mode='campaign'){
  _perkSelection = new Set();
  _perkSelOnStart = onStart;
  const unlockedCount = Campaign.meta ? ECHO_PERKS.filter(p => Campaign.hasUnlocked(p.id)).length : 0;
  document.getElementById('perkSelectionSub').textContent =
    unlockedCount === 0 ? 'Unlock upgrades in the Upgrades shop between Campaign runs using ◇ Echoes.' :
    'Select up to ' + MAX_ACTIVE_PERKS + ' unlocked upgrades to carry into this run.';
  const startBtn = document.getElementById('perkSelStartBtn');
  startBtn.textContent = mode==='endless'?'Start Endless':mode==='quickplay'?'Play':'Start Run';
  _renderPerkSelGrid();
  document.getElementById('perkSelection').style.display = 'flex';
}
function hidePerkSelection(){ document.getElementById('perkSelection').style.display = 'none'; }

function _renderPerkSelGrid(){
  document.getElementById('perkSelCount').textContent = _perkSelection.size + ' / ' + MAX_ACTIVE_PERKS + ' selected';
  const grid = document.getElementById('perkSelGrid');
  grid.innerHTML = '';
  const tiers = [1,2,3];
  const tierNames = {1:'Tier I — Field Upgrades', 2:'Tier II — Advanced Systems', 3:'Tier III — Mastery'};
  for(const tier of tiers){
    const perks = ECHO_PERKS.filter(p => p.tier === tier);
    const section = document.createElement('div');
    section.className = 'perkTierSection';
    const lbl = document.createElement('div');
    lbl.className = 'perkTierLabel';
    lbl.textContent = tierNames[tier];
    section.appendChild(lbl);
    const cards = document.createElement('div');
    cards.className = 'perkTierCards';
    for(const perk of perks){
      const unlocked = Campaign.hasUnlocked(perk.id);
      const selected = _perkSelection.has(perk.id);
      const card = document.createElement('div');
      card.className = 'perkCard' +
        (selected ? ' selected' : '') +
        (unlocked && !selected ? ' selectable' : '') +
        (!unlocked ? ' perkLocked' : '');
      card.dataset.id = perk.id;
      card.innerHTML = `<div class="perkCardName">${perk.name}</div>
        <div class="perkCardDesc">${perk.desc}</div>
        <div class="perkCardFooter">
          <span class="perkCardCost">${unlocked ? (selected ? '✓ Active' : 'Unlocked') : '🔒 Locked'}</span>
        </div>`;
      cards.appendChild(card);
    }
    section.appendChild(cards);
    grid.appendChild(section);
  }
}

document.getElementById('perkSelGrid').addEventListener('click', e => {
  const card = e.target.closest('.perkCard');
  if(!card || !card.dataset.id) return;
  const id = card.dataset.id;
  if(!Campaign.hasUnlocked(id)) return;
  if(_perkSelection.has(id)){
    _perkSelection.delete(id);
  } else {
    if(_perkSelection.size >= MAX_ACTIVE_PERKS) return;
    _perkSelection.add(id);
  }
  playUI('clickBong');
  _renderPerkSelGrid();
});

document.getElementById('perkSelStartBtn').addEventListener('click', () => {
  const cb=_perkSelOnStart; _perkSelOnStart=null;
  hidePerkSelection();
  hideMainMenu();
  if(cb) cb(Array.from(_perkSelection));
});

// ---- perk shop ----
function showPerkShop(readOnly=false){
  const echoes = Campaign.meta ? Campaign.meta.echoes : 0;
  document.getElementById('perkShopTitle').textContent = readOnly ? 'Upgrade Preview' : 'Upgrades';
  document.getElementById('perkShopEchoes').textContent = readOnly ? '' : echoes + ' ◇';
  document.getElementById('perkShopReadOnlyNote').style.display = readOnly ? '' : 'none';
  const grid = document.getElementById('perkGrid');
  grid.innerHTML = '';
  const tiers = [1,2,3];
  const tierNames = {1:'Tier I — Field Upgrades', 2:'Tier II — Advanced Systems', 3:'Tier III — Mastery'};
  for(const tier of tiers){
    const perks = ECHO_PERKS.filter(p => p.tier === tier);
    const section = document.createElement('div');
    section.className = 'perkTierSection';
    const lbl = document.createElement('div');
    lbl.className = 'perkTierLabel';
    lbl.textContent = tierNames[tier];
    section.appendChild(lbl);
    const cards = document.createElement('div');
    cards.className = 'perkTierCards';
    for(const perk of perks){
      const owned = Campaign.hasUnlocked(perk.id);
      const canAfford = !readOnly && echoes >= perk.cost;
      const card = document.createElement('div');
      card.className = 'perkCard' + (owned?' owned':'') + (!owned&&!canAfford?' locked':'');
      const buyLabel = readOnly ? (owned?'✓ Unlocked':'Preview') : (owned?'✓ Unlocked':'Buy');
      card.innerHTML = `<div class="perkCardName">${perk.name}</div>
        <div class="perkCardDesc">${perk.desc}</div>
        <div class="perkCardFooter">
          <span class="perkCardCost">${owned ? 'Owned' : perk.cost+' ◇'}</span>
          <button class="perkBuyBtn${owned?' perkOwned':''}" data-id="${perk.id}" ${(owned||!canAfford||readOnly)?'disabled':''}>${buyLabel}</button>
        </div>`;
      cards.appendChild(card);
    }
    section.appendChild(cards);
    grid.appendChild(section);
  }
  document.getElementById('perkShop').style.display = 'flex';
}
function hidePerkShop(){ document.getElementById('perkShop').style.display = 'none'; }

// ---- campaign map ----
function showCampaignMap(){ document.getElementById('campaignMap').style.display='flex'; setInGameUIVisible(false); renderCampaignMap(); }
function hideCampaignMap(){ document.getElementById('campaignMap').style.display='none'; }

function renderCampaignMap(){
  if(!Campaign.run) return;
  const act     = Campaign.run.graph.acts[Campaign.run.act-1];
  const nodesEl = document.getElementById('campaignMapNodes');
  const svgEl   = document.getElementById('campaignMapLines');
  const mapArea = document.getElementById('campaignMapArea');
  nodesEl.innerHTML=''; svgEl.innerHTML='';

  const ACT_COLORS = ['#1f9e8f','#bd7e2c','#c94a48'];
  const actColor   = ACT_COLORS[Campaign.run.act-1];

  const W = mapArea.clientWidth  || 688;
  const H = mapArea.clientHeight || 390;
  nodesEl.style.width  = W+'px';
  nodesEl.style.height = H+'px';
  svgEl.setAttribute('width',  W);
  svgEl.setAttribute('height', H);

  const totalRows = act.rows.length;
  const nodePos   = {};

  for(let ri=0; ri<act.rows.length; ri++){
    const row   = act.rows[ri];
    const count = row.length;
    const baseY = H*(ri+1)/(totalRows+1);
    for(let ci=0; ci<count; ci++){
      const node   = row[ci];
      const slotW  = W/(count+1);
      const jitter = (node.xJitter||0)*slotW*0.7;
      const x      = Math.max(44, Math.min(W-44, slotW*(ci+1)+jitter));
      nodePos[node.id] = {x, y:baseY};
    }
  }

  // Cubic bezier edges
  for(const [sRow,sCol,dRow,dCol] of act.edges){
    const sNode = act.rows[sRow][sCol];
    const dNode = act.rows[dRow][dCol];
    const {x:sx, y:sy} = nodePos[sNode.id];
    const {x:dx, y:dy} = nodePos[dNode.id];
    const vd  = dy-sy;
    const p   = document.createElementNS('http://www.w3.org/2000/svg','path');
    p.setAttribute('d', `M${sx},${sy} C${sx},${sy+vd*0.5} ${dx},${dy-vd*0.5} ${dx},${dy}`);
    p.setAttribute('class','campaignEdge');
    const isDone = sNode.status==='done';
    p.style.stroke            = isDone ? actColor : 'var(--grid)';
    p.style.strokeWidth       = isDone ? '2.5' : '1.5';
    p.style.strokeDasharray   = isDone ? 'none' : '5 5';
    svgEl.appendChild(p);
  }

  // Nodes
  for(let ri=0; ri<act.rows.length; ri++){
    const row = act.rows[ri];
    for(let ci=0; ci<row.length; ci++){
      const node = row[ci];
      const {x, y} = nodePos[node.id];
      const div = document.createElement('div');
      div.className = 'campaignNode '+node.kind+' '+node.status;
      div.style.left = x+'px';
      div.style.top  = y+'px';
      div.dataset.id = node.id;

      const inner = document.createElement('div');
      inner.className = 'nodeInner';
      inner.innerHTML = '<span>'+{combat:'Combat',elite:'Elite',boss:'Boss'}[node.kind]+'</span>'
        +'<small>'+node.waveCount+'w</small>';
      div.appendChild(inner);

      if(node.modifier){
        const badge = document.createElement('div');
        badge.className = 'nodeModBadge';
        badge.textContent = node.modifier.name;
        badge.style.background = node.modifier.color;
        div.appendChild(badge);
      }

      if(node.status==='available'||node.status==='current')
        div.addEventListener('click', ()=>Campaign.selectNode(node.id));
      nodesEl.appendChild(div);
    }
  }
}

function showNodeComplete(echoes){
  document.getElementById('nodeCompleteEchoCount').textContent=echoes;
  document.getElementById('nodeCompleteScreen').style.display='flex';
  setInGameUIVisible(false);
}
function hideNodeComplete(){ document.getElementById('nodeCompleteScreen').style.display='none'; }
function showRunEnd(echoes, nodes){
  document.getElementById('runEndEchoCount').textContent=echoes;
  document.getElementById('runEndNodes').textContent=nodes;
  document.getElementById('runEndScreen').style.display='flex';
  setInGameUIVisible(false);
}
function hideRunEnd(){ document.getElementById('runEndScreen').style.display='none'; }

// ---- tower icon canvas renderer ----
const _BASE_TOWERS=new Set(['pulse','lance','field','mortar','barrier','void','lattice']);
function drawTowerIcon(canvas,type){
  const ctx=canvas.getContext('2d');
  const sz=canvas.width, cx=sz/2, cy=sz/2;
  const def=TOWERS[type];
  const evolved=!_BASE_TOWERS.has(type);
  const s=sz*(evolved?0.36:0.30);
  const hex='#'+def.color.toString(16).padStart(6,'0');
  const pip='#f1efea';
  ctx.clearRect(0,0,sz,sz);
  function shapePath(r){
    ctx.beginPath();
    if(def.shape==='circle'){ ctx.arc(cx,cy,r,0,Math.PI*2);
    } else if(def.shape==='triangle'){ ctx.moveTo(cx,cy-r); ctx.lineTo(cx+r,cy+r*0.8); ctx.lineTo(cx-r,cy+r*0.8); ctx.closePath();
    } else { for(let i=0;i<6;i++){ const a=Math.PI/3*i-Math.PI/6; i===0?ctx.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r):ctx.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r); } ctx.closePath(); }
  }
  if(evolved){ shapePath(s+sz*0.07); ctx.strokeStyle=hex; ctx.globalAlpha=0.4; ctx.lineWidth=1.5; ctx.stroke(); ctx.globalAlpha=1; }
  shapePath(s); ctx.fillStyle=hex; ctx.fill();
  _iconDetail(ctx,type,cx,cy,s,sz,pip,hex);
}
function _iconDetail(ctx,type,cx,cy,s,sz,pip,hex){
  switch(type){
    case 'rapidpulse':
      ctx.beginPath(); ctx.arc(cx,cy,s*0.42,0,Math.PI*2); ctx.fillStyle=pip; ctx.globalAlpha=0.5; ctx.fill(); ctx.globalAlpha=1; break;
    case 'scattergun':
      ctx.fillStyle=pip; ctx.globalAlpha=0.75;
      for(let i=0;i<3;i++){ const a=(Math.PI*2/3)*i; ctx.beginPath(); ctx.arc(cx+Math.cos(a)*s*0.65,cy+Math.sin(a)*s*0.65,sz*0.055,0,Math.PI*2); ctx.fill(); }
      ctx.globalAlpha=1; break;
    case 'mortar':
      ctx.strokeStyle=pip; ctx.globalAlpha=0.5; ctx.lineWidth=1;
      ctx.beginPath(); ctx.arc(cx,cy,s*0.35,0,Math.PI*2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx,cy,s*0.65,0,Math.PI*2); ctx.stroke(); ctx.globalAlpha=1; break;
    case 'napalm':{
      const verts=[[cx,cy-s],[cx+s,cy+s*0.8],[cx-s,cy+s*0.8]];
      ctx.fillStyle='#ffdd44'; ctx.globalAlpha=0.9;
      for(const[vx,vy]of verts){ ctx.beginPath(); ctx.arc((vx+cx)/2,(vy+cy)/2,sz*0.06,0,Math.PI*2); ctx.fill(); }
      ctx.globalAlpha=1; break;
    }
    case 'cluster':
      ctx.fillStyle=pip; ctx.globalAlpha=0.8;
      for(const[ox,oy]of[[-3,-3],[3,-3],[-3,3],[3,3]]){ ctx.beginPath(); ctx.arc(cx+ox*sz/36,cy+oy*sz/36,sz*0.05,0,Math.PI*2); ctx.fill(); }
      ctx.globalAlpha=1; break;
    case 'cryo':
      ctx.strokeStyle=pip; ctx.globalAlpha=0.55; ctx.lineWidth=1.2;
      for(let i=0;i<3;i++){ const a=(Math.PI/3)*i; ctx.beginPath(); ctx.moveTo(cx+Math.cos(a)*s*0.58,cy+Math.sin(a)*s*0.58); ctx.lineTo(cx-Math.cos(a)*s*0.58,cy-Math.sin(a)*s*0.58); ctx.stroke(); }
      ctx.globalAlpha=1; break;
    case 'tesla':
      ctx.strokeStyle=pip; ctx.globalAlpha=0.65; ctx.lineWidth=1.5;
      ctx.beginPath(); ctx.moveTo(cx-s*0.1,cy-s*0.52); ctx.lineTo(cx+s*0.25,cy-s*0.1); ctx.lineTo(cx-s*0.08,cy+s*0.08); ctx.lineTo(cx+s*0.2,cy+s*0.52); ctx.stroke(); ctx.globalAlpha=1; break;
    case 'barrier':
      ctx.fillStyle=pip; ctx.globalAlpha=0.5; ctx.fillRect(cx-s*0.3,cy-s*0.3,s*0.6,s*0.6); ctx.globalAlpha=1; break;
    case 'cage':{
      const hs=s*0.4; ctx.strokeStyle=pip; ctx.globalAlpha=0.7; ctx.lineWidth=1.5; ctx.strokeRect(cx-hs,cy-hs,hs*2,hs*2); ctx.globalAlpha=1; break;
    }
    case 'conductor':{
      const hs=s*0.38; ctx.strokeStyle=pip; ctx.globalAlpha=0.7; ctx.lineWidth=1.5; ctx.strokeRect(cx-hs,cy-hs,hs*2,hs*2);
      ctx.lineWidth=1; ctx.globalAlpha=0.45;
      for(const a of[Math.PI*.25,Math.PI*.75,Math.PI*1.25,Math.PI*1.75]){ ctx.beginPath(); ctx.moveTo(cx+Math.cos(a)*hs,cy+Math.sin(a)*hs); ctx.lineTo(cx+Math.cos(a)*s*0.58,cy+Math.sin(a)*s*0.58); ctx.stroke(); }
      ctx.globalAlpha=1; break;
    }
    case 'lance': case 'siege': case 'pierce':{
      const len=type==='siege'?s*1.8:s*1.3;
      ctx.strokeStyle=pip; ctx.globalAlpha=0.8; ctx.lineWidth=type==='siege'?2:1.5;
      ctx.beginPath(); ctx.moveTo(cx,cy); ctx.lineTo(cx,cy-len); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx,cy-len,2,0,Math.PI*2); ctx.fillStyle=pip; ctx.fill(); ctx.globalAlpha=1; break;
    }
    case 'void': case 'singularity': case 'entropy':
      ctx.strokeStyle=hex; ctx.globalAlpha=0.65; ctx.lineWidth=2;
      ctx.beginPath(); ctx.arc(cx,cy,s*0.7,-Math.PI/2,Math.PI,false); ctx.stroke(); ctx.globalAlpha=1; break;
    case 'field':
      ctx.strokeStyle=hex; ctx.globalAlpha=0.45; ctx.lineWidth=1.5;
      ctx.beginPath(); ctx.arc(cx,cy,s*0.55,0,Math.PI*2); ctx.stroke(); ctx.globalAlpha=1; break;
    case 'lattice': case 'resonance': case 'matrix':{
      const count=type==='resonance'?3:2, r=s*(type==='resonance'?0.82:0.75);
      ctx.fillStyle=hex; ctx.globalAlpha=0.85;
      for(let i=0;i<count;i++){ const a=(i/count)*Math.PI*2-Math.PI/2; ctx.beginPath(); ctx.arc(cx+Math.cos(a)*r,cy+Math.sin(a)*r,2.2,0,Math.PI*2); ctx.fill(); }
      ctx.globalAlpha=1; break;
    }
  }
}

// ---- upgrade popup ----
let _upgradeTarget=null;
function showUpgradePopup(x,y){
  const t=scene.towers[x+','+y]; if(!t) return;
  const opts=UPGRADE_TREE[t.type];
  if(!opts){ warn(TOWERS[t.type].name+" cannot be evolved further."); return; }
  _upgradeTarget={x,y};
  document.getElementById('upgradePopupTitle').textContent='Evolve '+TOWERS[t.type].name;
  opts.forEach((opt,i)=>{
    const def=TOWERS[opt.type];
    const icon=document.getElementById('upgradeIcon'+i);
    icon.className='upgradeOptIcon'; icon.style.background='none'; icon.innerHTML='';
    const cvs=document.createElement('canvas'); cvs.width=44; cvs.height=44;
    icon.appendChild(cvs); drawTowerIcon(cvs,opt.type);
    document.getElementById('upgradeName'+i).textContent=opt.name;
    const researched=scene.researched.has(opt.type);
    document.getElementById('upgradeDesc'+i).textContent=researched?opt.desc:'— Not researched —';
    const fc=opt.fluxCost||0;
    const costStr=researched?(fc?opt.cost+' ◆ + '+fc+' ⬡':opt.cost+' ◆'):'Research first';
    document.getElementById('upgradeCost'+i).textContent=costStr;
    const btn=document.getElementById('upgradeOpt'+i);
    btn.dataset.type=opt.type;
    btn.dataset.cost=opt.cost;
    btn.dataset.fluxCost=fc;
    const canAfford=scene.shards>=opt.cost && (!fc||scene.flux>=fc);
    btn.disabled=!researched||!canAfford;
    btn.style.opacity=(researched&&canAfford)?'1':'0.45';
  });
  document.getElementById('upgradePopup').style.display='flex';
}
function hideUpgradePopup(){
  document.getElementById('upgradePopup').style.display='none';
  _upgradeTarget=null;
}

// ---- tech tree popup ----
function showTechPopup(){
  if(!scene) return;
  const grid=document.getElementById('techGrid');
  grid.innerHTML='';
  const avail=scene.availableTowers;
  for(const [baseName,opts] of Object.entries(UPGRADE_TREE)){
    if(avail && !avail.includes(baseName)) continue;
    const uc=TOWERS[baseName].unlockCost;
    const unlocked=!uc || (scene.unlockedTowers && scene.unlockedTowers.has(baseName));

    const row=document.createElement('div');
    row.className='techRow';

    // Left: unlock column
    const unlockCol=document.createElement('div');
    unlockCol.className='techUnlockCol'+(unlocked?' techUnlockColDone':'');
    const icvs=document.createElement('canvas');
    icvs.width=36; icvs.height=36; icvs.className='techIcon';
    drawTowerIcon(icvs,baseName);
    unlockCol.appendChild(icvs);
    const nameEl=document.createElement('div');
    nameEl.className='techUnlockName';
    nameEl.textContent=TOWERS[baseName].name;
    unlockCol.appendChild(nameEl);
    const unlockBtn=document.createElement('button');
    unlockBtn.className='techUnlockBtn'+(unlocked?' techUnlockDone':'');
    if(unlocked){
      unlockBtn.textContent='✓ Unlocked'; unlockBtn.disabled=true;
    } else {
      unlockBtn.textContent='Unlock — '+uc+' ⬡';
      unlockBtn.disabled=scene.flux<uc;
      unlockBtn.dataset.unlockType=baseName;
    }
    unlockCol.appendChild(unlockBtn);
    row.appendChild(unlockCol);

    // Right: evolution cards
    const upgradesDiv=document.createElement('div');
    upgradesDiv.className='techUpgrades';
    for(const opt of opts){
      const done=scene.researched.has(opt.type);
      const card=document.createElement('div');
      card.className='techCard'+(done?' techDone':'');
      if(!unlocked) card.style.opacity='0.35';
      const costLabel=opt.fluxCost ? opt.researchCost+' ⬡' : opt.researchCost+' ⬡';
      card.innerHTML=`
        <canvas class="techIcon" width="36" height="36"></canvas>
        <div class="techCardName">${opt.name}</div>
        <div class="techCardDesc">${opt.desc}</div>
        <button class="techResearchBtn${done?' techResearchDone':''}"
          ${(done||!unlocked)?'disabled':''} data-type="${opt.type}" data-cost="${opt.researchCost}">
          ${done?'✓ Researched':costLabel}
        </button>`;
      drawTowerIcon(card.querySelector('.techIcon'),opt.type);
      upgradesDiv.appendChild(card);
    }
    row.appendChild(upgradesDiv);
    grid.appendChild(row);
  }
  document.getElementById('techPopup').style.display='flex';
}
function hideTechPopup(){ document.getElementById('techPopup').style.display='none'; }

// ---- event listeners ----
document.querySelectorAll('[data-tool]').forEach(b=>b.addEventListener('click',()=>{
  const t=b.dataset.tool;
  if(scene && scene.tool===t) deselectTool();
  else { selectTool(t); if(t!=='sell') playUI('select'); }
}));
document.getElementById('startBtn').addEventListener('click',()=>scene&&scene.startWave());
document.getElementById('sellBtn').addEventListener('click',()=>{ if(scene&&scene.selected) scene.sellAt(scene.selected.x,scene.selected.y); });
const _spBtns=['sp1','sp2','sp3'];
_spBtns.forEach((id,i)=>document.getElementById(id).addEventListener('click',()=>{
  scene.speed=i+1;
  _spBtns.forEach(b=>document.getElementById(b).classList.toggle('sel',b===id));
}));
document.getElementById('ovBtn').addEventListener('click',()=>{
  const cb=_overlayBtnCallback; _overlayBtnCallback=null;
  hideOverlay();
  if(cb) cb();
  else if(scene) scene.resetGame();
});
document.getElementById('campaignBtn').addEventListener('click',()=>{
  hideOverlay();
  if(Campaign.run) Campaign.showMap();
  else Campaign.startRun();
});
// main menu buttons
document.getElementById('mmCampaignBtn').addEventListener('click',()=>{
  hideMainMenu();
  if(Campaign.run) Campaign.showMap();
  else Campaign.startRun();
});
document.getElementById('mmQuickPlayBtn').addEventListener('click',()=>{
  hideMainMenu();
  showPerkSelection(perks=>startQuickPlayWithPerks(perks),'quickplay');
});
document.getElementById('mmEndlessBtn').addEventListener('click',()=>{
  hideMainMenu();
  showPerkSelection(perks=>startEndlessWithPerks(perks),'endless');
});
document.getElementById('mmHowToPlayBtn').addEventListener('click',showHowToPlay);
document.getElementById('mmStatsBtn').addEventListener('click',showStats);
document.getElementById('mmUpgradesBtn').addEventListener('click',()=>showPerkShop(true));
document.getElementById('howToPlayCloseBtn').addEventListener('click',hideHowToPlay);
document.getElementById('statsCloseBtn').addEventListener('click',hideStats);
document.getElementById('campaignMenuBtn').addEventListener('click',()=>{
  hideCampaignMap(); showMainMenu();
});
document.getElementById('campaignAbandonBtn').addEventListener('click',()=>{
  if(confirm('Abandon this run? Your progress will be lost but Echoes earned are kept.'))
    Campaign.failRun();
});
document.getElementById('nodeCompleteBtn').addEventListener('click',()=>{
  hideNodeComplete(); Campaign.showMap();
});
document.getElementById('runEndNewRunBtn').addEventListener('click',()=>{
  hideRunEnd();
  showMainMenu();
});
document.getElementById('perkShopCloseBtn').addEventListener('click', hidePerkShop);
document.getElementById('perkShopBtn').addEventListener('click', ()=>showPerkShop());
document.getElementById('perkGrid').addEventListener('click', e => {
  const btn = e.target.closest('.perkBuyBtn');
  if(!btn || btn.disabled) return;
  const id = btn.dataset.id;
  if(Campaign.buyPerk(id)) showPerkShop(); // re-render with updated echoes
});
document.getElementById('upgradeOptions').addEventListener('click',e=>{
  const btn=e.target.closest('.upgradeOption');
  if(!btn||!_upgradeTarget||!scene) return;
  scene.applyUpgrade(_upgradeTarget.x,_upgradeTarget.y,btn.dataset.type,parseInt(btn.dataset.cost),parseInt(btn.dataset.fluxCost||0));
  hideUpgradePopup();
});
document.getElementById('upgradeBtn').addEventListener('click',()=>{
  if(scene&&scene.selected) showUpgradePopup(scene.selected.x,scene.selected.y);
});
document.getElementById('upgradePopupCancel').addEventListener('click',hideUpgradePopup);
document.getElementById('techBtn').addEventListener('click',()=>{
  if(document.getElementById('techPopup').style.display!=='none') hideTechPopup();
  else showTechPopup();
});
document.getElementById('techCloseBtn').addEventListener('click',hideTechPopup);
document.getElementById('techGrid').addEventListener('click',e=>{
  const resBtn=e.target.closest('.techResearchBtn');
  if(resBtn&&!resBtn.disabled&&scene){
    scene.research(resBtn.dataset.type, parseInt(resBtn.dataset.cost));
    showTechPopup(); return;
  }
  const unlockBtn=e.target.closest('.techUnlockBtn');
  if(unlockBtn&&!unlockBtn.disabled&&scene&&unlockBtn.dataset.unlockType){
    scene.unlockTower(unlockBtn.dataset.unlockType);
    showTechPopup();
  }
});
window.addEventListener('keydown',e=>{
  // Don't hijack typing in form fields (e.g. the dev-mode wave input)
  if(e.target && (e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA')) return;
  const map={'1':'wall','2':'pulse','3':'lance','4':'field','5':'gather','6':'sell'};
  if(map[e.key]){
    const t=map[e.key];
    if(scene && scene.tool===t) deselectTool();
    else { selectTool(t); if(t!=='sell') playUI('select'); }
  }
  if(e.key==='t'||e.key==='T'){
    if(document.getElementById('techPopup').style.display!=='none') hideTechPopup();
    else showTechPopup();
  }
  if(e.key==='Escape'||e.key==='p'||e.key==='P'){
    if(document.getElementById('pauseMenu').style.display!=='none'){ hidePauseMenu(); return; }
    if(e.key==='Escape'){
      hideUpgradePopup(); hideTechPopup(); deselectTool(); hideConfirmPopup(); hidePerkShop(); hidePerkSelection();
      hideHowToPlay(); hideStats();
      if(Campaign.run&&document.getElementById('campaignMap').style.display!=='none'){ hideCampaignMap(); return; }
    }
    const inGame=scene&&!scene.gameOver&&
      document.getElementById('mainMenu').style.display==='none'&&
      document.getElementById('campaignMap').style.display==='none'&&
      document.getElementById('perkSelection').style.display==='none';
    if(inGame) showPauseMenu();
  }
  if(e.key===' '){ e.preventDefault(); if(scene) scene.startWave(); }
});

// ---- confirm popup ----
let _confirmCallback = null;
function showConfirmPopup(msg, onConfirm){
  _confirmCallback = onConfirm;
  document.getElementById('confirmMsg').textContent = msg;
  document.getElementById('confirmPopup').style.display = 'flex'; // overrides CSS display:none
}
function hideConfirmPopup(){
  _confirmCallback = null;
  document.getElementById('confirmPopup').style.display = 'none';
}
document.getElementById('confirmOkBtn').addEventListener('click', () => {
  const cb = _confirmCallback;
  hideConfirmPopup();
  if(cb) cb();
});
document.getElementById('confirmCancelBtn').addEventListener('click', hideConfirmPopup);

// ---- pause menu buttons ----
document.getElementById('pauseBtn').addEventListener('click', showPauseMenu);
document.getElementById('pauseResumeBtn').addEventListener('click', hidePauseMenu);
document.getElementById('pauseMenuBtn').addEventListener('click', () => {
  hidePauseMenu();
  if(scene) scene.gameOver=true;
  showMainMenu();
});
document.getElementById('pauseAbandonBtn').addEventListener('click', () => {
  hidePauseMenu();
  showConfirmPopup(
    'Abandon this node? Your run will end but Echoes earned so far are kept.',
    () => Campaign.failRun()
  );
});

// ---- developer mode ----
function toggleDevMode(){
  const panel=document.getElementById('devPanel');
  const on=panel.style.display!=='block';
  panel.style.display=on?'block':'none';
  document.getElementById('devToggle').classList.toggle('active',on);
  if(on && scene){
    const inp=document.getElementById('devWaveInput');
    inp.value=(scene.waveIdx||0)+1;
    if(scene.levelWaves) inp.max=scene.levelWaves.length;
  }
}
// Jump the game to a chosen wave (1-based). Clears any wave in progress so the
// target can be started cleanly with the normal Start Wave button.
function devSetWave(humanWave){
  if(!scene || !scene.levelWaves){ warn('No active game.'); return; }
  let idx=Math.max(0, Math.min(Math.round(humanWave)-1, scene.levelWaves.length-1));
  if(scene.inWave){
    scene.spawnQueue=[]; scene.spawning=false; scene.activeSpawns=[];
    scene.enemies=[]; scene.inWave=false;
  }
  scene.gameOver=false; scene.won=false;
  scene.waveIdx=idx;
  document.getElementById('devWaveInput').value=idx+1; // reflect clamped value
  setMsg('DEV: ready at wave '+(idx+1)+' — press Start Wave.');
  syncUI();
}
document.getElementById('devToggle').addEventListener('click', toggleDevMode);
function _devApplyWave(){ devSetWave(parseInt(document.getElementById('devWaveInput').value,10)||1); }
document.getElementById('devWaveGo').addEventListener('click', _devApplyWave);
document.getElementById('devWaveInput').addEventListener('change', _devApplyWave);
document.getElementById('devWavePrev').addEventListener('click', ()=>{
  const inp=document.getElementById('devWaveInput');
  inp.value=Math.max(1,(parseInt(inp.value,10)||1)-1); _devApplyWave();
});
document.getElementById('devWaveNext').addEventListener('click', ()=>{
  const inp=document.getElementById('devWaveInput'), mx=parseInt(inp.max,10)||999;
  inp.value=Math.min(mx,(parseInt(inp.value,10)||1)+1); _devApplyWave();
});
document.getElementById('devAddFlux').addEventListener('click', ()=>{ if(scene){ scene.flux+=1000; syncUI(); } });
document.getElementById('devAddShards').addEventListener('click', ()=>{ if(scene){ scene.shards+=1000; syncUI(); } });
