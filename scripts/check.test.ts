import { expect, test } from "bun:test";
import { NATIVE_BOX, problemsIn, UNSEEN_BOX, untoldIn, type State } from "./check";

const STEPS = "apps/server/drizzle/";
const journal = (...names: string[]) => names.map((name) => `"tag": "${name}"`).join();
const main = new Map([[`${STEPS}0000_start.sql`, "CREATE"], [`${STEPS}0001_more.sql`, "ALTER"], [`${STEPS}meta/_journal.json`, journal("0000_start", "0001_more")]]);
const check = (files: Record<string, string>, extra: Partial<State> = {}) => problemsIn({ steps: main, changed: [], added: [], about: null, ...extra, files: new Map([...main, ...Object.entries(files)]) });
const next = (name: string) => ({ [`${STEPS}${name}.sql`]: "ALTER", [`${STEPS}meta/_journal.json`]: journal("0000_start", "0001_more", name) });

test("what is fine passes", () => {
  expect(check({ "README.md": "Run bun install and bunx expo install. No npm here.", ...next("0002_new") })).toEqual([]);
});

test("steps of the database on main stay as they are, and each number is there once", () => {
  expect(check({ [`${STEPS}0001_more.sql`]: "ALTER something else" })).toEqual([expect.stringContaining("0001_more.sql is on main already")]);
  expect(check(next("0001_other"))).toContainEqual(expect.stringContaining("does not have the next number"));
  expect(check({ [`${STEPS}0002_new.sql`]: "ALTER" })).toEqual([expect.stringContaining("does not list the same steps")]);
  const old = new Map([...main].filter(([path]) => !path.includes("0001")));
  expect(problemsIn({ files: old, steps: main, changed: [], added: [], about: null })[0]).toContain("Get the latest main first");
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
  expect(check({}, { changed: ["docs/design.md"], about: "" })).toEqual([]);
});

test("whatever people may notice needs a note for them, or a reason why they can't", () => {
  const note = "apps/mobile/src/whats-new/2027-01-01-totals.json";
  for (const path of ["apps/mobile/src/app/index.tsx", "apps/server/src/http.ts", "packages/core/src/cut.ts"]) {
    expect(check({}, { changed: [path], about: "" })).toEqual([expect.stringContaining("nothing tells them")]);
    expect(check({}, { changed: [path, note], added: [note], about: "" })).toEqual([]);
    // A word put right in an old note says nothing new.
    expect(check({}, { changed: [path, note], about: "" })).toHaveLength(1);
  }
  const changed = ["apps/mobile/src/lib/api.ts"];
  for (const about of [`- [ ] ${UNSEEN_BOX}, because:`, `- [x] ${UNSEEN_BOX}, because:`, `- [x] ${UNSEEN_BOX}, because:\n- [x] There are tests`]) expect(check({}, { changed, about })).toHaveLength(1);
  expect(check({}, { changed, about: `- [x] ${UNSEEN_BOX}, because: only a name in the code changes` })).toEqual([]);
  for (const path of ["docs/design.md", "apps/web/public/index.html", "apps/server/test/cut.test.ts", "apps/mobile/src/lib/format.test.ts", "scripts/check.ts"]) expect(check({}, { changed: [path], about: "" })).toEqual([]);
  // Before there is a pull request, it is only a hint.
  expect(check({}, { changed })).toEqual([]);
  expect(untoldIn({ changed, added: [] })).toBe(changed[0]);
});
