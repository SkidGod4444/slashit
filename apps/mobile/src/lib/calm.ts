/** Pages on which nothing that someone typed or chose can get lost. */
const CALM = ["/", "/settings"];

/**
 * Whether the app may be closed once someone has left it. Android does that when the icon of an app changes. `waiting` is what
 * is kept on the phone until it is sent: that would only go on when the app is opened again.
 */
export const mayClose = (page: string, waiting: (string | null)[]) => CALM.includes(page) && waiting.every((text) => text === null);
