import { formatRupees, type HistoryItem } from "@slashit/core";

/** "+₹300" is good for you and "−₹300" is not. */
export const signed = (paise: number) => `${paise < 0 ? "−" : "+"}${formatRupees(Math.abs(paise))}`;

/** What is left between you, after a step. */
export const leftText = (paise: number) => (paise > 0 ? `They owe you ${formatRupees(paise)}` : paise < 0 ? `You owe ${formatRupees(-paise)}` : "All settled");

/**
 * What was left after each step, the newest first, without the loans that bills do not change. The friend's page leaves them
 * out of that too. A step of such a loan has none.
 */
export function leftAfter(list: HistoryItem[]): (number | null)[] {
  let apart = list.reduce((sum, step) => sum + (step.apart ? step.changePaise : 0), 0);
  return list.map((step) => {
    if (!step.apart) return step.balancePaise - apart;
    apart -= step.changePaise;
    return null;
  });
}

/** What happened, in the words of whoever looks at it. */
export function stepText({ kind, by, direction, amountPaise, wasPaise, changePaise, given, loan }: HistoryItem, name: string): string {
  const who = by === "you" ? "You" : (by ?? name);
  const mine = direction === "owed";
  const paid = given ? "cleared" : "paid";
  switch (kind) {
    case "added":
      if (given) return mine ? `You gave ${name} money` : `${name} gave you money`;
      if (loan) return mine ? `You lent ${name} money` : `${name} lent you money`;
      return mine ? `You paid. ${name}'s share` : `${name} paid. Your share`;
    case "changed": {
      const words = `${who} changed ${mine ? `${name}'s` : "your"} share from ${formatRupees(wasPaise ?? 0)} to ${formatRupees(amountPaise)}`;
      // It had been paid, and a new amount undoes that.
      return Math.abs(changePaise) === amountPaise ? `${words}, so it's unpaid again` : words;
    }
    case "removed":
      return `${who} took ${mine ? name : "you"} out of it`;
    case "deleted":
      return `${who} deleted it`;
    case "said":
      return `${who} said it's ${paid}. Not confirmed yet`;
    case "confirmed":
      return `${who} confirmed it's ${paid}`;
    case "silent":
      return `No answer for 7 days, so it counts as ${paid}`;
    case "paid":
      return `${who} marked it as ${paid}`;
    case "open":
      return `${who} marked it as not ${paid}`;
    case "wrong":
      return loan ? `${who} said it never arrived` : `${who} said the share is wrong`;
  }
}
