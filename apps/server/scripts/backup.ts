import { $ } from "bun";

// `bun run backup` keeps a copy of the real database and its pictures, inside Neon. `bun run deploy` does it first, and stops
// when it fails. By itself Neon can only go back a few hours, so a mistake that is noticed later could not be undone.
const neon = async (...args: string[]) => JSON.parse(await $`bunx neon@latest ${args} --output json`.text());
type Branch = { name: string; parent_id?: string; current_state: string };

const name = `backup-${new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "")}`;
// Without a compute nobody can connect to it, and it uses no hours.
await neon("branches", "create", "--name", name, "--parent", "production", "--no-compute", "--no-secrets").catch(() => {
  throw new Error("No copy was made. If there are 10 branches already, look at the old copies on Neon and delete one that is not needed any more.");
});

const ready = async () => {
  const branches: Branch[] = await neon("branches", "list");
  if (branches.find((branch) => branch.name === name)?.current_state !== "ready") return null;
  return branches.filter((branch) => branch.name.startsWith("backup-")).map((branch) => branch.name);
};
let copies = await ready();
for (let i = 0; i < 10 && !copies; i++) {
  await Bun.sleep(2_000);
  copies = await ready();
}
if (!copies) throw new Error(`The copy ${name} is not ready. Look at it on Neon before going on.`);
console.log(`Saved ${name}. Copies on Neon: ${copies.sort().join(", ")}`);
