import { formatRupees } from "@slashit/core";
import { usePathname } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";
import { errorText } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { feel } from "../lib/haptics";
import { useNotices } from "../lib/notices";
import { clearCode, keepApp } from "../lib/pay";
import { confirmRepayment, heldRepayment, holdRepayment, isPassing, isUnpaid, type Repayment } from "../lib/repayment";
import { useMe } from "../lib/session";

/** While a page is waiting for them to come back from a UPI app, it asks by itself. */
let asking = false;
export const setAsking = (now: boolean) => void (asking = now);

export const didItGoThrough = async (repayment: Repayment): Promise<boolean> => {
  const { app, name, paise } = repayment;
  const paid = repayment.paid ?? (await ask("Did it go through?", `${formatRupees(paise)} to ${name}`, "Yes, paid", { no: "Not yet" }));
  keepApp(paid ? app : null);
  if (paid) clearCode();
  else holdRepayment(null);
  return paid;
};

/** How often a yes that could not be saved is tried again. */
const RETRY = 20_000;
/** Another payment is being filled in there, or a link is being opened. */
const BUSY = ["/handle-share", "/new-payment", "/review", "/split", "/person", "/add-friend", "/join"];

/** Asks about a repayment that is still without an answer, because SlashIt was closed while they were in the UPI app. */
export function AskRepaid() {
  const free = !BUSY.includes(usePathname());
  const { id } = useMe();
  const { renew } = useNotices();
  useEffect(() => {
    if (!free) return;
    async function look() {
      const held = asking ? null : heldRepayment(id);
      if (!held) return;
      asking = true;
      try {
        if (!(await isUnpaid(held.what))) return holdRepayment(null);
        if (!(await didItGoThrough(held))) return;
        await confirmRepayment(held);
        feel.done();
        renew();
      } catch (problem) {
        // Without a connection it waits for the next time.
        if (!isPassing(problem)) tell("loan" in held.what ? "Not saved" : "Not marked as paid", errorText(problem));
      } finally {
        asking = false;
      }
    }
    void look();
    const listener = AppState.addEventListener("change", (state) => state === "active" && void look());
    const timer = setInterval(() => AppState.currentState === "active" && heldRepayment(id)?.paid && void look(), RETRY);
    return () => {
      listener.remove();
      clearInterval(timer);
    };
  }, [free, id, renew]);
  return null;
}
