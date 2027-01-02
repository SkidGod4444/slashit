/** India is so far ahead of world time, all year. */
const INDIA = 5.5 * 60 * 60 * 1000;

/**
 * Winter in India is from December to the end of February. It ends by itself, because the setting for the app icon (WINTER in
 * app.config.ts) is part of the installed app, which an update can't change.
 */
export const isCold = (now = new Date()) => [11, 0, 1].includes(new Date(now.getTime() + INDIA).getUTCMonth());
