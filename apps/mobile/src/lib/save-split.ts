import type { Payment, PaymentInput } from "@slashit/core";
import { useRouter } from "expo-router";
import { api, errorText, RequestError } from "./api";
import { ask, tell } from "./dialogs";
import { toPayment, toReading, useDraft, type Draft } from "./draft";
import { feel } from "./haptics";
import { LOOKS_SAME, useQuickSplits } from "./quick-split";
import { isSame } from "./same";

/** Saves a finished split and goes on to what comes next. It stays where it is when someone says no to a question. */
export function useSaveSplit() {
  const router = useRouter();
  const { update } = useDraft();
  const { hold, release } = useQuickSplits();
  return async (draft: Draft & { amountPaise: number; paidAt: Date }, shares: PaymentInput["shares"]) => {
    const changed = draft.paid.filter((old) => shares.find((share) => share.personId === old.personId)?.amountPaise !== old.amountPaise);
    if (changed.length) {
      const names = changed.map((share) => share.name).join(", ");
      if (!(await ask("Change a paid share?", `${names} already paid. The new amount will show as not paid.`, "Change it"))) return;
    }
    const fields = toPayment(draft, draft.group?.id ?? null, shares);
    const open = (id: string) => {
      release(draft.id);
      router.dismissTo("/");
      router.push({ pathname: "/payment/[id]", params: { id } });
    };
    const create = (sure: boolean) => api.createPayment({ id: draft.id, reading: toReading(draft, true), sure, ...fields });
    let saved: Payment | null;
    try {
      if (draft.monthly) {
        const { templateId, questionId } = draft.monthly;
        saved = await api.answerMonthly(templateId, questionId, { yes: true, bill: fields });
        feel.done();
        open(saved.id);
        return;
      }
      saved = draft.editing
        ? await api.updatePayment(draft.id, fields)
        : await create(draft.sure).catch(async (problem) => {
            if (!(problem instanceof RequestError && problem.same)) throw problem;
            hold(draft, LOOKS_SAME, { same: problem.same, byHand: true });
            if (!(await isSame(problem.same))) {
              // It is not asked again when saving it fails now.
              update({ sure: true });
              return create(true);
            }
            open(problem.same.paymentId);
            return null;
          });
      if (!saved) return;
    } catch (problem) {
      if (problem instanceof RequestError && problem.code === "duplicate" && problem.paymentId) {
        if (await ask("Already saved", "A payment with this UPI reference is already in SlashIt.", "Open it")) open(problem.paymentId);
        return;
      }
      throw problem;
    }
    // The split is saved by now, so a picture that does not get through stops nobody.
    if (draft.imageUri) await api.saveScreenshot(draft.id, draft.imageUri).catch((problem) => tell("Picture not saved", `${errorText(problem)}. The split itself is saved, and you can add the picture to it later.`));
    feel.done();
    release(draft.id);
    router.dismissTo("/");
    // Friends on SlashIt are told by it. The others need a message, unless it asks nothing of them.
    const told = saved.given || saved.shares.every((share) => share.joined || share.settledAt);
    router.push({ pathname: told ? "/payment/[id]" : "/send/[id]", params: { id: draft.id } });
  };
}
