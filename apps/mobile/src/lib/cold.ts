/** India is so far ahead of world time, all year. */
const INDIA = 5.5 * 60 * 60 * 1000;

/**
 * Winter in India is from December to the end of February. It ends by itself, on phones that get no update as well, and the app
 * icon goes along (lib/app-icon.ts).
 */
export const isCold = (now = new Date()) => [11, 0, 1].includes(new Date(now.getTime() + INDIA).getUTCMonth());
