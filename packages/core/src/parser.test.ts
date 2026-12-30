import { describe, expect, test } from "bun:test";
import { parsePayment, rupeesInWords, type TextLine } from "./index";

const NOW = new Date(2026, 11, 30, 12);

/** Each row is [text, height, x]. Rows run down the image. Names and numbers are made up. */
function screen(...rows: (string | [string, number?, number?])[]): TextLine[] {
  return rows.map((row, i) => {
    const [text, height = 0.02, x = 0.1] = typeof row === "string" ? [row] : row;
    return { text, x, y: 0.05 + i * 0.05, width: Math.min(0.8, text.length * height * 0.6), height };
  });
}
const parse = (...rows: Parameters<typeof screen>) => parsePayment(screen(...rows), NOW);

const GPAY = [
  "To Pizza Hut", ["₹960", 0.06], "Completed", "28 Dec 2026, 9:14 pm", "HDFC Bank 1234", "UPI transaction ID", "451234567890",
  "To: PIZZA HUT", "Google Pay • pizzahut@okhdfcbank", "From: A FRIEND (HDFC Bank)", "Google transaction ID", "CICAgExample12",
] as const;
const PHONEPE = [
  "Transaction Successful", "09:14 pm on 28 Dec 2026", "Paid to", "Pizza Hut ₹960", "pizzahut@ybl", "Transfer Details",
  "Transaction ID", "T2612282114001234567890", "Debited from", "XXXXXX1234 ₹960", "UTR: 451234567890", "Powered by PhonePe",
] as const;
const PAYTM = [
  "Paytm", "Paid Successfully", ["₹960", 0.06], "Rupees Nine Hundred Sixty Only", "To: Pizza Hut", "UPI ID: pizzahut@paytm",
  "From: A Friend", "UPI Ref No: 4512 3456 7890", "09:14 PM, 28 Dec 2026",
] as const;

const expected = { amountPaise: 96000, amountGuesses: [] as number[], payee: "Pizza Hut", paidAt: "2026-12-28T21:14", upiRef: "451234567890", status: "success" } as const;

test("Google Pay", () => expect(parse(...(GPAY as any))).toEqual({ ...expected, sourceApp: "gpay" }));
test("PhonePe", () => expect(parse(...(PHONEPE as any))).toEqual({ ...expected, sourceApp: "phonepe" }));
test("Paytm", () => expect(parse(...(PAYTM as any))).toEqual({ ...expected, sourceApp: "paytm" }));

