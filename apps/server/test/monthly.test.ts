import { afterAll, beforeEach, expect, test } from "bun:test";
import type { Person, Payment } from "@slashit/core";
import { eq } from "drizzle-orm";
import { checkMonthly } from "../src/monthly";
import { history, monthlySplits, notices, payments, splitMonths } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
let friend: Person;
/** Nine in the morning in India, when it asks. */
const at = (day: string, time = "09:00") => new Date(`${day}T${time}:00+05:30`);
beforeEach(async () => {
  await t.reset();
  t.clock.now = at("2027-01-31");
  asha = await t.signUp("+919000000001", "Asha");
  rahul = await t.signUp("+919000000002", "Rahul");
  friend = await addFriend(asha, "Rahul", rahul.me.phone!);
});
afterAll(() => t.close());

const toggle = (client: Client, id: string, yes: boolean) => client.callNew("POST", `/payments/${id}/monthly`, { yes });
const bills = () => t.db.select().from(payments).orderBy(payments.paidAt);
const rent = async (groupId?: string) => {
  const input = payment([[friend, 30001]], { groupId, amountPaise: 60001, note: "Rent", paidAt: t.clock.now.toISOString(), upiRef: "123456789012", sourceApp: "gpay" });
  const { body } = await asha.callNew("POST", "/payments", input);
  expect(body.monthly).toBeNull();
  return body;
};

const get = async (id: string): Promise<Payment> => (await asha.callNew("GET", `/payments/${id}`)).body;
const answer = (who: Client, id: string, question: string, bill?: ReturnType<typeof payment>, sure?: boolean) =>
  who.callNew("POST", `/payments/${id}/monthly/${question}`, bill ? { yes: true, bill, sure } : { yes: false });
const isThat = (id: string, question: string, same: string) => asha.callNew("POST", `/payments/${id}/monthly/${question}`, { yes: true, same });
const ours = () => t.db.select().from(notices).where(eq(notices.userId, asha.me.id)).orderBy(notices.createdAt);
const start = async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2027-02-28");
  const question = (await get(bill.id)).monthly!.questions[0]!;
  return { bill, question };
};

test("two opens catch up once per month and only ask the payer, even after a short month", async () => {
  const bill = await rent();
  await Promise.all([toggle(asha, bill.id, true), toggle(asha, bill.id, true)]);
  expect(await t.db.$count(monthlySplits)).toBe(1);
  await checkMonthly(t.db, new Date(at("2027-02-28").getTime() - 1));
  expect(await ours()).toHaveLength(0);
  t.clock.now = at("2027-04-30");
  await Promise.all([checkMonthly(t.db, t.clock.now), checkMonthly(t.db, t.clock.now)]);
  const rule = (await get(bill.id)).monthly!;
  expect(rule.questions.map((q) => q.dueAt)).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"].map((day) => at(day).toISOString()));
  expect(rule.questions.every((q) => q.expiresAt === at("2027-05-30").toISOString())).toBe(true);
  expect(rule.nextAt).toBe(at("2027-05-31").toISOString());
  expect(await ours()).toHaveLength(3);
  expect(await bills()).toHaveLength(1);
  expect(await t.db.$count(notices, eq(notices.userId, rahul.me.id))).toBe(1);
  expect((await rahul.callNew("GET", "/activity")).body).toHaveLength(1);
});

