import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { matchRepayment, sumActivity, type Activity, type FriendDetail, type HistoryItem, type LoanRequest, type Notice, type Payment, type Person } from "@slashit/core";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let meera: Client;
let ravi: Client;
let kiran: Client;
/** Each as the other one has them on their list. */
let raviOfMeera: Person;
let meeraOfRavi: Person;
beforeEach(async () => {
  await t.reset();
  t.clock.now = new Date("2027-01-01T06:00:00Z");
  [meera, ravi, kiran] = await Promise.all([t.signUp("+919876543210", "Meera"), t.signUp("+919876543211", "Ravi"), t.signUp("+919876543212", "Kiran")]);
  raviOfMeera = await addFriend(meera, "Ravi", "+919876543211");
  meeraOfRavi = await addFriend(ravi, "Meera", "+919876543210");
});
afterAll(() => t.close());

const DAY = 86_400_000;
const later = (days: number) => void (t.clock.now = new Date(t.clock.now.getTime() + days * DAY));
const ask = (extra: object = {}, who = ravi) => who.callNew("POST", "/loans", { id: randomUUID(), personId: meeraOfRavi.id, amountPaise: 150000, dueOn: "2027-01-15", note: "", adjusts: true, ...extra });
const loan = (who: Client, id: string) => who.callNew("GET", `/loans/${id}`);
const notices = async (who: Client): Promise<Notice[]> => (await who.callNew("GET", "/notices")).body.list;
/** The newest ones can have the same time here, so it goes by what it says. */
const told = async (who: Client, title: string) => (await notices(who)).find((one) => one.title === title)?.text;
const friend = async (who: Client, key: string): Promise<FriendDetail> => (await who.callNew("GET", `/balances/${key}`)).body;
const withMeera = () => friend(ravi, `p_${meeraOfRavi.id}`);
const withRavi = () => friend(meera, `p_${raviOfMeera.id}`);
const activity = async (who: Client): Promise<Activity[]> => (await who.callNew("GET", "/activity")).body;
/** Asked, said yes to and sent. Returns its payment. */
async function lend(extra: object = {}): Promise<Payment> {
  const { body } = await ask(extra);
  await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
  return (await meera.callNew("POST", `/loans/${body.id}/sent`)).body;
}
const split = async (who: Client, person: Person, amountPaise: number, note = "Dinner") => (await who.callNew("POST", "/payments", payment([[person, amountPaise]], { amountPaise: 2 * amountPaise, note }))).body as Payment;
/** What the two see, each with their own sign. They always have to agree. */
async function both() {
  const [hers, his] = await Promise.all([withRavi(), withMeera()]);
  const cuts = (one: FriendDetail) => Object.fromEntries(one.items.map((item) => [item.shareId, item.cutPaise ?? 0]));
  expect(his.netPaise).toBe(0 - hers.netPaise);
  expect(cuts(his)).toEqual(cuts(hers));
  return { hers, his };
}

