import { expect, test } from "bun:test";
import { NATIVE_BOX, problemsIn, type State } from "./check";

const STEPS = "apps/server/drizzle/";
const journal = (...names: string[]) => names.map((name) => `"tag": "${name}"`).join();
const main = new Map([[`${STEPS}0000_start.sql`, "CREATE"], [`${STEPS}0001_more.sql`, "ALTER"], [`${STEPS}meta/_journal.json`, journal("0000_start", "0001_more")]]);
const check = (files: Record<string, string>, extra: Partial<State> = {}) => problemsIn({ steps: main, changed: [], about: null, ...extra, files: new Map([...main, ...Object.entries(files)]) });
const next = (name: string) => ({ [`${STEPS}${name}.sql`]: "ALTER", [`${STEPS}meta/_journal.json`]: journal("0000_start", "0001_more", name) });

test("what is fine passes", () => {
  expect(check({ "README.md": "Run bun install and bunx expo install. No npm here.", ...next("0002_new") })).toEqual([]);
});

test("steps of the database on main stay as they are, and each number is there once", () => {
  expect(check({ [`${STEPS}0001_more.sql`]: "ALTER something else" })).toEqual([expect.stringContaining("0001_more.sql is on main already")]);
  expect(check(next("0001_other"))).toContainEqual(expect.stringContaining("does not have the next number"));
  expect(check({ [`${STEPS}0002_new.sql`]: "ALTER" })).toEqual([expect.stringContaining("does not list the same steps")]);
  const old = new Map([...main].filter(([path]) => !path.includes("0001")));
  expect(problemsIn({ files: old, steps: main, changed: [], about: null })[0]).toContain("Get the latest main first");
});

test("other tools, conflicts, stock parts and Bun on the server are refused", () => {
  expect(check({ "package-lock.json": "{}" })).toHaveLength(1);
  for (const text of ["npm install x", "npx expo start", "npx -y thing", "yarn add x", "pnpm dlx x"]) expect(check({ "docs/a.md": text })).toHaveLength(1);
  expect(check({ "apps/server/src/a.ts": "a\n<<<<<<< HEAD\nb" })).toEqual([expect.stringContaining("still has a conflict")]);
  for (const text of ['import { List } from "@expo/ui"', 'Alert.alert("Hi")', 'const party = "🎉"']) expect(check({ "apps/mobile/src/app/a.tsx": text })).toHaveLength(1);
  expect(check({ "apps/server/src/a.ts": 'Bun.file("a")' })).toHaveLength(1);
  expect(check({ "apps/server/src/index.ts": "Bun.serve({})" })).toEqual([]);
});

test("a native change has to be said in the pull request", () => {
  const changed = ["apps/mobile/modules/notices/android/Worker.kt"];
  expect(check({}, { changed, about: `- [ ] ${NATIVE_BOX}` })).toEqual([expect.stringContaining("Worker.kt is native")]);
  expect(check({}, { changed, about: `- [x] ${NATIVE_BOX}, because Expo has nothing for it` })).toEqual([]);
  // Before there is a pull request, there is nothing to tick yet.
  expect(check({}, { changed })).toEqual([]);
  expect(check({}, { changed: ["apps/mobile/src/app/index.tsx"], about: "" })).toEqual([]);
});
