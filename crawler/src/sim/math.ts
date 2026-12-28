/*
 * Browsers may round Math.sin, Math.cos and Math.atan2 differently, which would make the
 * same seed drift apart. These use only basic arithmetic, which is the same everywhere.
 */
export const PI = 3.141592653589793;
export const TAU = PI * 2;

export function sin(a: number): number {
  a -= TAU * Math.floor(a / TAU + 0.5);
  if (a > PI / 2) a = PI - a;
  else if (a < -PI / 2) a = -PI - a;
  const s = a * a;
  return a * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s * (1 / 362880 - s / 39916800)))));
}

export function cos(a: number): number {
  return sin(a + PI / 2);
}

function atanUnit(t: number): number {
  if (t > 0.41421356) return PI / 4 + atanUnit((t - 1) / (t + 1));
  const s = t * t;
  return t * (1 - s * (1 / 3 - s * (1 / 5 - s * (1 / 7 - s * (1 / 9 - s * (1 / 11 - s / 13))))));
}

export function atan2(y: number, x: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax === 0 && ay === 0) return 0;
  let a = ax >= ay ? atanUnit(ay / ax) : PI / 2 - atanUnit(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

/** Brings an angle into the range -PI to PI. */
export function wrapAngle(a: number): number {
  return a - TAU * Math.floor(a / TAU + 0.5);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
