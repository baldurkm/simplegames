/** Spatial hash with one-tile buckets, rebuilt every step with a counting sort. */
export class SpatialHash {
  /** Items in bucket c are items[start[c]] up to items[start[c + 1]]. */
  readonly start: Int32Array;
  readonly items: Int32Array;
  private readonly bucket: Int32Array;

  constructor(readonly w: number, readonly h: number, capacity: number) {
    this.start = new Int32Array(w * h + 1);
    this.items = new Int32Array(capacity);
    this.bucket = new Int32Array(capacity);
  }

  index(x: number, y: number): number {
    const cx = x < 0 ? 0 : x >= this.w ? this.w - 1 : x | 0;
    const cy = y < 0 ? 0 : y >= this.h ? this.h - 1 : y | 0;
    return cy * this.w + cx;
  }

  count(c: number): number {
    return this.start[c + 1] - this.start[c];
  }

  build(xs: Float32Array, ys: Float32Array, n: number): void {
    const { start, items, bucket } = this;
    start.fill(0);
    for (let i = 0; i < n; i++) {
      const c = this.index(xs[i], ys[i]);
      bucket[i] = c;
      start[c]++;
    }
    let sum = 0;
    for (let c = 0; c < start.length; c++) {
      sum += start[c];
      start[c] = sum;
    }
    for (let i = n - 1; i >= 0; i--) items[--start[bucket[i]]] = i;
  }
}
