import { BALANCE } from '../data/balance';
import { ZONES, ZONE_HEIGHT } from '../data/zones';
import { clamp, cos, sin, TAU } from './math';
import { Rng } from './rng';

export interface ZoneSpec {
  type: string;
  seed: number;
  length: number;
  obstacles: number;
  horde: number;
  reward: number;
}

export interface Zone {
  spec: ZoneSpec;
  w: number;
  h: number;
  /** 1 where an obstacle blocks the tile. */
  solid: Uint8Array;
  /** Route points about one tile apart. */
  routeX: Float32Array;
  routeY: Float32Array;
}

const MARGIN = 11;

export function generateZone(spec: ZoneSpec): Zone {
  if (!ZONES[spec.type]) throw new Error(`Unknown zone type: ${spec.type}`);
  const rng = new Rng(spec.seed);
  const w = spec.length;
  const h = ZONE_HEIGHT;
  const { xs, ys } = makeRoute(rng, w, h);
  const solid = new Uint8Array(w * h);

  // Obstacles are clumps of overlapping circles.
  let left = spec.obstacles * w * h;
  while (left > 0) {
    const cx = rng.range(0, w);
    const cy = rng.range(0, h);
    const size = rng.range(1, 3.6);
    for (let k = rng.int(2, 4); k > 0; k--) {
      const a = rng.range(0, TAU);
      left -= stamp(solid, w, h, cx + cos(a) * size, cy + sin(a) * size, size * rng.range(0.6, 1), 1);
    }
  }
  for (let i = 0; i < xs.length; i++) stamp(solid, w, h, xs[i], ys[i], BALANCE.routeClearance, 0);

  return { spec, w, h, solid, routeX: Float32Array.from(xs), routeY: Float32Array.from(ys) };
}

function stamp(solid: Uint8Array, w: number, h: number, cx: number, cy: number, r: number, value: number): number {
  let changed = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r * r || solid[y * w + x] === value) continue;
      solid[y * w + x] = value;
      changed++;
    }
  }
  return changed;
}

function makeRoute(rng: Rng, w: number, h: number): { xs: number[]; ys: number[] } {
  const legs = Math.max(3, Math.round((w - MARGIN * 2) / 26));
  const px: number[] = [];
  const py: number[] = [];
  let y = h / 2;
  for (let i = 0; i <= legs; i++) {
    px.push(MARGIN + ((w - MARGIN * 2) * i) / legs);
    py.push(y);
    y = clamp(y + rng.range(-17, 17), h / 2 - 17, h / 2 + 17);
  }
  // Catmull-Rom curve through the points.
  const xs: number[] = [];
  const ys: number[] = [];
  const at = (list: number[], i: number) => list[clamp(i, 0, legs)];
  for (let i = 0; i < legs; i++) {
    const dx = px[i + 1] - px[i];
    const dy = py[i + 1] - py[i];
    const steps = Math.ceil(Math.sqrt(dx * dx + dy * dy));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const curve = (p: number[]) => {
        const a = at(p, i - 1), b = at(p, i), c = at(p, i + 1), d = at(p, i + 2);
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      };
      xs.push(curve(px));
      ys.push(curve(py));
    }
  }
  xs.push(px[legs]);
  ys.push(py[legs]);
  return { xs, ys };
}
