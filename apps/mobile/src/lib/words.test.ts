import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cutText, standing, summaryOf } from "./adjusted";
import { givenText, paidText } from "./format";
import { adjustText } from "./loans";
import { pageOf, WORDS, wordsFor } from "./words";

const app = resolve(import.meta.dir, "../app");
const said = WORDS.map(({ title }) => title.toLowerCase()).join(" | ");

test("the words of a page come first, and all others are there as well", () => {
  const { here, more } = wordsFor("/friend/p_1");
  expect(here.map(({ id }) => id)).toEqual(["owes", "unpaid", "adjusted", "spent-for-you", "money-given", "not-confirmed", "mark-paid"]);
  expect([...here, ...more].map(({ id }) => id).sort()).toEqual(WORDS.map(({ id }) => id).sort());
});

test("a page without words of its own shows all of them", () => {
  expect(wordsFor("/new-group")).toEqual({ here: [], more: WORDS });
  expect(wordsFor("/a-page-that-comes-later")).toEqual({ here: [], more: WORDS });
});

test("the address says which page it is", () => {
  expect(["/", "", "/spending", "/payment/12", "/group-spending/12?period=2027"].map(pageOf)).toEqual(["index", "index", "spending", "payment", "group-spending"]);
});

test("every page that is named exists, so a new name of one is not missed", () => {
  for (const page of new Set(WORDS.flatMap(({ on }) => on))) expect([page, existsSync(resolve(app, `${page}.tsx`)) || existsSync(resolve(app, page))]).toEqual([page, true]);
});

test("what the app writes is explained under the same word", () => {
  const item = { shareId: "s", paymentId: "p", title: "Dinner", paidAt: "2026-12-28T10:00:00.000Z", amountPaise: 100, direction: "owe" as const, settledAt: null, settledBy: null, claim: null };
  const written = [cutText(100, 100)!, paidText(100, 100, 100), paidText(100, 100, 0), summaryOf([item])[0].label, summaryOf([item])[2].label];
  for (const word of written) expect([word, said.includes(word.toLowerCase())]).toEqual([word, true]);
  expect(said).toContain(standing("", 100).trim());
  expect(said).toContain("you owe");
  const given = WORDS.find(({ id }) => id === "money-given")!.text.join(" ");
  expect(given).toContain(givenText(100, 100, 100, 100).replace(" yet", ""));
  expect(given).toContain("money with you");
});

test("about a loan it says only what the loan itself says", () => {
  expect(WORDS.find(({ id }) => id === "loan")!.text).toEqual([`${adjustText({ adjusts: true })}.`, `"Not adjusted" means: ${adjustText({ adjusts: false })}.`]);
});

test("every word can be read at a glance", () => {
  expect(new Set(WORDS.map(({ id }) => id)).size).toBe(WORDS.length);
  for (const { id, title, text, example = "Say" } of WORDS) expect([id, title.length > 0 && title.length <= 24, text.length > 0 && text.length <= 2, text.every((part) => part.length > 0 && part.length <= 130), example.startsWith("Say") && example.length <= 150]).toEqual([id, true, true, true, true]);
});

test("the button is in both bars, so every page has it", () => {
  for (const bar of ["title-bar", "home-bar"]) expect([bar, readFileSync(resolve(app, `../components/${bar}.tsx`), "utf8").includes("<WordsButton />")]).toEqual([bar, true]);
});