describe("asking to borrow", () => {
  test("the friend hears who, how much and until when, and can say yes or no", async () => {
    const { status, body } = await ask({ note: "Phone" });
    expect(status).toBe(200);
    expect(body).toMatchObject({ mine: true, state: "asked", amountPaise: 150000, dueOn: "2027-01-15", note: "Phone", adjusts: true, friend: { key: `p_${meeraOfRavi.id}`, name: "Meera", upiId: null } });
    expect(await notices(meera)).toMatchObject([{ title: "Ravi asks to borrow ₹1,500", text: "Until 15 January. Phone. Bills between you make it smaller", asks: true, loan: { id: body.id, asks: "answer" }, requestId: null, paymentId: null }]);
    expect((await withRavi()).loans).toMatchObject([{ id: body.id, mine: false, state: "asked" }]);
    expect((await withMeera()).loans).toMatchObject([{ id: body.id, mine: true, state: "asked" }]);
  });

  test("nothing counts as borrowed before the yes, or before the money is sent", async () => {
    const { body } = await ask();
    const nothing = async () => {
      expect(await both()).toMatchObject({ hers: { netPaise: 0, items: [] }, his: { netPaise: 0, items: [] } });
      expect(await activity(ravi)).toEqual([]);
    };
    await nothing();
    expect((await meera.callNew("POST", `/loans/${body.id}/sent`)).status).toBe(409);
    expect((await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true })).body).toMatchObject({ state: "accepted", mine: false });
    await nothing();
    expect(await notices(ravi)).toMatchObject([{ title: "Meera said yes to ₹1,500", asks: false, loan: { id: body.id, asks: null } }]);
  });

  test("the UPI ID to send it to is only for the lender, and only after a yes", async () => {
    const { body } = await ask();
    const ids = async () => [(await loan(ravi, body.id)).body.friend.upiId, (await loan(meera, body.id)).body.friend.upiId, (await withRavi()).loans![0]!.friend.upiId];
    expect(await ids()).toEqual([null, null, null]);
    expect((await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true })).body.friend.upiId).toBe("ravi@bank");
    expect(await ids()).toEqual([null, "ravi@bank", "ravi@bank"]);
  });

  test("a no is told, and the same friend cannot be asked again right away", async () => {
    const { body } = await ask();
    await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: false });
    expect(await notices(ravi)).toMatchObject([{ title: "Meera can't lend you ₹1,500", asks: false }]);
    expect(await notices(meera)).toEqual([]);
    expect((await withRavi()).loans).toEqual([]);
    expect(await ask()).toMatchObject({ status: 429, body: { error: "asked_today" } });
    later(1);
    expect((await ask()).status).toBe(200);
  });

  test("one request at a time, and sending it again does not ask twice", async () => {
    const id = randomUUID();
    await ask({ id });
    expect((await ask({ id })).body).toMatchObject({ id, state: "asked" });
    expect(await notices(meera)).toHaveLength(1);
    expect(await ask()).toMatchObject({ status: 409, body: { error: "already_asked" } });
  });

  test("taking it back and asking again cannot go on all day", async () => {
    for (let i = 0; i < 3; i++) {
      const { status, body } = await ask();
      expect(status).toBe(200);
      expect((await ravi.callNew("DELETE", `/loans/${body.id}`)).status).toBe(204);
      expect(await notices(meera)).toEqual([]);
    }
    expect(await ask()).toMatchObject({ status: 429, body: { error: "asked_today" } });
  });

  test("only friends who have each other on their lists", async () => {
    const meeraOfKiran = await addFriend(kiran, "Meera", "+919876543210");
    expect(await ask({ personId: meeraOfKiran.id }, kiran)).toMatchObject({ status: 403, body: { error: "not_friends" } });
    const nobody = await addFriend(ravi, "Priya");
    expect(await ask({ personId: nobody.id })).toMatchObject({ status: 409, body: { error: "not_joined" } });
    expect((await ask({ personId: raviOfMeera.id })).status).toBe(404);
    expect((await friend(kiran, `p_${meeraOfKiran.id}`)).loans).toBeUndefined();
    expect(await notices(meera)).toEqual([]);
  });

  test("the day has to be after today, in India", async () => {
    for (const dueOn of ["2026-12-31", "2027-01-01", "2030-01-01", "15 January", "2027-02-30"]) expect((await ask({ dueOn })).status).toBe(400);
    t.clock.now = new Date("2027-01-01T19:00:00Z"); // It is 2 January there by now.
    expect((await ask({ dueOn: "2027-01-02" })).status).toBe(400);
    expect((await ask({ dueOn: "2027-01-03" })).status).toBe(200);
  });
});

