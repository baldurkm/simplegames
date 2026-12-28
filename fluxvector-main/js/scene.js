// ---------- PHASER SCENE ----------
let scene;

// Deterministic RNG so a campaign node reproduces the same battlefield on every
// visit/retry (learnable maps), while Quick Play/Endless seed randomly for variety.
// hashStr lives in config.js (loaded first) since campaign.js also needs it.
function mulberry32(seed){
  let a=seed>>>0;
  return function(){
    a|=0; a=(a+0x6D2B79F5)|0;
    let t=Math.imul(a ^ (a>>>15), 1|a);
    t=(t+Math.imul(t ^ (t>>>7), 61|t)) ^ t;
    return ((t ^ (t>>>14))>>>0)/4294967296;
  };
}

// Enemy ramp music: which loop plays at each intensity level (keyed by enemy count).
const RAMP_KEYS   = {1:'sfx_ramp1', 2:'sfx_ramp2', 3:'sfx_ramp3', 4:'sfx_ramp4', 5:'sfx_ramp5'};
const RAMP_VOLUME = 0.12;
const RAMP_FADE   = 900; // ms fade in/out and crossfade between levels

class TD extends Phaser.Scene {
  constructor(){ super('TD'); }

  preload(){
    // Drive the HTML loading screen's progress bar while audio loads.
    this.load.on('progress', p => {
      const fill=document.getElementById('loadBarFill');
      if(fill) fill.style.width=Math.round(p*100)+'%';
    });
    this.load.audio('sfx_pulse',        'sfx/pulse 1.wav');
    this.load.audio('sfx_lance',        'sfx/lance 1.wav');
    this.load.audio('sfx_field',        'sfx/field 1.wav');
    this.load.audio('sfx_fluxhum',      'sfx/flux hum 1.wav');
    this.load.audio('sfx_mortarcharge',  'sfx/mortar charge 1.wav');
    this.load.audio('sfx_mortarfire',    'sfx/mortar fire 1.wav');
    this.load.audio('sfx_voidcharge',    'sfx/void charge 1.wav');
    this.load.audio('sfx_voidfire',      'sfx/void fire 1.wav');
    this.load.audio('sfx_barrier',       'sfx/barrier 1.wav');
    this.load.audio('sfx_basehit',       'sfx/base hit 1.wav');
    this.load.audio('sfx_death_light1',  'sfx/death light 1.wav');
    this.load.audio('sfx_death_light2',  'sfx/death light 2.wav');
    this.load.audio('sfx_death_light3',  'sfx/death light 3.wav');
    this.load.audio('sfx_death_light4',  'sfx/death light 4.wav');
    this.load.audio('sfx_death_armored', 'sfx/death armored.wav');
    this.load.audio('sfx_death_tank',    'sfx/death tank.wav');
    // Enemy ramp music — looping background that escalates with enemy count
    this.load.audio('sfx_ramp1', 'sfx/enemy ramp 1.wav');
    this.load.audio('sfx_ramp2', 'sfx/enemy ramp 2.wav');
    this.load.audio('sfx_ramp3', 'sfx/enemy ramp 3.wav');
    this.load.audio('sfx_ramp4', 'sfx/enemy ramp 4.wav');
    this.load.audio('sfx_ramp5', 'sfx/enemy ramp 5.wav');
  }

  create(){
    scene = this;
    this.gStatic = this.add.graphics().setDepth(0);
    this.gDyn = this.add.graphics().setDepth(2);
    this.gFx  = this.add.graphics().setDepth(3);

    const pg = this.make.graphics({add:false});
    pg.fillStyle(0xffffff,1); pg.fillCircle(3,3,3);
    pg.generateTexture('px',6,6); pg.destroy();
    this.emitters = {};

    this.input.mouse.disableContextMenu();
    this.cameras.main.setBounds(0,0,W,H);
    this.wasd = this.input.keyboard.addKeys('W,A,S,D');
    this.cursors = this.input.keyboard.createCursorKeys();

    // Track the viewport so a resize can keep the same world point centred.
    this.prevView = { w:this.cameras.main.width, h:this.cameras.main.height };
    this.scale.on('resize', this.onResize, this);

    // Allow up to 3 simultaneous pointers so two-finger pinch works on touch.
    this.input.addPointer(2);
    this.activePointers = new Map();   // id -> {x,y} for active touches
    this._touchTap = null;             // candidate tap (single finger)
    this._pinch = null;                // last pinch state (two fingers)
    this._panLast = null;              // last point for one-finger drag-pan

    this.input.on('pointerdown', p => {
      if(!p.wasTouch){
        if(p.rightButtonDown()){ this.panning=true; this.panX=p.x; this.panY=p.y; return; }
        this.onClick(this.cellOf(p.x,p.y));
        return;
      }
      this._onTouchDown(p);
    });
    this.input.on('pointerup', p => {
      if(!p.wasTouch){ this.panning=false; return; }
      this._onTouchUp(p);
    });
    this.input.on('pointermove', p => {
      if(!p.wasTouch){
        this.hover = this.cellOf(p.x,p.y);
        if(this.panning && p.rightButtonDown()){
          const cam=this.cameras.main;
          cam.scrollX -= (p.x-this.panX)/cam.zoom; cam.scrollY -= (p.y-this.panY)/cam.zoom;
          this.panX=p.x; this.panY=p.y;
        }
        return;
      }
      this._onTouchMove(p);
    });
    this.input.on('wheel', (p, _objs, _dx, deltaY) => {
      this._zoomAt(p.x, p.y, deltaY > 0 ? 0.85 : 1/0.85);
    });

    this.msgTimer = 0;
    this.staticDirty = true;

    // Route master audio through a dynamics compressor to prevent clipping
    // when many towers fire simultaneously
    if (this.sound.context) {
      const ctx = this.sound.context;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;  // dB — start compressing here
      comp.knee.value      = 10;   // dB — soft transition width
      comp.ratio.value     = 6;    // 6:1 reduction above threshold
      comp.attack.value    = 0.003; // seconds — fast enough to catch transients
      comp.release.value   = 0.25;  // seconds
      comp.connect(ctx.destination);
      this.sound.masterVolumeNode.disconnect();
      this.sound.masterVolumeNode.connect(comp);
    }

    this.resetGame();
    Campaign.init();
  }

  cellOf(sx,sy){
    const wp=this.cameras.main.getWorldPoint(sx,sy);
    return { x:Phaser.Math.Clamp(Math.floor(wp.x/CELL),0,COLS-1),
             y:Phaser.Math.Clamp(Math.floor(wp.y/CELL),0,ROWS-1) };
  }

  // Canvas was resized (orientation change, window resize, mobile browser
  // chrome showing/hiding). Resize the main camera and recentre it on the
  // world point that was previously in the middle of the view.
  onResize(gameSize){
    const cam=this.cameras.main;
    if(!cam || !this.prevView) return;
    const z=cam.zoom||1;
    const ocx=cam.scrollX + this.prevView.w/(2*z);
    const ocy=cam.scrollY + this.prevView.h/(2*z);
    cam.setSize(gameSize.width, gameSize.height);
    cam.centerOn(ocx, ocy);
    this.prevView={ w:gameSize.width, h:gameSize.height };
    // The campaign map lays out nodes from its container size, so re-render it
    // if it's open when the viewport changes (e.g. device rotation).
    const cm=document.getElementById('campaignMap');
    if(cm && cm.style.display!=='none' && typeof renderCampaignMap==='function') renderCampaignMap();
  }

  // ---- touch input ----
  // Single finger: tap = place/select, drag = pan. Two fingers: pinch = zoom +
  // drag = pan. Mouse + keyboard paths are unchanged (handled inline in create).
  static get TAP_MOVE(){ return 14; }   // px of travel under which a touch is a tap
  static get TAP_TIME(){ return 350; }  // ms a tap may last

  _pinchState(){
    const pts=[...this.activePointers.values()];
    if(pts.length<2) return null;
    const a=pts[0], b=pts[1];
    return { dist:Math.hypot(a.x-b.x, a.y-b.y), mx:(a.x+b.x)/2, my:(a.y+b.y)/2 };
  }

  // Zoom the camera by `factor`, keeping the world point under (sx,sy) fixed.
  _zoomAt(sx, sy, factor){
    const cam=this.cameras.main, oldZoom=cam.zoom;
    const newZoom=Phaser.Math.Clamp(oldZoom*factor, 0.6, 2);
    if(newZoom===oldZoom) return;
    const wx=(sx - cam.width/2)/oldZoom + cam.scrollX;
    const wy=(sy - cam.height/2)/oldZoom + cam.scrollY;
    cam.zoom=newZoom;
    cam.scrollX=wx - (sx - cam.width/2)/newZoom;
    cam.scrollY=wy - (sy - cam.height/2)/newZoom;
  }

  _onTouchDown(p){
    this.activePointers.set(p.id, {x:p.x, y:p.y});
    if(this.activePointers.size===1){
      this._touchTap={ id:p.id, x:p.x, y:p.y, t:performance.now(), moved:false };
      this._panLast={x:p.x, y:p.y};
      this.hover=this.cellOf(p.x,p.y);
    } else if(this.activePointers.size===2){
      this._touchTap=null;            // a second finger means this is never a tap
      this._pinch=this._pinchState();
      this.hover={x:-1,y:-1};
    }
  }

  _onTouchMove(p){
    if(!this.activePointers.has(p.id)) return;
    this.activePointers.set(p.id, {x:p.x, y:p.y});
    const cam=this.cameras.main;
    if(this.activePointers.size>=2){
      const cur=this._pinchState(), prev=this._pinch;
      if(prev && cur){
        const factor=prev.dist>0 ? cur.dist/prev.dist : 1;
        this._zoomAt(prev.mx, prev.my, factor);
        // two-finger drag: pan by midpoint travel
        cam.scrollX -= (cur.mx-prev.mx)/cam.zoom;
        cam.scrollY -= (cur.my-prev.my)/cam.zoom;
      }
      this._pinch=cur;
      return;
    }
    if(!this._touchTap || this._touchTap.id!==p.id) return;
    const dx=p.x-this._touchTap.x, dy=p.y-this._touchTap.y;
    if(!this._touchTap.moved && Math.hypot(dx,dy)>TD.TAP_MOVE) this._touchTap.moved=true;
    if(this._touchTap.moved){
      cam.scrollX -= (p.x-this._panLast.x)/cam.zoom;
      cam.scrollY -= (p.y-this._panLast.y)/cam.zoom;
      this._panLast={x:p.x, y:p.y};
    } else {
      this.hover=this.cellOf(p.x,p.y);
    }
  }

  _onTouchUp(p){
    this.activePointers.delete(p.id);
    if(this._touchTap && this._touchTap.id===p.id){
      const dt=performance.now()-this._touchTap.t;
      if(!this._touchTap.moved && dt<TD.TAP_TIME) this.onClick(this.cellOf(p.x,p.y));
      this._touchTap=null;
      this.hover={x:-1,y:-1};
    }
    // Dropping from two fingers to one: hand panning to the remaining finger
    // without letting it register as a tap.
    if(this.activePointers.size===1){
      const id=[...this.activePointers.keys()][0];
      const pt=this.activePointers.get(id);
      this._touchTap={ id, x:pt.x, y:pt.y, t:performance.now(), moved:true };
      this._panLast={x:pt.x, y:pt.y};
    }
    if(this.activePointers.size<2) this._pinch=null;
  }