test("two yeses save one ordinary bill, with new shares, history and a way to disagree", async () => {
  const { bill, question } = await start();
  expect((await asha.callNew("GET", "/notices")).body.list[0]).toMatchObject({ title: "Paid ₹600.01 for Rent again?", paymentId: bill.id, monthly: true, asks: false });
  const changed = payment([[friend, 45001]], { amountPaise: 90001 });
  const [one, two] = await Promise.all([answer(asha, bill.id, question.id, changed), answer(asha, bill.id, question.id, changed)]);
  expect(one.status).toBe(200);
  expect(two.body.id).toBe(one.body.id);
  expect(one.body).toMatchObject({ amountPaise: 90001, title: "Rent", paidAt: question.dueAt, upiRef: null, sourceApp: null, image: null, shares: [{ amountPaise: 45001, agreed: null, claim: null, settledAt: null }] });
  expect((await bills()).map((p) => p.amountPaise)).toEqual([60001, 90001]);
  expect(await t.db.$count(history, eq(history.paymentId, one.body.id))).toBe(1);
  expect(await ours()).toHaveLength(0);
  expect(await t.db.$count(notices, eq(notices.userId, rahul.me.id))).toBe(2);
  const share = one.body.shares[0];
  expect((await rahul.callNew("POST", `/shares/${share.id}/agreed`, { yes: false })).body.shares[0].agreed).toBe(false);
  t.clock.now = at("2027-03-31");
  expect((await get(one.body.id)).monthly!.questions).toHaveLength(1);
  expect((await ours()).some((n) => n.title.includes("900.01"))).toBe(true);
});

test("the same question returns after three and six days, expires after thirty and creates no debt", async () => {
  const { bill, question } = await start();
  const [first] = await ours();
  for (const day of [2, 3, 5, 6, 10, 29, 30]) {
    t.clock.now = new Date(at("2027-02-28").getTime() + day * 86_400_000);
    await asha.callNew("GET", "/notices");
    if (day < 30) {
      const sent = day < 3 ? 0 : day < 6 ? 3 : 6;
      expect(await ours()).toMatchObject([{ id: first!.id, createdAt: new Date(at("2027-02-28").getTime() + sent * 86_400_000) }]);
    }
  }
  expect(await ours()).toHaveLength(0);
  expect((await get(bill.id)).monthly!.questions).toHaveLength(0);
  expect((await answer(asha, bill.id, question.id, payment([[friend, 100]]))).status).toBe(404);
  expect(await bills()).toHaveLength(1);
});

test("no skips only this month, stop cancels all unanswered months and preserves prior bills", async () => {
  t.clock.now = at("2028-01-30");
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2028-02-29");
  const first = (await get(bill.id)).monthly!.questions[0]!;
  expect(first.dueAt).toBe(t.clock.now.toISOString());
  expect((await answer(asha, bill.id, first.id)).body.monthly.questions).toHaveLength(0);
  t.clock.now = at("2028-03-30");
  expect((await get(bill.id)).monthly!.questions[0]!.dueAt).toBe(t.clock.now.toISOString());
  expect((await toggle(asha, bill.id, false)).body.monthly).toBeNull();
  await checkMonthly(t.db, at("2028-06-30"));
  expect(await ours()).toHaveLength(0);
  expect(await bills()).toMatchObject([{ id: bill.id }]);
});

test("neither a friend nor a stranger can see, answer, start or stop the payer's repeat", async () => {
  const { bill, question } = await start();
  const stranger = await t.signUp("+919000000003", "Priya");
  expect((await stranger.callNew("GET", `/payments/${bill.id}`)).status).toBe(404);
  expect((await rahul.callNew("GET", `/payments/${bill.id}`)).body.monthly).toBeUndefined();
  for (const who of [rahul, stranger]) {
    expect((await toggle(who, bill.id, true)).status).toBe(404);
    expect((await toggle(who, bill.id, false)).status).toBe(404);
    expect((await answer(who, bill.id, question.id)).status).toBe(404);
    expect((await answer(who, bill.id, question.id, payment([[friend, 100]]))).status).toBe(404);
  }
  expect(await t.db.$count(splitMonths)).toBe(2);
});

const settled = async (owner: Client) => {
  const group = (await owner.callNew("POST", "/groups", { name: "Flat" })).body;
  const other = owner === asha ? rahul : asha;
  await other.callNew("POST", `/invites/${group.code}/join`);
  const bill = await rent(group.id);
  await toggle(asha, bill.id, true);
  await asha.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true });
  return { group, bill };
};