describe("answering", () => {
  test("on the notice, which leads on to sending the money", async () => {
    const { body } = await ask();
    const [notice] = await notices(meera);
    expect((await meera.callNew("POST", `/notices/${notice!.id}/answer`, { yes: true })).body).toEqual({ loanId: body.id });
    expect(await notices(meera)).toEqual([]);
    expect((await loan(meera, body.id)).body.state).toBe("accepted");
  });

  test("it counts once, also when it is tapped twice or on two phones", async () => {
    await ask();
    const [notice] = await notices(meera);
    const yes = () => meera.callNew("POST", `/notices/${notice!.id}/answer`, { yes: true });
    const answers = await Promise.all([yes(), yes(), yes()]);
    expect(answers.map((one) => one.status).sort()).toEqual([200, 404, 404]);
    // A second yes must never be taken as "I sent it".
    expect(await activity(meera)).toEqual([]);
    expect(await notices(ravi)).toHaveLength(1);
  });

  test("whoever asked cannot answer, and a stranger sees nothing at all", async () => {
    const { body } = await ask();
    for (const who of [ravi, kiran]) expect((await who.callNew("POST", `/loans/${body.id}/answer`, { yes: true })).status).toBe(404);
    expect((await loan(kiran, body.id)).status).toBe(404);
    expect((await kiran.callNew("DELETE", `/loans/${body.id}`)).status).toBe(404);
    expect((await kiran.callNew("POST", `/loans/${body.id}/sent`)).status).toBe(404);
    const [notice] = await notices(meera);
    expect((await kiran.callNew("POST", `/notices/${notice!.id}/answer`, { yes: true })).status).toBe(404);
    const { id } = await lendFrom(body.id);
    expect((await kiran.callNew("GET", `/payments/${id}`)).status).toBe(404);
    expect((await kiran.callNew("POST", `/loans/${id}/later`, { dueOn: "2027-02-01" })).status).toBe(404);
    expect(await activity(kiran)).toEqual([]);
  });

  test("the phone gets Accept and Reject, and an app from before this can answer too", async () => {
    await meera.callNew("PUT", "/devices", { token: "a-made-up-address-of-a-phone" });
    await ask();
    await Bun.sleep(30);
    const [notice] = await notices(meera);
    expect(t.phones.sent).toMatchObject([{ title: "Ravi asks to borrow ₹1,500", asks: true, accepts: true, requestId: null, loanId: notice!.loan!.id, noticeId: notice!.id }]);
    expect(t.phones.sent[0]!.text).not.toContain("Is this right?");
    expect((await meera.call("POST", `/notices/${notice!.id}/answer`, { yes: true })).status).toBe(200);
  });
});

/** Goes on from a request that waits for an answer. */
async function lendFrom(id: string): Promise<Payment> {
  await meera.callNew("POST", `/loans/${id}/answer`, { yes: true });
  return (await meera.callNew("POST", `/loans/${id}/sent`)).body;
}

