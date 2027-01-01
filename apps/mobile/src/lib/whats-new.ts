import type { GroupIcon } from "@slashit/core";

/** What is in a file of src/whats-new. Each pull request that people notice brings one. */
export type Note = { kind: "new" | "fixed"; icon: GroupIcon; /** All that most people read. */ title: string; /** One for each paragraph. */ text: string[] };
export type News = Note & { /** The name of its file: the day and a few words. */ id: string; date: string };

/** An app that has never told anything says only this many. */
const FIRST = 3;

/** The newest day first, and on each day what is new before what is fixed. */
export const inOrder = (files: Record<string, Note>): News[] =>
  Object.entries(files)
    .map(([path, note]) => {
      const id = path.replace(/^.*\/|\.json$/g, "");
      return { ...note, id, date: id.slice(0, 10) };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.kind.localeCompare(a.kind) || a.id.localeCompare(b.id));

function read(told: string | null): string[] | null {
  try {
    const known: unknown = JSON.parse(told ?? "null");
    return Array.isArray(known) ? known : null;
  } catch {
    return null;
  }
}

/** What someone has not been told yet. `told` is what was kept on the phone. */
export function untold(news: News[], told: string | null): News[] {
  const known = read(told);
  return known ? news.filter(({ id }) => !known.includes(id)) : news.slice(0, FIRST);
}
