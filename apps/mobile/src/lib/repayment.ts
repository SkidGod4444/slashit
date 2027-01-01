import { fits, type FriendKey, type SettlementInput } from "@slashit/core";
import { api, RequestError } from "./api";
import { keep, readKept } from "./files";

/** What was paid: what was open with a friend, one share, a group transfer, what a link asked for, or money that a friend borrows. */
export type Repaid = { group: string; transfer: Extract<SettlementInput, { action: "paid" }> } | { friend: FriendKey; shareIds: string[] } | { payment: string; share: string } | { code: string; person: string } | { loan: string };
/**
 * A payment that was handed to a UPI app. Such an app tells nobody whether it went through, and a phone with little memory
 * closes SlashIt in the meantime. So this is written down first, and asked about until there is an answer.
 */
export type Repayment = { userId: string; app: string; name: string; paise: number; what: Repaid; /** They said yes, but it could not be saved yet. */ paid?: boolean };

export const holdRepayment = (repayment: Repayment | null) => {
  try {
    keep("repayment", repayment && JSON.stringify(repayment));
  } catch {
    // A full phone cannot keep it. It is still asked as long as the app stays open.
  }
};
export function heldRepayment(userId: string): Repayment | null {
  try {
    const held: Repayment | null = JSON.parse(readKept("repayment") ?? "null");
    return held?.userId === userId ? held : null;
  } catch {
    return null;
  }
}

const markPaid = (what: Repaid): Promise<unknown> => ("group" in what ? api.settleGroup(what.group, what.transfer) : "friend" in what ? api.settleAll(what.friend, what.shareIds) : "share" in what ? api.setSettled(what.share, true) : "loan" in what ? api.sentLoan(what.loan) : api.payRequestPaid(what.code, what.person));

/** Marks it as paid. The yes is kept when there is no connection, so that nobody has to say it twice. */
export async function confirmRepayment(repayment: Repayment): Promise<void> {
  holdRepayment({ ...repayment, paid: true });
  try {
    await markPaid(repayment.what);
  } catch (problem) {
    if (!isPassing(problem)) holdRepayment(null);
    throw problem;
  }
  holdRepayment(null);
}

/** Whether any of it still waits for someone to say that it is paid. */
export async function isUnpaid(what: Repaid): Promise<boolean> {
  try {
    if ("group" in what) {
      const { plan, members } = await api.group(what.group);
      const me = members.find((one) => one.isMe);
      return !!plan && !!me && fits(plan.transfers, { from: me.userId, to: what.transfer.to, paise: what.transfer.paise });
    }
    if ("friend" in what) return (await api.friend(what.friend)).items.some((item) => what.shareIds.includes(item.shareId) && !item.settledAt && !item.claim);
    if ("share" in what) return (await api.payment(what.payment)).shares.some((share) => share.id === what.share && !share.settledAt && !share.claim);
    // Once it is sent, or over, there is no such request any more.
    if ("loan" in what) return (await api.loan(what.loan)).state !== "asked";
    return (await api.payRequest(what.code)).people.some((one) => one.personId === what.person && one.netPaise > 0);
  } catch (problem) {
    // It is gone: deleted, or no payment of theirs any more.
    if (!isPassing(problem)) return false;
    throw problem;
  }
}

/** Errors that go away by themselves. */
const PASSING = ["offline", "server_error", "signed_out"];
export const isPassing = (problem: unknown) => problem instanceof RequestError && PASSING.includes(problem.code);