test("a pending month lets a settled member leave and rejects a stale yes until the payer checks the new split", async () => {
  const { group, bill } = await settled(asha);
  const priya = await t.signUp("+919000000003", "Priya");
  await priya.callNew("POST", `/invites/${group.code}/join`);
  const stays = await addFriend(asha, "Priya", priya.me.phone!);
  t.clock.now = at("2027-02-28");
  const q = (await get(bill.id)).monthly!.questions[0]!;
  expect((await rahul.callNew("DELETE", `/groups/${group.id}/members/${rahul.me.id}`)).status).toBe(204);
  expect((await get(bill.id)).monthly!.missing).toEqual([friend.id]);
  expect((await answer(asha, bill.id, q.id, payment([[friend, 30001]], { groupId: group.id }))).status).toBe(409);
  expect(await bills()).toHaveLength(1);
  const next = await answer(asha, bill.id, q.id, payment([[stays, 24000]], { groupId: group.id }));
  expect(next.body.shares).toMatchObject([{ personId: stays.id, amountPaise: 24000, settledAt: null }]);
  t.clock.now = at("2027-03-31");
  expect((await get(next.body.id)).monthly).toMatchObject({ missing: [], questions: [{ dueAt: t.clock.now.toISOString() }] });
});

test("a former friend is named and never included or redistributed automatically", async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  await asha.call("POST", `/shares/${bill.shares[0].id}/settled`, { settled: true });
  expect((await asha.callNew("DELETE", `/balances/p_${friend.id}`)).status).toBe(204);
  t.clock.now = at("2027-02-28");
  const rule = (await get(bill.id)).monthly!;
  expect(rule.missing).toEqual([friend.id]);
  expect((await ours()).at(-1)!.title).toContain("Rahul");
  expect((await answer(asha, bill.id, rule.questions[0]!.id, payment([[friend, 100]]))).status).toBe(409);
  expect(await bills()).toHaveLength(1);
});

for (const leaving of [true, false]) test(leaving ? "the payer leaving ends the repeat" : "deleting the group ends the repeat", async () => {
  const { group, bill } = await settled(leaving ? rahul : asha);
  t.clock.now = at("2027-02-28");
  expect((await get(bill.id)).monthly!.questions).toHaveLength(1);
  expect((await asha.callNew("DELETE", `/groups/${group.id}` + (leaving ? `/members/${asha.me.id}` : ""))).status).toBe(204);
  expect(await t.db.$count(monthlySplits)).toBe(0);
  expect(await t.db.$count(splitMonths)).toBe(0);
  expect((await ours()).some((one) => one.title === "Monthly split stopped")).toBe(true);
  expect(await bills()).toHaveLength(1);
});

test("money given cannot start a repeat, and reclassifying a bill ends it", async () => {
  const { body } = await asha.callNew("POST", "/payments", payment([[friend, 96000]], { paidAt: t.clock.now.toISOString() }));
  await toggle(asha, body.id, true);
  expect((await asha.callNew("POST", `/payments/${body.id}/given`, { yes: true })).body.given).toBe(true);
  expect(await t.db.$count(monthlySplits)).toBe(0);
  expect((await toggle(asha, body.id, true)).status).toBe(409);
});

test("missed months stay individually answerable, and a later split wins even when confirmed first", async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2027-04-30");
  const [feb, mar, apr] = (await get(bill.id)).monthly!.questions;
  const newer = await answer(asha, bill.id, apr!.id, payment([[friend, 45000]], { amountPaise: 90000 }));
  expect(newer.body.monthly.questions).toHaveLength(2);
  expect((await ours()).every((notice) => notice.paymentId === newer.body.id && notice.title.includes("₹900"))).toBe(true);
  const older = await answer(asha, newer.body.id, feb!.id, payment([[friend, 30001]], { amountPaise: 60001 }));
  expect(older.body.monthly.templateId).toBe(newer.body.id);
  expect((await answer(asha, newer.body.id, mar!.id)).body.monthly.questions).toEqual([]);
  expect((await bills()).map((one) => one.amountPaise)).toEqual([60001, 60001, 90000]);
  await toggle(asha, bill.id, false);
  expect((await get(newer.body.id)).monthly).toBeNull();
  expect(await bills()).toHaveLength(3);
});

