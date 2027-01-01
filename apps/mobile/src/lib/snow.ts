// How snow lies, slides and falls, in dp and seconds. It has no React in it, so that it can be tested, and scripts/draw-snow.ts
// draws the pictures of it from the same places.

/** Between two places in the snow. */
const PITCH = 12;
/** How round the corner is that the picture of a corner is made for. */
export const ROUND = 30;
/** The pattern of the snow between the corners starts again after so many places. */
export const PATTERN = 60;
/** Between two neighbours the snow can't be steeper than this. */
const STEP = 8;
/** As far as a fingertip reaches to each side. */
const REACH = 13;
/** The most that stays on one place, when a finger has pushed it together. */
const HEAP = 26;

/** Around a corner, from its side to its top: degrees from straight up, how deep the snow gets, how far it hangs over the edge, the most that holds, and how wide it is. */
const CORNER = [
  [[66, 3.6, 3.4, 6, 5], [51, 5.6, 5.2, 9, 7], [33, 7.6, 4.4, 14, 10], [13, 8.8, 7, 20, 12]],
  [[68, 3.4, 3.8, 6, 5], [52, 6.2, 4.2, 9, 7], [34, 7, 7, 14, 10], [13, 9.4, 4.8, 20, 12]],
] as const;
export const IN_CORNER = CORNER[0].length;

/** How deep the snow gets at a place between the corners. Waves that never meet look like chance, and are the same each time. */
export const deepAt = (i: number) => {
  const a = (i * 2 * Math.PI) / PATTERN;
  return 9 + 1.9 * Math.sin(3 * a + 1) + 1.4 * Math.sin(7 * a) + 0.9 * Math.sin(13 * a + 2);
};
/** How far it hangs over the edge of the card there. */
export const hangAt = (i: number) => {
  const a = (i * 2 * Math.PI) / PATTERN;
  return 5.5 + 1.8 * Math.sin(11 * a) + 2 * Math.sin(17 * a + 1) * Math.sin(5 * a);
};

/** One place on the outline of a card. */
export type Place = { x: number; y: number; /** Away from straight up, in degrees. */ turn: number; wide: number; deep: number; hang: number; most: number };

/** The places on a card, from its left side over the top to its right side. */
export function placesOn(width: number, radius: number, shift: number): Place[] {
  const size = radius / ROUND;
  const corner = (side: 0 | 1): Place[] =>
    CORNER[side].map(([angle, deep, hang, most, wide]) => {
      const a = (angle * Math.PI) / 180;
      const x = radius - radius * Math.sin(a);
      return { x: side ? width - x : x, y: radius - radius * Math.cos(a), turn: side ? angle : -angle, wide: wide * size, deep: deep * size, hang: hang * size, most };
    });
  const room = Math.max(0, width - 2 * radius);
  const count = Math.max(1, Math.round(room / PITCH));
  const wide = room / count;
  const middle = Array.from({ length: count }, (_, i): Place => ({ x: radius + (i + 0.5) * wide, y: 0, turn: 0, wide, deep: deepAt(i + shift), hang: hangAt(i + shift), most: HEAP }));
  return [...corner(0), ...middle, ...corner(1).reverse()];
}

/** How wide the snow between the corners is drawn, when the whole pattern is one picture. */
export const patternWide = (width: number, radius: number) => {
  const room = Math.max(1, width - 2 * radius);
  return (PATTERN * room) / Math.max(1, Math.round(room / PITCH));
};

/** What fell off a card at its left end, at its right end, and whether anything still moves. */
export type Slid = { left: number; right: number; moves: boolean };

/** Lets the snow slide a little: where it is too steep, down to its neighbour, and where there is too much, on to the nearer side and off the card. */
export function slide(snow: number[], most: number[]): Slid {
  const last = snow.length - 1;
  let moves = false;
  for (let i = 0; i < last; i++) {
    const over = snow[i]! - snow[i + 1]!;
    const extra = Math.abs(over) - STEP;
    if (extra < 0.05) continue;
    const part = Math.sign(over) * extra * 0.3;
    snow[i]! -= part;
    snow[i + 1]! += part;
    moves = true;
  }
  let left = 0;
  let right = 0;
  const middle = last >> 1;
  for (let i = middle; i <= last; i++) {
    const extra = snow[i]! - most[i]!;
    if (extra <= 0) continue;
    snow[i]! -= extra;
    if (i < last) snow[i + 1]! += extra;
    else right += extra;
    moves = true;
  }
  for (let i = middle; i >= 0; i--) {
    const extra = snow[i]! - most[i]!;
    if (extra <= 0) continue;
    snow[i]! -= extra;
    if (i) snow[i - 1]! += extra;
    else left += extra;
    moves = true;
  }
  return { left, right, moves };
}

