import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { groupSpent, type GroupDetail, type GroupSpending } from "@slashit/core";
import { eq } from "drizzle-orm";
import { groupMembers, payments, users } from "../src/schema";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client;
let rahul: Client;
let priya: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul, priya] = await Promise.all([t.signUp("+919876543210", "Asha", "asha@bank"), t.signUp("+919876543211", "Rahul K"), t.signUp("+919876543212", "Priya")]);
});
afterAll(() => t.close());

const make = async (name = "Goa trip"): Promise<GroupDetail> => (await asha.call("POST", "/groups", { name })).body;
const join = (who: Client, code: string) => who.call("POST", `/invites/${code}/join`);
const names = (group: GroupDetail) => group.members.map((member) => member.name);

describe("joining", () => {
  test("a new group has a code, and only its maker in it", async () => {
    const group = await make(" Goa trip ");
    expect(group).toEqual({
      id: group.id,
      name: "Goa trip",
      mine: true,
      code: expect.stringMatching(/^[2-9A-HJKMNP-TV-Z]{8}$/),
      netPaise: 0,
      leftPaise: 0,
      spentPaise: 0,
      payments: [],
      earlier: { payments: [], paid: 0 },
      members: [{ id: `u_${asha.me.id}`, userId: asha.me.id, name: "Asha", username: null, phone: "+919876543210", email: null, joined: true, photo: null, isMe: true, netPaise: 0, restPaise: 0, leftPaise: 0 }],
    });
    expect((await make("Flat")).code).not.toBe(group.code);
  });

  test("whoever has the code sees what it is for, and joins with it", async () => {
    const { id, code } = await make();
    await addFriend(rahul, "Asha didi", "+919876543210");
    const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
    expect((await rahul.call("GET", `/invites/${typed}`)).body).toEqual({ groupId: id, name: "Goa trip", madeBy: "Asha didi", madeAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), members: 1, known: ["Asha didi"], joined: false });
    const joined = await join(rahul, typed);
    expect(joined.status).toBe(200);
    expect(joined.body).toMatchObject({ id, mine: false, code });
    expect(names(joined.body)).toEqual(["Asha didi", "Rahul K"]);
    expect(names((await asha.call("GET", `/groups/${id}`)).body)).toEqual(["Asha", "Rahul K"]);
    expect((await rahul.call("GET", `/invites/${code}`)).body).toMatchObject({ members: 2, joined: true });
    expect((await rahul.call("GET", "/groups")).body.map((group: GroupDetail) => group.id)).toEqual([id]);
  });

  test("an invite names only those in the group whom I know already", async () => {
    const { code } = await make();
    await join(rahul, code);
    expect((await priya.call("GET", `/invites/${code}`)).body).toMatchObject({ madeBy: "Asha", members: 2, known: [] });
    await addFriend(priya, "Rahul bhai", "+919876543211");
    const { body } = await priya.call("GET", `/invites/${code}`);
    expect(body).toMatchObject({ madeBy: "Asha", members: 2, known: ["Rahul bhai"] });
    expect(JSON.stringify(body)).not.toContain("+91");
    expect((await asha.call("GET", `/invites/${code}`)).body).toMatchObject({ madeBy: "you", known: [], joined: true });
  });

  test("the maker hears about it once, even if someone joins twice", async () => {
    const { id, code } = await make();
    await join(rahul, code);
    expect((await join(rahul, code)).status).toBe(200);
    expect(names((await asha.call("GET", `/groups/${id}`)).body)).toEqual(["Asha", "Rahul K"]);
    expect((await asha.call("GET", "/notices")).body.list).toMatchObject([{ title: "Rahul K joined Goa trip", text: "They used your invite", paymentId: null }]);
    expect((await rahul.call("GET", "/notices")).body.list).toEqual([]);
  });

  test("a wrong code, an old code and no code get the same answer", async () => {
    const { id, code } = await make();
    const { body: changed } = await asha.call("POST", `/groups/${id}/code`);
    expect(changed.code).not.toBe(code);
    for (const wrong of [code, "22222222", "nonsense"])
      for (const reply of [await rahul.call("GET", `/invites/${wrong}`), await join(rahul, wrong)]) expect([reply.status, reply.body.error]).toEqual([404, "wrong_invite"]);
    expect((await join(rahul, changed.code)).status).toBe(200);
    expect((await t.call("GET", `/invites/${changed.code}`)).status).toBe(401);
  });

  test("a group stops at 50 people", async () => {
    const { id, code } = await make();
    const crowd = await t.db.insert(users).values(Array.from({ length: 48 }, (_, i) => ({ phone: `+9170000000${10 + i}` }))).returning({ userId: users.id });
    await t.db.insert(groupMembers).values(crowd.map(({ userId }) => ({ groupId: id, userId })));
    const replies = await Promise.all([join(rahul, code), join(priya, code)]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect((await asha.call("GET", `/groups/${id}`)).body.members).toHaveLength(50);
  });
});

