/** Without 0, 1, I, L, O and U, which are easily mistaken for something else. */
export const INVITE_LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const INVITE_LENGTH = 8;
const WHOLE = new RegExp(`^[${INVITE_LETTERS}]{${INVITE_LENGTH}}$`);

/** Reads a code however it was typed, or out of a whole link or message. */
export function readInvite(text: string): string | null {
  const inLink = /(?:\/j\/|[?&]code=)([0-9A-Za-z-]+)/.exec(text)?.[1];
  const code = (inLink ?? text).replace(/[\s-]/g, "").toUpperCase();
  return WHOLE.test(code) ? code : null;
}

/** K7RM4QXT is easier to read out as K7RM-4QXT. */
export const formatInvite = (code: string) => (code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

export const inviteMessage = (group: string, code: string, link: string) => `Join ${group} on SlashIt: ${link}\nCode: ${formatInvite(code)}`;