test("a failed save keeps the question and no part of a debt, then the payer can retry", async () => {
  const { bill, question } = await start();
  const outside = await addFriend(rahul, "Someone else");
  expect((await answer(asha, bill.id, question.id, payment([[outside, 100]]))).status).toBe(400);
  expect(await bills()).toHaveLength(1);
  expect((await get(bill.id)).monthly!.questions).toEqual([question]);
  expect(await ours()).toHaveLength(1);
  expect((await answer(asha, bill.id, question.id, payment([[friend, 30001]]))).status).toBe(200);
  expect(await bills()).toHaveLength(2);
});

/** As the app saves a screenshot. */
const shot = (day: string, time: string, extra: Partial<ReturnType<typeof payment>> = {}) =>
  asha.callNew("POST", "/payments", payment([[friend, 30001]], { amountPaise: 60001, payee: "Nair Homes", paidAt: at(day, time).toISOString(), upiRef: "223456789012", sourceApp: "gpay", sure: false, ...extra }));
const owed = async () => (await rahul.callNew("GET", "/balances")).body.owePaise;

test("this month's bill from a screenshot is not billed again", async () => {
  const { bill, question } = await start();
  const made = (await shot("2027-02-26", "20:15")).body;
  const again = payment([[friend, 30001]], { amountPaise: 60001 });
  const first = await answer(asha, bill.id, question.id, again);
  expect(first).toMatchObject({ status: 409, body: { error: "maybe_same", paymentId: made.id, same: { paymentId: made.id, amountPaise: 60001, by: null } } });
  expect(await bills()).toHaveLength(2);
  const told = await t.db.$count(notices, eq(notices.userId, rahul.me.id));
  const linked = await isThat(bill.id, question.id, made.id);
  expect(linked).toMatchObject({ status: 200, body: { id: made.id, upiRef: "223456789012", monthly: { templateId: made.id, questions: [] } } });
  expect((await isThat(bill.id, question.id, made.id)).body.id).toBe(made.id);
  expect(await bills()).toHaveLength(2);
  expect(await owed()).toBe(60002);
  expect(await ours()).toHaveLength(0);
  expect(await t.db.$count(notices, eq(notices.userId, rahul.me.id))).toBe(told);
  t.clock.now = at("2027-03-31");
  expect((await get(made.id)).monthly!.questions).toHaveLength(1);
});

test("the payer can say that it is another bill, and a changed price is found by its name", async () => {
  const { bill, question } = await start();
  const dearer = (await shot("2027-02-27", "10:00", { amountPaise: 65000, note: "rent" })).body;
  const again = payment([[friend, 30001]], { amountPaise: 60001 });
  expect((await answer(asha, bill.id, question.id, again)).body.paymentId).toBe(dearer.id);
  const sure = await answer(asha, bill.id, question.id, again, true);
  expect(sure.status).toBe(200);
  expect(sure.body.id).not.toBe(dearer.id);
  expect(await bills()).toHaveLength(3);
});

test("only a bill near that month's day is offered, and none that counts already or is no bill", async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  await shot("2027-04-28", "12:00");
  await asha.callNew("POST", "/payments", payment([[friend, 60001]], { amountPaise: 60001, note: "Rent", given: true, paidAt: at("2027-02-27").toISOString() }));
  t.clock.now = at("2027-04-30");
  const [feb, , apr] = (await get(bill.id)).monthly!.questions;
  const again = payment([[friend, 30001]], { amountPaise: 60001 });
  expect((await answer(asha, bill.id, feb!.id, again)).status).toBe(200);
  const latest = (await bills()).find((one) => one.paidAt.getTime() === at("2027-02-28").getTime())!;
  expect((await answer(asha, latest.id, apr!.id, again)).body.error).toBe("maybe_same");
});