describe("adding people from a group", () => {
  test("they are linked to their account, with the number they gave", async () => {
    const { code } = await make();
    await join(rahul, code);
    const { body: friend } = await asha.call("POST", "/people", { name: "Rahul", phone: "9876543211", userId: rahul.me.id });
    expect(friend).toMatchObject({ name: "Rahul", phone: "+919876543211", email: null, joined: true });
    expect((await asha.call("POST", "/people", { name: "Again", userId: rahul.me.id })).body).toEqual(friend);
    await asha.call("POST", "/payments", payment([[friend, 32000]]));
    expect((await rahul.call("GET", "/balances")).body.owePaise).toBe(32000);
    // He owes her, so he may add her too, also without a group.
    expect((await rahul.call("POST", "/people", { name: "Asha", userId: asha.me.id })).body.joined).toBe(true);
  });

  test("a stranger cannot be added by the id of their account", async () => {
    const reply = await asha.call("POST", "/people", { name: "Rahul", userId: rahul.me.id });
    expect([reply.status, reply.body.error]).toEqual([400, "unknown_person"]);
  });

  test("someone who gives the number of a friend of mine does not become that friend", async () => {
    const { code } = await make();
    const { body: priya } = await asha.call("POST", "/people", { name: "Priya", phone: "9876543212" });
    const { body: dinner } = await asha.call("POST", "/payments", payment([[priya, 32000]]));
    await rahul.call("PATCH", "/me", { name: "Priya", phone: "9876543212", upiId: "priya@bank" });
    await join(rahul, code);
    const { body: added } = await asha.call("POST", "/people", { name: "Priya", phone: "9876543212", userId: rahul.me.id });
    expect(added).toMatchObject({ phone: null, joined: true });
    expect(added.id).not.toBe(priya.id);
    expect((await rahul.call("GET", `/payments/${dinner.id}`)).status).toBe(404);
  });
});

