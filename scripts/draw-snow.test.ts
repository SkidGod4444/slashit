import { expect, test } from "bun:test";
import { drawings, SNOW } from "./draw-snow";

test("the drawn snow is the snow that moves, so nothing jumps when a finger touches it", async () => {
  for (const [name, drawing] of Object.entries(drawings())) expect(await Bun.file(SNOW + name).text()).toBe(drawing);
});
