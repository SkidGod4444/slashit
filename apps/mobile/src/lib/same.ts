import { formatRupees, type Payment, type PaymentInput, type Same } from "@slashit/core";
import { useEffect, useState } from "react";
import { api, RequestError } from "./api";
import { ask } from "./dialogs";
import { toSame, type Draft } from "./draft";
import { formatDay } from "./format";

/** While someone types, it is not asked about each letter. */
const PAUSE = 500;

/** "₹960, Dinner, 28 Dec 2026" */
export const sameDetails = ({ amountPaise, title, paidAt }: Same) => `${formatRupees(amountPaise)}, ${title}, ${formatDay(new Date(paidAt))}`;

/** Asks whether it is the same as one that is saved already. Nobody but the person who paid can know. */
export const isSame = (same: Same) => ask("Is it the same payment?", `${same.by ? `${same.by} added` : "Already in SlashIt:"} ${sameDetails(same)}`, "Yes, same", { no: "No, a new one" });

/** Yes to "Paid it again?". This month's bill may be there already, from a screenshot or added by hand, and nobody should owe it twice. */
export async function saveMonth(templateId: string, questionId: string, bill: PaymentInput): Promise<Payment> {
  try {
    return await api.answerMonthly(templateId, questionId, { yes: true, bill });
  } catch (problem) {
    if (!(problem instanceof RequestError && problem.same)) throw problem;
    return api.answerMonthly(templateId, questionId, (await isSame(problem.same)) ? { yes: true, same: problem.same.paymentId } : { yes: true, bill, sure: true });
  }
}

/** The payment that a draft may be the same as, before anyone goes on with it. The server looks again when it is saved. */
export function useSame(draft: Draft): Same | null {
  const [same, setSame] = useState<Same | null>(null);
  const { id, reading, editing, amountPaise, payee, note, upiRef, sure } = draft;
  const time = draft.paidAt?.getTime();
  const known = !reading && !sure && (amountPaise !== null || upiRef !== "" || draft.seen !== null);
  useEffect(() => {
    setSame(null);
    if (!known) return;
    let current = true;
    const timer = setTimeout(() => {
      // Without an answer there is just no early word about it.
      api.same(toSame(draft)).then(({ same }) => current && setSame(same && (!editing || (same.certain && !same.by)) ? same : null), () => {});
    }, PAUSE);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- these are the parts of the draft that are sent
  }, [id, known, editing, amountPaise, payee, note, upiRef, time]);
  return same;
}
