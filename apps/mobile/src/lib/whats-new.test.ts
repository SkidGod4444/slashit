import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { inOrder, untold, type Note } from "./whats-new";

const note = (kind: Note["kind"] = "new"): Note => ({ kind, icon: "coin", title: "Something", text: ["More about it."] });
const news = inOrder({ "./2027-01-01-fix.json": note("fixed"), "./2027-01-01-totals.json": note(), "./2027-01-09-loans.json": note(), "./2026-12-31-charts.json": note() });
const ids = (told: string[] | null) => untold(news, told && JSON.stringify(told)).map(({ id }) => id);

test("the newest day is first, and what is new comes before what is fixed", () => {
  expect(news.map(({ id, date }) => [id, date])).toEqual([["2027-01-09-loans", "2027-01-09"], ["2027-01-01-totals", "2027-01-01"], ["2027-01-01-fix", "2027-01-01"], ["2026-12-31-charts", "2026-12-31"]]);
});

test("everything is told once, also what was written earlier than something already told", () => {
  expect(ids(news.map(({ id }) => id))).toEqual([]);
  expect(ids(["2027-01-09-loans", "2026-12-31-charts"])).toEqual(["2027-01-01-totals", "2027-01-01-fix"]);
});

test("an app that has never told anything says only the last few", () => {
  expect(ids(null)).toEqual(["2027-01-09-loans", "2027-01-01-totals", "2027-01-01-fix"]);
});

test("a phone whose file is damaged is told like one that never was, and not stuck", () => {
  for (const told of ["", "{", "null", "7"]) expect([told, untold(news, told).length]).toEqual([told, 3]);
});

test("every note can be shown", async () => {
  const folder = resolve(import.meta.dir, "../whats-new");
  for (const file of new Bun.Glob("**/*").scanSync(folder)) {
    const { kind, icon, title, text, ...more }: Note = await Bun.file(resolve(folder, file)).json();
    expect([file, /^\d{4}-\d\d-\d\d-[a-z0-9-]+\.json$/.test(file)]).toEqual([file, true]);
    expect([file, ["new", "fixed"].includes(kind), existsSync(resolve(folder, `../../assets/images/groups/${icon}.png`)), more]).toEqual([file, true, true, {}]);
    // Two lines in the small window, and a page that is read to its end.
    expect([file, title.length > 0 && title.length <= 36, text.length > 0 && text.length <= 4, text.every((part) => part.length > 0 && part.length <= 200)]).toEqual([file, true, true, true]);
  }
});
