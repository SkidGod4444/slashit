import type { Payment, PaymentInput } from "@slashit/core";
import { useRouter } from "expo-router";
import { api, errorText, RequestError } from "./api";
import { ask, tell } from "./dialogs";
import { toPayment, toReading, type Draft } from "./draft";
import { feel } from "./haptics";

/** Saves a finished split and goes on to what comes next. It stays where it is when someone says no to a question. */
export function useSaveSplit() {
  const router = useRouter();
  return async (draft: Draft & { amountPaise: number; paidAt: Date }, shares: PaymentInput["shares"]) => {
    const changed = draft.paid.filter((old) => shares.find((share) => share.personId === old.personId)?.amountPaise !== old.amountPaise);
    if (changed.length) {
      const names = changed.map((share) => share.name).join(", ");
      if (!(await ask("Change a paid share?", `${names} already paid. The new amount will show as not paid.`, "Change it"))) return;
    }
    const fields = toPayment(draft, draft.group?.id ?? null, shares);
    let saved: Payment;
    try {
      saved = draft.editing ? await api.updatePayment(draft.id, fields) : await api.createPayment({ id: draft.id, reading: toReading(draft, true), ...fields });
    } catch (problem) {
      if (problem instanceof RequestError && problem.code === "duplicate" && problem.paymentId) {
        const { paymentId } = problem;
        if (await ask("Already saved", "A payment with this UPI reference is already in SlashIt.", "Open it")) {
          router.dismissTo("/");
          router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
        }
        return;
      }
      throw problem;
    }
    // The split is saved by now, so a picture that does not get through stops nobody.
    if (draft.imageUri) await api.saveScreenshot(draft.id, draft.imageUri).catch((problem) => tell("Picture not saved", `${errorText(problem)}. The split itself is saved, and you can add the picture to it later.`));
    feel.done();
    router.dismissTo("/");
    // Friends on SlashIt are told by it. The others need a message, unless it asks nothing of them.
    const told = saved.given || saved.shares.every((share) => share.joined || share.settledAt);
    router.push({ pathname: told ? "/payment/[id]" : "/send/[id]", params: { id: draft.id } });
  };
}
