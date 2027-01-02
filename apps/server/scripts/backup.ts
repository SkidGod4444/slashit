import { $ } from "bun";
import { goesOn } from "./copies";

// `bun run backup` keeps a copy of the real database and its pictures, inside Neon. `bun run deploy` does it first, and stops
// when it fails. By itself Neon can only go back a few hours, so a mistake that is noticed later could not be undone.
// Each copy deletes itself at the latest 90 days after it was made, which is what we promise people who delete their account.
const neon = async (...args: string[]) => JSON.parse(await $`bunx neon@latest ${args} --output json`.text());
type Branch = { name: string; parent_id?: string; current_state: string; created_at: string };
const at = (date: Date) => `${date.toISOString().slice(0, 19)}Z`;

const now = new Date();
const name = `backup-${now.toISOString().slice(0, 16).replace("T", "-").replace(":", "")}`;
// Without a compute nobody can connect to it, and it uses no hours.
await neon("branches", "create", "--name", name, "--parent", "production", "--no-compute", "--no-secrets", "--expires-at", at(goesOn(now, now))).catch(() => {
  throw new Error("No copy was made. If there are 10 branches already, look at the old copies on Neon and delete one that is not needed any more.");
});

const ready = async () => {
  const branches: Branch[] = await neon("branches", "list");
  if (branches.find((branch) => branch.name === name)?.current_state !== "ready") return null;
  return branches.filter((branch) => branch.name.startsWith("backup-")).sort((a, b) => a.name.localeCompare(b.name));
};
let copies = await ready();
for (let i = 0; i < 10 && !copies; i++) {
  await Bun.sleep(2_000);
  copies = await ready();
}
if (!copies) throw new Error(`The copy ${name} is not ready. Look at it on Neon before going on.`);

const failed: string[] = [];
for (const copy of copies) if (copy.name !== name) await neon("branches", "set-expiration", copy.name, "--expires-at", at(goesOn(new Date(copy.created_at), now))).catch(() => failed.push(copy.name));
if (failed.length) throw new Error(`${name} is saved, but these older copies have no date on which they go: ${failed.join(", ")}. We promise 90 days at most, so look at them on Neon.`);
console.log(`Saved ${name}. Copies on Neon, and when they delete themselves:`);
for (const copy of copies) console.log(`  ${copy.name}  ${at(goesOn(new Date(copy.created_at), now)).slice(0, 10)}`);
console.log("Without another backup in the next 30 days, no copy is left.");
