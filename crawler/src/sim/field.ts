const UNREACHED = 0x3fffffff;
const BUCKETS = 256;
/** The first four are straight, the rest diagonal. */
const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DY = [0, 1, 0, -1, 1, 1, -1, -1];
const DIAG = 0.70710678;

/**
 * Distances and directions from every tile to the nearest goal. The horde shares one for the
 * zone and one for the platform's own grid; the operator uses one to find their way around.
 */
export class CostField {
  readonly dist: Int32Array;
  /** Cost to enter a tile: 0 is blocked, 10 is open ground, at most 180. */
  readonly cost: Uint8Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  private readonly heads = new Int32Array(BUCKETS);
  private readonly next: Int32Array;
  private readonly tile: Int32Array;
  private used = 0;

  constructor(readonly w: number, readonly h: number) {
    const n = w * h;
    this.dist = new Int32Array(n);
    this.cost = new Uint8Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.next = new Int32Array(n * 9);
    this.tile = new Int32Array(n * 9);
  }

  reached(i: number): boolean {
    return this.dist[i] < UNREACHED;
  }

  begin(): void {
    this.dist.fill(UNREACHED);
    this.heads.fill(-1);
    this.used = 0;
  }

  /** Goals may be blocked tiles: paths end there but don't pass through. */
  addGoal(i: number): void {
    if (this.dist[i] === 0) return;
    this.dist[i] = 0;
    this.push(i, 0);
  }

  private push(i: number, d: number): void {
    const e = this.used++;
    const b = d % BUCKETS;
    this.tile[e] = i;
    this.next[e] = this.heads[b];
    this.heads[b] = e;
  }

  /** Dijkstra with a ring of buckets, since every step costs a small whole number. */
  solve(): void {
    const { w, h, dist, cost, heads, next, tile } = this;
    let empty = 0;
    for (let d = 0; empty < BUCKETS; d++) {
      const b = d % BUCKETS;
      if (heads[b] < 0) {
        empty++;
        continue;
      }
      empty = 0;
      while (heads[b] >= 0) {
        const e = heads[b];
        heads[b] = next[e];
        const i = tile[e];
        if (dist[i] !== d) continue;
        const x = i % w;
        const y = (i / w) | 0;
        for (let k = 0; k < 8; k++) {
          const nx = x + DX[k];
          const ny = y + DY[k];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          const c = cost[n];
          if (c === 0) continue;
          if (k > 3 && (cost[y * w + nx] === 0 || cost[ny * w + x] === 0)) continue;
          const nd = d + (k > 3 ? ((c * 14) / 10) | 0 : c);
          if (nd < dist[n]) {
            dist[n] = nd;
            this.push(n, nd);
          }
        }
      }
    }
  }

  /** The neighbour closest to a goal, or -1. */
  downhill(i: number): number {
    const k = this.bestDirection(i);
    return k < 0 ? -1 : i + DY[k] * this.w + DX[k];
  }

  private bestDirection(i: number): number {
    const { w, h, dist, cost } = this;
    const x = i % w;
    const y = (i / w) | 0;
    let best = dist[i];
    let dir = -1;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX[k];
      const ny = y + DY[k];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const d = dist[ny * w + nx];
      if (d >= best) continue;
      if (k > 3 && (cost[y * w + nx] === 0 || cost[ny * w + x] === 0)) continue;
      best = d;
      dir = k;
    }
    return dir;
  }

  buildVectors(): void {
    const { w, h, dist, vx, vy } = this;
    for (let i = 0; i < dist.length; i++) {
      vx[i] = 0;
      vy[i] = 0;
      const d = dist[i];
      if (d === 0 || d >= UNREACHED) continue;
      const x = i % w;
      const y = (i / w) | 0;
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        const l = dist[i - 1];
        const r = dist[i + 1];
        const u = dist[i - w];
        const b = dist[i + w];
        // On open ground the slope gives any angle, not just the eight neighbours.
        if (l < UNREACHED && r < UNREACHED && u < UNREACHED && b < UNREACHED && l > 0 && r > 0 && u > 0 && b > 0) {
          const gx = l - r;
          const gy = u - b;
          const len = Math.sqrt(gx * gx + gy * gy);
          if (len > 4) {
            vx[i] = gx / len;
            vy[i] = gy / len;
            continue;
          }
        }
      }
      const k = this.bestDirection(i);
      if (k < 0) continue;
      const s = k > 3 ? DIAG : 1;
      vx[i] = DX[k] * s;
      vy[i] = DY[k] * s;
    }
  }
}
