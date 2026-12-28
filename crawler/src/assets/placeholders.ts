import type { SpriteEntry } from './manifest';

type Ctx = CanvasRenderingContext2D;
/** Fills a rectangle on the painter's own small grid. */
type Fill = (colour: string, x: number, y: number, w: number, h: number) => void;

interface Painter {
  /** Grid the painter works on. It's stretched to the frame size in the manifest. */
  w: number;
  h: number;
  paint(fill: Fill, frame: number, noise: (n: number) => number): void;
}

const plate: (f: Fill, base: string, light: string, dark: string) => void = (f, base, light, dark) => {
  f(dark, 1, 1, 14, 14);
  f(base, 1, 1, 13, 13);
  f(light, 1, 1, 13, 1);
  f(light, 1, 1, 1, 13);
};

const PAINTERS: Record<string, Painter> = {
  'ground.badlands': { w: 64, h: 64, paint(f, _n, r) {
    f('#6b5a43', 0, 0, 64, 64);
    for (let i = 0; i < 90; i++) f(['#74624a', '#63533e', '#5c4d3a'][Math.floor(r(3) )], Math.floor(r(60)), Math.floor(r(62)), 1 + Math.floor(r(4)), 1 + Math.floor(r(2)));
    for (let i = 0; i < 16; i++) f('#857257', Math.floor(r(63)), Math.floor(r(63)), 1, 1);
  } },
  'rock.badlands': { w: 16, h: 16, paint(f, _n, r) {
    f('#4d4138', 0, 0, 16, 16);
    for (let i = 0; i < 9; i++) f(['#5c4e42', '#443a32', '#665747'][Math.floor(r(3))], Math.floor(r(13)), Math.floor(r(14)), 2 + Math.floor(r(4)), 1 + Math.floor(r(3)));
  } },
  exit: { w: 32, h: 32, paint(f) {
    for (const [x, y] of [[0, 0], [24, 0], [0, 24], [24, 24]]) {
      f('#e8c15a', x, y === 0 ? 0 : 29, 8, 3);
      f('#e8c15a', x === 0 ? 0 : 29, y, 3, 8);
    }
    for (let i = 0; i < 3; i++) for (let k = 0; k < 5; k++) f('#e8c15a', 7 + i * 6 + (k < 3 ? k : 4 - k) * 2, 11 + k * 2, 3, 2);
  } },
  deck: { w: 16, h: 16, paint(f) {
    f('#3a4146', 0, 0, 16, 16);
    f('#4a5258', 1, 1, 14, 14);
    for (let i = 0; i < 4; i++) f('#424a4f', 2 + i * 4, 3 + (i % 2) * 6, 2, 1);
    f('#5d676d', 1, 1, 1, 1);
    f('#5d676d', 14, 14, 1, 1);
  } },
  'leg.upper': { w: 28, h: 8, paint(f) {
    f('#1c2022', 0, 0, 28, 8);
    f('#59646a', 0, 1, 28, 6);
    f('#87949b', 0, 1, 28, 2);
    f('#2b3134', 8, 4, 12, 2);
  } },
  'leg.lower': { w: 22, h: 6, paint(f) {
    f('#1c2022', 0, 0, 22, 6);
    f('#59646a', 0, 1, 22, 4);
    f('#87949b', 0, 1, 22, 1);
  } },
  'leg.shin': { w: 22, h: 6, paint(f) {
    f('#1c2022', 0, 0, 22, 6);
    f('#4a5459', 0, 1, 22, 4);
    f('#6f7c83', 0, 1, 22, 1);
    f('#1c2022', 0, 0, 1, 6);
  } },
  'leg.joint': { w: 10, h: 10, paint(f) {
    f('#1c2022', 1, 0, 8, 10);
    f('#1c2022', 0, 1, 10, 8);
    f('#8b949a', 1, 1, 8, 8);
    f('#b3bcc1', 2, 1, 6, 2);
    f('#3a4146', 3, 4, 4, 3);
  } },
  'leg.foot': { w: 12, h: 12, paint(f) {
    f('#1c2022', 1, 0, 10, 12);
    f('#1c2022', 0, 1, 12, 10);
    f('#6b767c', 1, 1, 10, 10);
    f('#98a4aa', 1, 1, 10, 2);
    f('#3a4146', 4, 4, 4, 4);
  } },
  wreck: { w: 16, h: 16, paint(f, _n, r) {
    f('#26292b', 2, 3, 12, 11);
    for (let i = 0; i < 10; i++) f(['#15171a', '#4b3328', '#3a3f42'][Math.floor(r(3))], 2 + Math.floor(r(10)), 3 + Math.floor(r(9)), 2, 2);
  } },
  'section.add': { w: 48, h: 48, paint(f) {
    f('rgba(30,22,14,0.35)', 1, 1, 46, 46);
    for (let i = 0; i < 48; i += 6) {
      f('#f3ecd2', i, 0, 3, 1); f('#f3ecd2', i, 47, 3, 1);
      f('#f3ecd2', 0, i, 1, 3); f('#f3ecd2', 47, i, 1, 3);
    }
    f('#f3ecd2', 18, 23, 12, 2);
    f('#f3ecd2', 23, 18, 2, 12);
  } },
  'module.cabin': { w: 16, h: 16, paint(f) {
    plate(f, '#c9b27a', '#e6d3a0', '#80704a');
    f('#2c4450', 9, 3, 4, 10);
    f('#6fb0c4', 10, 4, 2, 8);
    f('#80704a', 3, 5, 4, 6);
  } },
  'module.gun': { w: 16, h: 16, paint(f) {
    plate(f, '#6d7a5a', '#8d9b76', '#424b36');
    f('#4d573f', 4, 4, 8, 8);
  } },
  'module.laser': { w: 16, h: 16, paint(f) {
    plate(f, '#50638a', '#7a8fb8', '#2f3b57');
    f('#39486a', 4, 4, 8, 8);
  } },
  'module.armour': { w: 16, h: 16, paint(f) {
    f('#4d5358', 0, 0, 16, 16);
    f('#8b949a', 0, 0, 15, 15);
    f('#a9b2b7', 0, 0, 15, 2);
    for (const [x, y] of [[2, 3], [12, 3], [2, 12], [12, 12]]) f('#4d5358', x, y, 2, 2);
    f('#747d83', 5, 6, 6, 4);
  } },
  'module.engine': { w: 16, h: 16, paint(f, n) {
    plate(f, '#8a5a3c', '#b07a54', '#523321');
    for (let i = 0; i < 3; i++) {
      f('#3a2519', 4, 3 + i * 4, 9, 2);
      f('#c9b27a', 5 + ((i + n) % 2) * 4, 3 + i * 4, 3, 2);
    }
  } },
  'module.generator': { w: 16, h: 16, paint(f, n) {
    plate(f, '#8f8437', '#bdb04f', '#565020');
    f('#3f3b18', 4, 4, 8, 8);
    f(n ? '#f4e36b' : '#d0bb45', 8, 4, 2, 4);
    f(n ? '#f4e36b' : '#d0bb45', 6, 7, 4, 2);
    f(n ? '#f4e36b' : '#d0bb45', 6, 8, 2, 4);
  } },
  'module.storage': { w: 16, h: 16, paint(f) {
    plate(f, '#75604a', '#98805f', '#46392c');
    f('#46392c', 2, 7, 11, 1);
    f('#46392c', 7, 2, 1, 11);
    f('#c98f3d', 3, 3, 3, 3);
    f('#c98f3d', 9, 9, 3, 3);
  } },
  'turret.gun': { w: 24, h: 16, paint(f) {
    f('#2b3024', 11, 5, 12, 2);
    f('#2b3024', 11, 9, 12, 2);
    f('#30372a', 4, 3, 9, 10);
    f('#93a27a', 5, 4, 7, 8);
    f('#5d694b', 7, 6, 3, 4);
  } },
  'turret.laser': { w: 24, h: 16, paint(f) {
    f('#1e2739', 10, 6, 11, 4);
    f('#7ff0e6', 12, 7, 10, 2);
    f('#1e2739', 4, 3, 8, 10);
    f('#8ba3d1', 5, 4, 6, 8);
  } },
  'enemy.biter': { w: 16, h: 16, paint(f, n) {
    const s = [0, 1, 0, -1][n % 4];
    for (let i = 0; i < 3; i++) {
      f('#2a1216', 4 + i * 3 + (i % 2 ? s : -s), 1, 1, 14);
    }
    f('#3a171c', 2, 4, 11, 8);
    f('#a53a3a', 3, 5, 6, 6);
    f('#cf5a48', 4, 5, 4, 2);
    f('#7d2a30', 9, 5, 4, 6);
    f('#f0d9a0', 13, 5 + (n % 2), 2, 1);
    f('#f0d9a0', 13, 10 - (n % 2), 2, 1);
    f('#ffe07a', 11, 6, 1, 1);
    f('#ffe07a', 11, 9, 1, 1);
  } },
  operator: { w: 16, h: 16, paint(f, n) {
    f('#1d2a30', n ? 5 : 8, 3, 3, 10);
    f('#1d2a30', 4, 4, 7, 8);
    f('#e9eef0', 5, 5, 5, 6);
    f('#ffb03b', 8, 6, 3, 4);
    f('#38a3c0', 5, 6, 2, 4);
  } },
  bullet: { w: 8, h: 4, paint(f) {
    f('#c9772f', 0, 1, 4, 2);
    f('#ffe59a', 3, 1, 5, 2);
  } },
  beam: { w: 16, h: 6, paint(f) {
    f('rgba(70,220,210,0.45)', 0, 0, 16, 6);
    f('#d8fffb', 0, 2, 16, 2);
  } },
  fire: { w: 16, h: 16, paint(f, n) {
    const d = [0, 2, 1][n % 3];
    f('#c2401f', 3, 6 - d, 10, 10 + d);
    f('#ef8a2c', 4 + (n % 2), 8 - d, 7, 8 + d);
    f('#ffd75e', 6, 11 - d, 4, 5 + d);
  } },
  puff: { w: 16, h: 16, paint(f, n, r) {
    for (let i = 0; i < 9 - n * 2; i++) f(i % 3 ? '#7d2a30' : '#c04a3e', 7 + Math.round((r(2) - 1) * (3 + n * 1.6)), 7 + Math.round((r(2) - 1) * (3 + n * 1.6)), 3 - Math.floor(n / 2), 3 - Math.floor(n / 2));
  } },
  blast: { w: 48, h: 48, paint(f, n, r) {
    for (let i = 0; i < 34 - n * 5; i++) {
      const s = 9 - n - Math.floor(r(3));
      f(['#ffd75e', '#ef8a2c', '#c2401f', '#3d3632'][Math.min(3, Math.floor(r(2) + n * 0.7))], 21 + Math.round((r(2) - 1) * (7 + n * 4)), 21 + Math.round((r(2) - 1) * (7 + n * 4)), s, s);
    }
  } },
};