/** A finger goes from one place to another and pushes the snow along. Returns what it pushed off the card. */
export function push(snow: number[], xs: number[], from: number, to: number, way: number): number {
  const low = Math.min(from, to) - REACH;
  const high = Math.max(from, to) + REACH;
  const last = snow.length - 1;
  let taken = 0;
  for (let i = 0; i <= last; i++) {
    const a = i ? (xs[i - 1]! + xs[i]!) / 2 : xs[i]! - 3;
    const b = i < last ? (xs[i]! + xs[i + 1]!) / 2 : xs[i]! + 3;
    const part = Math.max(0, Math.min(b, high) - Math.max(a, low)) / (b - a);
    taken += snow[i]! * part;
    snow[i]! *= 1 - part;
  }
  if (taken < 0.01) return 0;
  // It lies in front of the finger now, and is pushed on with the next step.
  const front = to + way * (REACH + PITCH / 2);
  if (front < xs[0]! || front > xs[last]!) return taken;
  let next = 1;
  while (xs[next]! < front) next++;
  const share = (front - xs[next - 1]!) / (xs[next]! - xs[next - 1]!);
  snow[next - 1]! += taken * (1 - share);
  snow[next]! += taken * share;
  return 0;
}

/** Takes the snow off around one place. Returns how much it was. */
export function knock(snow: number[], xs: number[], x: number): number {
  let taken = 0;
  for (let i = 0; i < snow.length; i++) {
    const part = Math.max(0, 1 - Math.abs(xs[i]! - x) / (2 * REACH));
    taken += snow[i]! * part;
    snow[i]! *= 1 - part;
  }
  return taken;
}

/** New snow comes down somewhere, where there is not enough yet. Returns whether there was such a place. */
export function land(snow: number[], deep: number[], amount: number, chance: number): boolean {
  const count = snow.length;
  const start = Math.floor(chance * count);
  for (let k = 0; k < count; k++) {
    const i = (start + k) % count;
    const room = deep[i]! - snow[i]!;
    if (room < 0.3) continue;
    snow[i]! += Math.min(room, amount);
    return true;
  }
  return false;
}

/** What a button shakes off: lumps from all along its top, which jump up a little first. */
export function crumbs(left: number, top: number, width: number, size: number, chance: () => number): Bit[] {
  const count = Math.max(3, Math.min(10, Math.round(width / 36)));
  return Array.from({ length: count }, (_, i) => ({
    x: left + ((i + chance()) * width) / count,
    y: top - 4 * size,
    vx: (chance() - 0.5) * 120,
    vy: -10 - 190 * chance(),
    size: size * (7 + 11 * chance()),
  }));
}

/** A heap sinks back to what fits there. Returns whether there still is one. */
export function sink(snow: number[], deep: number[], amount: number): boolean {
  let heap = false;
  for (let i = 0; i < snow.length; i++) {
    const over = snow[i]! - deep[i]!;
    if (over <= 0) continue;
    snow[i]! -= Math.min(over, amount);
    heap = heap || over > amount;
  }
  return heap;
}

/** The upper edge of a card in the window, for what falls on it. */
export type Ledge = { left: number; right: number; top: number; radius: number };

/** How high the outline of a card is at one place, or null beside it. */
export function topAt(ledge: Ledge, x: number): number | null {
  const inside = Math.min(x - ledge.left, ledge.right - x);
  if (inside < 4) return null;
  const off = Math.max(0, ledge.radius - inside);
  return ledge.top + ledge.radius - Math.sqrt(ledge.radius * ledge.radius - off * off);
}

/** Something in the air, with its speed for each second. */
export type Bit = { x: number; y: number; vx: number; vy: number; size: number };
/** The way it takes: where it is after which part of the time. */
export type Path = { ms: number; at: number[]; x: number[]; y: number[]; /** It came down on a card, and not below the screen. */ lands: boolean };

const GRAVITY = 1_000;
const MOMENT = 1 / 60;
/** Snow is so high above the edge of a card where something comes down on it. */
const SOFT = 8;
/** A path has to end, whatever it starts with. */
const LONGEST = 40;

/** Wind that comes and goes, and is not the same everywhere. */
const wind = (time: number, y: number) => 16 * Math.sin(time * 0.45) + 10 * Math.sin(time * 1.1 + y / 170) + 5 * Math.sin(time * 2.3 + y / 60);

/**
 * Works out the whole way of something that falls, from where it is until it comes down on a card or leaves the screen. This is
 * done once when it starts, and the phone then plays it by itself. Working it out for each frame is too much for slow phones.
 */
export function pathOf(bit: Bit, ledges: Ledge[], floor: number, time: number, /** In seconds, between two places that are kept. */ gap: number): Path {
  let { x, y, vx, vy } = bit;
  // Air holds small ones back much more than large ones, so flakes float and lumps drop: the speed at which air and weight even out, and how soon that is.
  const fastest = 14 * bit.size + 0.9 * bit.size * bit.size;
  const hold = Math.min(1, (GRAVITY / fastest) * MOMENT);
  const kept = [{ after: 0, x, y }];
  let after = 0;
  let lands = false;
  while (!lands && y <= floor && after < LONGEST) {
    const before = y;
    vy += (fastest - vy) * hold;
    vx += (wind(time + after, y) - vx) * hold;
    x += vx * MOMENT;
    y += vy * MOMENT;
    after += MOMENT;
    for (const ledge of vy > 0 ? ledges : []) {
      const top = topAt(ledge, x);
      if (top === null || before > top - SOFT || y < top - SOFT) continue;
      y = top - SOFT;
      lands = true;
      break;
    }
    if (after - kept.at(-1)!.after >= gap) kept.push({ after, x, y });
  }
  if (after > kept.at(-1)!.after) kept.push({ after, x, y });
  return { ms: after * 1000, at: kept.map((one) => one.after / after), x: kept.map((one) => one.x), y: kept.map((one) => one.y), lands };
}
