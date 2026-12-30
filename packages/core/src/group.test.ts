import { expect, test } from "bun:test";
import { groupIcon, type GroupIcon } from "./group";

test("a group gets an icon that fits its name", () => {
  const icons: Record<string, GroupIcon> = { "Goa trip": "beach", "Jaipur trip": "plane", Flat: "home", "Flat 402": "home", flatmates: "home", "Priya's Birthday Party": "cake", "Office lunch": "work", "NEW YEAR": "party", "Manali 2027": "mountain", "Chai gang": "cup", "🍕 night, pizza": "food" };
  for (const [name, icon] of Object.entries(icons)) expect([name, groupIcon(name)]).toEqual([name, icon]);
});

test("any other name gets the coin, also when a word is only inside another one", () => {
  // "car" in Oscar, "sea" in Season, "tea" in Steam.
  for (const name of ["Oscar", "Season 2", "Steam", "Xyz", "", "   ", "दोस्त", "🎉"]) expect(groupIcon(name)).toBe("coin");
});