describe("payments", () => {
  /** Asha pays 960 for all three. Everyone but her has a share of 320. */
  async function dinner() {
    const { id, code } = await make();
    await join(rahul, code);
    await join(priya, code);
    const [r, p] = [await addFriend(asha, "Rahul", "+919876543211"), await addFriend(asha, "Priya", "+919876543212")];
    const { body } = await asha.call("POST", "/payments", payment([[r, 32000], [p, 32000]], { groupId: id }));
    return { id, code, dinner: body };
  }

  test("everyone sees the payments of the group, each with their own side of it", async () => {
    const { id, dinner: saved } = await dinner();
    expect(saved.group).toEqual({ id, name: "Goa trip" });
    // Rahul pays Asha back a part by paying for a taxi.
    const didi = await addFriend(rahul, "Asha didi", "+919876543210");
    await rahul.call("POST", "/payments", payment([[didi, 10000]], { groupId: id, note: "Taxi", amountPaise: 20000, paidAt: "2026-12-29T10:00:00Z" }));
    await rahul.call("POST", "/payments", payment([[didi, 5000]], { note: "Not in the group" }));

    const seen = async (who: Client) => (await who.call("GET", `/groups/${id}`)).body as GroupDetail;
    const [a, r, p] = await Promise.all([seen(asha), seen(rahul), seen(priya)]);
    expect([a.netPaise, r.netPaise, p.netPaise]).toEqual([54000, -22000, -32000]);
    expect([a.spentPaise, r.spentPaise, p.spentPaise]).toEqual([116000, 116000, 116000]);
    expect(a.members.map((one) => [one.name, one.netPaise])).toEqual([["Asha", 0], ["Rahul", 22000], ["Priya", 32000]]);
    expect(r.members.map((one) => [one.name, one.netPaise])).toEqual([["Asha didi", -22000], ["Rahul K", 0], ["Priya", 0]]);
    expect(r.payments).toEqual([
      { id: expect.any(String), title: "Taxi", paidAt: "2026-12-29T10:00:00.000Z", amountPaise: 20000, payer: { name: "Rahul K", isMe: true }, netPaise: 10000, leftPaise: 0, restPaise: 10000, sharePaise: 10000 },
      { id: saved.id, title: "Dinner", paidAt: "2026-12-28T15:44:00.000Z", amountPaise: 96000, payer: { name: "Asha didi", isMe: false }, netPaise: -32000, leftPaise: -17000, restPaise: -32000, sharePaise: -32000 },
    ]);
    expect(p.payments.map((one) => one.netPaise)).toEqual([0, -32000]);
    expect((await asha.call("GET", "/groups")).body[0].netPaise).toBe(54000);
  });

  test("a payment that is paid stays in the list, and says so", async () => {
    const { id, dinner: saved } = await dinner();
    const side = async (who: Client) => {
      const { netPaise, restPaise, sharePaise } = (await who.call("GET", `/groups/${id}`)).body.payments[0];
      return [sharePaise, netPaise, restPaise];
    };
    const mark = (who: Client, i: number) => who.callNew("POST", `/shares/${saved.shares[i].id}/settled`, { settled: true });
    // Rahul says that he has paid. It is open until Asha says so too.
    await mark(rahul, 0);
    expect([await side(asha), await side(rahul), await side(priya)]).toEqual([[64000, 64000, 32000], [-32000, -32000, 0], [-32000, -32000, -32000]]);
    await mark(asha, 0);
    expect([await side(asha), await side(rahul)]).toEqual([[64000, 32000, 32000], [-32000, 0, 0]]);
    await mark(priya, 1);
    await mark(asha, 1);
    expect(await side(asha)).toEqual([64000, 0, 0]);
    expect((await asha.call("GET", `/groups/${id}`)).body.netPaise).toBe(0);
  });

  test("someone in the group who is not in a payment can look at it, and no more", async () => {
    const { id, code, dinner: saved } = await dinner();
    const kabir = await t.signUp("+919876543213", "Kabir");
    expect((await kabir.call("GET", `/payments/${saved.id}`)).status).toBe(404);
    await join(kabir, code);
    const { body } = await kabir.call("GET", `/payments/${saved.id}`);
    expect(body).toMatchObject({ title: "Dinner", group: { id }, payer: { name: "Asha", upiId: null, isMe: false }, upiRef: null });
    expect(body.shares.map((share: any) => [share.name, share.phone, share.personId, share.isMe])).toEqual([["Rahul", null, null, false], ["Priya", null, null, false]]);
    expect((await kabir.call("POST", `/shares/${body.shares[0].id}/settled`, { settled: true })).status).toBe(404);
    expect((await kabir.call("DELETE", `/payments/${saved.id}`)).status).toBe(404);
    expect((await rahul.call("GET", `/payments/${saved.id}`)).body.payer.upiId).toBe("asha@bank");
  });

  test("only people in a group can add to it, and an edit can move a payment in or out", async () => {
    const { id } = await make();
    const flat = await make("Flat");
    const didi = await addFriend(rahul, "Asha", "+919876543210");
    expect((await rahul.call("POST", "/payments", payment([[didi, 100]], { groupId: id }))).body.error).toBe("unknown_group");
    const r = await addFriend(asha, "Rahul", "+919876543211");
    const { id: paymentId, ...fields } = payment([[r, 32000]], { groupId: id });
    await asha.call("POST", "/payments", { id: paymentId, ...fields });
    expect((await asha.call("PUT", `/payments/${paymentId}`, { ...fields, groupId: flat.id })).body.group).toEqual({ id: flat.id, name: "Flat" });
    expect((await asha.call("PUT", `/payments/${paymentId}`, { ...fields, groupId: null })).body.group).toBeNull();
    // Rahul has a share in it, but is in neither group.
    await asha.call("PUT", `/payments/${paymentId}`, fields);
    expect((await rahul.call("GET", `/payments/${paymentId}`)).body.group).toBeNull();
  });

  test("leaving a group changes no payment, and an edit after it does not take the payment out", async () => {
    const { id, dinner: food } = await dinner();
    const didi = await addFriend(rahul, "Asha", "+919876543210");
    const { id: taxi, ...fields } = payment([[didi, 10000]], { groupId: id, note: "Taxi" });
    const { body: ride } = await rahul.call("POST", "/payments", { id: taxi, ...fields });
    for (const share of [food.shares[0], ride.shares[0]]) await rahul.call("POST", `/shares/${share.id}/settled`, { settled: true });
    expect((await rahul.call("DELETE", `/groups/${id}/members/${rahul.me.id}`)).status).toBe(204);
    expect((await rahul.call("GET", `/groups/${id}`)).status).toBe(404);
    // With another amount, Asha owes something again.
    const edited = await rahul.call("PUT", `/payments/${taxi}`, { ...fields, shares: [{ personId: didi.id, amountPaise: 12000 }], note: "Taxi home", groupId: null });
    expect(edited.body).toMatchObject({ title: "Taxi home", group: null });
    expect((await asha.call("GET", `/groups/${id}`)).body.payments.map((one: any) => one.title).sort()).toEqual(["Dinner", "Taxi home"]);
    expect((await rahul.call("GET", "/balances")).body).toMatchObject({ owedPaise: 12000, owePaise: 0 });
  });
});