describe("the loan", () => {
  test("is there for both once the money is sent, and the borrower is asked if it is right", async () => {
    const made = await lend({ note: "Phone" });
    expect(made).toMatchObject({ title: "Phone", amountPaise: 150000, payerPaise: 0, given: false, loan: { dueOn: "2027-01-15", adjusts: true }, shares: [{ name: "Ravi", amountPaise: 150000, agreed: null }] });
    const { hers, his } = await both();
    expect(hers).toMatchObject({ netPaise: 150000, loans: [], items: [{ direction: "owed", loan: { dueOn: "2027-01-15", adjusts: true } }] });
    expect(his).toMatchObject({ netPaise: -150000, restPaise: -150000, upiId: "meera@bank" });
    expect((await notices(ravi))[0]).toMatchObject({ title: "Meera says they sent you ₹1,500", text: "Phone. Give it back by 15 January. Is this right?", asks: true, paymentId: made.id });
    expect((await ravi.callNew("GET", `/balances/p_${meeraOfRavi.id}/history`)).body.list).toMatchObject([{ title: "Phone", kind: "added", loan: true, balancePaise: -150000 }]);
    expect((await ravi.callNew("GET", `/balances/p_${meeraOfRavi.id}/history`)).body.list[0]).not.toHaveProperty("apart");
  });

  test("without a note it is called a loan", async () => {
    expect((await lend()).title).toBe("Loan");
    expect((await notices(ravi))[0]!.text).toBe("Give it back by 15 January. Is this right?");
  });

  test("is made once, also when the yes is sent twice or tried again later", async () => {
    const { body } = await ask();
    await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
    const sent = () => meera.callNew("POST", `/loans/${body.id}/sent`);
    const all = [...(await Promise.all([sent(), sent(), sent()])), await sent()];
    expect(all.map((one) => one.status)).toEqual([200, 200, 200, 200]);
    expect(new Set(all.map((one) => one.body.id)).size).toBe(1);
    expect(await activity(meera)).toHaveLength(1);
    expect((await both()).hers.netPaise).toBe(150000);
  });

  test("costs nothing: what comes back is what was sent, also when it is late and got more time", async () => {
    const sneaky = { id: randomUUID(), personId: meeraOfRavi.id, amountPaise: 150000, dueOn: "2027-01-15", note: "Phone", interest: 10, feePaise: 5000, lateFeePaise: 5000 };
    await ravi.callNew("POST", "/loans", sneaky);
    await meera.callNew("POST", `/loans/${sneaky.id}/answer`, { yes: true });
    await meera.callNew("POST", `/loans/${sneaky.id}/sent`);
    const later22 = (await ravi.callNew("POST", `/loans/${sneaky.id}/later`, { dueOn: "2027-01-22" })).body.loan.later;
    await meera.callNew("POST", `/loans/${later22.id}/answer`, { yes: true });
    later(200);
    for (const [who, person, sign] of [[ravi, meeraOfRavi, -1], [meera, raviOfMeera, 1]] as const) {
      const { body } = await who.callNew("GET", `/payments/${sneaky.id}`);
      expect([body.amountPaise, body.payerPaise, body.shares.map((one: { amountPaise: number }) => one.amountPaise)]).toEqual([150000, 0, [150000]]);
      expect((await who.callNew("GET", `/balances/p_${person.id}`)).body.netPaise).toBe(sign * 150000);
    }
  });

  test("is nobody's spending", async () => {
    await lend({ note: "Dinner" });
    for (const who of [meera, ravi]) {
      const list = await activity(who);
      expect(list).toMatchObject([{ minePaise: 0, loan: { dueOn: "2027-01-15" } }]);
      expect(sumActivity(list).spentPaise).toBe(0);
    }
    expect(sumActivity(await activity(ravi)).takenOpenPaise).toBe(150000);
  });

  test("a no from the borrower is told in words that fit", async () => {
    const made = await lend();
    await ravi.callNew("POST", `/shares/${made.shares[0]!.id}/agreed`, { yes: false });
    expect((await notices(meera))[0]).toMatchObject({ title: "Ravi says you did not send them ₹1,500", paymentId: made.id });
  });

  test("closes once the lender confirms, and not before", async () => {
    const made = await lend();
    const shareId = made.shares[0]!.id;
    await ravi.callNew("POST", `/shares/${shareId}/settled`, { settled: true });
    expect((await both()).his.netPaise).toBe(-150000);
    await meera.callNew("POST", `/shares/${shareId}/settled`, { settled: true });
    expect((await both()).his.netPaise).toBe(0);
  });

  test("keeps what both agreed on, whatever an older app sends", async () => {
    const made = await lend();
    const fields = { amountPaise: 150000, payee: null, note: "For the phone", paidAt: made.paidAt, upiRef: null, sourceApp: null, groupId: null, shares: [{ personId: raviOfMeera.id, amountPaise: 150000 }] };
    expect((await meera.call("PUT", `/payments/${made.id}`, fields)).body).toMatchObject({ title: "For the phone", loan: { dueOn: "2027-01-15", adjusts: true } });
    const more = { ...fields, amountPaise: 200000, shares: [{ personId: raviOfMeera.id, amountPaise: 200000 }] };
    for (const change of [more, { ...fields, amountPaise: 300000 }, { ...fields, given: true }]) expect(await meera.call("PUT", `/payments/${made.id}`, change)).toMatchObject({ status: 409, body: { error: "loan" } });
    for (const who of [meera, ravi]) expect(await who.call("POST", `/payments/${made.id}/given`, { yes: true })).toMatchObject({ status: 409, body: { error: "loan" } });
    expect((await both()).hers.netPaise).toBe(150000);
  });

  test("the screenshot of sending it is known to be the same", async () => {
    const made = await lend();
    const { same } = (await meera.callNew("POST", "/payments/same", { id: randomUUID(), note: "", amountPaise: 150000, payee: "Ravi", paidAt: t.clock.now.toISOString(), upiRef: "700000000009", exact: true })).body;
    expect(same).toMatchObject({ paymentId: made.id });
  });

  test("the lender can let it go by deleting it", async () => {
    const made = await lend();
    expect((await meera.callNew("DELETE", `/payments/${made.id}`)).status).toBe(204);
    expect((await both()).hers.netPaise).toBe(0);
  });
});

