import { expect, test } from "bun:test";
import type { Friend } from "@slashit/core";
import { canAsk } from "./loans";

const friend = (name: string, more: Partial<Friend> = {}): Friend => ({ key: `p_${name}`, personId: name, name, username: null, phone: null, email: null, joined: true, photo: null, netPaise: 0, openCount: 0, restPaise: 0, lastPaidAt: null, ...more });

test("Home offers to borrow only from friends on SlashIt who are on my own list", () => {
  const list = [friend("Meera"), friend("Kiran", { joined: false }), friend("Ravi", { key: "u_ravi", personId: null }), friend("Priya", { netPaise: -50000 })];
  expect(canAsk(list).map(({ name }) => name)).toEqual(["Meera", "Priya"]);
  expect(canAsk(list.slice(1, 3))).toEqual([]);
});
