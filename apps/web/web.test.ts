import { expect, test } from "bun:test";
import { INVITE_LETTERS, PAY_LENGTH, PAY_LETTERS } from "../../packages/core/src";
import { rewrites } from "./vercel.json";
import apps from "./public/.well-known/assetlinks.json";
import { scripts } from "../../package.json";

const pageFor = (path: string) => rewrites.find(({ source }) => new RegExp(`^${source.replace(":code", "")}$`).test(path))?.destination;

test("every code we hand out opens its page", () => {
  for (const base of ["", "/dev"]) {
    for (const letter of PAY_LETTERS) expect(pageFor(`${base}/p/${letter.repeat(PAY_LENGTH)}`)).toBe("/pay.html");
    for (const letter of INVITE_LETTERS) expect(pageFor(`${base}/j/${letter.repeat(8)}`)).toBe("/join.html");
    expect(pageFor(`${base}/j/k7rm-4qxt`)).toBe("/join.html");
  }
});

test("anything else shows that the link does not work", () => {
  for (const path of ["/p/", "/p/m4y7r5r29", "/p/m4y7r5r29fx", "/p/<script>aa", "/j/K7RM", "/test/p/m4y7r5r29f"]) expect(pageFor(path)).toBeUndefined();
});

test("Android is told about both apps, with the keys that their servers name", () => {
  const named = apps.map(({ target }) => `${target.package_name}=${target.sha256_cert_fingerprints[0]}`);
  expect(named).toEqual([scripts.deploy, scripts["deploy:dev"]].map((script) => /ANDROID_APPS=(\S+)/.exec(script)![1]!));
});

const SITE = "https://slashit.saidev.codes";
const page = (name: string) => Bun.file(`${import.meta.dir}/public/${name}`);

test("each link has a picture of its own that WhatsApp can show", async () => {
  for (const [name, picture] of [["index.html", "home"], ["pay.html", "pay"], ["join.html", "join"]]) {
    expect(await page(name!).text()).toContain(`<meta property="og:image" content="${SITE}/share/${picture}.png">`);
    const png = Buffer.from(await page(`share/${picture}.png`).arrayBuffer());
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(300_000);
  }
});

test("the privacy page opens under its short address, and says where to ask without an address of anyone", async () => {
  expect(rewrites.find(({ source }) => source === "/privacy")?.destination).toBe("/privacy.html");
  expect(pageFor("/privacy/")).toBeUndefined();
  const privacy = await page("privacy.html").text();
  expect(privacy).toContain(`<link rel="canonical" href="${SITE}/privacy">`);
  expect(privacy).not.toContain("noindex");
  expect(privacy).toContain('href="https://github.com/SkidGod4444/slashit/issues"');
  expect(privacy).not.toMatch(/mailto:|[\w.]+@[\w.]+\.\w+/);
  for (const company of ["Neon", "Clerk", "Google", "Expo", "Vercel", "GitHub"]) expect(privacy).toContain(`<dt>${company}</dt>`);
  expect(await page("index.html").text()).toContain('href="/privacy"');
  expect(await page("sitemap.xml").text()).toContain(`<loc>${SITE}/privacy</loc>`);
});

test("search engines find the home page, and never a link that was sent to someone", async () => {
  const home = await page("index.html").text();
  expect(home).toContain(`<link rel="canonical" href="${SITE}/">`);
  expect(home).not.toContain("noindex");
  expect(JSON.parse(/<script type="application\/ld\+json">([^]*?)<\/script>/.exec(home)![1]!)["@graph"]).toHaveLength(2);
  expect(await page("sitemap.xml").text()).toContain(`<loc>${SITE}/</loc>`);
  expect(await page("robots.txt").text()).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  for (const name of ["pay.html", "join.html", "404.html"]) expect(await page(name).text()).toContain('<meta name="robots" content="noindex">');
});
