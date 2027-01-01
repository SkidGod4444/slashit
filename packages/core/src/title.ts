import { niceName } from "./sent-to";

const UNNAMED = "Payment";
const TO = `${UNNAMED} to `;

/** What a payment is called: what it was for, or else who got it. A name alone would leave friends guessing who that is. */
export const titleOf = ({ note, payee, given }: { note: string | null; payee: string | null; given: boolean }) => note ?? (given ? "Money given" : payee ? TO + niceName(payee) : UNNAMED);

/** What a loan is called when nobody said what it is for. */
export const UNNAMED_LOAN = "Loan";

/** Who got it, when that is all the title says. */
export const toWhom = (title: string) => (title.startsWith(TO) ? title.slice(TO.length) : null);

/** The title in the middle of a sentence. */
export const named = (title: string) => (title === UNNAMED || toWhom(title) ? `a ${title[0]!.toLowerCase()}${title.slice(1)}` : title);

/** " for Dinner", or nothing when the payment has no name. */
export const forTitle = (title: string) => (title === UNNAMED ? "" : ` for ${named(title)}`);