describe("adjusting with bills", () => {
  test("on: a bill makes the loan smaller", async () => {
    await lend();
    await split(ravi, meeraOfRavi, 40000);
    const { hers, his } = await both();
    expect(hers.netPaise).toBe(110000);
    const [dinner, borrowed] = [hers.items.find((item) => !item.loan)!, hers.items.find((item) => item.loan)!];
    expect([dinner.cutPaise, borrowed.cutPaise]).toEqual([40000, 40000]);
    expect(his.netPaise).toBe(-110000);
  });

  test("on: money given makes it smaller too, so it can be given back in parts", async () => {
    await lend();
    await ravi.callNew("POST", "/payments", payment([[meeraOfRavi, 50000]], { amountPaise: 50000, given: true }));
    expect((await both()).his.items.find((item) => item.loan)!.cutPaise).toBe(50000);
  });

  test("off: no bill changes it, on any page, for either of them", async () => {
    const made = await lend({ adjusts: false });
    const dinner = await split(ravi, meeraOfRavi, 40000);
    const taxi = await split(meera, raviOfMeera, 10000, "Taxi");
    const { hers, his } = await both();
    const cutOf = (one: FriendDetail, id: string) => one.items.find((item) => item.paymentId === id)!.cutPaise ?? 0;
    for (const one of [hers, his]) expect([cutOf(one, made.id), cutOf(one, dinner.id), cutOf(one, taxi.id)]).toEqual([0, 10000, 10000]);
    // The sum is still right for an app that does not know about it.
    expect(his.netPaise).toBe(-150000 + 40000 - 10000);
    for (const who of [meera, ravi]) {
      const loans = (await activity(who)).find((one) => one.loan)!;
      expect(loans.friends[0]!.cutPaise).toBe(0);
      expect((await who.callNew("GET", `/payments/${made.id}`)).body.shares[0].cutPaise).toBe(0);
    }
    const [{ friends: ofRavi }, { friends: ofMeera }] = await Promise.all([ravi, meera].map(async (who) => (await who.callNew("GET", "/balances")).body));
    expect(ofRavi[0].apart).toEqual({ owePaise: 150000, owedPaise: 0 });
    expect(ofMeera[0].apart).toEqual({ owePaise: 0, owedPaise: 150000 });
    // The history says which steps are about it, so that the app can leave them out too.
    const { list } = (await ravi.callNew("GET", `/balances/p_${meeraOfRavi.id}/history`)).body;
    expect(list.map((one: HistoryItem) => [one.title, one.apart ?? false, one.balancePaise])).toEqual([["Taxi", false, -120000], ["Dinner", false, -110000], ["Loan", true, -150000]]);
  });

  test("off: it stays out of what holds someone in a group, and of what is cut there", async () => {
    await lend({ adjusts: false });
    const { body: group } = await meera.callNew("POST", "/groups", { name: "Flat" });
    await ravi.callNew("POST", `/invites/${group.code}/join`);
    await ravi.callNew("POST", "/payments", payment([[meeraOfRavi, 40000]], { amountPaise: 80000, groupId: group.id }));
    for (const who of [meera, ravi]) {
      const { leftPaise, members } = (await who.callNew("GET", `/groups/${group.id}`)).body;
      expect(Math.abs(leftPaise)).toBe(40000);
      expect(members.every((member: { isMe: boolean; unsettled?: true }) => member.isMe || who === ravi || member.unsettled)).toBe(true);
    }
  });

  test("off: paying the rest leaves the loan open, and the loan can be paid alone", async () => {
    const made = await lend({ adjusts: false });
    const taxi = await split(meera, raviOfMeera, 10000, "Taxi");
    await ravi.callNew("POST", `/balances/p_${meeraOfRavi.id}/settle`, { shareIds: [taxi.shares[0]!.id] });
    const his = await withMeera();
    expect(his.items.find((item) => item.paymentId === taxi.id)!.claim).toMatchObject({ by: "you" });
    expect(his.items.find((item) => item.paymentId === made.id)!.claim).toBeNull();
  });
});