describe("amount", () => {
  const amount = (...rows: Parameters<typeof screen>) => parse(...rows).amountPaise;
  test("₹ read as a digit leaves the amount empty", () => expect(amount("To Pizza Hut", ["7960", 0.06], "Completed")).toBeNull());
  test("₹ read as another sign still gives the right number", () => {
    for (const sign of ["{", "<", "?", "F", "Z ", "%"]) expect([sign, amount([`${sign}960`, 0.06])]).toEqual([sign, 96000]);
  });
  test("a misread large amount is ignored when a clear one is shown", () => expect(amount(["7960", 0.06], "Debited from XX12 ₹960")).toBe(96000));
  test("words fill in for a misread symbol", () => expect(amount(["7960", 0.06], "Rupees Nine Hundred Sixty Only")).toBe(96000));
  test("words that disagree with the number leave it empty", () => expect(amount(["₹950", 0.06], "Rupees Nine Hundred Sixty Only")).toBeNull());
  test("words that wrap onto a second line are read whole", () => {
    const wrapped = ["Rupees One Lakh Twenty Three Thousand Four Hundred Fifty", "Six and Fifty Paise Only"];
    expect(amount(["·1,23,456.50", 0.07], ...wrapped)).toBe(12345650);
    expect(amount(["71,23,456.50", 0.07], ...wrapped)).toBe(12345650);
  });
  test("words that are cut off are not used", () => {
    expect(amount(["71,23,456", 0.07], "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty", "To: Sharma Travels")).toBeNull();
    expect(rupeesInWords("Rupees One Lakh Twenty Three Thousand Four Hundred Fifty")).toBeNull();
  });
  test("₹ read as a dot or a foreign letter still gives the right number", () => {
    for (const sign of ["·", "•", "₴", "Ř"]) expect([sign, amount("To Pizza Hut", [`${sign}960`, 0.06], "Completed")]).toEqual([sign, 96000]);
    expect(amount("Pizza Hut", "·960", "Debited from XXXXXX1234", "·960")).toBe(96000);
  });
  test("the end of a hidden account number is not an amount", () => {
    for (const text of ["•1234", "· 1234", "••1234", "X1234", "**1234", "-1234"]) expect([text, amount("Paid to Pizza Hut", "HDFC Bank", text)]).toEqual([text, null]);
  });
  test("a tick beside the amount is not part of it", () => {
    for (const text of ["·960 0", "·960 V", "F960 ~", "₴960©", "₹960 0", "₹960 ✓"]) expect([text, amount(["To Pizza Hut"], [text, 0.06], "Completed")]).toEqual([text, 96000]);
    for (const text of ["960 V", "7960 0", "·960 00", "·960 5"]) expect([text, amount("To Pizza Hut", [text, 0.06], "Completed")]).toEqual([text, null]);
  });
  test("cashback and balances are ignored", () => expect(amount("You won ₹25 cashback", ["₹960", 0.06], "Balance: ₹12,000")).toBe(96000));
  test("two amounts of the same size leave it empty", () => expect(amount("Pizza ₹500", "Coke ₹460")).toBeNull());
  test("commas and paise", () => {
    expect(amount(["₹1,23,456.50", 0.06])).toBe(12345650);
    expect(amount(["Rs. 1,240", 0.06])).toBe(124000);
  });
  test("times, dates and references are never amounts", () => expect(amount("28 Dec 2026, 9:14 pm", "451234567890", "HDFC Bank 1234")).toBeNull());
});

test("rupees in words", () => {
  expect(rupeesInWords("Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only")).toBe(12345600);
  expect(rupeesInWords("Rupees Forty-Five and Fifty Paise Only")).toBe(4550);
  expect(rupeesInWords("Rupees Nine Hundrd Sixty Only")).toBeNull();
  expect(rupeesInWords("Pizza Hut")).toBeNull();
});

describe("payee", () => {
  const payee = (...rows: Parameters<typeof screen>) => parse(...rows).payee;
  test("on the line below the label", () => expect(payee("Paid to", "Sharma Sweets")).toBe("Sharma Sweets"));
  test("a capital I that was read as a small L", () => {
    expect(payee("Paid to", "MR ANUP CHATTERJl")).toBe("MR ANUP CHATTERJI");
    expect(payee("Paid to", "lNDlA STORES")).toBe("INDIA STORES");
    expect(payee("Paid to", "Rahul Lal")).toBe("Rahul Lal");
    expect(payee("Paid to", "McDonald's Noida")).toBe("McDonald's Noida");
  });
  test("a UPI ID or account number is not a name", () => {
    expect(payee("To: shop@upi")).toBeNull();
    expect(payee("Paid to", "XXXXXX1234")).toBeNull();
  });
  test("a label's value beside it is used, not the label below", () => {
    const row = (text: string, x: number, y: number): TextLine => ({ text, x, y, width: 0.2, height: 0.02 });
    expect(parsePayment([row("To", 0.1, 0.5), row("shop@upi", 0.6, 0.5), row("From", 0.1, 0.55), row("A Friend", 0.6, 0.55)], NOW).payee).toBeNull();
    expect(parsePayment([row("To", 0.1, 0.5), row("Sharma Sweets", 0.6, 0.5), row("From", 0.1, 0.55)], NOW).payee).toBe("Sharma Sweets");
  });
  test("the sender's name is never taken", () => expect(payee("₹960", "From: A Friend", "friend@upi")).toBeNull());
  test("an amount on the same line is left out", () => expect(payee("Paid to", "Pizza Hut ·960")).toBe("Pizza Hut"));
  test("words that start with 'to' are not labels", () => expect(payee("Total ₹960", "Today")).toBeNull());
});

