import { keep } from "./files";
import { saveSecret } from "./storage";
import { remindersKey } from "./use-reminders";

/** Takes what is kept on this phone about an account that is deleted. How the phone is set up, such as the winter theme, stays. */
export async function forgetAccount(id: string): Promise<void> {
  for (const name of ["waiting-splits", "repayment", "receipts", "reminders"] as const)
    try {
      keep(name, null);
    } catch {
      // The account is gone all the same, and nobody else signed in here gets to see it.
    }
  await saveSecret(remindersKey(id), null).catch(() => {});
}