describe("a screenshot of giving it back", () => {
  const receipt = (amountPaise: number, received = false) => ({ upiRef: "700000000001", upiId: null, name: received ? "Ravi" : "Meera", amountPaise, received });
  const match = async (who: Client, amountPaise: number, received = false) => matchRepayment(receipt(amountPaise, received), (await who.callNew("POST", "/repayments/check", { upiRef: "700000000001", upiId: null })).body.choices);
  const repay = async (who: Client, key: string, amountPaise: number, received = false) => who.callNew("POST", `/balances/${key}/repay`, { ...receipt(amountPaise, received), shareIds: (await match(who, amountPaise, received))!.shareIds });

  test("closes a loan that bills do not change, and nothing else", async () => {
    const made = await lend({ adjusts: false });
    await split(ravi, meeraOfRavi, 40000);
    expect((await repay(ravi, `p_${meeraOfRavi.id}`, 150000)).status).toBe(204);
    const his = await withMeera();
    expect(his.items.map((item) => [item.paymentId === made.id, item.claim !== null]).sort()).toEqual([[false, false], [true, true]]);
  });

  test("closes the bills and leaves that loan as it is", async () => {
    const made = await lend({ adjusts: false });
    await split(meera, raviOfMeera, 10000, "Taxi");
    expect((await match(meera, 10000, true))!.covers).toBe("bills");
    expect((await repay(meera, `p_${raviOfMeera.id}`, 10000, true)).status).toBe(204);
    const hers = await withRavi();
    expect(hers.items.find((item) => item.paymentId === made.id)!.claim).toBeNull();
    expect(hers.items.find((item) => item.paymentId !== made.id)!.claim).toMatchObject({ by: "you" });
  });

  test("finds the loan also beside a bill that it has nothing to do with", async () => {
    const made = await lend();
    await split(meera, raviOfMeera, 10000, "Taxi");
    expect(await match(ravi, 150000)).toMatchObject({ covers: "loan", shareIds: [made.shares[0]!.id] });
    const all = (await match(ravi, 160000))!;
    expect([all.covers, all.shareIds.length]).toEqual([undefined, 2]);
    // With a bill of Ravi's in it, paying all of the loan would be too much.
    await split(ravi, meeraOfRavi, 40000);
    expect(await match(ravi, 150000)).toBeNull();
    expect((await match(ravi, 120000))!.shareIds).toHaveLength(3);
  });

  for (const adjusts of [true, false])
    test(`does not guess when a bill is as large as a loan that bills ${adjusts ? "make smaller" : "do not change"}`, async () => {
      await lend({ adjusts });
      await split(meera, raviOfMeera, 150000, "Phone");
      expect(await match(ravi, 150000)).toBeNull();
      await split(meera, raviOfMeera, 10000, "Taxi");
      expect(await match(ravi, 150000)).toBeNull();
      expect((await match(ravi, 310000))!.shareIds).toHaveLength(3);
    });
});

