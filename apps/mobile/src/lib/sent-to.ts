import { formatRupees, sentTo, type Person } from "@slashit/core";
import { ask } from "./dialogs";
import type { Draft } from "./draft";

type Asked = Pick<Draft, "given" | "isBill" | "payee">;

/** The one in a split who got the payment, when nobody has said yet whether it was a bill or money for them. Charging the others for money that somebody still has would be wrong. */
export const unclear = <T extends { name: string }>({ given, isBill, payee }: Asked, people: T[]): T | null => (given || isBill ? null : sentTo(payee, people));

export const askAbout = (name: string) => `It went to ${name}. Tap to say if it was a bill.`;

/** Asks that, if it has to be asked. The payment is held until there is an answer, also when the app is closed. */
export async function sayWhatItWas(draft: Draft, people: Person[], hold?: (draft: Draft, text: string) => void): Promise<Draft> {
  const friend = unclear(draft, people);
  if (!friend) return draft;
  hold?.(draft, askAbout(friend.name));
  const what = draft.amountPaise ? formatRupees(draft.amountPaise) : "This";
  const bill = await ask(`${what} went to ${friend.name}`, `Did ${friend.name} pay a bill with it? Or did you just give them the money?`, "It was a bill", { no: "Gave money" });
  return bill ? { ...draft, isBill: true } : { ...draft, given: true, group: null, leftOut: [], split: { payerIncluded: true, custom: false, friends: [{ person: friend, amountPaise: null }] } };
}
