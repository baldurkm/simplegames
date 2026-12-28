import { CENTRE, GRID } from '../data/config';
import { wrapAngle } from '../sim/math';

/** Where legs point, in degrees from straight ahead. Each is mirrored on the other side. */
const ANGLES = [30, 62, 116, 150];
/** How far each leg curves sideways, in tiles. The middle ones have less room. */
const CURVES = [0.7, 0.3, 0.3, 0.7];
/** Tiles the platform travels while every leg takes one step. */
const CYCLE = 2;
/** Share of the cycle a foot spends in the air. Low values give quick, darting steps. */
const SWING = 0.36;
/** Legs in a set step one after another, this share of the cycle apart. */
const RIPPLE = 0.04;
/** How far the platform moves while a foot is down. */
const STANCE = CYCLE * (1 - SWING);

export interface Leg {
  /** Relative to the cabin, in tiles, before the platform's own rotation. */
  hipX: number;
  hipY: number;
  homeX: number;
  homeY: number;
  /** How far the knee sits to the side of a straight line, in tiles. The sign is the direction. */
  curve: number;
  /** Place in the walking cycle, 0 to 1. The first part, up to SWING, is spent in the air. */
  phase: number;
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
  /** Tiles from hip to foot at rest. */
  readonly reach: number;
  private readonly radius: number;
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
    const reach = (this.reach = 4 * size);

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
          // Knees bend to the side, so front legs curve forward and back legs curve backward.
          curve: CURVES[i] * size * (dx > 0 ? side : -side),
          // Neighbours and opposites are half a cycle apart.
          phase: (((i + (side > 0 ? 1 : 0)) % 2) * 0.5 + (ANGLES.length - 1 - i) * RIPPLE + 0.45) % 1,
          footX: 0, footY: 0, fromX: 0, fromY: 0, lift: 0,
        });
      });
    }
    // Start mid-stride, with every foot on the ground.
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const leg of this.legs) {
      const ahead = STANCE * (0.5 - Math.max(0, leg.phase - SWING) / (1 - SWING));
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
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const leg of this.legs) {
      const wasUp = leg.phase < SWING;
      const next = leg.phase + moved / CYCLE;
      leg.phase = next % 1;
      const up = leg.phase < SWING;
      if (!up && !wasUp) continue;
      if (next >= 1) {
        leg.fromX = leg.footX;
        leg.fromY = leg.footY;
      }
      // Aim ahead of the resting place, since the platform keeps moving while the foot is down.
      const progress = up ? leg.phase / SWING : 1;
      const ahead = STANCE / 2 + CYCLE * SWING * (1 - progress);
      const toX = x + (leg.homeX + ahead) * cos - leg.homeY * sin;
      const toY = y + (leg.homeX + ahead) * sin + leg.homeY * cos;
      const ease = progress * progress * (3 - 2 * progress);
      leg.footX = leg.fromX + (toX - leg.fromX) * ease;
      leg.footY = leg.fromY + (toY - leg.fromY) * ease;
      leg.lift = up ? Math.sin(progress * Math.PI) : 0;
    }
  }

  /** Where each joint is drawn, in tiles in the zone. */
  joints(leg: Leg): { hipX: number; hipY: number; kneeX: number; kneeY: number; ankleX: number; ankleY: number; tipX: number; tipY: number } {
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    const hipX = this.x + leg.hipX * cos - leg.hipY * sin;
    const hipY = this.y + leg.hipX * sin + leg.hipY * cos;
    // Seen from above, a raised foot looks closer to the body.
    const pull = 1 - leg.lift * 0.12;
    const dx = (leg.footX - hipX) * pull;
    const dy = (leg.footY - hipY) * pull;
    const d = Math.max(0.01, Math.hypot(dx, dy));
    const tipX = hipX + dx;
    const tipY = hipY + dy;
    // Legs arch upward, so seen from above only the sideways curve shows and segments change length.
    const at = (along: number, out: number) => ({ x: hipX + dx * along - (dy / d) * out * leg.curve, y: hipY + dy * along + (dx / d) * out * leg.curve });
    const knee = at(0.4, 1);
    const ankle = at(0.72, 0.8);
    return { hipX, hipY, kneeX: knee.x, kneeY: knee.y, ankleX: ankle.x, ankleY: ankle.y, tipX, tipY };
  }
}
