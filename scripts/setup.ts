// Gets a computer ready to work on SlashIt: `bun run setup`. It never changes a file that is there already, so it can run again at any time.
import { $, semver } from "bun";
import { copyFile, exists } from "node:fs/promises";

const root = `${import.meta.dir}/..`;
$.cwd(root);
const stop = (text: string) => (console.error(`✗ ${text}`), process.exit(1));

if (!semver.satisfies(Bun.version, ">=1.4.0")) stop(`This is Bun ${Bun.version}. SlashIt needs 1.4 or newer: bun upgrade`);
if ((await $`docker info`.nothrow().quiet()).exitCode) stop("Docker is not running. Install and start it, then run this again: https://docs.docker.com/get-started/get-docker/");
await $`bun install`;
for (const [example, own] of [
  ["apps/server/.env.example", "apps/server/.env.local"],
  ["apps/mobile/.env.example", "apps/mobile/.env.development.local"],
] as const) {
  if (await exists(`${root}/${own}`)) console.log(`${own} is there already`);
  else await copyFile(`${root}/${example}`, `${root}/${own}`).then(() => console.log(`Made ${own}. Put your own test key of Clerk in it`));
}
await $`docker compose up --detach --wait`;
console.log(`
Ready. The database runs in Docker. Next:
  bun run test && bun run typecheck && bun run check    needs no keys
  bun run server                                        the server, with your Clerk key
  cd apps/mobile && bun run android                     SlashIt (Dev) on a phone or an emulator`);
