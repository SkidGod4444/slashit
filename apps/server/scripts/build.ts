import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";
import sharp from "sharp";

// `bun run build` puts what Neon runs into dist: the server as one file, and next to it the tool that draws pictures.
// Part of that tool is made for one kind of computer, so it is fetched again for Neon's, which are Linux on ARM.
const dist = join(import.meta.dir, "../dist");
const modules = join(dist, "node_modules");
await mkdir(dist, { recursive: true });

const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "../src/neon.ts")],
  target: "node",
  // pg-native is a faster way to reach Postgres that pg only uses when asked to.
  external: ["sharp", "pg-native"],
});
await Bun.write(join(dist, "index.mjs"), await built.outputs[0]!.text());

const needs = JSON.stringify({ name: "slashit-on-neon", private: true, type: "module", dependencies: { sharp: sharp.versions.sharp } });
const has = Bun.file(join(dist, "package.json"));
if (!(await has.exists()) || (await has.text()) !== needs) {
  await rm(modules, { recursive: true, force: true });
  await rm(join(dist, "bun.lock"), { force: true });
  await Bun.write(has, needs);
  await $`bun install --os=linux --cpu=arm64 --production --linker=hoisted --silent`.cwd(dist);
  // The parts for another kind of Linux are as large as the ones that are needed.
  await $`rm -rf node_modules/@img/sharp-linuxmusl-arm64 node_modules/@img/sharp-libvips-linuxmusl-arm64 node_modules/.bin`.cwd(dist);
}
console.log(`Built ${(await $`du -sh ${dist}`.text()).split("\t")[0]!.trim()} for Neon`);