test("a screenshot that comes after the yes is asked about too, but another bill is not", async () => {
  const { bill, question } = await start();
  const yes = (await answer(asha, bill.id, question.id, payment([[friend, 30001]], { amountPaise: 60001 }))).body;
  expect(await shot("2027-02-24", "19:30", { note: "Rent" })).toMatchObject({ status: 409, body: { error: "maybe_same", paymentId: yes.id } });
  // Another shop without a word about rent, and rent at another price.
  expect((await shot("2027-03-05", "19:30", { payee: "Kiran Stores" })).body.paymentId).toBe(yes.id);
  expect((await shot("2027-02-24", "19:30", { note: "rent", amountPaise: 61000 })).body.paymentId).toBe(yes.id);
  expect(await bills()).toHaveLength(2);
  // Something else, another month, and once the payer has said that it is a new one.
  expect((await shot("2027-02-24", "19:30", { amountPaise: 61000 })).status).toBe(200);
  expect((await shot("2027-03-20", "19:30", { note: "Rent", upiRef: "323456789012" })).status).toBe(200);
  expect((await shot("2027-02-24", "19:30", { upiRef: "423456789012", sure: true })).status).toBe(200);
});

test("a yes and a screenshot at the same moment make one bill", async () => {
  const { bill, question } = await start();
  const both = await Promise.all([answer(asha, bill.id, question.id, payment([[friend, 30001]], { amountPaise: 60001 })), shot("2027-02-28", "08:30", { note: "Rent" })]);
  expect(both.map((one) => one.status).sort()).toEqual([200, 409]);
  expect(await bills()).toHaveLength(2);
});

test("nobody can link a bill of someone else, or one that counts for a month already", async () => {
  const { bill, question } = await start();
  const hers = (await rahul.callNew("POST", "/payments", payment([[await addFriend(rahul, "Asha", asha.me.phone!), 100]]))).body;
  expect((await isThat(bill.id, question.id, hers.id)).status).toBe(409);
  expect((await isThat(bill.id, question.id, bill.id)).status).toBe(409);
  expect((await get(bill.id)).monthly!.questions).toHaveLength(1);
});

test("the phone rings in the morning, never at night", async () => {
  await asha.callNew("PUT", "/devices", { token: "phone-of-asha-0123456789" });
  const bill = await rent();
  await toggle(asha, bill.id, true);
  const rings = async (day: string, time: string) => {
    t.phones.sent.length = 0;
    t.clock.now = at(day, time);
    await rahul.callNew("GET", "/balances");
    await Bun.sleep(30);
    return t.phones.sent.map((one) => one.title);
  };
  const paid = "Paid ₹600.01 for Rent again?";
  expect(await rings("2027-02-28", "00:04")).toEqual([]);
  expect(await rings("2027-02-28", "08:59")).toEqual([]);
  expect(await ours()).toHaveLength(0);
  expect(await rings("2027-02-28", "09:12")).toEqual([paid]);
  // Three days later the first look is at night. It waits for the morning.
  expect(await rings("2027-03-03", "23:30")).toEqual([]);
  expect(await rings("2027-03-04", "03:00")).toEqual([]);
  expect(await rings("2027-03-04", "10:00")).toEqual([paid]);
  // Nobody was there all day when March was due. It is in the list at once.
  expect(await rings("2027-03-31", "22:10")).toEqual([]);
  expect((await ours()).filter((one) => one.text.startsWith("March"))).toHaveLength(1);
  expect(await rings("2027-04-01", "09:30")).toEqual([paid]);
});