describe("what a group spent", () => {
  const spending = async (who: Client, id: string) => (await who.call("GET", `/groups/${id}/spending`)).body as GroupSpending;
  /** Name, what they paid and what their part is. */
  const each = ({ people, bills }: GroupSpending) => groupSpent(people, bills, null).each.map(({ who, paidPaise, partPaise }) => [people[who]!.name, paidPaise, partPaise]);

  /** Asha pays 960 for the three and for Meera, who has no account. Rahul pays 200 for Asha and Priya, and nothing for himself. */
  async function trip() {
    const { id, code } = await make();
    await join(rahul, code);
    await join(priya, code);
    const mine = [await addFriend(asha, "Rahul bhai", "+919876543211"), await addFriend(asha, "Priya", "+919876543212"), await addFriend(asha, "Meera")];
    const { body: dinner } = await asha.call("POST", "/payments", payment([[mine[0]!, 32000], [mine[1]!, 30001], [mine[2]!, 9999]], { groupId: id }));
    const his = [await addFriend(rahul, "Asha didi", "+919876543210"), await addFriend(rahul, "Priya", "+919876543212")];
    const { body: taxi } = await rahul.call("POST", "/payments", payment([[his[0]!, 12000], [his[1]!, 8000]], { groupId: id, note: "Taxi", amountPaise: 20000, paidAt: "2026-12-29T10:00:00Z" }));
    await asha.call("POST", "/payments", payment([[mine[0]!, 7000]], { note: "Not in the group" }));
    return { id, code, dinner, taxi };
  }
  async function rahulLeaves({ id, dinner, taxi }: Awaited<ReturnType<typeof trip>>) {
    for (const [who, share] of [[asha, dinner.shares[0]], [rahul, taxi.shares[0]], [rahul, taxi.shares[1]]] as const) await who.call("POST", `/shares/${share.id}/settled`, { settled: true });
    expect((await rahul.call("DELETE", `/groups/${id}/members/${rahul.me.id}`)).status).toBe(204);
  }

  test("everyone sees the same bills and parts, which add up to what the group page says", async () => {
    const { id, dinner, taxi } = await trip();
    const [a, r, p] = await Promise.all([asha, rahul, priya].map((who) => spending(who, id)));
    expect(each(a!)).toEqual([["Asha", 96000, 36000], ["Priya", 0, 38001], ["Rahul bhai", 20000, 32000], ["Meera", 0, 9999]]);
    expect(each(r!)).toEqual([["Rahul K", 20000, 32000], ["Priya", 0, 38001], ["Asha didi", 96000, 36000], ["Meera", 0, 9999]]);
    expect(each(p!)).toEqual([["Priya", 0, 38001], ["Asha", 96000, 36000], ["Rahul K", 20000, 32000], ["Meera", 0, 9999]]);
    expect(a!.name).toBe("Goa trip");
    expect(a!.bills.map(({ parts, ...bill }) => ({ ...bill, payer: a!.people[bill.payer]!.name }))).toEqual([
      { paymentId: taxi.id, title: "Taxi", spentOn: "rides", paidAt: "2026-12-29T10:00:00.000Z", amountPaise: 20000, payer: "Rahul bhai" },
      { paymentId: dinner.id, title: "Dinner", spentOn: "food", paidAt: "2026-12-28T15:44:00.000Z", amountPaise: 96000, payer: "Asha" },
    ]);
    for (const who of [asha, rahul, priya]) {
      const { people, bills } = await spending(who, id);
      for (const bill of bills) expect(bill.parts.reduce((sum, part) => sum + part.paise, 0)).toBe(bill.amountPaise);
      expect(groupSpent(people, bills, null).spentPaise).toBe((await who.call("GET", `/groups/${id}`)).body.spentPaise);
    }
  });

  test("paying someone back changes nothing, and a repayment in the group is not spent", async () => {
    const { id, dinner } = await trip();
    const before = await spending(priya, id);
    expect(before.bills).toHaveLength(2);
    await asha.call("POST", `/shares/${dinner.shares[1].id}/settled`, { settled: true });
    await t.db.insert(payments).values({ id: crypto.randomUUID(), payerId: priya.me.id, groupId: id, amountPaise: 5000, paidAt: t.clock.now, note: "Group repayment", given: true, groupCredit: true });
    expect(await spending(priya, id)).toEqual(before);
  });

  test("who has left keeps their part under one name, and whoever joins later sees it all", async () => {
    const made = await trip();
    const { id, code } = made;
    await rahulLeaves(made);
    expect((await rahul.call("GET", `/groups/${id}/spending`)).status).toBe(404);
    const kabir = await t.signUp("+919876543213", "Kabir");
    await join(kabir, code);
    // Nothing of Kabir's yet, so there is no row for them.
    expect(each(await spending(kabir, id))).toEqual([["Priya", 0, 38001], ["Asha", 96000, 36000], ["Rahul K", 20000, 32000], ["Meera", 0, 9999]]);
  });

  test("a stranger sees nothing, and nobody sees numbers, accounts or the picture of someone outside", async () => {
    const made = await trip();
    const { id } = made;
    await t.db.update(users).set({ photo: "rahul.webp" }).where(eq(users.id, rahul.me.id));
    const face = async () => (await spending(priya, id)).people.find((one) => one.name === "Rahul K")!.photo;
    expect(await face()).toMatch(/^https:/);
    await rahulLeaves(made);
    expect(await face()).toBeNull();
    const text = JSON.stringify(await spending(priya, id));
    for (const secret of ["98765", "@", asha.me.id, rahul.me.id]) expect(text).not.toContain(secret);
    const kabir = await t.signUp("+919876543213", "Kabir");
    expect((await kabir.call("GET", `/groups/${id}/spending`)).status).toBe(404);
    expect((await t.call("GET", `/groups/${id}/spending`)).status).toBe(401);
  });

  test("a new group has spent nothing", async () => {
    const { id } = await make();
    expect(await spending(asha, id)).toEqual({ name: "Goa trip", people: [{ name: "Asha", photo: null, isMe: true }], bills: [] });
  });
});