describe("date", () => {
  const date = (...rows: Parameters<typeof screen>) => parse(...rows).paidAt;
  test("other ways of writing it", () => {
    for (const text of ["28 December 2026, 9:14 PM", "Dec 28, 2026 9:14 pm", "28/12/2026 09:14 pm", "9:14 p.m. on 28th Dec 2026"])
      expect([text, date(text)]).toEqual([text, "2026-12-28T21:14"]);
  });
  test("midnight and noon", () => {
    expect(date("28 Dec 2026, 12:05 am")).toBe("2026-12-28T00:05");
    expect(date("28 Dec 2026, 12:05 pm")).toBe("2026-12-28T12:05");
  });
  test("a two-digit year", () => {
    for (const text of ["28 Dec 26, 9:14 pm", "28th Dec 26 09:14 pm", "28 Dec '26, 9:14 pm"]) expect([text, date(text)]).toEqual([text, "2026-12-28T21:14"]);
  });
  test("a missing year is filled in only for the last month", () => {
    expect(date("28 Dec, 9:14 pm")).toBe("2026-12-28T21:14");
    expect(date("28 Dec 09:14 pm")).toBe("2026-12-28T21:14");
    expect(parsePayment(screen("30 Dec, 9:14 pm"), new Date(2027, 0, 2)).paidAt).toBe("2026-12-30T21:14");
    for (const text of ["28 Jun, 9:14 pm", "31 Dec, 9:14 pm", "28 Dec 202, 9:14 pm"]) expect([text, date(text)]).toEqual([text, null]);
  });
  test("no time, impossible or future dates stay empty", () => {
    for (const text of ["28 Dec 2026", "28 Dec", "31 Feb 2026, 9:14 pm", "28 Dec 2027, 9:14 pm", "28 Dec 27, 9:14 pm"]) expect([text, date(text)]).toEqual([text, null]);
  });
});

describe("UPI reference", () => {
  const ref = (...rows: Parameters<typeof screen>) => parse(...rows).upiRef;
  test("beside its label", () => {
    const lines: TextLine[] = [
      { text: "UPI Ref. No.", x: 0.1, y: 0.5, width: 0.2, height: 0.02 },
      { text: "451234567890", x: 0.6, y: 0.502, width: 0.3, height: 0.02 },
    ];
    expect(parsePayment(lines, NOW).upiRef).toBe("451234567890");
  });
  test("a label with a misread letter", () => {
    for (const label of ["UPT Ref No:", "UPl transaction ID"]) expect([label, ref(`${label} 451234567890`)]).toEqual([label, "451234567890"]);
  });
  test("a plain transaction ID counts only when it has 12 digits", () => {
    expect(ref("Transaction ID", "451234567890")).toBe("451234567890");
    expect(ref("Transaction ID", "T2612282114001234567890")).toBeNull();
    expect(ref("Transaction ID", "111111111111", "UPI Ref No: 451234567890")).toBe("451234567890");
  });
  test("a phone number or a wrong length is not a reference", () => {
    expect(ref("919876543210")).toBeNull();
    expect(ref("UPI transaction ID: 45123456789")).toBeNull();
    expect(ref("UPI transaction ID: 4512345678901")).toBeNull();
  });
});

describe("status", () => {
  const status = (...rows: Parameters<typeof screen>) => parse(...rows).status;
  test("problems are noticed", () => {
    expect(status("Payment failed")).toBe("failed");
    expect(status("Transaction Unsuccessful")).toBe("failed");
    expect(status("Payment is processing")).toBe("pending");
    expect(status("Received from", "Rahul")).toBe("received");
    expect(status("Transaction Successtul")).toBe("success");
    expect(status("Transaction Unsuccesstul")).toBe("failed");
    expect(status("Hello")).toBeNull();
  });
});

test("a shop's Paytm ID does not make it a Paytm screenshot", () => expect(parse("To: shop@paytm", "Google Pay").sourceApp).toBe("gpay"));
test("a picture with no text gives an empty form", () =>
  expect(parsePayment([], NOW)).toEqual({ amountPaise: null, amountGuesses: [], payee: null, paidAt: null, upiRef: null, status: null, sourceApp: null }));

