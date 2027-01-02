import { expect, test } from "bun:test";
import { crumbs, IN_CORNER, knock, land, pathOf, placesOn, push, ROUND, sink, slide, topAt } from "./snow";

const places = placesOn(380, 30, 0);
const xs = places.map((place) => place.x);
const most = places.map((place) => place.most);
const deep = places.map((place) => place.deep);
const sum = (snow: number[]) => snow.reduce((all, one) => all + one, 0);

test("snow lies from one side of a card over its round corners to the other", () => {
  expect(xs).toEqual(xs.toSorted((a, b) => a - b));
  expect(places[0]!.turn).toBe(-66);
  expect(places.at(-1)!.turn).toBe(68);
  expect(places[0]!.y).toBeGreaterThan(places[IN_CORNER - 1]!.y);
  expect(places[10]).toMatchObject({ y: 0, turn: 0 });
  for (const width of [0, 70, 320, 900]) for (const place of placesOn(width, 30, 7)) expect(Number.isFinite(place.x + place.y + place.deep + place.hang)).toBe(true);
});

test("fresh snow lies still", () => {
  const snow = [...deep];
  expect(slide(snow, most)).toEqual({ left: 0, right: 0, moves: false });
  expect(snow).toEqual(deep);
});

test("a heap slides until it is not too steep any more, and nothing gets lost", () => {
  const snow = deep.map(() => 0);
  snow[15] = 200;
  let off = 0;
  for (let i = 0; i < 2_000; i++) {
    const { left, right } = slide(snow, most);
    off += left + right;
  }
  expect(sum(snow) + off).toBeCloseTo(200, 6);
  for (let i = 1; i < snow.length; i++) expect(Math.abs(snow[i]! - snow[i - 1]!)).toBeLessThan(8.1);
  for (const [i, one] of snow.entries()) expect(one).toBeLessThanOrEqual(most[i]! + 1e-6);
});

test("a finger pushes the snow in front of it, and off the card at the end", () => {
  const snow = [...deep];
  const before = sum(snow);
  let off = 0;
  for (let x = 100; x < 200; x += 5) off += push(snow, xs, x, x + 5, 1);
  expect(off).toBe(0);
  expect(sum(snow)).toBeCloseTo(before, 6);
  expect(snow[xs.findIndex((x) => x > 150)]).toBeCloseTo(0, 6);
  expect(Math.max(...snow)).toBeGreaterThan(40);
  for (let x = 200; x < 400; x += 5) off += push(snow, xs, x, x + 5, 1);
  expect(sum(snow) + off).toBeCloseTo(before, 6);
  expect(off).toBeGreaterThan(before / 2);
});

test("a tap knocks off what is under it", () => {
  const snow = [...deep];
  const taken = knock(snow, xs, 190);
  expect(taken).toBeGreaterThan(10);
  expect(sum(snow) + taken).toBeCloseTo(sum(deep), 6);
  expect(snow[2]).toBe(deep[2]!);
});

test("new snow fills what is missing, and then stops", () => {
  const snow = deep.map(() => 0);
  let ticks = 0;
  while (land(snow, deep, 1.5, (ticks * 0.37) % 1)) expect(++ticks).toBeLessThan(2_000);
  for (const [i, one] of snow.entries()) expect(deep[i]! - one).toBeLessThan(0.3);
});

test("after a finger the snow is again what it was, without a jump", () => {
  const snow = [...deep];
  for (let x = 100; x < 250; x += 5) push(snow, xs, x, x + 5, 1);
  let ticks = 0;
  for (let more = true; more; ) {
    const before = [...snow];
    const heap = sink(snow, deep, 1);
    more = land(snow, deep, 1.4, (ticks * 0.37) % 1) || heap;
    for (const [i, one] of snow.entries()) expect(Math.abs(one - before[i]!)).toBeLessThan(2.5);
    expect(++ticks).toBeLessThan(2_000);
  }
  for (const [i, one] of snow.entries()) expect(Math.abs(one - deep[i]!)).toBeLessThan(0.3);
});

test("a flake floats, a lump drops, and both come down on a card and not beside it", () => {
  const ledge = { left: 20, right: 380, top: 300, radius: 30 };
  const fall = (size: number, x: number) => pathOf({ x, y: 0, vx: 0, vy: 0, size }, [ledge], 800, 0, 0.1);
  const flake = fall(4, 200);
  const lump = fall(16, 200);
  expect(flake).toMatchObject({ lands: true });
  expect(flake.y.at(-1)).toBe(292);
  expect(flake.ms).toBeGreaterThan(3 * lump.ms);
  expect(fall(16, 500)).toMatchObject({ lands: false });
  expect(fall(16, 500).y.at(-1)).toBeGreaterThan(800);
  expect(topAt(ledge, 200)).toBe(300);
  expect(topAt(ledge, 25)!).toBeGreaterThan(310);
  expect(topAt(ledge, 10)).toBeNull();
});

test("a path goes from the start to the end of its time, whatever it starts with", () => {
  for (const size of [0.5, 2.6, 6, 18])
    for (const vy of [-200, 0, 300]) {
      const { at, x, y, ms } = pathOf({ x: 100, y: 200, vx: 60, vy, size }, [], 900, 12, 0.05);
      expect([at[0], at.at(-1)]).toEqual([0, 1]);
      expect(at).toEqual(at.toSorted((a, b) => a - b));
      expect(new Set(at).size).toBe(at.length);
      expect([at.length, at.length]).toEqual([x.length, y.length]);
      expect(ms).toBeLessThanOrEqual(40_100);
    }
});

test("what is thrown up does not land on its own card before it comes down", () => {
  const ledge = { left: 20, right: 380, top: 300, radius: 30 };
  const { y, lands } = pathOf({ x: 200, y: 296, vx: 0, vy: -190, size: 10 }, [ledge], 800, 0, 0.02);
  // It comes down at 292, so it was above that before.
  expect(Math.min(...y)).toBeLessThan(290);
  expect(lands).toBe(true);
});

test("a button shakes its snow off all along its top, and a small one has less of it", () => {
  let n = 0;
  const chance = () => (n++ * 0.37) % 1;
  const large = crumbs(16, 700, 360, 28 / ROUND, chance);
  const small = crumbs(200, 300, 46, 23 / ROUND, chance);
  expect(large.length).toBe(10);
  expect(small.length).toBe(3);
  for (const [i, { x, vy, size }] of large.entries()) {
    expect(x).toBeGreaterThanOrEqual(16 + i * 36);
    expect(x).toBeLessThanOrEqual(16 + (i + 1) * 36);
    expect(vy).toBeLessThan(0);
    expect(size).toBeLessThan(18);
  }
  for (const bit of large) expect(pathOf(bit, [], 900, 0, 0.04).y.at(-1)!).toBeGreaterThan(850);
});