describe("changing a group", () => {
  test("only its maker can rename it, change its code, take people out or delete it", async () => {
    const { id, code } = await make();
    await join(rahul, code);
    await join(priya, code);
    const attempts = [["PATCH", `/groups/${id}`, { name: "Mine now" }], ["POST", `/groups/${id}/code`], ["DELETE", `/groups/${id}/members/${priya.me.id}`], ["DELETE", `/groups/${id}`]] as const;
    for (const [method, path, body] of attempts) expect((await rahul.call(method, path, body)).status).toBe(403);
    const kabir = await t.signUp("+919876543213", "Kabir");
    for (const [method, path, body] of [["GET", `/groups/${id}`] as const, ...attempts]) expect((await kabir.call(method, path, body)).status).toBe(404);

    expect((await asha.call("PATCH", `/groups/${id}`, { name: "Goa 2027" })).body.name).toBe("Goa 2027");
    expect((await asha.call("PATCH", `/groups/${id}`, { name: " " })).status).toBe(400);
    expect((await asha.call("DELETE", `/groups/${id}/members/${asha.me.id}`)).body.error).toBe("own_group");
    expect((await asha.call("DELETE", `/groups/${id}`)).status).toBe(204);
    expect((await rahul.call("GET", "/groups")).body).toEqual([]);
  });

  test("someone who was taken out cannot come back with the code they know", async () => {
    const { id, code } = await make();
    await join(rahul, code);
    expect((await asha.call("DELETE", `/groups/${id}/members/${rahul.me.id}`)).status).toBe(204);
    expect((await join(rahul, code)).status).toBe(404);
    expect(names((await asha.call("GET", `/groups/${id}`)).body)).toEqual(["Asha"]);
  });

  test("deleting a group keeps its payments", async () => {
    const { id } = await make();
    const { body: saved } = await asha.call("POST", "/payments", payment([[await addFriend(asha, "Rahul"), 32000]], { groupId: id }));
    const { body } = await asha.call("POST", `/shares/${saved.shares[0].id}/settled`, { settled: true });
    expect((await asha.call("DELETE", `/groups/${id}`)).status).toBe(204);
    expect((await asha.call("GET", `/payments/${body.id}`)).body).toEqual({ ...body, group: null });
  });
});

