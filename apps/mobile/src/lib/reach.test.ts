import { expect, test } from "bun:test";
import { alwaysFresh, reachBy, type Asked, type Way } from "./reach";

const read: Asked = { method: "GET", headers: {}, wait: 60 };
const write: Asked = { ...read, method: "POST" };
/** A way that answers, says that there is no connection, or loses everything. */
function way(name: string, does: { now: "answers" | "fails" | "is dead" }) {
  const seen = { asked: 0, stopped: 0 };
  const go: Way = (_url, _asked, signal) => {
    seen.asked++;
    signal.addEventListener("abort", () => seen.stopped++);
    return does.now === "answers" ? Bun.sleep(2).then(() => ({ status: 200, text: name })) : does.now === "fails" ? Promise.reject(new Error("no connection")) : new Promise(() => {});
  };
  return Object.assign(go, { seen });
}
const pair = (one: "answers" | "fails" | "is dead", two: "answers" | "fails" | "is dead") => {
  const does = [{ now: one }, { now: two }];
  const ways: [ReturnType<typeof way>, ReturnType<typeof way>] = [way("first", does[0]!), way("second", does[1]!)];
  return { does, seen: ways.map(({ seen }) => seen), reach: reachBy([...ways], 15) };
};

test("one way is enough when it answers", async () => {
  const { reach, seen } = pair("answers", "answers");
  expect((await reach("u", read)).text).toBe("first");
  await Bun.sleep(25);
  expect(seen.map((one) => one.asked)).toEqual([1, 0]);
});

test("reading goes the other way when the connection is dead, and stays there", async () => {
  const { reach, seen } = pair("is dead", "answers");
  expect((await reach("u", read)).text).toBe("second");
  expect(seen).toEqual([{ asked: 1, stopped: 1 }, { asked: 1, stopped: 1 }]);
  expect((await reach("u", write)).text).toBe("second");
  expect(seen[0]!.asked).toBe(1);
});

test("several that got stuck together change the way only once", async () => {
  const { reach } = pair("is dead", "answers");
  expect((await Promise.all([1, 2, 3, 4].map(() => reach("u", read)))).map(({ text }) => text)).toEqual(Array(4).fill("second"));
  expect((await reach("u", write)).text).toBe("second");
});

test("anything but reading goes out once, and trying it again goes the other way", async () => {
  const { reach, seen } = pair("is dead", "answers");
  await expect(reach("u", write)).rejects.toThrow("No answer");
  expect(seen.map((one) => one.asked)).toEqual([1, 0]);
  expect((await reach("u", write)).text).toBe("second");
});

test("without internet it says so at once", async () => {
  const { reach, seen } = pair("fails", "answers");
  const start = Date.now();
  await expect(reach("u", read)).rejects.toThrow("no connection");
  expect(Date.now() - start).toBeLessThan(12);
  expect(seen[1]!.asked).toBe(0);
});

test("when both are dead it gives up in time", async () => {
  const { reach, seen } = pair("is dead", "is dead");
  await expect(reach("u", read)).rejects.toThrow("No answer");
  expect(seen).toEqual([{ asked: 1, stopped: 1 }, { asked: 1, stopped: 1 }]);
});

test("only the host it is for gets a new connection each time", async () => {
  const before = globalThis.fetch;
  const sent: [string, string | null, string | null][] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    sent.push([String(input), headers.get("connection"), headers.get("authorization")]);
    return new Response("");
  }) as unknown as typeof fetch;
  try {
    alwaysFresh("clerk.example.com");
    await fetch(new URL("https://clerk.example.com/v1/client"), { headers: { authorization: "x" } });
    await fetch("https://clerk.example.com.evil.test/");
    await fetch("https://api.example.com/", { headers: { authorization: "y" } });
  } finally {
    globalThis.fetch = before;
  }
  expect(sent).toEqual([["https://clerk.example.com/v1/client", "close", "x"], ["https://clerk.example.com.evil.test/", null, null], ["https://api.example.com/", null, "y"]]);
});
