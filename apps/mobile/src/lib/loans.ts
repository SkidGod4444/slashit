import { formatRupees, periodOf, sayDay, type Friend, type Loan, type LoanRequest, type Notice } from "@slashit/core";

export const today = () => periodOf("day", new Date());
/** "15 January". */
export const dueDay = (day: string) => sayDay(day, today());
/** Whom I can ask for money, as far as Home knows. Whether they have added me too is found out on the page that asks. */
export const canAsk = (friends: Friend[]) => friends.filter(({ personId, joined }) => personId !== null && joined);
/** What bills between the two do to a loan. */
export const adjustText = ({ adjusts }: Pick<Loan, "adjusts">) => (adjusts ? "Bills between you make it smaller" : "Bills between you don't change it");
/** On a friend's page, next to the day of the payment. */
export const loanText = ({ dueOn }: Loan, direction: "owed" | "owe") => `${direction === "owed" ? "you lent it" : "they lent it"}, back by ${dueDay(dueOn)}`;

/** A request on the friend's page: what it is, and what it waits for. */
export function requestText({ mine, state, amountPaise, friend: { name }, ends }: LoanRequest): { title: string; text: string } {
  const amount = formatRupees(amountPaise);
  if (!mine) return { title: `Send ${name} ${amount}`, text: "You said yes" };
  return state === "asked" ? { title: `You asked for ${amount}`, text: `Waiting for ${name}, until ${dueDay(periodOf("day", new Date(ends)))}` } : { title: `${name} said yes to ${amount}`, text: "Not sent yet" };
}

/** The two buttons of a notice. What someone asks for is accepted or rejected, and what they say is true or not. */
export const answersOf = ({ requestId, loan }: Pick<Notice, "requestId" | "loan">): [string, string] => (requestId || loan?.asks === "answer" ? ["Accept", "Reject"] : ["Yes", "No"]);