describe("a photo of a bill", () => {
  /** What is offered for the amount. Nothing may be filled in by itself. */
  const offered = (...rows: Parameters<typeof screen>) => {
    const { amountPaise, amountGuesses } = parse(...rows);
    expect(amountPaise).toBeNull();
    return amountGuesses;
  };
  test("the final total comes first", () => {
    expect(offered("SPICE GARDEN", "Bill No 1042", "Paneer Tikka 1 280.00", "Butter Naan 4 200.00", "Sub Total 480.00", "CGST 2.5% 12.00", "SGST 2.5% 12.00", "Grand Total 504.00", "Thank you")).toEqual([50400]);
    expect(offered("CITY PHARMACY", "Tablets 85.00", "Total: 85.40", "Net payable 85.00", "Cash 100.00", "Change 15.00").slice(0, 2)).toEqual([8500, 8540]);
    expect(offered("Cafe Blue", "Latte ₹180", "Sandwich ₹220", "Total ₹400")[0]).toBe(40000);
  });
  test("a price in its own column belongs to the words beside it", () => {
    const lines = [["Naan", "200.00"], ["Sub Total", "200.00"], ["Grand Total", "210.00"]].flatMap(([label, price], i) => [
      { text: label!, x: 0.1, y: 0.1 + i * 0.05, width: 0.3, height: 0.02 },
      { text: price!, x: 0.7, y: 0.102 + i * 0.05, width: 0.15, height: 0.02 },
    ]);
    expect(parsePayment(lines, NOW).amountGuesses).toEqual([21000]);
  });
  test("an amount with a sign is only taken if the total says the same", () => {
    expect(offered("CITY PHARMACY", "Tablets 85.00", "Total 85.00", "Cash Rs. 100.00", "Change 15.00")).toEqual([8500, 10000]);
    expect(parse("METRO MART", "Rice 410.00", "Total 575.50", "Net Amount Rs. 576.00")).toMatchObject({ amountPaise: 57600, amountGuesses: [] });
  });
  test("counts and other totals are not the amount", () => {
    for (const text of ["Total Items 3", "Total Qty: 5", "Sub Total 480.00", "Total GST 24.00", "Totally fresh 24"]) expect([text, offered("SPICE GARDEN", text, "Thank you")]).toEqual([text, []]);
  });
});
test("an amount without its sign is offered, not taken", () => {
  // The way the reader on an Android phone gives them, with a small line around the amount.
  const read = (amount: string, height = 0.05, more: string[] = []) => {
    const small = ["To Pizza Hut", "28 Dec 2026, 9:14 pm", "UPI transaction ID", "451234567890", "Google Pay pizzahut@ybl", ...more];
    return parsePayment([{ text: amount, x: 0.4, y: 0.15, width: 0.2, height }, ...small.map((text, i) => ({ text, x: 0.1, y: 0.3 + i / 20, width: 0.4, height: 0.014 }))]);
  };
  const cases: [string, number[]][] = [
    ["7960", [96000, 796000]], ["960", [96000]], ["1,23,456.50", [12345650]], ["71,240", [7124000, 124000]], ["760", [76000, 6000]], ["7,960", [796000]], ["700", [70000]],
  ];
  for (const [text, amountGuesses] of cases) expect([text, read(text)]).toEqual([text, expect.objectContaining({ amountPaise: null, amountGuesses })]);
  // PhonePe shows it twice, in small text.
  expect(read("960", 0.014, ["960"])).toMatchObject({ amountPaise: null, amountGuesses: [96000] });
  // The reader may take the ₹ for a digit in one of the two places only. The one without that digit is the amount.
  expect(read("7,960", 0.015, ["27,960"])).toMatchObject({ amountPaise: null, amountGuesses: [796000, 2796000] });
  expect(read("2960", 0.014, ["960"]).amountGuesses).toEqual([96000, 296000]);
  expect(read("727,960", 0.014, ["27,960"]).amountGuesses).toEqual([2796000, 72796000]);
  expect(read("1960", 0.014, ["960"]).amountGuesses).toEqual([]);
  expect(read("25", 0.014, ["5"]).amountGuesses).toEqual([]);
  expect(read("960", 0.014).amountGuesses).toEqual([]);
  expect(read("9876543210").amountGuesses).toEqual([]);
  expect(read("₹960")).toMatchObject({ amountPaise: 96000, amountGuesses: [] });
});