/** Any other name gets a coloured tile with its first letter. */
function genericPainter(name: string): Painter {
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  return { w: 16, h: 16, paint: (f) => plate(f, `hsl(${hue} 35% 45%)`, `hsl(${hue} 40% 62%)`, `hsl(${hue} 35% 26%)`) };
}

/** Draws all frames of a placeholder side by side. */
export function paintPlaceholder(ctx: Ctx, name: string, e: SpriteEntry): void {
  const painter = PAINTERS[name] ?? genericPainter(name);
  let seed = 7;
  const noise = (n: number) => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * n;
  };
  for (let frame = 0; frame < e.frames; frame++) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(frame * e.frameWidth, 0, e.frameWidth, e.frameHeight);
    ctx.clip();
    ctx.translate(frame * e.frameWidth, 0);
    ctx.scale(e.frameWidth / painter.w, e.frameHeight / painter.h);
    painter.paint((colour, x, y, w, h) => {
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, w, h);
    }, frame, noise);
    if (!PAINTERS[name]) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px monospace';
      ctx.fillText((name.split('.').pop() ?? name)[0].toUpperCase(), 5, 11);
    }
    ctx.restore();
  }
}

/** Sound placeholders: length in seconds, start and end pitch, and how much of it is noise. */
const SOUNDS: Record<string, [length: number, from: number, to: number, noise: number]> = {
  'sfx.gun': [0.07, 260, 90, 0.75],
  'sfx.laser': [0.18, 1300, 280, 0.05],
  'sfx.bite': [0.05, 180, 120, 0.6],
  'sfx.explode': [0.55, 110, 35, 0.8],
  'sfx.reload': [0.09, 420, 640, 0.15],
  'sfx.build': [0.1, 220, 330, 0.2],
  'sfx.clear': [0.5, 330, 660, 0],
  'sfx.lost': [0.9, 260, 60, 0.15],
};

export function placeholderSound(ctx: BaseAudioContext, name: string): AudioBuffer {
  const [length, from, to, noise] = SOUNDS[name] ?? [0.1, 440, 440, 0];
  const n = Math.floor(ctx.sampleRate * length);
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    phase += (from + (to - from) * t) / ctx.sampleRate;
    const tone = phase % 1 < 0.5 ? 0.6 : -0.6;
    data[i] = (tone * (1 - noise) + (Math.random() * 2 - 1) * noise) * (1 - t) * (1 - t);
  }
  return buffer;
}
