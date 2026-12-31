import { expect, test } from "bun:test";
import { matchRepayment, parsePayment, readRepayment } from "./index";

function receipt(...text: string[]) {
  const lines = text.map((text, i) => ({ text, x: 0.1, y: 0.05 * i, width: 0.7, height: 0.025 }));
  return readRepayment({ lines, found: parsePayment(lines) });
}

const ref = "451234567890";
const asha = { name: "Asha Rao", upiId: "asha@bank", amountPaise: 32000, upiRef: ref, received: false };
const friend = { name: "ASHA  RAO", key: "u_asha", netPaise: -32000, shareIds: ["dinner"] };

test("GPay uses the payee, not the sender in the transaction details", () => {
  const paid = receipt("To Asha Rao", "₹320", "Completed", "UPI transaction ID", ref, "To: ASHA RAO", "Google Pay • asha@bank", "From: Dev", "dev@bank");
  expect(paid).toEqual(asha);
  expect(matchRepayment(paid!, [friend])).toEqual(friend);
});

test("PhonePe reads the name under the label and a separate UTR", () => {
  expect(receipt("PhonePe", "Transaction Successful", "Paid to", "Asha Rao ₹320", "asha@bank", "Debited from", "XXXX1234", "UTR: " + ref)).toEqual(asha);
});

test("Paytm received money matches only the sender and the opposite balance", () => {
  const received = receipt("Paytm", "Money Received", "₹320.00", "From: Asha Rao", "UPI ID: asha@bank", "To: Dev", "dev@bank", "UPI Ref No: " + ref);
  expect(received).toEqual({ ...asha, received: true });
  expect(matchRepayment(received!, [friend])).toBeNull();
  expect(matchRepayment(received!, [{ ...friend, netPaise: 32000 }])?.key).toBe(friend.key);
  expect(receipt("Received from", "Asha Rao", "₹320", "UTR " + ref)).toEqual({ ...asha, received: true, upiId: null });
});

test("an incomplete or ambiguous receipt cannot make a claim", () => {
  const paid = ["Paid to Asha Rao", "₹320", "UTR " + ref];
  for (const extra of ["Transaction Failed", "Pending", "Paid to Asha Ray", "asha@bank", "UPI ID: ***@bank", "UTR 321234567890"]) {
    expect(receipt(...paid, "asha@other", extra)).toBeNull();
  }
  expect(receipt(...paid, "UPI Ref No", "123456789012")).toBeNull();
  expect(receipt("Paid to Asha Rao", "₹320")).toBeNull();
  expect(receipt("Paid to Asha Rao", "UTR " + ref)).toBeNull();
  expect(receipt("To Asha Rao", "₹320", "UTR " + ref)).toBeNull();
  expect(receipt("Money Received", "To Asha Rao", "₹320", "UTR " + ref)).toBeNull();
});

test("no partial, rounded, unlinked, ambiguous or approximate matches", () => {
  for (const netPaise of [-32001, -31999, -50000, 0, 32000, null]) expect(matchRepayment(asha, [{ ...friend, netPaise }])).toBeNull();
  expect(matchRepayment(asha, [friend, { ...friend, key: "p_other", netPaise: null }])).toBeNull();
  expect(matchRepayment({ ...asha, name: "Asha" }, [friend])).toBeNull();
  expect(matchRepayment(asha, [{ ...friend, shareIds: [] }])).toBeNull();
});
