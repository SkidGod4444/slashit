import { api, passes } from "./api";
import { keep, readKept, removeCopy } from "./files";

/** The screenshot of a repayment. The repayment itself is saved by then, so nobody has to wait for this or hear about it. */
type Receipt = { /** Whose it is. Nobody else signed in on this phone may send it. */ userId: string; upiRef: string; uri: string };

let list: Receipt[] | undefined;
function load(): Receipt[] {
  try {
    return JSON.parse(readKept("receipts") ?? "[]");
  } catch {
    return [];
  }
}
function put(next: Receipt[]) {
  list = next;
  try {
    keep("receipts", next.length ? JSON.stringify(next) : null);
  } catch {
    // A full phone cannot keep it for later. It is still sent now.
  }
}

let sending = false;
/** Sends what is left, one after the other. What does not get through is tried again when the app is next opened. */
export async function sendReceipts(userId: string) {
  if (sending) return;
  sending = true;
  try {
    for (let next: Receipt | undefined; (next = (list ??= load()).find((one) => one.userId === userId)); ) {
      const { upiRef, uri } = next;
      const problem = await api.saveReceipt(upiRef, uri).then(() => null, (error: unknown) => error);
      if (passes(problem)) return;
      removeCopy(uri);
      put(list.filter((one) => one.uri !== uri));
    }
  } finally {
    sending = false;
  }
}

export function sendReceipt(receipt: Receipt) {
  put([...(list ?? load()), receipt]);
  void sendReceipts(receipt.userId);
}
