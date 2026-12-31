import { formatRupees } from "./money";
import { named } from "./title";

/** Goes below the picture of what someone owes. With a title instead of an amount it is for a whole group. */
export const askMessage = (from: { name: string; paise: number } | { name: string; title: string }, link: string): string =>
  "paise" in from ? `You owe ${from.name} ${formatRupees(from.paise)}. Repay on SlashIt: ${link}` : `${from.name} split ${named(from.title)} with you. Your share on SlashIt: ${link}`;

/** For someone who wants to be found. */
export const usernameMessage = (username: string, inviteUrl?: string | null) => `Add me on SlashIt: @${username}${inviteUrl ? `\n${inviteUrl}` : ""}`;