describe("settling up before leaving, taking out or deleting", () => {
  const leave = (who: Client, id: string, out = who) => who.callNew("DELETE", `/groups/${id}/members/${out.me.id}`);
  const erase = (id: string) => asha.callNew("DELETE", `/groups/${id}`);
  const paid = (who: Client, shareId: string, settled = true) => who.callNew("POST", `/shares/${shareId}/settled`, { settled });
  /** Whom the group shows as not settled up. */
  const open = async (who: Client, id: string) => ((await who.callNew("GET", `/groups/${id}`)).body as GroupDetail).members.filter((one) => one.unsettled).map((one) => one.userId).sort();
  const ids = (...all: Client[]) => all.map((one) => one.me.id).sort();

  /** Asha paid 640 and Rahul owes her half. Priya is in the group, but not in the payment. */
  async function dinner() {
    const { id, code } = await make();
    await join(rahul, code);
    await join(priya, code);
    const { body } = await asha.call("POST", "/payments", payment([[await addFriend(asha, "Rahul bhai", "+919876543211"), 32000]], { groupId: id }));
    return { id, code, share: body.shares[0].id as string };
  }

  test("while something is open, the two of it stay and the group too, and everyone else can go", async () => {
    const { id, code } = await dinner();
    expect(await leave(rahul, id)).toMatchObject({ status: 409, body: { error: "not_settled", message: "Settle up first. You still have open payments in this group" } });
    expect(await leave(asha, id, rahul)).toMatchObject({ status: 409, body: { error: "not_settled", message: "Settle up first. Rahul bhai still has open payments in this group" } });
    expect(await erase(id)).toMatchObject({ status: 409, body: { error: "not_settled", message: "Settle up first. Not everyone in this group is settled up" } });
    // An older app hears the same.
    expect((await rahul.call("DELETE", `/groups/${id}/members/${rahul.me.id}`)).body.error).toBe("not_settled");
    // Nothing has changed, the code neither.
    expect((await asha.call("GET", `/groups/${id}`)).body).toMatchObject({ code, members: [{}, {}, {}] });
    expect((await leave(priya, id)).status).toBe(204);
  });

  test("what someone says is paid is open until the other one confirms it", async () => {
    const { id, share } = await dinner();
    await paid(rahul, share);
    expect((await leave(rahul, id)).status).toBe(409);
    expect((await erase(id)).status).toBe(409);
    // Silence never makes it paid, because it is the one who owes it who says so.
    t.clock.now = new Date(t.clock.now.getTime() + 30 * 86_400_000);
    await asha.callNew("GET", "/balances");
    expect((await leave(rahul, id)).status).toBe(409);
    await paid(asha, share);
    expect((await leave(rahul, id)).status).toBe(204);
    expect((await erase(id)).status).toBe(204);
  });

  test("whoever gets the money can always end it, also when the other one never answers", async () => {
    const { id, share } = await dinner();
    await paid(asha, share);
    expect((await erase(id)).status).toBe(409);
    t.clock.now = new Date(t.clock.now.getTime() + 8 * 86_400_000);
    await asha.callNew("GET", "/balances");
    expect((await erase(id)).status).toBe(204);
  });

  test("what a friend outside of the group owes holds nobody, and stays open", async () => {
    const { id, code } = await make();
    await join(rahul, code);
    const { body } = await rahul.callNew("POST", "/payments", payment([[await addFriend(rahul, "Meera"), 5000]], { groupId: id }));
    expect((await leave(rahul, id)).status).toBe(204);
    expect((await erase(id)).status).toBe(204);
    expect((await rahul.callNew("GET", `/payments/${body.id}`)).body).toMatchObject({ group: null, shares: [{ settledAt: null }] });
  });

  test("only the maker sees who is not settled up, and everyone sees it of themselves", async () => {
    const { id, share } = await dinner();
    expect(await open(asha, id)).toEqual(ids(asha, rahul));
    expect(await open(rahul, id)).toEqual(ids(rahul));
    expect(await open(priya, id)).toEqual([]);
    await paid(asha, share);
    await paid(rahul, share);
    expect(await open(asha, id)).toEqual([]);
  });

  test("debts outside of the group hold nobody", async () => {
    const { id, share } = await dinner();
    await asha.call("POST", `/shares/${share}/settled`, { settled: true });
    await asha.call("POST", "/payments", payment([[await addFriend(asha, "Rahul bhai", "+919876543211"), 7000]], { note: "Cinema" }));
    expect((await leave(rahul, id)).status).toBe(204);
    expect((await erase(id)).status).toBe(204);
  });

  test("someone who left with a debt before this rule does not hold the others", async () => {
    const { id } = await dinner();
    await t.db.delete(groupMembers).where(eq(groupMembers.userId, rahul.me.id));
    expect(await open(asha, id)).toEqual([]);
    expect((await erase(id)).status).toBe(204);
    expect((await asha.callNew("GET", "/balances")).body.owedPaise).toBe(32000);
  });

  test("a stranger and a member who did not make it learn nothing from trying", async () => {
    const { id } = await dinner();
    const kabir = await t.signUp("+919876543213", "Kabir");
    expect((await leave(kabir, id, rahul)).status).toBe(404);
    expect((await kabir.callNew("DELETE", `/groups/${id}`)).status).toBe(404);
    expect((await leave(priya, id, rahul)).status).toBe(403);
    expect((await priya.callNew("DELETE", `/groups/${id}`)).status).toBe(403);
    expect((await leave(asha, id, kabir)).status).toBe(404);
  });
});

