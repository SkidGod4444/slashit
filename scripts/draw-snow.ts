// Draws the snow that lies on the cards, from the places that it moves on in the app. Run `bun scripts/draw-snow.ts` after a
// change to them in apps/mobile/src/lib/snow.ts, and export the three drawings at 3x to apps/mobile/assets/images/snow.
import { deepAt, hangAt, IN_CORNER, PATTERN, placesOn, ROUND, type Place } from "../apps/mobile/src/lib/snow";

export const SNOW = new URL("../apps/mobile/assets/logo/snow/", import.meta.url).pathname;
const n = (x: number) => +x.toFixed(1);
const puffs = (places: Place[], fade: string) => {
  const one = (p: Place, more: number, down: number, fill: string) => {
    const a = (p.turn * Math.PI) / 180;
    const mid = (p.deep - p.hang) / 2;
    return `<ellipse rx="${n(p.wide * 1.25 + more)}" ry="${n((p.deep + p.hang) / 2 + more)}" transform="translate(${n(p.x + Math.sin(a) * mid)} ${n(p.y - Math.cos(a) * mid + down)}) rotate(${p.turn})" fill="${fill}"/>`;
  };
  return `<g${fade ? ' mask="url(#m)"' : ""}>${places.map((p) => one(p, 0.8, 0.8, "#B4CDEE")).join("")}</g>` + places.map((p) => one(p, 0, 0, "url(#w)")).join("");
};
const snowy = (places: Place[], x0: number, y0: number, w: number, h: number, /** Where the blue of a corner ends, because the snow beside it covers that. */ ends?: [number, number]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${w}" height="${h}"><defs>${ends ? `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${ends[0]}" x2="${ends[1]}" y1="0" y2="0"><stop offset="0" stop-color="#FFF"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="m" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${w}" height="${h}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#g)"/></mask>` : ""}<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stop-color="#FFF"/><stop offset="1" stop-color="#E4EEFB"/></linearGradient></defs>${puffs(places, ends ? "m" : "")}</svg>\n`;

export function drawings(): Record<string, string> {
  const all = placesOn(400, ROUND, 0);
  // A few more at both ends, because they reach into each other.
  const middle = Array.from({ length: PATTERN + 6 }, (_, k): Place => ({ x: (k - 3 + 0.5) * 12, y: 0, turn: 0, wide: 12, deep: deepAt(k - 3), hang: hangAt(k - 3), most: 0 }));
  return {
    "cap.svg": snowy(middle, 0, -18, PATTERN * 12, 34),
    "corner-left.svg": snowy(all.slice(0, IN_CORNER), -12, -18, 60, 60, [22, 31]),
    "corner-right.svg": snowy(all.slice(-IN_CORNER), 400 - 48, -18, 60, 60, [378, 369]),
  };
}

if (import.meta.main) for (const [name, drawing] of Object.entries(drawings())) await Bun.write(SNOW + name, drawing);