describe("when nobody answers", () => {
  test("a request ends after 3 days, and whoever asked hears it", async () => {
    const { body } = await ask();
    later(2.9);
    await kiran.callNew("GET", "/people");
    expect((await loan(ravi, body.id)).body.state).toBe("asked");
    later(0.2);
    await kiran.callNew("GET", "/people");
    expect((await loan(ravi, body.id)).status).toBe(404);
    expect(await notices(meera)).toEqual([]);
    expect(await notices(ravi)).toMatchObject([{ title: "Meera did not answer", text: "You asked to borrow ₹1,500. You can ask someone else", asks: false }]);
    expect((await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true })).status).toBe(404);
    expect(await activity(ravi)).toEqual([]);
  });

  test("after a yes, the lender is asked once if they sent it, and a yes makes the loan", async () => {
    const { body } = await ask();
    await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
    for (let i = 0; i < 2; i++) {
      later(i ? 0.1 : 1.1);
      await kiran.callNew("GET", "/people");
    }
    const asked = await notices(meera);
    expect(asked).toMatchObject([{ title: "Did you send Ravi ₹1,500?", asks: true, loan: { id: body.id, asks: "sent" } }]);
    expect((await meera.callNew("POST", `/notices/${asked[0]!.id}/answer`, { yes: true })).body).toEqual({ paymentId: body.id });
    expect((await both()).hers.netPaise).toBe(150000);
  });

  test("a no to that ends it, and the borrower hears it", async () => {
    const { body } = await ask();
    await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
    later(1.1);
    const [asked] = await notices(meera);
    await meera.callNew("POST", `/notices/${asked!.id}/answer`, { yes: false });
    expect((await notices(ravi))[0]).toMatchObject({ title: "Meera can't send ₹1,500 after all" });
    expect((await withMeera()).loans).toEqual([]);
  });

  test("without an answer it ends too and holds up nothing, but money that was sent can still be said", async () => {
    const { body } = await ask();
    await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
    later(3.1);
    await kiran.callNew("GET", "/people");
    expect((await notices(ravi))[0]).toMatchObject({ title: "Meera did not say that they sent ₹1,500" });
    expect(await notices(meera)).toMatchObject([{ title: "₹1,500 for Ravi is not counted", asks: false, loan: { id: body.id, asks: null } }]);
    expect((await withMeera()).loans).toEqual([]);
    expect((await loan(ravi, body.id)).status).toBe(404);
    expect((await ask()).status).toBe(200);
    // The money has moved, whatever the clock says.
    expect((await loan(meera, body.id)).body.state).toBe("unsent");
    expect((await meera.callNew("POST", `/loans/${body.id}/sent`)).status).toBe(200);
    expect((await both()).his.netPaise).toBe(-150000);
  });

  test("taking it back while the money is on its way does not lose the loan", async () => {
    const { body } = await ask();
    await meera.callNew("POST", `/loans/${body.id}/answer`, { yes: true });
    await ravi.callNew("DELETE", `/loans/${body.id}`);
    expect((await notices(meera))[0]).toMatchObject({ title: "Ravi does not need ₹1,500 any more", loan: { id: body.id, asks: null } });
    expect((await ravi.callNew("DELETE", `/balances/p_${meeraOfRavi.id}`)).status).toBe(204);
    expect((await meera.callNew("POST", `/loans/${body.id}/sent`)).status).toBe(200);
    const { friends } = (await ravi.callNew("GET", "/balances")).body;
    expect(friends).toMatchObject([{ name: "Meera", netPaise: -150000 }]);
  });

  test("unfriending ends a request", async () => {
    const { body } = await ask();
    expect((await meera.callNew("DELETE", `/balances/p_${raviOfMeera.id}`)).status).toBe(204);
    expect(await notices(meera)).toEqual([]);
    expect((await loan(ravi, body.id)).status).toBe(404);
  });
});

