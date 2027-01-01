// What a computer can check of the rules in AGENTS.md. `bun run check` compares the files here with main, and GitHub does the same for each pull request.
import { $ } from "bun";

type Files = Map<string, string>;
export type State = { /** Every text file as it is now. */ files: Files; /** The steps of the database on main. */ steps: Files; changed: string[]; /** Those of them that main does not have. */ added: string[]; /** What the pull request says about itself. Null outside of one. */ about: string | null };

const STEPS = "apps/server/drizzle/";
const JOURNAL = `${STEPS}meta/_journal.json`;
const NATIVE = /^apps\/mobile\/(modules\/|app\.json$|app\.config\.ts$|assets\/(fonts\/|images\/(winter\/)?(android-icon|icon|notification|splash-icon)|images\/opening\/coin))/;
export const NATIVE_BOX = "The native part changes";
/** People may notice what changes here, so the app tells them about it after the update. */
const SEEN = /^(apps\/(mobile|server)|packages\/core)\/src\//;
const NOTE = /^apps\/mobile\/src\/whats-new\/.+\.json$/;
export const UNSEEN_BOX = "Nobody notices this";
/** These name what is not allowed. */
const RULES = ["AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md", "scripts/check.ts", "scripts/check.test.ts"];

/** What must not be written where, and why. */
const WORDS: { where: RegExp; not?: RegExp; what: RegExp; why: string }[] = [
  { where: /./, what: /^(<{7}|>{7}) /m, why: "still has a conflict in it. Keep what both sides added" },
  { where: /\.(md|json|ya?ml|ts|tsx|sh|html)$/, what: /\b(npm (i|install|ci|run|exec|add)\b|npx (-\S+ )*[\w@]|yarn (add|install|run)\b|pnpm (i|install|run|exec|add|dlx)\b)/, why: "uses another tool than Bun. Write bun, bunx or bunx expo install" },
  { where: /^apps\/mobile\/src\//, not: /\.test\.ts$/, what: /@expo\/ui|\bAlert\.alert\(|\p{Extended_Pictographic}/u, why: "uses a ready-made part, a system dialog or a system emoji. Use what is in src/components" },
  { where: /^apps\/server\/src\//, not: /\/index\.ts$/, what: /\bBun\.|from "bun/, why: "uses Bun's own APIs. The real server runs on Node.js" },
];

/** What changed and may be noticed, when there is no note about it. */
export const untoldIn = ({ changed, added }: Pick<State, "changed" | "added">): string | undefined =>
  added.some((path) => NOTE.test(path)) ? undefined : changed.find((path) => SEEN.test(path) && !NOTE.test(path) && !/\.test\.tsx?$/.test(path));
const HOW = "Write a note for the people who use the app in apps/mobile/src/whats-new. CONTRIBUTING.md says how";

export function problemsIn({ files, steps, changed, added, about }: State): string[] {
  const problems: string[] = [];
  for (const path of files.keys()) if (/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(path)) problems.push(`${path} is from another tool. Delete it, and use only Bun`);
  for (const [path, text] of files) if (!RULES.includes(path)) for (const { where, not, what, why } of WORDS) if (where.test(path) && !not?.test(path) && what.test(text)) problems.push(`${path} ${why}`);

  // The real database has run these steps already, so an edited one would never run there.
  for (const [path, text] of steps) {
    if (path === JOURNAL) continue;
    if (!files.has(path)) problems.push(`${path} is on main and not here. Get the latest main first`);
    else if (files.get(path) !== text) problems.push(`${path} is on main already. Put it back, and add a new step with bun run migration`);
  }
  const names = [...files.keys()].flatMap((path) => /^apps\/server\/drizzle\/(\d{4}_\w+)\.sql$/.exec(path)?.[1] ?? []).sort();
  names.forEach((name, i) => Number(name.slice(0, 4)) !== i && problems.push(`The step ${name} does not have the next number. Get the latest main, delete your step and make it again with bun run migration`));
  const listed = (files.get(JOURNAL)?.match(/"tag": "\w+"/g) ?? []).map((tag) => tag.slice(8, -1));
  if (listed.join() !== names.join()) problems.push(`${JOURNAL} does not list the same steps as the folder. Make your step again with bun run migration`);

  const native = changed.filter((path) => NATIVE.test(path));
  if (native.length && about !== null && !new RegExp(`- \\[[xX]\\] ${NATIVE_BOX}`).test(about))
    problems.push(`${native[0]}${native.length > 1 ? ` and ${native.length - 1} more` : ""} is native. An update can't carry that, so everyone would have to install the app again. Use an Expo package in TypeScript. If there is none, tick "${NATIVE_BOX}" in the pull request and say why`);
  const untold = untoldIn({ changed, added });
  if (untold && about !== null && !new RegExp(`- \\[[xX]\\] ${UNSEEN_BOX}, because:[^\\S\\n]*\\S`).test(about)) problems.push(`${untold} changes what people use, and nothing tells them. ${HOW}. If nobody can notice it, tick "${UNSEEN_BOX}" in the pull request and say why`);
  return problems;
}

if (import.meta.main) {
  $.cwd(`${import.meta.dir}/..`);
  // GitHub has fetched it already. Offline, the last known one has to do.
  // Whoever works on a fork has the real one as "upstream".
  const from = (await $`git remote`.text()).split("\n").includes("upstream") ? "upstream" : "origin";
  if (!process.env.CI) await $`git fetch --quiet ${from} main`.nothrow().quiet();
  const main = process.env.BASE || `${from}/main`;
  const list = async (command: ReturnType<typeof $>) => (await command.text()).split("\0").filter(Boolean);
  const paths = [...new Set([...(await list($`git ls-files -z`)), ...(await list($`git ls-files -z --others --exclude-standard`))])];
  const files: Files = new Map();
  for (const path of paths) {
    const file = Bun.file(`${import.meta.dir}/../${path}`);
    if (!/\.(png|jpe?g|webp|ico|ttf|otf|woff2?|keystore|jar)$|^bun\.lock$/.test(path) && (await file.exists())) files.set(path, await file.text());
    else if (await file.exists()) files.set(path, "");
  }
  const steps: Files = new Map();
  for (const path of await list($`git ls-tree -rz --name-only ${main} ${STEPS}`)) steps.set(path, await $`git show ${main}:${path}`.text());
  const changed = [...new Set([...(await list($`git diff -z --name-only ${main}...HEAD`)), ...(await list($`git diff -z --name-only HEAD`)), ...(await list($`git ls-files -z --others --exclude-standard`))])];
  const known = new Set(await list($`git ls-tree -rz --name-only ${main}`));
  const added = changed.filter((path) => files.has(path) && !known.has(path));
  const about = process.env.PULL_REQUEST ?? null;
  const problems = problemsIn({ files, steps, changed, added, about });
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length) process.exit(1);
  console.log("The rules that a computer can check are kept");
  // The pull request can still say that nobody notices it, so here it is only a hint.
  if (about === null && untoldIn({ changed, added })) console.log(`Something is still missing for the pull request: ${HOW}`);
}
