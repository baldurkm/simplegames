import { CENTRE, GRID } from '../data/config';
import { wrapAngle } from '../sim/math';

/** Where legs point, in degrees from straight ahead. Each is mirrored on the other side. */
const ANGLES = [34, 72, 108, 146];
/** Tiles the platform travels while one set of four legs steps. */
const STRIDE = 0.95;

export interface Leg {
  /** Relative to the cabin, in tiles, before the platform's own rotation. */
  hipX: number;
  hipY: number;
  homeX: number;
  homeY: number;
  /** Side the knee bends to: 1 or -1. */
  bend: number;
  /** Legs take turns in two sets of four. */
  set: 0 | 1;
  /** Position in the zone, in tiles. */
  footX: number;
  footY: number;
  /** Where the current step began. */
  fromX: number;
  fromY: number;
  /** 0 on the ground, up to 1 mid-step. */
  lift: number;
}

/** Eight walking legs. For looks only: the simulation doesn't know about them. */
export class Gait {
  readonly legs: Leg[] = [];
  /** Segment lengths, in tiles. */
  readonly upper: number;
  readonly lower: number;
  private readonly radius: number;
  private phase = 0.25;
  private x: number;
  private y: number;
  private angle: number;

  constructor(hasDeck: (x: number, y: number) => boolean, x = 0, y = 0, angle = 0) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    // How far the deck reaches from the cabin in each direction.
    let front = 0;
    let back = 0;
    let left = 0;
    let right = 0;
    for (let cy = 0; cy < GRID; cy++) {
      for (let cx = 0; cx < GRID; cx++) {
        if (!hasDeck(cx, cy)) continue;
        front = Math.max(front, cx - CENTRE + 0.5);
        back = Math.max(back, CENTRE - cx + 0.5);
        right = Math.max(right, cy - CENTRE + 0.5);
        left = Math.max(left, CENTRE - cy + 0.5);
      }
    }
    this.radius = Math.max(front, back, left, right);
    // Bigger platforms get somewhat longer legs.
    const size = 1 + (this.radius - 1.5) * 0.1;
    const reach = 2.75 * size;
    this.upper = 1.42 * size;
    this.lower = 1.78 * size;

    for (const side of [-1, 1]) {
      ANGLES.forEach((degrees, i) => {
        const a = (degrees * Math.PI) / 180;
        const dx = Math.cos(a);
        const dy = Math.sin(a) * side;
        // The hip sits where a line from the cabin leaves the deck for good.
        const rayX = dx * (dx > 0 ? front : back);
        const rayY = dy * (dy > 0 ? right : left);
        let edge = 0;
        for (let s = 0; s <= 2; s += 0.02) if (hasDeck(Math.round(CENTRE + rayX * s), Math.round(CENTRE + rayY * s))) edge = s;
        const hipX = rayX * edge;
        const hipY = rayY * edge;
        this.legs.push({
          hipX, hipY, homeX: hipX + dx * reach, homeY: hipY + dy * reach,
          bend: dx > 0 ? -side : side, set: ((i + (side > 0 ? 1 : 0)) % 2) as 0 | 1,
          footX: 0, footY: 0, fromX: 0, fromY: 0, lift: 0,
        });
      });
    }
    // Start mid-stride, so the platform doesn't stand to attention.
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const leg of this.legs) {
      const ahead = leg.set === 0 ? 0 : STRIDE * 0.25;
      leg.footX = leg.fromX = x + (leg.homeX + ahead) * cos - leg.homeY * sin;
      leg.footY = leg.fromY = y + (leg.homeX + ahead) * sin + leg.homeY * cos;
    }
  }

  /** Moves the platform to a new position and steps the legs to keep up. */
  walk(x: number, y: number, angle: number): void {
    const turned = Math.abs(wrapAngle(angle - this.angle)) * this.radius;
    const moved = Math.hypot(x - this.x, y - this.y) + turned * 0.5;
    this.x = x;
    this.y = y;
    this.angle = angle;
    if (moved === 0) return;
    const before = Math.floor(this.phase);
    this.phase += moved / STRIDE;
    const now = Math.floor(this.phase);
    const t = this.phase - now;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const leg of this.legs) {
      const stepping = now % 2 === leg.set;
      const landed = now !== before && !stepping;
      if (!stepping && !landed) continue;
      if (now !== before && stepping) {
        leg.fromX = leg.footX;
        leg.fromY = leg.footY;
      }
      // Aim ahead of the resting place, since the platform keeps moving while the foot is down.
      const progress = landed ? 1 : t;
      const ahead = STRIDE * (0.5 + 1 - progress);
      const toX = x + (leg.homeX + ahead) * cos - leg.homeY * sin;
      const toY = y + (leg.homeX + ahead) * sin + leg.homeY * cos;
      const ease = progress * progress * (3 - 2 * progress);
      leg.footX = leg.fromX + (toX - leg.fromX) * ease;
      leg.footY = leg.fromY + (toY - leg.fromY) * ease;
      leg.lift = landed ? 0 : Math.sin(progress * Math.PI);
    }
  }

  /** Hip and knee positions in the zone, in tiles. */
  joints(leg: Leg): { hipX: number; hipY: number; kneeX: number; kneeY: number } {
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    const hipX = this.x + leg.hipX * cos - leg.hipY * sin;
    const hipY = this.y + leg.hipX * sin + leg.hipY * cos;
    const dx = leg.footX - hipX;
    const dy = leg.footY - hipY;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    const along = Math.min(this.upper, (this.upper ** 2 - this.lower ** 2 + d * d) / (2 * d));
    const out = Math.sqrt(Math.max(0, this.upper ** 2 - along * along)) * leg.bend;
    return { hipX, hipY, kneeX: hipX + (dx * along - dy * out) / d, kneeY: hipY + (dy * along + dx * out) / d };
  }
}
