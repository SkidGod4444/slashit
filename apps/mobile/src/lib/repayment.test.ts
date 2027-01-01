import { beforeEach, expect, mock, test } from "bun:test";

class RequestError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const files = new Map<string, string>();
let answer: (path: string) => unknown = () => null;
const asked: string[] = [];
const reply = (path: string) => async (...parts: unknown[]) => (asked.push([path, ...parts].join(" ")), answer(path));
mock.module("./files", () => ({ keep: (name: string, text: string | null) => (text === null ? files.delete(name) : files.set(name, text)), readKept: (name: string) => files.get(name) ?? null }));
mock.module("./api", () => ({ RequestError, api: { settleAll: reply("settle"), setSettled: reply("share"), payRequestPaid: reply("link"), sentLoan: reply("sent"), loan: reply("loan"), friend: reply("friend"), payment: reply("payment"), payRequest: reply("request") } }));
const { confirmRepayment, heldRepayment, holdRepayment, isUnpaid } = await import("./repayment");

const dinner = { userId: "me", app: "in.example", name: "Asha", paise: 32000, what: { friend: "p_1" as const, shareIds: ["a", "b"] } };
const fails = (code: string) => () => {
  throw new RequestError(code);
};
beforeEach(() => {
  files.clear();
  asked.length = 0;
  answer = () => null;
});

test("a repayment is still there after the app was closed, but only for the one who made it", () => {
  holdRepayment(dinner);
  expect(heldRepayment("me")).toEqual(dinner);
  expect(heldRepayment("someone else")).toBeNull();
  files.set("repayment", "{ broken");
  expect(heldRepayment("me")).toBeNull();
});

test("a yes is forgotten once it is saved, and marks only what was paid", async () => {
  holdRepayment(dinner);
  await confirmRepayment(dinner);
  expect(asked).toEqual(["settle p_1 a,b"]);
  expect(heldRepayment("me")).toBeNull();
});

test("a yes without a connection is kept, so that nobody is asked twice", async () => {
  answer = fails("offline");
  await expect(confirmRepayment(dinner)).rejects.toThrow("offline");
  expect(heldRepayment("me")).toEqual({ ...dinner, paid: true });
});

test("a yes that the server refuses is not tried for ever", async () => {
  answer = fails("not_found");
  await expect(confirmRepayment(dinner)).rejects.toThrow("not_found");
  expect(heldRepayment("me")).toBeNull();
});

test("nothing is asked about what is paid, marked or gone", async () => {
  const item = (shareId: string, rest: object = {}) => ({ shareId, settledAt: null, claim: null, ...rest });
  answer = () => ({ items: [item("a", { settledAt: "2026-12-30" }), item("b"), item("c")] });
  expect(await isUnpaid(dinner.what)).toBe(true);
  answer = () => ({ items: [item("a", { settledAt: "2026-12-30" }), item("b", { claim: { by: "you" } }), item("c")] });
  expect(await isUnpaid(dinner.what)).toBe(false);
  answer = () => ({ shares: [{ id: "a", settledAt: null, claim: null }] });
  expect(await isUnpaid({ payment: "p", share: "a" })).toBe(true);
  answer = () => ({ people: [{ personId: "x", netPaise: 0 }] });
  expect(await isUnpaid({ code: "abc", person: "x" })).toBe(false);
  answer = fails("not_found");
  expect(await isUnpaid(dinner.what)).toBe(false);
  answer = fails("offline");
  expect(isUnpaid(dinner.what)).rejects.toThrow("offline");
});

test("money that a friend borrows is asked about until it is sent, or said no to", async () => {
  const lent = { ...dinner, what: { loan: "l1" } };
  for (const [state, still] of [["accepted", true], ["unsent", true], ["asked", false]] as const) {
    answer = () => ({ state });
    expect([state, await isUnpaid(lent.what)]).toEqual([state, still]);
  }
  // Once it is sent, there is no such request any more, so the question goes away and does not come back.
  answer = fails("not_found");
  expect(await isUnpaid(lent.what)).toBe(false);
  answer = fails("offline");
  await expect(isUnpaid(lent.what)).rejects.toThrow("offline");
  answer = () => null;
  asked.length = 0;
  holdRepayment(lent);
  await confirmRepayment(lent);
  expect(asked).toEqual(["sent l1"]);
  expect(heldRepayment("me")).toBeNull();
});