describe("more time", () => {
  const moreTime = (id: string, dueOn = "2027-01-22", who = ravi) => who.callNew("POST", `/loans/${id}/later`, { dueOn });

  test("the lender says yes, and the new day counts for both", async () => {
    const { id } = await lend();
    const { status, body } = await moreTime(id);
    expect(status).toBe(200);
    expect(body.loan).toMatchObject({ dueOn: "2027-01-15", later: { dueOn: "2027-01-22", mine: true } });
    // Whoever asks for it has the money, so that is not asked any more.
    expect(body.shares[0].agreed).toBe(true);
    const [notice] = await notices(meera);
    expect(notice).toMatchObject({ title: "Until 22 January? Ravi asks for more time", text: "Loan, ₹1,500. Without an answer, 15 January stays", asks: true, paymentId: id, loan: { asks: "answer" } });
    expect((await meera.callNew("POST", `/notices/${notice!.id}/answer`, { yes: true })).body).toEqual({ paymentId: id });
    for (const who of [meera, ravi]) expect((await who.callNew("GET", `/payments/${id}`)).body.loan).toEqual({ dueOn: "2027-01-22", adjusts: true });
    expect(await told(ravi, "Meera gave you more time")).toBe("Loan, ₹1,500. Give it back by 22 January");
  });

  test("after a no, and without an answer, the old day stays", async () => {
    const { id } = await lend();
    const { loan: asked } = (await moreTime(id)).body;
    await meera.callNew("POST", `/loans/${asked.later.id}/answer`, { yes: false });
    expect(await told(ravi, "Meera said no to more time")).toBe("Loan, ₹1,500. Give it back by 15 January");
    expect(await moreTime(id)).toMatchObject({ status: 429 });
    later(1);
    expect((await moreTime(id)).status).toBe(200);
    later(3.1);
    await kiran.callNew("GET", "/people");
    expect(await told(ravi, "Meera did not answer")).toBe("Loan, ₹1,500. Give it back by 15 January");
    expect((await ravi.callNew("GET", `/payments/${id}`)).body.loan).toEqual({ dueOn: "2027-01-15", adjusts: true });
  });

  test("only the borrower can ask, for a later day, and once at a time", async () => {
    const { id, shares } = await lend();
    expect((await moreTime(id, "2027-01-22", meera)).status).toBe(404);
    expect((await moreTime(id, "2027-01-15")).status).toBe(400);
    expect((await moreTime(id, "2027-01-10")).status).toBe(400);
    expect((await moreTime(id)).status).toBe(200);
    expect(await moreTime(id, "2027-01-29")).toMatchObject({ status: 409, body: { error: "already_asked" } });
    const bill = await split(meera, raviOfMeera, 10000);
    expect((await moreTime(bill.id)).status).toBe(404);
    await ravi.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled: true });
    await meera.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled: true });
    const [notice] = (await notices(meera)).filter((one) => one.loan);
    expect((await meera.callNew("POST", `/notices/${notice!.id}/answer`, { yes: true })).status).toBe(404);
  });

  test("is not asked any more once the loan is paid back, and nobody hears about it later", async () => {
    const { id, shares } = await lend();
    await moreTime(id);
    for (const who of [ravi, meera]) await who.callNew("POST", `/shares/${shares[0]!.id}/settled`, { settled: true });
    expect((await notices(meera)).filter((one) => one.asks)).toEqual([]);
    expect((await meera.callNew("GET", `/payments/${id}`)).body.loan).toEqual({ dueOn: "2027-01-15", adjusts: true });
    later(3.1);
    await kiran.callNew("GET", "/people");
    expect(await told(ravi, "Meera did not answer")).toBeUndefined();
  });
});

test("a loan cannot become a monthly bill", async () => {
  const bill = await lend();
  expect(bill.monthly).toBeUndefined();
  expect((await meera.callNew("POST", `/payments/${bill.id}/monthly`, { yes: true })).status).toBe(409);
});
