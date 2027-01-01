/** Before a name in a bank's records. */
const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "shri", "smt", "kumari"]);

/** The words of a name, the way a phone may have read them: a small l, a capital I and a 1 look the same to it. */
const wordsOf = (name: string) =>
  name
    .replace(/[Il1|]/g, "i")
    .toLowerCase()
    .replace(/l/g, "i")
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
const nameWords = (name: string) => {
  const words = wordsOf(name);
  return words.length > 1 && TITLES.has(words[0]!) ? words.slice(1) : words.filter((word) => !TITLES.has(word));
};
/** The same for one name however a bank or a phone wrote it. Null for a single word, because too many people share that one. */
export function fullName(name: string): string | null {
  const words = nameWords(name);
  return words.length > 1 ? words.join(" ") : null;
}
const within = (some: string[], all: string[]) => some.every((word) => all.includes(word));

/** Whether two names can be of the same person or shop: one has all the words of the other. */
export function sameName(a: string, b: string): boolean {
  const [some, other] = [nameWords(a), nameWords(b)];
  return some.length > 0 && other.length > 0 && (within(some, other) || within(other, some));
}

/**
 * The one of these friends to whom a payment went, going by the name in its screenshot. Such a payment may be money for that
 * friend and not a bill, so the app asks. It never decides anything by itself, because a shop can have the name of a friend.
 * All of the shorter name has to be in the longer one, and they start with the same word: "Nair Stores" is not Priya Nair.
 */
export function sentTo<T extends { name: string }>(payee: string, friends: T[]): T | null {
  const paid = nameWords(payee);
  if (!paid.length) return null;
  const matches = friends
    .map((friend) => ({ friend, words: nameWords(friend.name) }))
    .filter(({ words }) => words.length > 0 && words[0] === paid[0] && (within(words, paid) || within(paid, words)))
    .map(({ friend, words }) => ({ friend, same: words.filter((word) => paid.includes(word)).length }))
    .sort((a, b) => b.same - a.same);
  return matches[0] && matches[0].same !== matches[1]?.same ? matches[0].friend : null;
}

/** Such a name the way people write it: no title, and not all in capitals. Letters that can only be spelled out stay capitals. */
export function niceName(name: string): string {
  const words = name.trim().split(/\s+/);
  const own = words.length > 1 && TITLES.has(words[0]!.toLowerCase().replace(".", "")) ? words.slice(1) : words;
  return own.map((word) => (word === word.toUpperCase() && /[AEIOUY]/.test(word) ? word.toLowerCase().replace(/(?:^[do]'|^|[.&(-])\p{L}/gu, (start) => start.toUpperCase()) : word)).join(" ");
}
