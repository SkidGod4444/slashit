import { expect, test } from "bun:test";
import { Pile } from "./pile";
import { placesOn } from "./snow";

const places = placesOn(380, 30, 0);
const deep = places.map((place) => place.deep);
const sum = (snow: number[]) => snow.reduce((all, one) => all + one, 0);
const settle = (pile: Pile) => {
  for (let i = 0; pile.step(1 / 60); i++) expect(i).toBeLessThan(3_000);
};
const rub = (pile: Pile, from: number, to: number, every: number) => {
  pile.touch(from);
  const way = Math.sign(to - from);
  for (let x = from; way * (to - x) > 0; x += way * every) {
    pile.move(x);
    pile.step(1 / 60);
  }
  pile.move(to);
  pile.step(1 / 60);
  pile.lift();
};
const make = () => {
  const pile = new Pile(places, deep);
  let fell = 0;
  pile.onFall = (amount) => void (fell += amount);
  return { pile, fell: () => fell };
};

test("a finger leaves no snow behind it, slow or fast, also on a phone that draws seldom", () => {
  for (const every of [2, 9, 40]) {
    const { pile } = make();
    rub(pile, 90, 250, every);
    const behind = pile.snow.filter((_, i) => places[i]!.x > 120 && places[i]!.x < 235);
    expect(Math.max(...behind)).toBeLessThan(1);
  }
});

test("the same card can be pushed again, and nothing gets lost", () => {
  const { pile, fell } = make();
  rub(pile, 90, 250, 6);
  settle(pile);
  expect(fell()).toBe(0);
  rub(pile, 150, 395, 6);
  settle(pile);
  expect(fell()).toBeGreaterThan(sum(deep) / 3);
  // Less than one lump may still hang at each end.
  expect(Math.abs(sum(pile.snow) + fell() - sum(deep))).toBeLessThan(2);
});

test("it comes to rest without a finger, and comes back while it snows", () => {
  const { pile } = make();
  expect(pile.tap(190)).toBeGreaterThan(10);
  settle(pile);
  expect(sum(pile.snow)).toBeLessThan(sum(deep) - 10);
  for (let i = 0; pile.refill(deep, () => (i * 0.37) % 1); i++) {
    settle(pile);
    expect(i).toBeLessThan(1_000);
  }
  for (const [i, high] of pile.snow.entries()) expect(Math.abs(high - deep[i]!)).toBeLessThan(0.3);
});
