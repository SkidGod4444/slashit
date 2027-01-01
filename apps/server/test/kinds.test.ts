import { afterAll, beforeEach, expect, test } from "bun:test";
import type { Activity, GroupSpending, Person } from "@slashit/core";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client;
let rahulOfAsha: Person;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul")]);
  rahulOfAsha = await addFriend(asha, "Rahul", "+919876543211");
});
afterAll(() => t.close());

const pay = async (payee: string | null, note: string | null, more = {}) => expect((await asha.callNew("POST", "/payments", payment([[rahulOfAsha, 10000]], { payee, note, sure: true, ...more }))).status).toBeLessThan(300);
/** The title and the kind of each payment, by title. */
const kinds = async (who: Client) => ((await who.callNew("GET", "/activity")).body as Activity[]).map(({ title, spentOn }) => [title, spentOn]).sort();

test("both sides hear the kind, also when only the shop's name tells it", async () => {
  await pay("SHARMA DHABA", "With Rahul");
  await pay("City Diagnostics", null);
  await pay("Dinesh Rawat", null);
  const expected = [["Payment to City Diagnostics", "health"], ["Payment to Dinesh Rawat", undefined], ["With Rahul", "food"]];
  expect(await kinds(asha)).toEqual(expected);
  expect(await kinds(rahul)).toEqual(expected);
});

test("a note for one payment sorts the others to the same shopkeeper, and a changed note changes it", async () => {
  await pay("DINESH RAWAT", null);
  const id = crypto.randomUUID();
  await pay("Dinesh Rawat", "Chai", { id });
  expect(await kinds(asha)).toEqual([["Chai", "food"], ["Payment to Dinesh Rawat", "food"]]);
  await asha.callNew("POST", `/payments/${id}/note`, { note: "Haircut" });
  expect(await kinds(asha)).toEqual([["Haircut", "health"], ["Payment to Dinesh Rawat", "health"]]);
});

test("nothing is learned from a payment to a friend, and money given has no kind", async () => {
  await pay("RAHUL KUMAR", "Dinner");
  await pay("Rahul Kumar", null);
  await pay("Rahul Kumar", "Lunch", { given: true, amountPaise: 10000 });
  expect(await kinds(asha)).toEqual([["Dinner", "food"], ["Lunch", undefined], ["Payment to Rahul Kumar", undefined]]);
});

test("a group hears the kind too, and nothing from payments outside of it", async () => {
  const { body: group } = await asha.call("POST", "/groups", { name: "Flat" });
  await rahul.call("POST", `/invites/${group.code}/join`);
  await pay("Dinesh Rawat", "With everyone", { groupId: group.id });
  await pay("Dinesh Rawat", "Haircut");
  await pay("Verma General Store", "With everyone", { groupId: group.id });
  const { bills } = (await rahul.call("GET", `/groups/${group.id}/spending`)).body as GroupSpending;
  expect(bills.map((bill) => bill.spentOn ?? "nothing").sort()).toEqual(["nothing", "shopping"]);
});

test("the shop's name itself is not in the lists", async () => {
  await pay("City Diagnostics", "With Rahul");
  for (const path of ["/activity", "/balances", `/balances/u_${asha.me.id}`]) {
    const { status, body } = await rahul.callNew("GET", path);
    expect(status).toBe(200);
    expect(JSON.stringify(body)).not.toContain("Diagnostics");
  }
});
