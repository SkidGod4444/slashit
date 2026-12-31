import { INVITE_LETTERS } from "./invite";
import { toWhom } from "./title";

/**
 * The code at the end of a link that asks someone to pay back. Whoever has it and is signed in sees what is owed, so it is
 * long enough that trying out codes finds nothing, and no longer, because people look at these links in a chat.
 */
export const PAY_LETTERS = INVITE_LETTERS.toLowerCase();
export const PAY_LENGTH = 10;
export const PAY_CODE = `[${PAY_LETTERS}]{${PAY_LENGTH}}`;
const WHOLE = new RegExp(`^${PAY_CODE}$`);

export function readPayLink(text: string): string | null {
  const code = (/(?:\/p\/|[?&]code=)([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? text.trim()).toLowerCase();
  return WHOLE.test(code) ? code : null;
}

/** UPI allows 50 letters, and some apps refuse a payment with anything unusual in its note. */
const NOTE_MOST = 50;
export function upiNote(titles: string[]): string {
  const plain = [...new Set(titles.map((title) => (toWhom(title) ?? title).normalize("NFKD").replace(/[^A-Za-z0-9 .-]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean))];
  let note = "";
  for (const [i, title] of plain.entries()) {
    const longer = note ? `${note} and ${title}` : title;
    const left = plain.length - i - 1;
    // Rather fewer titles than one that is cut off, and always room to say that there are more.
    if (note && `${longer}${left ? " and more" : ""}`.length > NOTE_MOST) return `${note} and more`;
    note = longer.slice(0, left ? NOTE_MOST - 9 : NOTE_MOST).trim();
  }
  return note || "SlashIt";
}

/** UPI apps read a QR code from a picture only up to this amount when it pays a person. */
export const QR_MOST_PAISE = 2_000_00;

/**
 * What a UPI QR code has in it, so that only the PIN is left. It is never opened as a link: UPI apps refuse links that pay a
 * person (NPCI circular OC 76A, 2024). It says what it is, and nothing in it pretends to be a shop.
 */
export function upiLink({ upiId, name, paise, note }: { upiId: string; name: string; paise: number; note: string }): string {
  const text = encodeURIComponent;
  // Some apps do not understand an "@" that is written as %40.
  return `upi://pay?pa=${text(upiId).replace("%40", "@")}&pn=${text(name)}&am=${(paise / 100).toFixed(2)}&cu=INR&tn=${text(note)}`;
}