test("a friend in the bill who was never in the group stays in it, and only who left is asked about", async () => {
  const group = (await asha.callNew("POST", "/groups", { name: "Flat" })).body;
  await rahul.callNew("POST", `/invites/${group.code}/join`);
  const meera = await addFriend(asha, "Meera");
  const both: [Person, number][] = [[friend, 20000], [meera, 20000]];
  const bill = (await asha.callNew("POST", "/payments", payment(both, { amountPaise: 60000, note: "Wi-Fi", groupId: group.id, paidAt: t.clock.now.toISOString() }))).body;
  await toggle(asha, bill.id, true);
  t.clock.now = at("2027-02-28");
  const one = (await get(bill.id)).monthly!;
  expect(one.missing).toEqual([]);
  expect((await ours()).at(-1)!.title).toBe("Paid ₹600 for Wi-Fi again?");
  const next = await answer(asha, bill.id, one.questions[0]!.id, payment(both, { amountPaise: 60000, groupId: group.id }));
  expect(next.status).toBe(200);
  for (const made of [bill, next.body]) await asha.call("POST", `/shares/${made.shares[0].id}/settled`, { settled: true });
  expect((await rahul.callNew("DELETE", `/groups/${group.id}/members/${rahul.me.id}`)).status).toBe(204);
  t.clock.now = at("2027-03-31");
  expect((await get(next.body.id)).monthly!.missing).toEqual([friend.id]);
  expect((await ours()).at(-1)!.title).toBe("Rahul is no longer in the group. Split with the rest?");
  // Whoever comes back is not missing any more.
  const { code } = (await asha.callNew("GET", `/groups/${group.id}`)).body;
  await rahul.callNew("POST", `/invites/${code}/join`);
  expect((await get(next.body.id)).monthly!.missing).toEqual([]);
});

test("deleting a yes by mistake goes back to the bill before it", async () => {
  const bill = await rent();
  await toggle(asha, bill.id, true);
  t.clock.now = at("2027-03-31");
  const [feb, mar] = (await get(bill.id)).monthly!.questions;
  const wrong = (await answer(asha, bill.id, feb!.id, payment([[friend, 45000]], { amountPaise: 90000 }))).body;
  expect((await asha.callNew("DELETE", `/payments/${wrong.id}`)).status).toBe(204);
  expect((await get(bill.id)).monthly).toMatchObject({ templateId: bill.id, questions: [{ id: mar!.id }] });
  expect(await ours()).toMatchObject([{ paymentId: bill.id, title: "Paid ₹600.01 for Rent again?" }]);
  expect((await asha.callNew("DELETE", `/payments/${bill.id}`)).status).toBe(204);
  expect(await t.db.$count(monthlySplits)).toBe(0);
});

test("a question says what the corrected bill says, and a no can come twice", async () => {
  const { bill, question } = await start();
  await asha.callNew("PUT", `/payments/${bill.id}`, payment([[friend, 35000]], { amountPaise: 70000, note: "Rent", paidAt: bill.paidAt }));
  expect((await ours())[0]!.title).toBe("Paid ₹700 for Rent again?");
  await asha.callNew("POST", `/payments/${bill.id}/note`, { note: "Flat" });
  expect((await ours())[0]!.title).toBe("Paid ₹700 for Flat again?");
  for (let i = 0; i < 2; i++) expect((await answer(asha, bill.id, question.id))).toMatchObject({ status: 200, body: { id: bill.id, monthly: { questions: [] } } });
});

test("a question that waits says at once that someone left the group, or is no friend any more", async () => {
  const { group, bill } = await settled(asha);
  t.clock.now = at("2027-02-28");
  await get(bill.id);
  expect((await ours()).at(-1)!.title).toBe("Paid ₹600.01 for Rent again?");
  await rahul.callNew("DELETE", `/groups/${group.id}/members/${rahul.me.id}`);
  const about = async () => (await ours()).find((one) => one.monthId)!.title;
  expect(await about()).toBe("Rahul is no longer in the group. Split with the rest?");
  expect((await asha.callNew("DELETE", `/balances/p_${friend.id}`)).status).toBe(204);
  expect(await about()).toBe("Rahul is no longer a friend. Split with the rest?");
});