describe("taking someone out together", () => {
  const DAY = 86_400_000;
  const vote = (who: Client, id: string, about: Client, yes = true) => who.callNew("POST", `/groups/${id}/members/${about.me.id}/vote`, { yes });
  const see = async (who: Client, id: string) => (await who.callNew("GET", `/groups/${id}`)).body as GroupDetail;
  const told = async (who: Client) => (await who.callNew("GET", "/notices")).body.list.map((one: { title: string }) => one.title).filter((title: string) => /out of|take you out|stays in/.test(title)) as string[];
  const later = async (days: number, who = asha) => {
    t.clock.now = new Date(t.clock.now.getTime() + days * DAY);
    await who.callNew("GET", "/balances");
  };
  let kabir: Client;

  /** Rahul owes Asha 320 in a group of four. */
  async function trip() {
    const { id, code } = await make();
    kabir = await t.signUp("+919876543213", "Kabir");
    for (const who of [rahul, priya, kabir]) await join(who, code);
    const { body } = await asha.call("POST", "/payments", payment([[await addFriend(asha, "Rahul bhai", "+919876543211"), 32000]], { groupId: id }));
    return { id, code, bill: body.id as string, share: body.shares[0].id as string };
  }

  test("once everyone else says yes they are out, and the debt stays but holds nobody", async () => {
    const { id, code, share } = await trip();
    const started = (await vote(asha, id, rahul)).body as GroupDetail;
    expect(started.votes).toEqual([{ userId: rahul.me.id, yes: 1, of: 3, voted: true, ends: "2027-01-06T12:00:00.000Z" }]);
    expect((await see(priya, id)).votes).toMatchObject([{ yes: 1, of: 3, voted: false }]);
    expect(await told(priya)).toEqual(["Take Rahul K out of Goa trip?"]);
    expect(await told(rahul)).toEqual(["Goa trip may take you out"]);
    await vote(priya, id, rahul);
    // Saying it twice counts once.
    expect((await vote(priya, id, rahul)).body.votes).toMatchObject([{ yes: 2, of: 3, voted: true }]);
    expect(await told(priya)).toEqual([]);
    expect(names(await see(rahul, id))).toHaveLength(4);
    const last = (await vote(kabir, id, rahul)).body as GroupDetail;
    expect(names(last)).toEqual(["Asha", "Priya", "Kabir"]);
    expect(last.votes).toBeUndefined();
    expect((await rahul.callNew("GET", `/groups/${id}`)).status).toBe(404);
    expect((await join(rahul, code)).status).toBe(404);
    expect(await told(rahul)).toEqual(["You are out of Goa trip"]);
    expect(await told(asha)).toEqual(["Rahul bhai is out of Goa trip"]);
    expect(await told(kabir)).toEqual([]);
    for (const [who, side] of [[asha, "owedPaise"], [rahul, "owePaise"]] as const) expect((await who.callNew("GET", "/balances")).body[side]).toBe(32000);
    expect((await asha.callNew("DELETE", `/groups/${id}`)).status).toBe(204);
    await rahul.callNew("POST", `/shares/${share}/settled`, { settled: true });
    await asha.callNew("POST", `/shares/${share}/settled`, { settled: true });
    expect((await rahul.callNew("GET", "/balances")).body.owePaise).toBe(0);
  });

  test("one no ends it, without saying whose it was", async () => {
    const { id } = await trip();
    await vote(asha, id, rahul);
    await vote(kabir, id, rahul);
    expect((await vote(priya, id, rahul, false)).body.votes).toBeUndefined();
    expect(await told(asha)).toEqual(["Rahul bhai stays in Goa trip"]);
    for (const who of [rahul, priya, kabir]) expect(await told(who)).toEqual([]);
    expect((await vote(kabir, id, rahul)).status).toBe(409);
    await later(8);
    expect(names(await see(rahul, id))).toHaveLength(4);
    // The maker can also stop it.
    await vote(asha, id, rahul);
    await vote(asha, id, rahul, false);
    expect((await see(asha, id)).votes).toBeUndefined();
  });

  test("whoever does not answer is asked again, and after 7 days does not stop it", async () => {
    const { id } = await trip();
    await vote(asha, id, rahul);
    await priya.callNew("POST", "/notices/seen", { ids: (await priya.callNew("GET", "/notices")).body.list.map((one: { id: string }) => one.id) });
    await later(3.1);
    expect((await priya.callNew("GET", "/notices")).body.list.find((one: { title: string }) => one.title.startsWith("Take"))).toMatchObject({ seen: false });
    await later(3.8);
    expect(names(await see(rahul, id))).toHaveLength(4);
    await later(0.2);
    expect((await rahul.callNew("GET", `/groups/${id}`)).status).toBe(404);
    expect(await told(asha)).toEqual(["Rahul bhai is out of Goa trip"]);
    expect(await told(priya)).toEqual(["Rahul K is out of Goa trip"]);
  });

  test("whoever settles up in time stays", async () => {
    const { id, share } = await trip();
    await vote(asha, id, rahul);
    await asha.call("POST", `/shares/${share}/settled`, { settled: true });
    expect((await see(priya, id)).votes).toBeUndefined();
    await vote(priya, id, rahul);
    await vote(kabir, id, rahul);
    await later(8);
    expect(names(await see(rahul, id))).toHaveLength(4);
    for (const who of [asha, rahul, priya, kabir]) expect(await told(who)).toEqual([]);
  });

  test("someone who leaves, or joins, in the meantime is counted right", async () => {
    const { id, code } = await trip();
    await vote(asha, id, rahul);
    await vote(priya, id, rahul);
    const meera = await t.signUp("+919876543214", "Meera");
    await join(meera, code);
    expect((await see(meera, id)).votes).toMatchObject([{ yes: 2, of: 4, voted: false }]);
    await vote(meera, id, rahul);
    // Only Kabir had not answered.
    await kabir.callNew("DELETE", `/groups/${id}/members/${kabir.me.id}`);
    await later(0.1);
    expect((await rahul.callNew("GET", `/groups/${id}`)).status).toBe(404);
  });

  test("with two in the group, the other one decides alone", async () => {
    const { id, code } = await make();
    await join(rahul, code);
    await asha.call("POST", "/payments", payment([[await addFriend(asha, "Rahul", "+919876543211"), 32000]], { groupId: id }));
    expect(names((await vote(asha, id, rahul)).body)).toEqual(["Asha"]);
    expect(await told(rahul)).toEqual(["You are out of Goa trip"]);
  });

  test("only the maker asks, only about someone with something open, and never about the maker", async () => {
    const { id } = await trip();
    expect((await vote(priya, id, rahul)).status).toBe(409);
    expect((await vote(asha, id, priya)).status).toBe(409);
    expect((await vote(rahul, id, asha)).status).toBe(400);
    expect((await vote(asha, id, asha)).status).toBe(403);
    await vote(asha, id, rahul);
    expect((await vote(rahul, id, rahul, false)).status).toBe(403);
    const meera = await t.signUp("+919876543214", "Meera");
    expect((await vote(meera, id, rahul)).status).toBe(404);
    expect((await vote(asha, id, meera)).status).toBe(404);
    expect((await see(asha, id)).votes).toMatchObject([{ yes: 1 }]);
  });
});

test("the page behind a link shows the code, and does not tell whether it is a real one", async () => {
  const { code } = await make();
  const { createApp } = await import("../src/http");
  const app = createApp({ db: t.db, accounts: t.clerk.accounts });
  const open = async (path: string) => {
    const res = await app(new Request(`http://test${path}`));
    return { status: res.status, type: res.headers.get("content-type"), text: await res.text() };
  };
  const real = await open(`/j/${code}`);
  expect(real).toMatchObject({ status: 200, type: "text/html; charset=utf-8" });
  expect(real.text).toContain(`href="slashit://join?code=${code}"`);
  expect(real.text).not.toContain("Goa trip");
  expect((await open("/j/22222222")).text).toBe(real.text.replaceAll(code, "22222222").replaceAll(`${code.slice(0, 4)}-${code.slice(4)}`, "2222-2222"));
  expect((await open("/j/not-a-code")).status).toBe(404);
});
