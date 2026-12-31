/**
 * Connections that die unnoticed.
 *
 * A phone keeps a connection for the next request. When it is quiet for a few minutes, a router on the way may forget it and
 * tells nobody. The phone then sends into nothing for minutes, and trying again goes over the same dead connection. Giving up
 * on a request does not end it either, because other requests could still share it. The phone's own settings for this cannot be
 * reached from here, so two things keep the app from getting stuck. See "Connections that die" in docs/design.md.
 */

export type Answer = { status: number; text: string };
export type Asked = { method: string; headers: Record<string, string>; body?: string | ArrayBuffer; /** How long to wait at most, in milliseconds. */ wait: number };
export type Way = (url: string, asked: Asked, signal: AbortSignal) => Promise<Answer>;

/** A server that starts first needs up to 2.5 seconds. */
const PATIENCE = 5_000;

/**
 * Asks our server. Each of the two ways has connections of its own, so when one of them is dead the other one is not. Reading
 * goes out the other way too when there is no answer after a while. Anything else goes out only once, because it could count
 * twice. The way that worked is the first one from then on.
 */
export function reachBy(ways: [Way, Way], patience = PATIENCE) {
  return (url: string, asked: Asked) =>
    new Promise<Answer>((resolve, reject) => {
      const first = ways[0];
      const stops: AbortController[] = [];
      let open = 0;
      const start = (way: Way) => {
        const stop = new AbortController();
        stops.push(stop);
        open++;
        way(url, asked, stop.signal).then(
          (answer) => {
            if (way !== first && ways[0] === first) ways.reverse();
            end();
            resolve(answer);
          },
          (error) => {
            // The phone knows by itself that it is offline, and there is no use in waiting then.
            if (--open) return;
            end();
            reject(error);
          },
        );
      };
      const again = asked.method === "GET" ? setTimeout(() => start(ways[1] === first ? ways[0] : ways[1]), patience) : undefined;
      const over = setTimeout(() => {
        if (ways[0] === first) ways.reverse();
        end();
        reject(new Error("No answer"));
      }, asked.wait);
      const end = () => {
        clearTimeout(again);
        clearTimeout(over);
        for (const stop of stops) stop.abort();
      };
      start(first);
    });
}

const byFetch: Way = async (url, { method, headers, body }, signal) => {
  const response = await fetch(url, { method, headers, body, signal });
  return { status: response.status, text: await response.text() };
};
const byRequest: Way = (url, { method, headers, body }, signal) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.onload = () => resolve({ status: request.status, text: request.responseText });
    request.onerror = request.onabort = () => reject(new Error("No connection"));
    signal.addEventListener("abort", () => request.abort());
    request.send(body);
  });
export const reach = reachBy([byFetch, byRequest]);

/** Every request to this host gets a connection of its own, which is closed after it. That suits one that is asked rarely and is near. */
export function alwaysFresh(host: string) {
  const plain = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "object" && "url" in input ? input.url : String(input);
    if (!url.startsWith(`https://${host}/`)) return plain(input, init);
    const headers = new Headers(init?.headers ?? (typeof input === "object" && "headers" in input ? input.headers : undefined));
    headers.set("connection", "close");
    return plain(input, { ...init, headers });
  }) as typeof fetch;
}
