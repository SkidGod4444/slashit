import { expect, test } from "bun:test";
import { coverScale, cropOf, keepCovered, MAX_ZOOM, zoomAround } from "./crop";

const wide = { width: 4000, height: 3000 };
const tall = { width: 1080, height: 2400 };
const WINDOW = 300;
const still = { zoom: 1, x: 0, y: 0 };

test("a picture that was not touched is cut in its middle", () => {
  expect(cropOf(wide, WINDOW, still)).toEqual({ originX: 500, originY: 0, width: 3000, height: 3000 });
  expect(cropOf(tall, WINDOW, still)).toEqual({ originX: 0, originY: 660, width: 1080, height: 1080 });
});

test("moving the picture to the right shows more of its left", () => {
  // At this size, one point on the screen is ten pixels of the picture.
  expect(coverScale(wide, WINDOW)).toBe(0.1);
  expect(cropOf(wide, WINDOW, { zoom: 1, x: 20, y: 0 })).toEqual({ originX: 300, originY: 0, width: 3000, height: 3000 });
  expect(cropOf(wide, WINDOW, { zoom: 2, x: 0, y: -30 })).toEqual({ originX: 1250, originY: 900, width: 1500, height: 1500 });
});

test("the picture always covers the window", () => {
  expect(keepCovered(wide, WINDOW, { zoom: 0.3, x: 900, y: 5 })).toEqual({ zoom: 1, x: 50, y: 0 });
  expect(keepCovered(wide, WINDOW, { zoom: 99, x: 0, y: 0 }).zoom).toBe(MAX_ZOOM);
});

test("whatever is done, the cut is a square inside the picture", () => {
  for (const picture of [wide, tall, { width: 1, height: 1 }, { width: 301, height: 299 }, { width: 50, height: 5000 }])
    for (const zoom of [0.1, 1, 1.37, 5, 40])
      for (const x of [-1e5, -33.3, 0, 12.7, 1e5])
        for (const y of [-1e5, 0, 47.1, 1e5]) {
          const { originX, originY, width, height } = cropOf(picture, WINDOW, { zoom, x, y });
          expect(width).toBe(height);
          expect(width).toBeGreaterThanOrEqual(1);
          expect(Math.min(originX, originY)).toBeGreaterThanOrEqual(0);
          expect(originX + width).toBeLessThanOrEqual(picture.width);
          expect(originY + height).toBeLessThanOrEqual(picture.height);
          expect([originX, originY, width].every(Number.isInteger)).toBe(true);
        }
});

test("the point between the fingers stays under them", () => {
  const point = { x: 60, y: -40 };
  const before = { zoom: 1.5, x: 10, y: 5 };
  const after = zoomAround(before, 3, point);
  // The same spot of the picture, measured from its middle.
  expect((point.x - after.x) / after.zoom).toBeCloseTo((point.x - before.x) / before.zoom);
  expect((point.y - after.y) / after.zoom).toBeCloseTo((point.y - before.y) / before.zoom);
});