  generateMap(){
    const p=this.mapParams||MAP_PROFILES.open;
    const rng=this.rng||Math.random;
    const rnd=(a,b)=>a+Math.floor(rng()*(b-a+1));
    this.terrain=Array.from({length:ROWS},()=>Array(COLS).fill(0));
    this.basePos=this.resolveBase(p.base||'center', rng);
    const {x:bx,y:by}=this.basePos;
    const far=(x,y,r)=>Math.hypot(x-bx,y-by)>r;
    // rough-terrain feature (scatter dots / a crossing river / marsh fields)
    this.placeRough(p.rough||'scatter', p.roughCount!==undefined?p.roughCount:26, rnd, rng, far);
    // resource nodes on open ground away from base
    this.nodes=[]; let tries=0;
    while(this.nodes.length<NODES && tries<600){ tries++;
      const x=rnd(3,COLS-4),y=rnd(3,ROWS-4);
      if(this.terrain[y][x]!==0 || !far(x,y,5)) continue;
      if(this.nodes.some(n=>Math.hypot(n.x-x,n.y-y)<3)) continue;
      this.terrain[y][x]=3; this.nodes.push({x,y});
    }
    // keep the base's 3x3 footprint clear, buildable ground
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const x=bx+dx,y=by+dy; if(x>=0&&y>=0&&x<COLS&&y<ROWS) this.terrain[y][x]=0; }
  }

  // Resolve a profile's base position spec to grid coordinates (kept ≥3 off edges).
  resolveBase(spec, rng){
    const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
    const cx=Math.floor(COLS/2), cy=Math.floor(ROWS/2);
    let x=cx, y=cy;
    if(spec==='bottom'){ y=ROWS-5; }
    else if(spec==='top'){ y=4; }
    else if(spec==='corner'){ x=(rng()<0.5)?5:COLS-6; y=(rng()<0.5)?5:ROWS-6; }
    return { x:clamp(x,3,COLS-4), y:clamp(y,3,ROWS-4) };
  }

  // Scatter rough as loose dots, a wandering river band, or a few marsh blobs.
  placeRough(mode, count, rnd, rng, far){
    const put=(x,y)=>{ if(x>=1&&y>=1&&x<COLS-1&&y<ROWS-1 && this.terrain[y][x]===0 && far(x,y,3)) this.terrain[y][x]=2; };
    if(mode==='river'){
      // a wandering 1-2 wide band crossing the map (a river/canyon of rough)
      const vertical=rng()<0.5, axis=vertical?COLS:ROWS, span=vertical?ROWS:COLS;
      let pos=rnd(6,axis-6);
      for(let t=0;t<span;t++){
        pos=Math.max(3,Math.min(axis-4, pos + (rng()<0.34?-1:rng()<0.5?1:0)));
        if(vertical) put(pos,t); else put(t,pos);
        if(rng()<0.5){ const w=rng()<0.5?-1:1; if(vertical) put(pos+w,t); else put(t,pos+w); }
      }
      return;
    }
    if(mode==='field'){
      // a few overlapping random-walk blobs (marsh), roughly `count` tiles total
      const blobs=2+Math.floor(count/14), perBlob=Math.ceil(count/blobs);
      for(let b=0;b<blobs;b++){
        let x=rnd(4,COLS-5), y=rnd(4,ROWS-5);
        for(let s=0;s<perBlob*2;s++){
          put(x,y);
          x=Math.max(2,Math.min(COLS-3,x+rnd(-1,1)));
          y=Math.max(2,Math.min(ROWS-3,y+rnd(-1,1)));
        }
      }
      return;
    }
    for(let i=0;i<count;i++) put(rnd(2,COLS-3), rnd(2,ROWS-3));
  }

  // Place impassable rock according to the profile's layout, then drop choke
  // (vantage) tiles at the structural pinch points the layout produced. Every
  // rock placement is rolled back if it would sever an active spawn's path to
  // the base, so structures self-open into gates/bridges and maps never soft-lock.
  generateObstacles(){
    const p=this.mapParams||MAP_PROFILES.open;
    const rng=this.rng||Math.random;
    const rnd=(a,b)=>a+Math.floor(rng()*(b-a+1));
    const bx=this.basePos.x, by=this.basePos.y;
    // Only the node's active spawn edges need a guaranteed path to the base.
    const spawns=this.spawnSet||SPAWNS;
    const free=(x,y)=> x>=1&&y>=1&&x<COLS-1&&y<ROWS-1 &&
      this.grid[y][x]===EMPTY && this.terrain[y][x]!==3;
    const farSpawn=(x,y)=>spawns.every(s=>Math.hypot(x-s.x,y-s.y)>3);
    const pathOK=()=>{ const d=this.multiBFS([[bx,by]]);
      return spawns.every(s=>isFinite(d[s.y][s.x])); };
    const tryPlace=(cells)=>{
      if(!cells.every(([x,y])=>free(x,y))) return false;
      for(const [x,y] of cells) this.grid[y][x]=ROCK;
      if(pathOK()) return true;
      for(const [x,y] of cells) this.grid[y][x]=EMPTY; return false;
    };
    const ctx={ rng, rnd, bx, by, free, farSpawn, tryPlace };
    const features=[]; // structural pinch points (gates/rows), preferred for chokes
    switch(p.layout){
      case 'lanes': this.layoutLanes(ctx, features); break;
      case 'ring':  this.layoutRing(ctx, features);  break;
      case 'snake': this.layoutSnake(ctx, features); break;
      case 'blobs': this.layoutBlobs(ctx, features); break;
      default:      this.layoutScatter(ctx, features);
    }
    this.placeChokes(p.chokeCount||0, features, rnd);
  }

  // ---- layout builders (all connectivity-safe via ctx.tryPlace) ----
  // Original behaviour: base buttresses + a handful of random wall stubs.
  layoutScatter(ctx){
    const {rnd, rng, bx, by, farSpawn, tryPlace}=ctx;
    for(const [dx,dy] of [[0,-2],[0,2],[-2,0],[2,0]]) tryPlace([[bx+dx,by+dy]]);
    const target=rnd(4,7); let placed=0, attempts=0;
    while(placed<target && attempts<200){ attempts++;
      const len=rnd(2,4), horiz=rng()<0.5;
      const x0=rnd(2,COLS-3), y0=rnd(2,ROWS-3), cells=[];
      for(let i=0;i<len;i++){ const x=horiz?x0+i:x0, y=horiz?y0:y0+i;
        if(Math.hypot(x-bx,y-by)<=6 || !farSpawn(x,y)){ cells.length=0; break; }
        cells.push([x,y]); }
      if(cells.length && tryPlace(cells)) placed++;
    }
  }
  // Two barriers perpendicular to enemy travel, each self-opening 1-2 gates.
  layoutLanes(ctx, features){
    const {rnd, bx, by, tryPlace}=ctx;
    const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
    const edges=(this.mapParams&&this.mapParams.spawnEdges)||[];
    const vertical = edges.includes('left')||edges.includes('right'); // travel is horizontal → vertical walls
    const lines = vertical ? [clamp(bx-7,2,COLS-3), clamp(bx+7,2,COLS-3)]
                           : [clamp(by-6,2,ROWS-3), clamp(by+6,2,ROWS-3)];
    for(const fixed of lines){
      const span = vertical ? ROWS : COLS;
      const gaps = new Set(); const gapN=rnd(1,2);
      for(let g=0; g<gapN; g++){ const gp=rnd(3,span-4); for(let w=-1;w<=1;w++) gaps.add(gp+w); }
      for(let i=1;i<span-1;i++){
        const x=vertical?fixed:i, y=vertical?i:fixed;
        if(gaps.has(i)){ if(!gaps.has(i-1)) features.push([x,y]); continue; }
        if(Math.hypot(x-bx,y-by)<=3) continue;
        tryPlace([[x,y]]);
      }
    }
  }
  // A square rock keep around the base with a few self-opening gates.
  layoutRing(ctx, features){
    const {rnd, bx, by, tryPlace}=ctx;
    const r=rnd(4,5), gateN=rnd(3,4), ring=[];
    for(let d=-r; d<=r; d++){ ring.push([bx+d,by-r]); ring.push([bx+d,by+r]); ring.push([bx-r,by+d]); ring.push([bx+r,by+d]); }
    const gate=new Set();
    for(let g=0; g<gateN; g++){ const gi=rnd(0,ring.length-1); for(let w=-1;w<=1;w++) gate.add((gi+w+ring.length)%ring.length); }
    ring.forEach(([x,y],i)=>{
      if(gate.has(i)){ if(!gate.has((i-1+ring.length)%ring.length)) features.push([x,y]); return; }
      tryPlace([[x,y]]);
    });
  }
  // Staggered wall rows from the spawn side down to the base — a serpentine.
  layoutSnake(ctx, features){
    const {rnd, by, tryPlace}=ctx;
    const rows=rnd(3,4), top=3, bottom=Math.max(top+2, by-3);
    for(let r=0;r<rows;r++){
      const wy=Math.round(top+(bottom-top)*(r+1)/(rows+1));
      const openLen=rnd(6,10);
      const openStart=(r%2===0)?2:(COLS-2-openLen);
      for(let x=2;x<COLS-2;x++){
        if(x>=openStart && x<openStart+openLen){ if(x===openStart) features.push([x,wy]); continue; }
        tryPlace([[x,wy]]);
      }
    }
  }
  // Connected rock blobs (random walks). tryPlace leaves natural bridges.
  layoutBlobs(ctx){
    const {rnd, bx, by, tryPlace, farSpawn}=ctx;
    const blobN=rnd(4,6);
    for(let b=0;b<blobN;b++){
      let x=rnd(4,COLS-5), y=rnd(4,ROWS-5), steps=rnd(10,18);
      for(let s=0;s<steps;s++){
        if(Math.hypot(x-bx,y-by)>5 && farSpawn(x,y)) tryPlace([[x,y]]);
        x=Math.max(2,Math.min(COLS-3,x+rnd(-1,1)));
        y=Math.max(2,Math.min(ROWS-3,y+rnd(-1,1)));
      }
    }
  }
  // Drop choke tiles: prefer the layout's pinch points, then fill on open ground.
  placeChokes(count, features, rnd){
    const bx=this.basePos.x, by=this.basePos.y;
    const okChoke=(x,y)=> x>=2&&y>=2&&x<COLS-2&&y<ROWS-2 &&
      this.terrain[y][x]===0 && this.grid[y][x]===EMPTY && Math.hypot(x-bx,y-by)>3;
    let placed=0;
    for(const [x,y] of features){ if(placed>=count) break;
      if(okChoke(x,y)){ this.terrain[y][x]=1; placed++; } }
    let tries=0;
    while(placed<count && tries<500){ tries++;
      const x=rnd(3,COLS-4), y=rnd(3,ROWS-4);
      if(okChoke(x,y)){ this.terrain[y][x]=1; placed++; }
    }
  }

  resetGame(levelConfig=null){
    const lc=levelConfig||{};
    this.levelWaves       = lc.levelWaves       || WAVES;
    this.availableTowers  = lc.availableTowers   || null;
    this.currentNodeId    = lc.nodeId            || null;
    this.currentEchoReward= lc.echoReward        || 0;
    this.perks    = lc.perks    || {};
    this.modifier = lc.modifier || null;

    // Map layout: campaign nodes carry a deterministic profile + seed so a node
    // always plays the same shape; Quick Play/Endless roll a random profile.
    const profileKey = lc.mapProfile || MAP_PROFILE_KEYS[Math.floor(Math.random()*MAP_PROFILE_KEYS.length)];
    this.mapProfile  = MAP_PROFILES[profileKey] ? profileKey : 'open';
    this.mapParams   = lc.mapParams || MAP_PROFILES[this.mapProfile] || MAP_PROFILES.open;
    this.rng         = mulberry32(lc.mapSeed !== undefined ? lc.mapSeed : (Math.random()*0xffffffff)>>>0);
    this.spawnSet    = spawnsForEdges(this.mapParams.spawnEdges || MAP_PROFILES.open.spawnEdges);
    // Biome palette: theme overrides ground/terrain/grid colours; structures keep
    // their global COL colours. pal is what the renderer reads.
    this.theme       = THEMES[this.mapParams.theme] || THEMES.slate;
    this.pal         = Object.assign({}, COL, this.theme);
    if(this.cameras && this.cameras.main) this.cameras.main.setBackgroundColor(this.theme.bg);

    this.generateMap();
    this.grid = Array.from({length:ROWS},()=>Array(COLS).fill(EMPTY));
    this.towers={}; this.buildings={}; this.enemies=[]; this.shots=[]; this.fields=[]; this.rings=[]; this.gathererPaths={};
    this.unlockedTowers = lc.keepUnlocked ? new Set(lc.keepUnlocked) : new Set(['pulse']);
    const b=this.basePos;
    this.grid[b.y][b.x]=BUILDING;
    this.baseRef={kind:'base',x:b.x,y:b.y,hp:BASE_HP,maxhp:BASE_HP,hitT:0};
    this.buildings[b.x+','+b.y]=this.baseRef;
    this.flux   = lc.startFlux   !== undefined ? lc.startFlux   : CFG.startFlux;
    this.shards = lc.startShards !== undefined ? lc.startShards : CFG.startShards;
    this.researched = lc.keepResearch ? new Set(lc.keepResearch) : new Set();
    this.fluxTick=0; this.waveIdx=0;
    this.inWave=false; this.gameOver=false; this.won=false;
    this.tool="wall"; this.selected=null; this.speed=1; this.lastInterest=0;
    this.spawnQueue=[]; this.spawnTimer=0; this.spawning=false; this.activeSpawns=[];
    this.rapidAssaultTimer=0;
    this.endlessMode=lc.endlessMode||false;
    this.gamePaused=false;
    this.nodeKind=lc.nodeKind||null;
    this.flashes=[]; this.vignetteT=0; this.slowmoT=0;
    this.clearDelay=0; this.pendingCompleteNodeId=null;
    this.streakKills=[]; this.streakShown100=false;
    this.dmgWindow=[]; this.dpsUiT=0;
    this.hover={x:-1,y:-1}; this.panning=false;
    if(this.activePointers) this.activePointers.clear();
    this._touchTap=null; this._pinch=null; this._panLast=null;
    if(this.towers){ for(const t of Object.values(this.towers)){ if(t._chargeSound){ try{ t._chargeSound.stop(); t._chargeSound.destroy(); }catch(e){} } } }
    if(this.humSounds){ this.humSounds.forEach(s=>{ try{ s.stop(); s.destroy(); }catch(e){} }); }
    this.humSounds=[]; this.lastGathererCount=-1;
    if(this.musicSound){ try{ this.musicSound.stop(); this.musicSound.destroy(); }catch(e){} }
    this.musicSound=null; this.musicLevel=0; this._musicPeak=0;
    this.tweens.killAll();
    for(const k in this.emitters) this.emitters[k].killAll();
    this.generateObstacles();
    this.computeDist();
    this.cameras.main.setZoom(1);
    this.cameras.main.centerOn((b.x+0.5)*CELL,(b.y+0.5)*CELL);
    this.staticDirty=true;
    selectTool("wall");
    setMsg("Build defenses, then start the wave. Drag to pan · pinch or wheel to zoom.");
    hideOverlay(); setInGameUIVisible(true); syncUI();
  }

  // ---- pathfinding ----
  walkable(x,y){ return x>=0&&y>=0&&x<COLS&&y<ROWS&&this.grid[y][x]===EMPTY; }
  multiBFS(seeds){
    const d=Array.from({length:ROWS},()=>Array(COLS).fill(Infinity));
    const q=[]; let h=0;
    for(const [x,y] of seeds){ if(x>=0&&y>=0&&x<COLS&&y<ROWS && !isFinite(d[y][x])){ d[y][x]=0; q.push([x,y]); } }
    while(h<q.length){ const [x,y]=q[h++];
      for(const [nx,ny] of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]])
        if(this.walkable(nx,ny)&&d[ny][nx]>d[y][x]+1){ d[ny][nx]=d[y][x]+1; q.push([nx,ny]); }
    }
    return d;
  }
  buildingCells(){ return Object.values(this.buildings).map(b=>[b.x,b.y]); }
  computeDist(){
    this.dist=this.multiBFS(this.buildingCells());
    this.baseDist=this.multiBFS([[this.basePos.x,this.basePos.y]]);
    this.updateGathererPaths();
  }
  updateGathererPaths(){
    this.gathererPaths={};
    for(const key in this.buildings){
      const b=this.buildings[key];
      if(b.kind==='gatherer') this.gathererPaths[key]=this.tracePathToBase(b.x,b.y);
    }
  }
  tracePathToBase(gx,gy){
    const path=[{x:gx*CELL+CELL/2,y:gy*CELL+CELL/2}];
    let x=gx, y=gy;
    for(let steps=0;steps<COLS*ROWS;steps++){
      if(x===this.basePos.x&&y===this.basePos.y) break;
      let best=null, bd=Infinity;
      for(const [nx,ny] of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]]){
        if(nx<0||ny<0||nx>=COLS||ny>=ROWS) continue;
        if(this.baseDist[ny][nx]<bd){ bd=this.baseDist[ny][nx]; best=[nx,ny]; }
      }
      if(!best||!isFinite(bd)) break;
      [x,y]=best;
      path.push({x:x*CELL+CELL/2,y:y*CELL+CELL/2});
    }
    return path;
  }

  placementValid(x,y,isBuilding){
    const prev=this.grid[y][x];
    this.grid[y][x]= isBuilding?BUILDING:WALL;
    const reach=this.multiBFS(SPAWNS.map(s=>[s.x,s.y]));
    const seeds=this.buildingCells(); if(isBuilding) seeds.push([x,y]);
    const fin=(g,cx,cy)=> cx>=0&&cy>=0&&cx<COLS&&cy<ROWS&&isFinite(g[cy][cx]);
    let ok=seeds.every(([bx,by])=>
      [[bx+1,by],[bx-1,by],[bx,by+1],[bx,by-1]].some(([nx,ny])=>fin(reach,nx,ny)));
    if(ok){
      const bd=this.multiBFS(seeds);
      for(const e of this.enemies){
        const cx=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
        const cy=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
        if(!isFinite(bd[cy][cx])){ ok=false; break; }
      }
    }
    this.grid[y][x]=prev;
    return ok;
  }

  // ---- build / sell ----
  tileCost(base,x,y){ const extra=this.perks.roughExtra!==undefined?this.perks.roughExtra:CFG.roughExtra; return base + (this.terrain[y][x]===2?extra:0); }
  onClick(c){
    if(this.gameOver) return;
    const {x,y}=c;
    if(this.tool==='sell'){ this.sellAt(x,y); return; }
    if(this.selected && this.grid[y][x]!==TOWER){
      this.selected=null; document.getElementById('selCard').style.display='none';
    }
    if(this.grid[y][x]===TOWER){ this.selectTower(x,y); return; }
    if(this.grid[y][x]===BUILDING){ return; }
    if(this.tool==='wall'||this.tool==='gather'||TOWERS[this.tool]) this.tryBuild(x,y);
  }
  occupiedByEnemy(x,y){ return this.enemies.some(e=>Math.floor(e.px/CELL)===x&&Math.floor(e.py/CELL)===y); }
  tryBuild(x,y){
    if(this.grid[y][x]!==EMPTY){ warn("Cell occupied."); return; }
    if(this.occupiedByEnemy(x,y)){ warn("An enemy is on that tile."); return; }
    const t=this.tool;
    if(this.availableTowers && !this.availableTowers.includes(t)){ warn("Not available in this act."); return; }
    if(t==='gather'){
      if(this.terrain[y][x]!==3){ warn("Gatherers must be built on a resource node."); return; }
      if(this.flux<CFG.gatherCost){ warn("Not enough Flux."); return; }
      if(!this.placementValid(x,y,true)){ warn("That would wall off a building."); return; }
      this.grid[y][x]=BUILDING;
      this.buildings[x+','+y]={kind:'gatherer',x,y,hp:GATHERER_HP,maxhp:GATHERER_HP,hitT:0};
      this.flux-=CFG.gatherCost; this.computeDist(); setMsg("Gatherer built.");
    } else if(t==='wall'){
      const c=this.tileCost(CFG.wallCost,x,y);
      if(this.flux<c){ warn("Not enough Flux."); return; }
      if(!this.placementValid(x,y,false)){ warn("That would wall off a building."); return; }
      this.grid[y][x]=WALL; this.flux-=c; this.computeDist(); setMsg("Wall placed.");
    } else {
      const def=TOWERS[t], c=this.tileCost(def.cost,x,y);
      if(this.shards<c){ warn("Not enough Shards."); return; }
      if(TOWERS[t] && !this.unlockedTowers.has(t)){ warn("Unlock "+TOWERS[t].name+" in Research first."); return; }
      if(!this.placementValid(x,y,false)){ warn("That would wall off a building."); return; }
      this.grid[y][x]=TOWER;
      const towerData={type:t,x,y,lvl:0,cd:0,lastTargetAngle:-Math.PI/2,...JSON.parse(JSON.stringify(def.base))};
      if(this.perks.fireRateMul && this.perks.fireRateMul!==1) towerData.rate=towerData.rate*this.perks.fireRateMul;
      towerData.baseRate=towerData.rate;
      this.towers[x+','+y]=towerData;
      this.shards-=c; this.computeDist(); setMsg(def.name+" placed.");
    }
    playUI('place');
    this.staticDirty=true; syncUI();
  }
  sellAt(x,y){
    const key=x+','+y, cell=this.grid[y][x];
    const sr=this.perks.sellRefund!==undefined?this.perks.sellRefund:CFG.sellRefund;
    if(cell===WALL){
      this.flux+=Math.floor(CFG.wallCost*sr); this.grid[y][x]=EMPTY; this.computeDist(); setMsg("Wall removed.");
    } else if(cell===TOWER){
      const t=this.towers[key];
      if(t._chargeSound){ try{ t._chargeSound.stop(); t._chargeSound.destroy(); }catch(e){} }
      const shardSpent=TOWERS[t.type].cost+TOWERS[t.type].up.slice(0,t.lvl).reduce((a,u)=>a+u.cost,0);
      this.shards+=Math.floor(shardSpent*sr);
      delete this.towers[key]; this.grid[y][x]=EMPTY; this.computeDist(); setMsg("Tower sold."); playUI('sell');
    } else if(cell===BUILDING){
      const b=this.buildings[key];
      if(b.kind==='base'){ warn("You can't remove the stronghold."); return; }
      this.flux+=Math.floor(CFG.gatherCost*sr);
      delete this.buildings[key]; this.grid[y][x]=EMPTY; this.computeDist(); setMsg("Gatherer removed.");
    } else return;
    this.selected=null; document.getElementById('selCard').style.display='none';
    this.staticDirty=true; syncUI();
  }
  selectTower(x,y){
    const t=this.towers[x+','+y]; if(!t) return;
    this.selected=t; this.tool=null;
    document.querySelectorAll('[data-tool]').forEach(el=>el.classList.remove('sel'));
    renderSelPanel();
  }
  upgradeSel(){} // superseded by applyUpgrade
  unlockTower(type){
    const def=TOWERS[type]; if(!def||!def.unlockCost) return;
    if(this.unlockedTowers.has(type)){ return; }
    if(this.flux<def.unlockCost){ warn("Not enough Flux to unlock "+def.name+"."); return; }
    this.flux-=def.unlockCost; this.unlockedTowers.add(type);
    setMsg(def.name+" unlocked."); playUI('unlock'); syncUI();
  }
  applyUpgrade(x,y,newType,upgradeCost,upgradeFluxCost=0){
    if(this.shards<upgradeCost){ warn("Not enough Shards."); return; }
    if(upgradeFluxCost>0 && this.flux<upgradeFluxCost){ warn("Not enough Flux."); return; }
    const t=this.towers[x+','+y]; if(!t) return;
    this.shards-=upgradeCost;
    if(upgradeFluxCost>0) this.flux-=upgradeFluxCost;
    const newBase=JSON.parse(JSON.stringify(TOWERS[newType].base));
    this.towers[x+','+y]={type:newType,x,y,lvl:0,cd:0,lastTargetAngle:-Math.PI/2,...newBase,baseRate:newBase.rate};
    this.staticDirty=true;
    setMsg(TOWERS[newType].name+" deployed."); playUI('evolve'); syncUI();
  }
  research(type, researchCost){
    if(this.researched.has(type)){ return; }
    if(this.flux<researchCost){ warn("Not enough Flux to research."); return; }
    this.flux-=researchCost; this.researched.add(type);
    setMsg(TOWERS[type].name+" researched."); playUI('research'); syncUI();
  }

  // ---- juice ----
  popIn(e){ e.sc=0; this.tweens.add({targets:e, sc:1, duration:260, ease:'Back.easeOut'}); }
  getEmitter(color){
    if(!this.emitters[color]) this.emitters[color]=this.add.particles(0,0,'px',{
      lifespan:{min:350,max:600}, speed:{min:60,max:220}, angle:{min:0,max:360},
      scale:{start:1.5,end:0}, alpha:{start:0.9,end:0}, tint:color, emitting:false
    }).setDepth(4);
    return this.emitters[color];
  }
  deathFx(e){
    const d=ENEMY[e.type];
    const n = e.type==='colossus'?60 : e.type==='brute'?32 : e.type==='tank'?22 : e.type==='swarm'?8 : 12;
    this.getEmitter(d.color).explode(n, e.px, e.py);
    this.rings.push({x:e.px,y:e.py,r:e.r,maxr:e.r*4.5,life:0.45,max:0.45,c:d.color});
    if(e.type==='colossus'){
      this.cameras.main.shake(220, 0.012);
      this.screenFlash(0xffdd44, 0.28, 0.55);
    } else if(e.type==='tank'||e.type==='brute'){
      this.cameras.main.shake(110, 0.005);
      this.screenFlash(0xffffff, 0.10, 0.25);
    }
    let fontSize='13px', textColor='#4e8fe8', rise=28, spread=14;
    if(e.type==='colossus'){ fontSize='22px'; textColor='#ffd700'; rise=42; spread=22; }
    else if(e.type==='brute'||e.type==='tank'){ fontSize='17px'; textColor='#ffffff'; rise=35; spread=18; }
    const lbl=this.add.text(e.px, e.py-e.r-4, '+'+e.reward+'◆',
      {fontSize,fontFamily:'-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
       color:textColor,stroke:'#20242b',strokeThickness:3})
      .setDepth(6).setOrigin(0.5,1);
    const angle=Math.random()*Math.PI*2, dist=rise+Math.random()*spread;
    this.tweens.add({targets:lbl,x:lbl.x+Math.cos(angle)*dist,y:lbl.y+Math.sin(angle)*dist,
      alpha:0,duration:850,ease:'Quad.easeOut',onComplete:()=>lbl.destroy()});
  }
  fluxTickFx(){
    const show=(wx,wy,amount)=>{
      const lbl=this.add.text(wx,wy-CELL*0.52,'+'+amount+'⬡',
        {fontSize:'13px',fontFamily:'-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
         color:'#f0c428',stroke:'#20242b',strokeThickness:3})
        .setDepth(6).setOrigin(0.5,1);
      this.tweens.add({targets:lbl,y:lbl.y-28,alpha:0,duration:850,ease:'Quad.easeOut',
        onComplete:()=>lbl.destroy()});
    };
    show(this.baseRef.x*CELL+CELL/2, this.baseRef.y*CELL+CELL/2, CFG.fluxTickRate);
    for(const key in this.buildings){
      const b=this.buildings[key];
      if(b.kind==='gatherer') show(b.x*CELL+CELL/2, b.y*CELL+CELL/2, CFG.gathererFluxBonus);
    }
  }

  screenFlash(color, alpha, duration){
    this.flashes.push({color, alpha, life:duration, max:duration});
  }
  showWaveTitle(text, color='#ffffff'){
    const cam=this.cameras.main, z=cam.zoom||1;
    const lbl=this.add.text(cam.width/2, cam.height/2, text, {
      fontSize:'64px', fontStyle:'bold',
      fontFamily:'-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      color, stroke:'#000000', strokeThickness:7,
    }).setScrollFactor(0).setDepth(8).setOrigin(0.5,0.5).setScale(1.6/z).setAlpha(0);
    this.tweens.add({targets:lbl, scale:1.0/z, alpha:1, duration:180, ease:'Back.easeOut',
      onComplete:()=>{ this.tweens.add({targets:lbl, alpha:0, delay:700, duration:350,
        ease:'Quad.easeIn', onComplete:()=>lbl.destroy()}); }});
  }

  // ---- waves ----
  startWave(){
    if(this.inWave||this.gameOver||this.waveIdx>=this.levelWaves.length) return;
    // Draw from this node's active spawn edges (a subset of SPAWNS) so some
    // levels are one-sided assaults and others full surrounds.
    const pool=(this.spawnSet&&this.spawnSet.length)?this.spawnSet:SPAWNS;
    const shuffled=Phaser.Utils.Array.Shuffle(pool.slice());
    const k=Math.min(Phaser.Math.Between(2,4), shuffled.length);
    this.activeSpawns=shuffled.slice(0,k);
    this.spawnQueue=[];
    const isLastWave=!this.endlessMode&&this.waveIdx===this.levelWaves.length-1;
    const isEndlessSurge=this.endlessMode&&(this.waveIdx+1)%10===0;
    // Boss/elite nodes already ship a bespoke climactic roster — don't double those.
    const isFinaleSurge=(isLastWave&&this.nodeKind!=='boss'&&this.nodeKind!=='elite')||isEndlessSurge;
    const finaleMul=isFinaleSurge?WAVE_SCALING.finaleMul:1;
    // Spawn density ramps up with progress and compresses further on finale/surge waves,
    // so late waves pour in fast enough to overwhelm the towers.
    const frac=Math.min(1,this.waveFrac(this.waveIdx));
    const gapMul=(1-WAVE_SCALING.spawnRamp*Math.pow(frac,WAVE_SCALING.spawnCurve))
                 *(isFinaleSurge?WAVE_SCALING.finaleGap:1);
    // Hard headcount cap (perf/visual) — scale every group down proportionally if exceeded.
    let rawTotal=0; this.levelWaves[this.waveIdx].forEach(g=>rawTotal+=Math.round(g.n*finaleMul));
    const capMul=rawTotal>WAVE_SCALING.maxEnemies?WAVE_SCALING.maxEnemies/rawTotal:1;
    this.levelWaves[this.waveIdx].forEach(g=>{ let t=(g.delay||0);
      const count=Math.max(1,Math.round(g.n*finaleMul*capMul));
      for(let i=0;i<count;i++){ const s=this.activeSpawns[Phaser.Math.Between(0,this.activeSpawns.length-1)];
        this.spawnQueue.push({t,type:g.t,sx:s.x,sy:s.y}); t+=g.gap*gapMul; } });
    this.spawnQueue.sort((a,b)=>a.t-b.t);
    this.spawnTimer=0; this.spawning=true; this.inWave=true; this.fluxTick=0;
    setMsg("Wave "+(this.waveIdx+1)+" inbound from "+this.activeSpawns.length+" directions."); syncUI();
    if(isLastWave && this.nodeKind==='boss'){
      this.screenFlash(0xff2200, 0.18, 0.45);
      this.cameras.main.shake(280, 0.008);
      this.showWaveTitle('BOSS INCOMING', '#ff4444');
      this.slowmoT=0.35;
    } else if(isEndlessSurge){
      this.screenFlash(0xff5500, 0.14, 0.4);
      this.cameras.main.shake(220, 0.006);
      this.showWaveTitle('SURGE WAVE', '#ff9944');
    } else if(isLastWave){
      this.showWaveTitle('FINAL WAVE', '#ff9944');
    } else {
      this.showWaveTitle('WAVE '+(this.waveIdx+1), '#ffffff');
    }
  }
  // Progress through the level, 0..1 for finite levels. In endless it keeps climbing
  // past 1 (waveIdx/9) so enemies keep getting tougher and never reset.
  waveFrac(waveIdx){
    if(this.endlessMode)                return waveIdx / 9;
    if(this.levelWaves.length > 1)      return waveIdx / (this.levelWaves.length - 1);
    return 0;
  }
  waveScale(waveIdx){
    const frac = this.waveFrac(waveIdx);
    return { hpMul: 1 + (WAVE_SCALING.hpPeak - 1) * Math.pow(frac, WAVE_SCALING.hpCurve) };
  }
  spawnEnemy(type,sx,sy){
    const d=ENEMY[type];
    const modArmor = (this.modifier && this.modifier.id==='hardened') ? 3 : 0;
    const modHpMul = (this.modifier && this.modifier.id==='reinforced') ? 1.3 : 1.0;
    const ws = this.waveScale(this.waveIdx);
    const hp = Math.round(d.hp * modHpMul * ws.hpMul);
    const e={type,px:sx*CELL+CELL/2,py:sy*CELL+CELL/2,
      hp,maxhp:hp,speed:d.speed,armor:d.armor+modArmor,reward:d.reward+(this.perks.shardMagnet||0),r:d.r,
      slowT:0,slowMul:1,rootT:0,burnT:0,burnDps:0,conductMul:1,split:d.split||0,sc:0,hitT:0,
      atk:d.atk,atkInt:d.atkInt,atkCd:0,
      ignoresRough:d.ignoresRough||false,
      rangedAtk:d.rangedAtk||false,rangedRange:d.rangedRange||0,
      rangedDmg:d.rangedDmg||0,rangedInt:d.rangedInt||0,rangedCd:0};
    this.enemies.push(e); this.popIn(e);
  }
  endWave(){
    this.inWave=false; this.spawning=false; this.activeSpawns=[];
    const iCap=this.perks.interestCap!==undefined?this.perks.interestCap:CFG.interestCap;
    const wBonus=this.perks.waveShardsBonus!==undefined?this.perks.waveShardsBonus:CFG.waveShardBonus;
    const surgedBonus=(this.modifier&&this.modifier.id==='surge')?Math.round(wBonus*1.6):wBonus;
    this.lastInterest=Math.min(Math.floor(this.flux*CFG.interestRate),iCap);
    this.flux+=this.lastInterest;
    this.shards+=surgedBonus;
    const healRate=this.perks.waveHeal!==undefined?this.perks.waveHeal:0.10;
    for(const key in this.buildings){
      const b=this.buildings[key];
      b.hp=Math.min(b.maxhp, Math.floor(b.hp+b.maxhp*healRate));
    }
    if(this.modifier&&this.modifier.id==='rapidAssault'&&this.waveIdx<this.levelWaves.length){
      this.rapidAssaultTimer=8;
    }
    this.waveIdx++;
    if(this.endlessMode){
      const progress=Math.min(1.0,this.waveIdx/10);
      this.levelWaves.push(Campaign._buildCombatWave(ACT_CONFIG[3],this.waveIdx,progress,null));
      if(this.waveIdx>(Campaign.meta.bestEndlessWave||0)){
        Campaign.meta.bestEndlessWave=this.waveIdx; Campaign.saveMeta();
      }
      const rapidMsg=this.rapidAssaultTimer>0?' Next wave in 8s!':'';
      setMsg("Wave cleared. +"+this.lastInterest+" ⬡ interest, +"+surgedBonus+" ◆. Buildings repaired."+rapidMsg);
      syncUI(); return;
    }
    if(this.waveIdx>=this.levelWaves.length){
      this.won=true; this.gameOver=true;
      this.screenFlash(0xffffff, 0.25, 0.5);
      this.showWaveTitle('WAVE CLEARED', '#ffd700');
      if(this.currentNodeId){
        this.pendingCompleteNodeId=this.currentNodeId; this.currentNodeId=null;
        this.clearDelay=0.85;
      } else {
        showOverlay("Held.","All "+this.levelWaves.length+" waves repelled.",
          "Main Menu",false,()=>showMainMenu());
      }
    } else {
      const rapidMsg=this.rapidAssaultTimer>0?' Next wave in 8s!':'';
      setMsg("Wave cleared. +"+this.lastInterest+" ⬡ interest, +"+surgedBonus+" ◆. Buildings repaired. Reinforce, then continue."+rapidMsg);
    }
    syncUI();
  }

  // ---- simulation ----
  step(dt){
    if(this.gameOver){ this.decay(dt); return; }
    if(this.gamePaused) return;
    this.dpsUiT+=dt;
    if(this.dpsUiT>=0.25){ this.dpsUiT=0;
      const el=document.getElementById('sDps'); if(el) el.textContent=this.getDPS(); }
    if(this.spawning){
      this.spawnTimer+=dt;
      while(this.spawnQueue.length && this.spawnQueue[0].t<=this.spawnTimer){
        const s=this.spawnQueue.shift(); this.spawnEnemy(s.type,s.sx,s.sy); }
      if(!this.spawnQueue.length) this.spawning=false;
    }
    if(this.inWave){
      this.fluxTick+=dt;
      if(this.fluxTick>=CFG.fluxTickInterval){
        this.fluxTick-=CFG.fluxTickInterval;
        const gatherers=Object.values(this.buildings).filter(b=>b.kind==='gatherer').length;
        const latticeBonus=Object.values(this.towers).reduce((s,t)=>(t.fluxBonus?s+t.fluxBonus:s),0);
        const gathererMul=(this.modifier&&this.modifier.id==='interference')?0.5:1.0;
        this.flux+=CFG.fluxTickRate+gatherers*CFG.gathererFluxBonus*gathererMul+latticeBonus;
        this.fluxTickFx();
      }
    }
    if(this.rapidAssaultTimer>0&&!this.inWave){
      this.rapidAssaultTimer-=dt;
      if(this.rapidAssaultTimer<=0){ this.rapidAssaultTimer=0; this.startWave(); }
    }
    for(const k in this.buildings){ const b=this.buildings[k]; if(b.hitT>0) b.hitT-=dt; }

    // Colossus ranged attack pass (before movement)
    for(const e of this.enemies){
      if(!e.rangedAtk||e.dead) continue;
      e.rangedCd-=dt; if(e.rangedCd>0) continue;
      const rr=e.rangedRange*CELL; let target=null, bestD=Infinity;
      for(const key in this.buildings){
        const b=this.buildings[key];
        const d=Math.hypot(b.x*CELL+CELL/2-e.px,b.y*CELL+CELL/2-e.py);
        if(d<=rr&&d<bestD){ bestD=d; target=b; }
      }
      if(target){ target.hp-=e.rangedDmg; e.rangedCd=e.rangedInt; target.hitT=BHIT_T;
        this.shots.push({x1:e.px,y1:e.py,x2:target.x*CELL+CELL/2,y2:target.y*CELL+CELL/2,life:0.18,max:0.18,c:0xff4400,w:4});
        this.onBuildingDmg(target); }
    }

    for(const e of this.enemies){
      if(e.slowT>0){ e.slowT-=dt; if(e.slowT<=0) e.slowMul=1; }
      if(e.rootT>0){ e.rootT-=dt; }
      if(e.hitT>0) e.hitT-=dt;
      if(e.atkCd>0) e.atkCd-=dt;
      if(e.burnT>0 && !e.dead){ e.burnT-=dt; this.damage(e,e.burnDps*dt); }
      if(e.rootT>0) continue; // rooted — skip movement
      const cx=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
      const cy=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
      let bd=Infinity, bx=-1, by=-1;
      for(const [nx,ny] of [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]]){
        if(nx<0||ny<0||nx>=COLS||ny>=ROWS) continue;
        if(this.dist[ny][nx]<bd){ bd=this.dist[ny][nx]; bx=nx; by=ny; }
      }
      if(bx<0||!isFinite(bd)) continue;
      if(this.grid[by][bx]===BUILDING){
        const b=this.buildings[bx+','+by];
        if(b && e.atkCd<=0){ b.hp-=e.atk; e.atkCd=e.atkInt; b.hitT=BHIT_T; this.onBuildingDmg(b); }
        continue;
      }
      const tx=bx*CELL+CELL/2, ty=by*CELL+CELL/2;
      const rough=(this.terrain[cy][cx]===2&&!e.ignoresRough)?CFG.roughSlow:1;
      const sp=e.speed*e.slowMul*rough*CELL*dt;
      const dx=tx-e.px, dy=ty-e.py, d=Math.hypot(dx,dy);
      if(d<=sp){ e.px=tx; e.py=ty; } else { e.px+=dx/d*sp; e.py+=dy/d*sp; }
    }

    // Conductor bonus: rooted enemies within a conductor's range take extra damage
    const conductors=Object.values(this.towers).filter(t=>t.type==='conductor');
    for(const e of this.enemies){
      e.conductMul=1;
      if(e.rootT>0&&conductors.length>0){
        for(const ct of conductors){
          const cr=ct.range*(this.terrain[ct.y][ct.x]===1?CFG.chokeRange:1)*CELL;
          if(Math.hypot(e.px-(ct.x*CELL+CELL/2),e.py-(ct.y*CELL+CELL/2))<=cr){
            e.conductMul=ct.conductBonus||1.5; break; }
        }
      }
    }

    for(const key in this.towers){
      const t=this.towers[key]; t.cd-=dt;
      // Lattice/resonance/matrix fire-rate aura
      if(t.baseRate&&t.baseRate<900){
        let auraBonus=0;
        for(const lt of Object.values(this.towers)){
          if(lt.aura&&lt!==t&&Math.hypot(lt.x-t.x,lt.y-t.y)<=lt.range) auraBonus+=lt.aura;
        }
        t.rate=auraBonus>0?t.baseRate/(1+auraBonus):t.baseRate;
      }
      const range=t.range*(this.terrain[t.y][t.x]===1?CFG.chokeRange:1)*CELL;
      const tcx=t.x*CELL+CELL/2, tcy=t.y*CELL+CELL/2;

      // AoE slow: field + cryo
      if(t.type==='field'||t.type==='cryo'){
        if(t.cd<=0){ let hit=false;
          for(const e of this.enemies){ if(e.dead) continue;
            if(Math.hypot(e.px-tcx,e.py-tcy)<=range){
              this.damage(e,t.dmg); e.slowMul=Math.min(e.slowMul,t.slow); e.slowT=t.slowDur; hit=true; } }
          if(hit){ this.fields.push({x:tcx,y:tcy,r:range,life:0.35,max:0.35,c:TOWERS[t.type].color,maxA:0.20});
            this.playFx('sfx_field',{volume:0.25,detune:Math.random()*160-80,...this.spatial(tcx,tcy)});
            t.cd=t.rate; } }
        continue;
      }

      // Scattergun: fires at up to 3 nearest enemies at once
      if(t.type==='scattergun'){
        if(t.cd<=0){
          const inRange=[];
          for(const e of this.enemies){ if(e.dead) continue;
            if(Math.hypot(e.px-tcx,e.py-tcy)<=range){
              const ex=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
              const ey=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
              inRange.push({e,d:this.dist[ey][ex]}); } }
          inRange.sort((a,b)=>a.d-b.d);
          if(inRange.length>0){
            const ss=this.shotStyle(t.dmg);
            for(let i=0;i<Math.min(t.spread||3,inRange.length);i++){
              const tgt=inRange[i].e; this.damage(tgt,t.dmg);
              this.shots.push({x1:tcx,y1:tcy,x2:tgt.px,y2:tgt.py,life:ss.life,max:ss.life,c:TOWERS.scattergun.color,w:ss.w});
              this.impactRing(tgt.px,tgt.py,t.dmg,TOWERS.scattergun.color); }
            t.lastTargetAngle=Math.atan2(inRange[0].e.py-tcy,inRange[0].e.px-tcx); t.cd=t.rate;
            this.playFx('sfx_pulse',{volume:0.14,detuneJitter:120,highpass:900,count:3,interval:0.03,compress:true}); }
        }
        continue;
      }

      // Tesla: primary target + chain lightning to nearby enemies
      if(t.type==='tesla'){
        if(t.cd<=0){ let tgt=null,tb=Infinity;
          for(const e of this.enemies){ if(e.dead) continue;
            if(Math.hypot(e.px-tcx,e.py-tcy)<=range){
              const ex=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
              const ey=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
              if(this.dist[ey][ex]<tb){ tb=this.dist[ey][ex]; tgt=e; } } }
          if(tgt){
            t.lastTargetAngle=Math.atan2(tgt.py-tcy,tgt.px-tcx);
            this.damage(tgt,t.dmg);
            const ss=this.shotStyle(t.dmg);
            this.shots.push({x1:tcx,y1:tcy,x2:tgt.px,y2:tgt.py,life:ss.life,max:ss.life,c:TOWERS.tesla.color,w:ss.w});
            this.impactRing(tgt.px,tgt.py,t.dmg,TOWERS.tesla.color);
            const chainR=(t.chainRange||1.8)*CELL;
            const chains=this.enemies.filter(e=>!e.dead&&e!==tgt&&Math.hypot(e.px-tgt.px,e.py-tgt.py)<=chainR)
              .sort((a,b)=>Math.hypot(a.px-tgt.px,a.py-tgt.py)-Math.hypot(b.px-tgt.px,b.py-tgt.py))
              .slice(0,t.chainCount||2);
            for(const ce of chains){
              const cdmg=Math.floor(t.dmg*0.55); this.damage(ce,cdmg);
              const cs=this.shotStyle(cdmg);
              this.shots.push({x1:tgt.px,y1:tgt.py,x2:ce.px,y2:ce.py,life:cs.life,max:cs.life,c:TOWERS.tesla.color,w:cs.w}); }
            // bright electric crackle — extra zap per chained target
            this.playFx('sfx_pulse',{volume:0.15,detune:600,detuneJitter:150,highpass:2200,count:1+Math.min(chains.length,2),interval:0.035});
            t.cd=t.rate; }
        }
        continue;
      }

      // Pierce: shot passes through all enemies along the trajectory
      if(t.type==='pierce'){
        if(t.cd<=0){ let tgt=null,tb=Infinity;
          for(const e of this.enemies){ if(e.dead) continue;
            if(Math.hypot(e.px-tcx,e.py-tcy)<=range){
              const ex=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
              const ey=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
              if(this.dist[ey][ex]<tb){ tb=this.dist[ey][ex]; tgt=e; } } }
          if(tgt){
            t.lastTargetAngle=Math.atan2(tgt.py-tcy,tgt.px-tcx);
            const dx=tgt.px-tcx, dy=tgt.py-tcy, len=Math.hypot(dx,dy);
            const ndx=dx/len, ndy=dy/len;
            for(const e of this.enemies){ if(e.dead) continue;
              const ex=e.px-tcx, ey=e.py-tcy;
              const dot=ex*ndx+ey*ndy;
              if(dot<0||dot>range) continue;
              if(Math.abs(ex*ndy-ey*ndx)<CELL*0.55) this.damage(e,t.dmg); }
            const ss=this.shotStyle(t.dmg);
            this.shots.push({x1:tcx,y1:tcy,x2:tcx+ndx*range,y2:tcy+ndy*range,life:ss.life,max:ss.life,c:TOWERS.pierce.color,w:ss.w});
            this.impactRing(tgt.px,tgt.py,t.dmg,TOWERS.pierce.color);
            // sharp piercing lance — brighter and thinner than Siege's heavy boom
            this.playFx('sfx_lance',{volume:0.34,detune:150,detuneJitter:90,highpass:400});
            t.cd=t.rate; }
        }
        continue;
      }

      // Mortar: splash damage around nearest target
      if(t.type==='mortar'||t.type==='napalm'||t.type==='cluster'){
        if(t.cd<=0){ let tgt=null,tb=Infinity;
          for(const e of this.enemies){ if(e.dead) continue;
            if(Math.hypot(e.px-tcx,e.py-tcy)<=range){
              const ex=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
              const ey=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
              if(this.dist[ey][ex]<tb){ tb=this.dist[ey][ex]; tgt=e; } } }
          if(tgt){
            const splashR=(t.splashR||1.2)*CELL;
            for(const e of this.enemies){ if(e.dead) continue;
              if(Math.hypot(e.px-tgt.px,e.py-tgt.py)<=splashR){
                this.damage(e,t.dmg);
                if(t.burnDps){ e.burnT=t.burnDur||3.0; e.burnDps=t.burnDps; }
              }
            }
            // Cluster sub-munitions: scatter to nearby enemies after main blast
            if(t.type==='cluster'&&t.subCount){
              const subDmg=Math.floor(t.dmg*0.5);
              const subR=2.5*CELL;
              const subTargets=this.enemies
                .filter(e=>!e.dead&&Math.hypot(e.px-tgt.px,e.py-tgt.py)<=subR)
                .sort((a,b)=>Math.hypot(a.px-tgt.px,a.py-tgt.py)-Math.hypot(b.px-tgt.px,b.py-tgt.py))
                .slice(0,t.subCount);
              for(const se of subTargets){
                this.damage(se,subDmg);
                const ss2=this.shotStyle(subDmg);
                this.shots.push({x1:tgt.px,y1:tgt.py,x2:se.px,y2:se.py,life:ss2.life,max:ss2.life,c:0xff9040,w:ss2.w});
              }
            }
            const ss=this.shotStyle(t.dmg);
            const fcol=t.type==='napalm'?0xff5010:t.type==='cluster'?0xff7030:0xff6020;
            const fmaxA=t.type==='napalm'?0.32:0.25;
            this.shots.push({x1:tcx,y1:tcy,x2:tgt.px,y2:tgt.py,life:ss.life,max:ss.life,c:TOWERS[t.type].color,w:ss.w});
            this.fields.push({x:tgt.px,y:tgt.py,r:splashR,life:0.35,max:0.35,c:fcol,maxA:fmaxA});
            const sp=this.spatial(tcx,tcy);
            this.playFx('sfx_mortarcharge',{volume:0.10,detune:Math.random()*60-30,...sp});
            if(t.type==='napalm'){
              this.playFx('sfx_mortarfire',{volume:0.28,detune:-700,detuneJitter:60,distortion:0.4,...sp});
            } else if(t.type==='cluster'){
              this.playFx('sfx_mortarfire',{volume:0.30,detune:-700,detuneJitter:80,count:4,interval:0.045,...sp});
            } else {
              this.playFx('sfx_mortarfire',{volume:0.40,detune:Math.random()*80-40,...sp});
            }
            t.cd=t.rate; } }
        continue;
      }

      // Barrier: root enemies in range up to a fixed HP-mass budget (rootCap).
      // Enemy "mass" is its intrinsic base HP, so it can hold a swarm of small
      // enemies or only a single big one — not the whole screen at once.
      if(t.type==='barrier'||t.type==='cage'||t.type==='conductor'){
        if(t.cd<=0){ let hit=false;
          // Gather in-range enemies, lightest first, so the budget covers as many
          // small threats as possible before a heavy one soaks it all up.
          const inRange=[];
          for(const e of this.enemies){ if(e.dead) continue;
            if(Math.hypot(e.px-tcx,e.py-tcy)<=range) inRange.push(e); }
          inRange.sort((a,b)=>(ENEMY[a.type].hp)-(ENEMY[b.type].hp));
          let budget=t.rootCap||350;
          for(const e of inRange){
            const mass=ENEMY[e.type].hp;
            if(mass>budget) break; // can't fit this one (or anything heavier)
            budget-=mass;
            this.damage(e,t.dmg); e.rootT=t.rootDur||1.5; hit=true; }
          if(hit){ this.fields.push({x:tcx,y:tcy,r:range,life:0.3,max:0.3,c:TOWERS[t.type].color,maxA:0.22});
            this.playFx('sfx_barrier',{volume:0.25,detune:Math.random()*100-50,...this.spatial(tcx,tcy)});
            t.cd=t.rate; } }
        continue;
      }

      // Lattice: passive aura, never fires
      if(t.type==='lattice'||t.type==='resonance'||t.type==='matrix') continue;

      // Default single-target: pulse, rapidpulse, lance, siege, void, singularity, entropy
      if(t.cd<=0){ let tgt=null,tb=Infinity;
        for(const e of this.enemies){ if(e.dead) continue;
          if(Math.hypot(e.px-tcx,e.py-tcy)<=range){
            const ex=Phaser.Math.Clamp(Math.floor(e.px/CELL),0,COLS-1);
            const ey=Phaser.Math.Clamp(Math.floor(e.py/CELL),0,ROWS-1);
            if(this.dist[ey][ex]<tb){ tb=this.dist[ey][ex]; tgt=e; } } }
        if(tgt){ t.lastTargetAngle=Math.atan2(tgt.py-tcy,tgt.px-tcx); this.damage(tgt,t.dmg);
          if(t.type==='entropy') tgt.armor=Math.max(0,tgt.armor-2);
          const ss=this.shotStyle(t.dmg);
          this.shots.push({x1:tcx,y1:tcy,x2:tgt.px,y2:tgt.py,life:ss.life,max:ss.life,
            c:TOWERS[t.type].color,w:ss.w});
          this.impactRing(tgt.px,tgt.py,t.dmg,TOWERS[t.type].color);
          const sp=this.spatial(tcx,tcy);
          if(t.type==='pulse')           this.playFx('sfx_pulse',{volume:0.15,detune:Math.random()*200-100,...sp});
          else if(t.type==='rapidpulse') this.playFx('sfx_pulse',{volume:0.15,detuneJitter:100,highpass:900,compress:true,...sp});
          if(t.type==='lance')      this.playFx('sfx_lance',{volume:0.35,detune:Math.random()*120-60,...sp});
          else if(t.type==='siege') this.playFx('sfx_lance',{volume:0.42,detune:-700,detuneJitter:60,...sp});
          if(t.type==='void'||t.type==='singularity'||t.type==='entropy'){
            if(t._chargeSound){ try{ t._chargeSound.stop(); t._chargeSound.destroy(); }catch(e){} t._chargeSound=null; }
            if(t.type==='void') this.playFx('sfx_voidfire',{volume:0.35,detune:Math.random()*100-50,...sp});
            else this.playFx('sfx_voidfire',{volume:0.34,detune:(t.type==='singularity'?-250:-120),detuneJitter:50,distortion:0.25,...sp});
          }
          t.cd=t.rate;
          if(t.type==='void'||t.type==='singularity'||t.type==='entropy'){
            const cs=this.sound.add('sfx_voidcharge',{volume:0.12*sp.gain,detune:Math.random()*80-40}); cs.play();
            cs._baseVol=0.12; try{ cs.setPan(sp.pan); }catch(e){} t._chargeSound=cs;
          }
        } }
    }

    const born=[];
    for(const e of this.enemies){
      if(e.dead && e.hp<=0){
        this.deathFx(e);
        if(e.split>0){ const d=ENEMY.swarm;
          for(let i=0;i<2;i++){ const c={type:'swarm',px:e.px+(i?6:-6),py:e.py+(i?6:-6),
            hp:d.hp*0.4,maxhp:d.hp*0.4,speed:d.speed*1.25,armor:0,reward:1,r:d.r*0.7,
            slowT:0,slowMul:1,rootT:0,burnT:0,burnDps:0,conductMul:1,split:0,sc:0,hitT:0,atk:d.atk,atkInt:d.atkInt,atkCd:0};
            born.push(c); this.popIn(c); } }
      }
    }
    this.enemies=this.enemies.filter(e=>!e.dead).concat(born);
    this.decay(dt);
    if(this.inWave && !this.spawning && !this.enemies.length) this.endWave();
  }
  onBuildingDmg(b){
    if(b.kind==='base'&&b.hp>0){
      this.sound.play('sfx_basehit',{volume:0.50,detune:Math.random()*40-20});
      this.vignetteT=0.5;
      this.screenFlash(0xff0000, 0.18, 0.28);
    }
    if(b.hp<=0){
      if(b.kind==='base'){ b.hp=0; this.gameOver=true;
        this.cameras.main.shake(300,0.01);
        if(this.currentNodeId){ Campaign.failRun(); }
        else if(this.endlessMode){
          showOverlay("Overrun.",
            "Survived "+this.waveIdx+" wave"+(this.waveIdx===1?'':'s')+" in Endless mode.",
            "Main Menu",false,()=>showMainMenu());
        }
        else showOverlay("Overrun.","The stronghold fell on wave "+(this.waveIdx+1)+".",
          "Main Menu",false,()=>showMainMenu()); }
      else { delete this.buildings[b.x+','+b.y]; this.grid[b.y][b.x]=EMPTY;
        this.computeDist(); this.staticDirty=true; setMsg("A gatherer was destroyed."); }
    }
  }
  decay(dt){
    this.shots.forEach(s=>s.life-=dt); this.shots=this.shots.filter(s=>s.life>0);
    this.fields.forEach(f=>f.life-=dt); this.fields=this.fields.filter(f=>f.life>0);
    this.rings.forEach(p=>p.life-=dt); this.rings=this.rings.filter(p=>p.life>0);
    this.flashes.forEach(f=>f.life-=dt); this.flashes=this.flashes.filter(f=>f.life>0);
    if(this.vignetteT>0) this.vignetteT=Math.max(0,this.vignetteT-dt);
  }
  recordDamage(amount){ this.dmgWindow.push({t:performance.now(),a:amount}); }
  getDPS(){
    const cutoff=performance.now()-1500;   // 1.5s trailing window
    while(this.dmgWindow.length && this.dmgWindow[0].t<cutoff) this.dmgWindow.shift();
    let sum=0; for(const d of this.dmgWindow) sum+=d.a;
    return Math.round(sum/1.5);
  }
  damage(e,dmg){
    const effectiveArmor=Math.max(0,e.armor-(this.perks.armorPen||0));
    const real=Math.max(1,Math.floor((dmg-effectiveArmor)*(e.conductMul||1))); e.hp-=real; e.hitT=HIT_T;
    this.recordDamage(real);
    if(e.hp<=0 && !e.dead){
      e.dead=true;
      const bonus=this.perks.scavenger&&(e.hp+real)<=e.maxhp*0.25 ? Math.ceil(e.reward*0.5) : 0;
      this.shards+=e.reward+bonus;
      const now=performance.now();
      this.streakKills.push(now);
      this.streakKills=this.streakKills.filter(t=>now-t<=5000);
      if(this.streakKills.length<100) this.streakShown100=false;
      if(this.streakKills.length>=100&&!this.streakShown100){
        this.streakShown100=true;
        this.showWaveTitle('ANNIHILATION', '#ffd700');
        this.screenFlash(0xffd700, 0.20, 0.5);
      }
      if(e.type==='tank'||e.type==='colossus')
        this.sound.play('sfx_death_tank',    {volume:0.45, detune:Math.random()*60-30});
      else if(e.type==='brute')
        this.sound.play('sfx_death_armored', {volume:0.35, detune:Math.random()*80-40});
      else
        this.sound.play('sfx_death_light'+(1+Math.floor(Math.random()*4)), {volume:0.20, detune:Math.random()*120-60});
    }
  }
  shotStyle(dmg){
    if(dmg>=80) return {w:5.0,life:0.25};
    if(dmg>=30) return {w:3.5,life:0.18};
    if(dmg>=8)  return {w:2.5,life:0.14};
    return {w:1.6,life:0.12};
  }
  impactRing(x,y,dmg,c){
    let maxr,lw;
    if(dmg>=80)     {maxr=30;lw=3.5;}
    else if(dmg>=30){maxr=20;lw=2.5;}
    else if(dmg>=8) {maxr=13;lw=2.0;}
    else            {maxr=8; lw=1.5;}
    this.rings.push({x,y,r:3,maxr,life:0.22,max:0.22,c,w:lw});
  }

  update(time, delta){
    const cam=this.cameras.main, ps=560*(delta/1000), k=this.wasd, c=this.cursors;
    if(k.A.isDown||c.left.isDown) cam.scrollX-=ps;
    if(k.D.isDown||c.right.isDown) cam.scrollX+=ps;
    if(k.W.isDown||c.up.isDown) cam.scrollY-=ps;
    if(k.S.isDown||c.down.isDown) cam.scrollY+=ps;

    let dt=delta/1000; if(dt>0.1) dt=0.1;
    if(this.msgTimer>0){ this.msgTimer-=dt; if(this.msgTimer<=0) document.getElementById('msg').classList.remove('warn'); }
    if(this.clearDelay>0){
      this.clearDelay-=dt;
      if(this.clearDelay<=0&&this.pendingCompleteNodeId){
        const id=this.pendingCompleteNodeId; this.pendingCompleteNodeId=null;
        Campaign.completeNode(id);
      }
    }
    const wasSlowmo=this.slowmoT>0;
    if(wasSlowmo) this.slowmoT-=dt;
    const gameDt=wasSlowmo?dt*0.2:dt;
    for(let i=0;i<this.speed;i++) this.step(gameDt);
    const gc=(this.gameOver||this.won||!this.inWave)?0:Object.values(this.buildings).filter(b=>b.kind==='gatherer').length;
    if(gc!==this.lastGathererCount){ this.lastGathererCount=gc; this._updateHumSounds(gc); }
    this._updateEnemyMusic();
    this._updateSpatialLoops();
    if(this.staticDirty){ this.drawStatic(); this.staticDirty=false; }
    this.drawDynamic(time);
    syncUI();
  }

  _updateHumSounds(count){
    while(this.humSounds.length>count){
      const s=this.humSounds.pop(); try{ s.stop(); s.destroy(); }catch(e){}
    }
    while(this.humSounds.length<count){
      const s=this.sound.add('sfx_fluxhum',{loop:true,volume:0.10,detune:(Math.random()*80-40)});
      s.play(); this.humSounds.push(s);
    }
  }

  // Pick the ramp intensity for the current battlefield state.
  // Levels are driven by live enemy count; the final boss of the final act gets its own track.
  // The ramp is one-way per wave: it only climbs, never steps back down as enemies
  // die — it resets when the wave ends. Pause silences without losing the peak.
  _desiredMusicLevel(){
    if(this.gameOver||this.won||!this.inWave){ this._musicPeak=0; return 0; }
    if(this.gamePaused) return 0;            // silence, but keep this wave's peak
    let raw;
    // Level 5: final boss in the final wave of the final act (campaign only)
    if(this.nodeKind==='boss' && Campaign.run && Campaign.run.act===3
       && this.waveIdx===this.levelWaves.length-1){
      raw=5;
    } else {
      const n=this.enemies.length;
      raw = n<30 ? 1 : n<80 ? 2 : n<200 ? 3 : 4;  // 0–30 / 30–80 / 80–200 / 200+
    }
    this._musicPeak = Math.max(this._musicPeak||0, raw);
    return this._musicPeak;
  }
  _updateEnemyMusic(){
    const level=this._desiredMusicLevel();
    if(level===this.musicLevel) return;
    this.musicLevel=level;
    // Fade out and retire the outgoing track
    if(this.musicSound){
      const old=this.musicSound; this.musicSound=null;
      this.tweens.add({targets:old, volume:0, duration:RAMP_FADE,
        onComplete:()=>{ try{ old.stop(); old.destroy(); }catch(e){} }});
    }
    // Fade in the new track on loop
    if(level>0){
      const s=this.sound.add(RAMP_KEYS[level],{loop:true,volume:0});
      s.play();
      this.tweens.add({targets:s, volume:RAMP_VOLUME, duration:RAMP_FADE});
      this.musicSound=s;
    }
  }

  // Map a world point to stereo {pan, gain} based on the camera. Works in screen
  // space, so zoom falls out for free: zooming in pushes off-centre towers further
  // toward the edges, widening the pan and steepening the off-screen roll-off.
  spatial(wx, wy){
    const cam=this.cameras.main, W=cam.width, H=cam.height;
    // Inverse of cam.getWorldPoint: the world point at screen centre is
    // scrollX + W/2, not scrollX — so the -W/2 here is essential.
    const sx=(wx-cam.scrollX-W/2)*cam.zoom + W/2;
    const sy=(wy-cam.scrollY-H/2)*cam.zoom + H/2;
    const pan=Phaser.Math.Clamp((sx-W/2)/(W/2), -1, 1)*0.7;
    const d=Math.hypot(sx-W/2, sy-H/2)/Math.hypot(W/2, H/2);
    return { pan, gain:1/(1+2.5*d*d) };
  }

  // Re-spatialise looping/charge sounds when the camera has moved (pan or zoom),
  // so a tower that scrolls off to one side keeps its sound anchored to the world.
  _updateSpatialLoops(){
    const cam=this.cameras.main;
    const c=this._lastCam;
    if(c && c.x===cam.scrollX && c.y===cam.scrollY && c.z===cam.zoom) return;
    this._lastCam={ x:cam.scrollX, y:cam.scrollY, z:cam.zoom };
    if(!this.towers) return;
    for(const t of Object.values(this.towers)){
      const cs=t._chargeSound; if(!cs) continue;
      const sp=this.spatial(t.x*CELL+CELL/2, t.y*CELL+CELL/2);
      try{ cs.setPan(sp.pan); cs.setVolume((cs._baseVol??0.12)*sp.gain); }catch(e){}
    }
  }

  // Play a cached SFX buffer through a custom Web Audio chain — pitch (detune),
  // high/low-pass, waveshaper distortion, and rapid repeats — routed into the
  // master compressor. Falls back to plain Phaser playback if WebAudio is absent.
  playFx(key, opts={}){
    const ctx=this.sound.context, buf=this.cache.audio.get(key);
    if(!ctx || !buf){ this.sound.play(key,{volume:opts.volume??1, detune:opts.detune||0}); return; }
    const count=opts.count||1, interval=opts.interval||0;
    for(let k=0;k<count;k++){
      const src=ctx.createBufferSource(); src.buffer=buf;
      const jit=opts.detuneJitter?(Math.random()*2-1)*opts.detuneJitter:0;
      src.detune.value=(opts.detune||0)+jit;
      let node=src;
      if(opts.highpass){ const f=ctx.createBiquadFilter(); f.type='highpass'; f.frequency.value=opts.highpass; node.connect(f); node=f; }
      if(opts.lowpass){  const f=ctx.createBiquadFilter(); f.type='lowpass';  f.frequency.value=opts.lowpass;  node.connect(f); node=f; }
      if(opts.distortion){ const ws=ctx.createWaveShaper(); ws.curve=this._distCurve(opts.distortion); ws.oversample='2x'; node.connect(ws); node=ws; }
      if(opts.compress){ const comp=ctx.createDynamicsCompressor();
        comp.threshold.value=-24; comp.knee.value=12; comp.ratio.value=4;
        comp.attack.value=0.003; comp.release.value=0.15; node.connect(comp); node=comp; }
      const g=ctx.createGain(); g.gain.value=(opts.volume??1)*(opts.gain??1); node.connect(g);
      if(ctx.createStereoPanner && (opts.pan||opts.pan===0)){
        const pan=ctx.createStereoPanner(); pan.pan.value=opts.pan; g.connect(pan); pan.connect(this.sound.masterVolumeNode);
      } else {
        g.connect(this.sound.masterVolumeNode);
      }
      src.start(ctx.currentTime + k*interval);
    }
  }
  // Soft-clip waveshaper curve, cached by amount (~0.3 subtle … 1+ heavy)
  _distCurve(amount){
    this._distCurves=this._distCurves||{};
    const ckey=amount.toFixed(2);
    if(this._distCurves[ckey]) return this._distCurves[ckey];
    const n=2048, curve=new Float32Array(n), k=amount*120;
    for(let i=0;i<n;i++){ const x=i*2/n-1; curve[i]=(1+k)*x/(1+k*Math.abs(x)); }
    this._distCurves[ckey]=curve; return curve;
  }

  // ---- rendering ----
  drawStatic(){
    const g=this.gStatic; g.clear();
    // stable per-tile pseudo-random hash
    const th=(x,y,s)=>{ let h=((x*73856093^y*19349663)+(s*1000003))|0; h^=h>>>13; h=Math.imul(h,0x5bd1e995); h^=h>>>15; return (h>>>0)/0x100000000; };
    // floor texture on blank tiles
    const pal=this.pal||COL;
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
      if(this.terrain[y][x]!==0) continue;
      const px=x*CELL, py=y*CELL;
      const r0=th(x,y,0), r1=th(x,y,1), r2=th(x,y,2);
      // per-tile base tone — small variation across tiles reads as flagstone
      const base=pal.floor, lo=pal.floorLo, hi=pal.floorHi;
      const tone = r0<0.33 ? lo : (r0<0.66 ? base : hi);
      g.fillStyle(tone,1); g.fillRect(px,py,CELL,CELL);
      // raised-stone bevel: light top+left, dark bottom+right
      g.lineStyle(1,0x3e4358,0.5);
      g.lineBetween(px+1,py+1,px+CELL-1,py+1);
      g.lineBetween(px+1,py+1,px+1,py+CELL-1);
      g.lineStyle(1,0x1c1f2c,0.5);
      g.lineBetween(px+1,py+CELL-1,px+CELL-1,py+CELL-1);
      g.lineBetween(px+CELL-1,py+1,px+CELL-1,py+CELL-1);
      // sparse subtle grain
      for(let d=0;d<3;d++){
        const rd=th(x,y,10+d), dd=th(x,y,20+d);
        g.fillStyle(0x44495f,0.18);
        g.fillRect(px+4+Math.floor(rd*(CELL-9)),py+4+Math.floor(dd*(CELL-9)),2,2);
      }
    }
    // terrain tiles
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
      const tv=this.terrain[y][x];
      if(tv===1){
        // choke / vantage tile — buildable ground granting +30% tower range.
        const px=x*CELL, py=y*CELL, cx=px+CELL/2, cy=py+CELL/2;
        g.fillStyle(pal.choke,1); g.fillRect(px,py,CELL,CELL);
        g.lineStyle(1,0x3e4358,0.5);
        g.lineBetween(px+1,py+1,px+CELL-1,py+1); g.lineBetween(px+1,py+1,px+1,py+CELL-1);
        // vantage marker: an inset diamond hinting at extended reach
        g.lineStyle(1.5,COL.slowRing,0.55);
        g.beginPath();
        g.moveTo(cx,cy-CELL*0.24); g.lineTo(cx+CELL*0.24,cy);
        g.lineTo(cx,cy+CELL*0.24); g.lineTo(cx-CELL*0.24,cy); g.closePath();
        g.strokePath();
      } else if(tv===2){
        const px=x*CELL, py=y*CELL;
        const r0=th(x,y,0), r1=th(x,y,1);
        g.fillStyle(pal.rough,1); g.fillRect(px,py,CELL,CELL);
        const ox=px+CELL*0.3+r0*CELL*0.35, oy=py+CELL*0.3+r1*CELL*0.35;
        const nc=3+Math.floor(th(x,y,3)*3);
        g.lineStyle(1,0x2a1f12,0.8);
        for(let c=0;c<nc;c++){
          const a=th(x,y,30+c)*Math.PI*2, len=CELL*(0.22+th(x,y,40+c)*0.22);
          g.lineBetween(ox,oy,ox+Math.cos(a)*len,oy+Math.sin(a)*len);
        }
      } else if(tv===3 && this.grid[y][x]!==BUILDING){
        g.fillStyle(COL.node,1); g.fillRect(x*CELL,y*CELL,CELL,CELL);
        g.lineStyle(2,COL.nodeRing,0.8); g.strokeCircle(x*CELL+CELL/2,y*CELL+CELL/2,CELL*0.26);
      }
    }
    g.lineStyle(1,pal.grid,1);
    for(let x=0;x<=COLS;x++) g.lineBetween(x*CELL,0,x*CELL,H);
    for(let y=0;y<=ROWS;y++) g.lineBetween(0,y*CELL,W,y*CELL);
    // flow arrows — only while placing a tower
    const TOWER_TOOLS=new Set(['wall','gather','pulse','lance','field','mortar','barrier','void','lattice']);
    if(TOWER_TOOLS.has(this.tool)){
      g.lineStyle(2,COL.arrow,0.18);
      for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
        if((x+y)%2) continue;
        if(this.grid[y][x]!==EMPTY||!isFinite(this.dist[y][x])||this.dist[y][x]===0) continue;
        let best=null,bd=this.dist[y][x];
        for(const [nx,ny] of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]]){
          if(nx<0||ny<0||nx>=COLS||ny>=ROWS) continue;
          if(this.dist[ny][nx]<bd){ bd=this.dist[ny][nx]; best=[nx,ny]; } }
        if(best) this.arrow(g,x*CELL+CELL/2,y*CELL+CELL/2,Math.atan2(best[1]-y,best[0]-x),6);
      }
    }
    // base platform rings
    const bcx=this.basePos.x*CELL+CELL/2, bcy=this.basePos.y*CELL+CELL/2;
    g.lineStyle(2,COL.baseRing,0.5); g.strokeCircle(bcx,bcy,CELL*2.5);
    g.lineStyle(1,COL.baseRing,0.32); g.strokeCircle(bcx,bcy,CELL*4);
    // spawn markers (faint base layer)
    for(const s of SPAWNS){ g.fillStyle(COL.spawn,0.25);
      g.fillCircle(s.x*CELL+CELL/2, s.y*CELL+CELL/2, 5); }
    // walls (player) and rock (map terrain) — beveled stone blocks
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
      const gc=this.grid[y][x];
      if(gc===WALL) this.drawBlock(g,x,y,COL.wall,COL.wallHi,COL.wallLo);
      else if(gc===ROCK) this.drawBlock(g,x,y,COL.rock,COL.rockHi,COL.rockLo);
    }
    for(const key in this.towers) this.drawTowerBase(g,this.towers[key]);
  }
  drawBlock(g,x,y,fill,hi,lo){
    const m=3, px=x*CELL+m, py=y*CELL+m, sz=CELL-2*m, r=4;
    g.fillStyle(fill,1); g.fillRoundedRect(px,py,sz,sz,r);
    g.lineStyle(1.5,hi,0.6);                       // light: top + left
    g.lineBetween(px+r,py,px+sz-r,py);
    g.lineBetween(px,py+r,px,py+sz-r);
    g.lineStyle(1.5,lo,0.6);                        // shadow: bottom + right
    g.lineBetween(px+r,py+sz,px+sz-r,py+sz);
    g.lineBetween(px+sz,py+r,px+sz,py+sz-r);
  }
  arrow(g,cx,cy,a,len){
    const dx=Math.cos(a),dy=Math.sin(a), tx=cx+dx*len, ty=cy+dy*len;
    g.lineBetween(cx-dx*len,cy-dy*len,tx,ty);
    g.lineBetween(tx,ty,tx-dx*4-dy*4,ty-dy*4+dx*4);
    g.lineBetween(tx,ty,tx-dx*4+dy*4,ty-dy*4-dx*4);
  }
  drawTowerBase(g,t){
    const cx=t.x*CELL+CELL/2, cy=t.y*CELL+CELL/2;
    const def=TOWERS[t.type];
    const evolved=!['pulse','lance','field','mortar','barrier','void','lattice'].includes(t.type);
    const s=evolved?12:10, c=def.color;
    g.fillStyle(c, 0.10); g.fillCircle(cx, cy, s * 2.2);
    if(evolved){
      g.lineStyle(1.5,c,0.4);
      if(def.shape==='circle') g.strokeCircle(cx,cy,s+4);
      else if(def.shape==='triangle'){
        const rs=s+4; g.beginPath(); g.moveTo(cx,cy-rs); g.lineTo(cx+rs,cy+rs*0.8); g.lineTo(cx-rs,cy+rs*0.8); g.closePath(); g.strokePath();
      } else {
        g.beginPath();
        for(let i=0;i<6;i++){ const a=Math.PI/3*i-Math.PI/6; const px=cx+Math.cos(a)*(s+4),py=cy+Math.sin(a)*(s+4); i===0?g.moveTo(px,py):g.lineTo(px,py); }
        g.closePath(); g.strokePath();
      }
    }
    g.fillStyle(c,1);
    if(def.shape==='circle') g.fillCircle(cx,cy,s);
    else if(def.shape==='triangle') g.fillTriangle(cx,cy-s,cx+s,cy+s*0.8,cx-s,cy+s*0.8);
    else { const pts=[]; for(let i=0;i<6;i++){ const a=Math.PI/3*i-Math.PI/6; pts.push({x:cx+Math.cos(a)*s,y:cy+Math.sin(a)*s}); } g.fillPoints(pts,true); }
    this._drawTowerDetail(g,t.type,cx,cy,s);
    g.fillStyle(COL.pip,1);
    for(let i=0;i<=t.lvl;i++) g.fillCircle(cx-6+i*6,cy+(def.shape==='triangle'?5:0),1.5);
  }
  _drawTowerDetail(g,type,cx,cy,s){
    switch(type){
      case 'rapidpulse':
        g.fillStyle(COL.pip,0.5); g.fillCircle(cx,cy,s*0.42); break;
      case 'scattergun':
        g.fillStyle(COL.pip,0.75);
        for(let i=0;i<3;i++){ const a=(Math.PI*2/3)*i; g.fillCircle(cx+Math.cos(a)*s*0.65,cy+Math.sin(a)*s*0.65,2); }
        break;
      case 'mortar':
        g.lineStyle(1,COL.pip,0.5); g.strokeCircle(cx,cy,s*0.35); g.strokeCircle(cx,cy,s*0.65); break;
      case 'napalm':{
        const verts=[[cx,cy-s],[cx+s,cy+s*0.8],[cx-s,cy+s*0.8]];
        g.fillStyle(0xffdd44,0.9);
        for(const[vx,vy]of verts){ g.fillCircle((vx+cx)/2,(vy+cy)/2,2.2); }
        break;
      }
      case 'cluster':
        g.fillStyle(COL.pip,0.8);
        for(const[ox,oy]of[[-3,-3],[3,-3],[-3,3],[3,3]]) g.fillCircle(cx+ox,cy+oy,1.8);
        break;
      case 'cryo':
        g.lineStyle(1.2,COL.pip,0.55);
        for(let i=0;i<3;i++){ const a=(Math.PI/3)*i; g.lineBetween(cx+Math.cos(a)*s*0.58,cy+Math.sin(a)*s*0.58,cx-Math.cos(a)*s*0.58,cy-Math.sin(a)*s*0.58); }
        break;
      case 'tesla':
        g.lineStyle(1.5,COL.pip,0.65);
        g.beginPath(); g.moveTo(cx-s*0.1,cy-s*0.52); g.lineTo(cx+s*0.25,cy-s*0.1); g.lineTo(cx-s*0.08,cy+s*0.08); g.lineTo(cx+s*0.2,cy+s*0.52); g.strokePath();
        break;
      case 'barrier':
        g.fillStyle(COL.pip,0.5); g.fillRect(cx-s*0.3,cy-s*0.3,s*0.6,s*0.6); break;
      case 'cage':{
        const hs=s*0.4; g.lineStyle(1.5,COL.pip,0.7); g.strokeRect(cx-hs,cy-hs,hs*2,hs*2); break;
      }
      case 'conductor':{
        const hs=s*0.38; g.lineStyle(1.5,COL.pip,0.7); g.strokeRect(cx-hs,cy-hs,hs*2,hs*2);
        g.lineStyle(1,COL.pip,0.45);
        for(const a of[Math.PI*.25,Math.PI*.75,Math.PI*1.25,Math.PI*1.75])
          g.lineBetween(cx+Math.cos(a)*hs,cy+Math.sin(a)*hs,cx+Math.cos(a)*s*0.58,cy+Math.sin(a)*s*0.58);
        break;
      }
    }
  }
  drawTowerFx(g,t,time){
    const cx=t.x*CELL+CELL/2, cy=t.y*CELL+CELL/2;
    const evolved=!['pulse','lance','field','mortar','barrier','void','lattice'].includes(t.type);
    const s=evolved?12:10, c=TOWERS[t.type].color;
    const ang=t.lastTargetAngle!=null?t.lastTargetAngle:-Math.PI/2;
    switch(t.type){
      case 'lance':
      case 'siege':
      case 'pierce':{
        const len=t.type==='siege'?s*1.8:s*1.3, w=t.type==='siege'?2:1.5;
        const tx=cx+Math.cos(ang)*len, ty=cy+Math.sin(ang)*len;
        g.lineStyle(w,COL.pip,0.8); g.lineBetween(cx,cy,tx,ty);
        g.fillStyle(COL.pip,0.8); g.fillCircle(tx,ty,2);
        if(t.type==='siege'){
          const cp=t.rate>0?Math.max(0,1-Math.max(0,t.cd)/t.rate):1;
          if(cp>0.1){ g.lineStyle(cp*4,c,cp*0.45); g.lineBetween(cx,cy,tx+Math.cos(ang)*cp*10,ty+Math.sin(ang)*cp*10); }
        }
        break;
      }
      case 'void':{
        const a=-(time/4000)*Math.PI*2;
        g.lineStyle(2,c,0.65); g.beginPath(); g.arc(cx,cy,s*0.7,a,a+Math.PI*1.5,false); g.strokePath();
        const cp=t.rate>0?Math.max(0,1-Math.max(0,t.cd)/t.rate):1;
        if(cp>0.05){ g.lineStyle(1.5+cp*2.5,c,cp*0.55); g.beginPath(); g.arc(cx,cy,s*(1.1+cp*0.4),0,Math.PI*2*cp,false); g.strokePath(); }
        break;
      }
      case 'singularity':{
        const a1=-(time/3500)*Math.PI*2, a2=(time/2500)*Math.PI*2;
        g.lineStyle(1.5,c,0.6); g.beginPath(); g.arc(cx,cy,s*0.65,a1,a1+Math.PI*1.5,false); g.strokePath();
        g.lineStyle(1.5,c,0.35); g.beginPath(); g.arc(cx,cy,s*0.42,a2,a2+Math.PI,false); g.strokePath();
        const cp=t.rate>0?Math.max(0,1-Math.max(0,t.cd)/t.rate):1;
        if(cp>0.05){ g.lineStyle(1.5+cp*2.5,c,cp*0.55); g.beginPath(); g.arc(cx,cy,s*(1.1+cp*0.4),0,Math.PI*2*cp,false); g.strokePath(); }
        break;
      }
      case 'entropy':{
        const a=-(time/4500)*Math.PI*2;
        g.lineStyle(2,c,0.6); g.beginPath(); g.arc(cx,cy,s*0.7,a,a+Math.PI*1.25,false); g.strokePath();
        g.fillStyle(c,0.45);
        for(let i=0;i<3;i++){ const da=a+(i/3)*Math.PI*2+Math.sin(time/800)*0.4; const r=s*(0.48+0.25*(i%2)); g.fillCircle(cx+Math.cos(da)*r,cy+Math.sin(da)*r,1.5); }
        const cp=t.rate>0?Math.max(0,1-Math.max(0,t.cd)/t.rate):1;
        if(cp>0.05){ g.lineStyle(1.5+cp*2,c,cp*0.45); g.beginPath(); g.arc(cx,cy,s*(1.1+cp*0.35),0,Math.PI*2*cp,false); g.strokePath(); }
        break;
      }
      case 'mortar':
      case 'napalm':
      case 'cluster':{
        const cp=t.rate>0?Math.max(0,1-Math.max(0,t.cd)/t.rate):1;
        if(cp>0.1){ g.lineStyle(1+cp*2,c,cp*0.50); g.strokeCircle(cx,cy,s*(0.9+cp*0.55)); }
        break;
      }
      case 'field':
      case 'cryo':{
        const alpha=0.28+0.22*Math.sin(time/(t.type==='cryo'?620:400));
        g.lineStyle(1.5,c,alpha); g.strokeCircle(cx,cy,s*0.55);
        break;
      }
      case 'lattice':{
        const r=s*0.75; g.fillStyle(c,0.85);
        for(let i=0;i<2;i++){ const a=(time/3000)*Math.PI*2+i*Math.PI; g.fillCircle(cx+Math.cos(a)*r,cy+Math.sin(a)*r,2.2); }
        break;
      }
      case 'resonance':{
        const r=s*0.82; g.fillStyle(c,0.85);
        for(let i=0;i<3;i++){ const a=(time/2500)*Math.PI*2+(i/3)*Math.PI*2; g.fillCircle(cx+Math.cos(a)*r,cy+Math.sin(a)*r,2); }
        break;
      }
      case 'matrix':{
        g.fillStyle(c,0.85);
        for(let i=0;i<2;i++){
          const r=i===0?s*0.62:s*0.85, spd=i===0?2000:3500;
          const a=(time/spd)*Math.PI*2+i*Math.PI*0.7;
          g.fillCircle(cx+Math.cos(a)*r,cy+Math.sin(a)*r,i===0?2.2:1.8);
        }
        break;
      }
    }
  }
  drawDynamic(time){
    const g=this.gDyn, fx=this.gFx; g.clear(); fx.clear();
    // resource flow lines (gatherers -> base) during a wave
    if(this.inWave){
      for(const key in this.gathererPaths){
        if(!this.buildings[key]) continue;
        const path=this.gathererPaths[key];
        if(path.length<2) continue;
        g.lineStyle(1.5,COL.gather,0.30);
        g.beginPath(); g.moveTo(path[0].x,path[0].y);
        for(let i=1;i<path.length;i++) g.lineTo(path[i].x,path[i].y);
        g.strokePath();
        // precompute cumulative arc lengths for dot interpolation
        const lens=[0];
        for(let i=1;i<path.length;i++){
          const dx=path[i].x-path[i-1].x, dy=path[i].y-path[i-1].y;
          lens.push(lens[i-1]+Math.hypot(dx,dy));
        }
        const total=lens[lens.length-1];
        for(let i=0;i<2;i++){
          const target=((time/900)+i*0.5)%1*total;
          let px=path[0].x, py=path[0].y;
          for(let j=1;j<lens.length;j++){
            if(lens[j]>=target){
              const t=(target-lens[j-1])/(lens[j]-lens[j-1]);
              px=path[j-1].x+(path[j].x-path[j-1].x)*t;
              py=path[j-1].y+(path[j].y-path[j-1].y)*t;
              break;
            }
          }
          g.fillStyle(COL.gather,0.85); g.fillCircle(px,py,2.5);
        }
      }
    }
    // active spawn telegraph
    if(this.inWave){ const pulse=0.4+0.35*Math.sin(time/180);
      for(const s of this.activeSpawns){
        g.lineStyle(2,COL.spawn,pulse); g.strokeCircle(s.x*CELL+CELL/2,s.y*CELL+CELL/2,CELL*0.4);
        g.fillStyle(COL.spawn,0.5); g.fillCircle(s.x*CELL+CELL/2,s.y*CELL+CELL/2,5); } }
    // buildings
    for(const key in this.buildings) this.drawBuilding(g,this.buildings[key]);
    // fx
    for(const f of this.fields){ fx.fillStyle(f.c||COL.fieldPulse,(f.life/f.max)*(f.maxA||0.30)); fx.fillCircle(f.x,f.y,f.r); }
    for(const p of this.rings){ const prog=1-p.life/p.max;
      fx.lineStyle(p.w??2,p.c,(1-prog)*0.85); fx.strokeCircle(p.x,p.y,p.r+(p.maxr-p.r)*prog); }
    for(const s of this.shots){ const a=s.life/s.max;
      fx.lineStyle(s.w*4,s.c,a*0.15); fx.lineBetween(s.x1,s.y1,s.x2,s.y2);
      fx.lineStyle(s.w*2,s.c,a*0.45); fx.lineBetween(s.x1,s.y1,s.x2,s.y2);
      fx.lineStyle(s.w,0xffffff,a*0.90); fx.lineBetween(s.x1,s.y1,s.x2,s.y2); }
    for(const e of this.enemies) this.drawEnemy(g,e,time);
    for(const key in this.towers) this.drawTowerFx(g,this.towers[key],time);
// hover preview
    if(this.hover.x>=0 && (this.tool==='wall'||this.tool==='gather'||TOWERS[this.tool])){
      const hx=this.hover.x, hy=this.hover.y, free=this.grid[hy]?.[hx]===EMPTY;
      let ok=free;
      if(this.tool==='gather') ok = free && this.terrain[hy][hx]===3 && this.placementValid(hx,hy,true);
      else ok = free && this.placementValid(hx,hy,false);
      g.lineStyle(2, ok?COL.good:COL.bad, 1); g.strokeRect(hx*CELL+2,hy*CELL+2,CELL-4,CELL-4);
      if(TOWERS[this.tool]&&ok){ const rng=TOWERS[this.tool].base.range*(this.terrain[hy][hx]===1?CFG.chokeRange:1)*CELL;
        g.fillStyle(TOWERS[this.tool].color,0.12); g.fillCircle(hx*CELL+CELL/2,hy*CELL+CELL/2,rng); }
    }
    if(this.selected){ const t=this.selected; const rng=t.range*(this.terrain[t.y][t.x]===1?CFG.chokeRange:1)*CELL;
      g.lineStyle(1.5,COL.sel,0.30); g.strokeCircle(t.x*CELL+CELL/2,t.y*CELL+CELL/2,rng);
      g.lineStyle(2,COL.sel,1); g.strokeRect(t.x*CELL+2,t.y*CELL+2,CELL-4,CELL-4); }
    if(this.vignetteT>0){
      const va=(this.vignetteT/0.5)*0.38, vw=44;
      fx.fillStyle(0xff0000,va);
      fx.fillRect(0,0,vw,H); fx.fillRect(W-vw,0,vw,H);
      fx.fillRect(0,0,W,vw); fx.fillRect(0,H-vw,W,vw);
    }
    for(const fl of this.flashes){
      fx.fillStyle(fl.color, fl.alpha*(fl.life/fl.max)); fx.fillRect(0,0,W,H);
    }
  }
  drawBuilding(g,b){
    const cx=b.x*CELL+CELL/2, cy=b.y*CELL+CELL/2;
    const flash=b.hitT>0?b.hitT/BHIT_T:0;
    if(b.kind==='base'){ const s=CELL*0.46;
      g.fillStyle(COL.base,1); g.fillRoundedRect(cx-s,cy-s,s*2,s*2,6);
      for(let i=4;i>=1;i--){ g.fillStyle(0x16243c,0.16); g.fillCircle(cx,cy,s*(i/4)*0.92); }
      g.fillStyle(COL.baseCore,1); g.fillCircle(cx,cy,s*0.5);
      if(flash>0){ g.fillStyle(COL.white,0.5*flash); g.fillRoundedRect(cx-s,cy-s,s*2,s*2,6); }
    } else { const s=CELL*0.40;
      g.fillStyle(COL.gather,1); g.fillRoundedRect(cx-s,cy-s,s*2,s*2,5);
      g.fillStyle(COL.pip,0.9); g.fillCircle(cx,cy,s*0.32);
      if(flash>0){ g.fillStyle(COL.white,0.5*flash); g.fillRoundedRect(cx-s,cy-s,s*2,s*2,5); }
    }
    const w=CELL*0.78, frac=Math.max(0,b.hp/b.maxhp), off=b.kind==='base'?CELL*0.52:CELL*0.46;
    g.fillStyle(COL.hpBg,0.25); g.fillRect(cx-w/2,cy-off-5,w,4);
    g.fillStyle(frac>.5?COL.good:frac>.25?COL.mid:COL.bad,1); g.fillRect(cx-w/2,cy-off-5,w*frac,4);
  }
  drawEnemy(g,e,time=0){
    const d=ENEMY[e.type];
    const sc=(e.sc==null?1:e.sc), hit=(e.hitT>0)?(e.hitT/HIT_T):0;
    const r=Math.max(0.5,e.r*sc*(1+0.22*hit));
    g.fillStyle(d.color, 0.12); g.fillCircle(e.px, e.py, r * 2.8);
    switch(e.type){
      case 'runner':{
        const pts=[{x:e.px,y:e.py-r},{x:e.px+r,y:e.py},{x:e.px,y:e.py+r},{x:e.px-r,y:e.py}];
        g.fillStyle(d.color,1); g.fillPoints(pts,true);
        if(hit>0){ g.fillStyle(COL.white,0.55*hit); g.fillPoints(pts,true); }
        break;
      }
      case 'swarm':
        g.fillStyle(d.color,1); g.fillCircle(e.px,e.py,r);
        if(hit>0){ g.fillStyle(COL.white,0.55*hit); g.fillCircle(e.px,e.py,r); }
        break;
      case 'tank':{
        g.fillStyle(d.color,1); g.fillRect(e.px-r,e.py-r,r*2,r*2);
        g.fillStyle(0x000000,0.30); g.fillRect(e.px-r,e.py-r,r*0.22,r*2); g.fillRect(e.px+r*0.78,e.py-r,r*0.22,r*2);
        const ar=r*0.52; g.fillStyle(0x000000,0.20); g.fillRect(e.px-ar,e.py-ar,ar*2,ar*2);
        if(hit>0){ g.fillStyle(COL.white,0.55*hit); g.fillRect(e.px-r,e.py-r,r*2,r*2); }
        break;
      }
      case 'brute':{
        const n=r*0.28;
        const pts=[
          {x:e.px-r+n,y:e.py-r},{x:e.px+r-n,y:e.py-r},
          {x:e.px+r,y:e.py-r+n},{x:e.px+r,y:e.py+r-n},
          {x:e.px+r-n,y:e.py+r},{x:e.px-r+n,y:e.py+r},
          {x:e.px-r,y:e.py+r-n},{x:e.px-r,y:e.py-r+n},
        ];
        g.fillStyle(d.color,1); g.fillPoints(pts,true);
        const fr=r*0.58; g.lineStyle(2,0x000000,0.28); g.strokeRect(e.px-fr,e.py-fr,fr*2,fr*2);
        if(hit>0){ g.fillStyle(COL.white,0.55*hit); g.fillPoints(pts,true); }
        break;
      }
      case 'specter':{
        const pts=[{x:e.px,y:e.py-r},{x:e.px+r,y:e.py},{x:e.px,y:e.py+r},{x:e.px-r,y:e.py}];
        g.fillStyle(d.color,0.18); g.fillPoints(pts,true);
        g.lineStyle(1.5,d.color,0.9); g.strokePoints(pts,true);
        if(hit>0){ g.fillStyle(COL.white,0.4*hit); g.fillPoints(pts,true); }
        break;
      }
      case 'colossus':{
        g.fillStyle(d.color,1); g.fillRect(e.px-r,e.py-r,r*2,r*2);
        const mr=r*0.38;
        g.fillRect(e.px-r-mr*2-2,e.py-mr,mr*2,mr*2);
        g.fillRect(e.px+r+2,e.py-mr,mr*2,mr*2);
        const ar=r*0.58; g.fillStyle(0x000000,0.18); g.fillRect(e.px-ar,e.py-ar,ar*2,ar*2);
        g.lineStyle(2,0x000000,0.45); g.lineBetween(e.px-r*0.38,e.py,e.px+r*0.38,e.py); g.lineBetween(e.px,e.py-r*0.38,e.px,e.py+r*0.38);
        if(hit>0){ g.fillStyle(COL.white,0.55*hit); g.fillRect(e.px-r,e.py-r,r*2,r*2); }
        break;
      }
    }
    if(e.slowMul<1){
      g.lineStyle(1.5,COL.slowRing,1); g.strokeCircle(e.px,e.py,r+3);
      g.fillStyle(COL.slowRing,0.10); g.fillCircle(e.px,e.py,r+3);
    }
    if(e.burnT>0){
      const flicker=0.30+0.25*Math.sin(time/75);
      g.lineStyle(2,0xff6010,flicker); g.strokeCircle(e.px,e.py,r+5);
      g.fillStyle(0xff4400,0.12*flicker); g.fillCircle(e.px,e.py,r+5);
    }
    if(sc>0.6){ const w=e.r*2,frac=Math.max(0,e.hp/e.maxhp);
      g.fillStyle(COL.hpBg,0.18); g.fillRect(e.px-w/2,e.py-r-6,w,3);
      g.fillStyle(frac>.5?COL.good:frac>.25?COL.mid:COL.bad,1); g.fillRect(e.px-w/2,e.py-r-6,w*frac,3); }
  }
}
