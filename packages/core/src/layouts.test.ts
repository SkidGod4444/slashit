import { describe, expect, test } from "bun:test";
import { parsePayment, type TextLine } from "./index";

// Text and positions as Apple's reader returned them for real receipts, including its mistakes.
// Every name, UPI ID, account number, reference and amount is replaced with a made-up one.
type Row = [text: string, x: number, y: number, width: number, height: number];
const NOW = new Date(2026, 11, 30, 5);
const read = (rows: Row[], now = NOW) => parsePayment(rows.map(([text, x, y, width, height]) => ({ text, x, y, width, height }) satisfies TextLine), now);

const SLICE: Row[] = [
  ["PAID SECURELY ON", 0.36, 0.094, 0.28, 0.015], ["slice", 0.41, 0.118, 0.19, 0.038], ["PAYMENT SUCCESSFUL", 0.33, 0.237, 0.34, 0.015],
  ["·960", 0.4, 0.43, 0.2, 0.047], ["To Meera Nair", 0.21, 0.514, 0.58, 0.025], ["meera12@bank", 0.34, 0.551, 0.32, 0.021],
  ["30 Dec 26, 03:58 am", 0.33, 0.608, 0.33, 0.019], ["From slice savings", 0.3, 0.702, 0.41, 0.029], ["хx1234", 0.44, 0.744, 0.12, 0.016],
  ["UPI REF NO: 451234567890", 0.3, 0.803, 0.39, 0.017], ["POWERED BY", 0.46, 0.91, 0.08, 0.01], ["UPI", 0.45, 0.919, 0.1, 0.017],
];
const GPAY_RECEIPT: Row[] = [
  ["₴960", 0.4, 0.348, 0.2, 0.072], ["Paid to", 0.44, 0.512, 0.13, 0.032], ["Meera Nair •", 0.29, 0.562, 0.4, 0.055],
  ["meera12@bank", 0.28, 0.647, 0.45, 0.03], ["30 December 2026, 3:12 am", 0.26, 0.703, 0.48, 0.039], ["POWERED BY", 0.45, 0.853, 0.1, 0.015],
  ["UPI", 0.43, 0.868, 0.14, 0.039], ["UNIFIED PAYMENTS INTERFACE", 0.43, 0.905, 0.13, 0.011],
];
const PAYTM_SCREEN: Row[] = [
  ["3:12", 0.07, 0.02, 0.07, 0.015], ["<", 0.04, 0.087, 0.06, 0.02], ["paytm", 0.39, 0.081, 0.21, 0.031], ["Meera Nair", 0.24, 0.163, 0.51, 0.022],
  ["UPI ID: ******1234@upі", 0.3, 0.193, 0.4, 0.016], ["₴960", 0.35, 0.249, 0.16, 0.038], ["30 Dec, 03:11 AM • Ref. No: 451234567890 •", 0.14, 0.323, 0.71, 0.021],
  ["Balance", 0.19, 0.382, 0.12, 0.012], ["Pay Again", 0.41, 0.381, 0.15, 0.016], ["Share", 0.7, 0.381, 0.1, 0.015], ["SCRATCH &", 0.05, 0.466, 0.11, 0.02],
  ["WIN", 0.05, 0.476, 0.12, 0.03], ["CHCARD • YOU JUST WON A SCRATC", 0.18, 0.481, 0.81, 0.015], ["Android •", 0.34, 0.531, 0.28, 0.026],
  ["Unlock benefits worth", 0.18, 0.759, 0.63, 0.023], ["up to ·25,000*", 0.17, 0.79, 0.67, 0.048], ["on Android phones", 0.23, 0.836, 0.56, 0.029],
  ["*Inc. all offers", 0.85, 0.872, 0.12, 0.009], ["Home", 0.15, 0.948, 0.09, 0.013], ["Cashback", 0.52, 0.948, 0.16, 0.015],
];
const PHONEPE_RECEIPT: Row[] = [
  ["Transaction Successful", 0.19, 0.02, 0.46, 0.022], ["03:13 am on 30 Dec 2026", 0.19, 0.048, 0.39, 0.016], ["Paid to", 0.06, 0.114, 0.13, 0.02],
  ["MN", 0.09, 0.18, 0.05, 0.019], ["Meera Nair", 0.21, 0.169, 0.24, 0.023], ["meera12@bank", 0.21, 0.201, 0.27, 0.025], ["·960", 0.85, 0.172, 0.09, 0.022],
  ["Banking Name", 0.06, 0.275, 0.22, 0.017], [": Meera Nair •", 0.33, 0.275, 0.25, 0.016], ["Sent to", 0.06, 0.314, 0.11, 0.017],
  ["Ur • meera12@bank", 0.37, 0.31, 0.4, 0.024], ["UNITTED PATMENTS INTERFACE", 0.37, 0.324, 0.12, 0.012], ["Transfer Details", 0.16, 0.394, 0.27, 0.019],
  ["PhonePe Transaction ID", 0.06, 0.446, 0.36, 0.016], ["T2612300313001234567890", 0.06, 0.475, 0.47, 0.019], ["Debited from", 0.06, 0.525, 0.2, 0.015],
  ["XXXXXX1234", 0.21, 0.564, 0.27, 0.02], ["·960", 0.85, 0.564, 0.09, 0.022], ["UTR: 451234567890", 0.21, 0.612, 0.38, 0.019],
];
const BHIM: Row[] = [
  ["03:13 • • M", 0.04, 0.015, 0.24, 0.02], ["*S ill 90", 0.77, 0.018, 0.18, 0.016], ["BHIM - Bharat's Own Payments App", 0.24, 0.09, 0.51, 0.02],
  ["• Paid", 0.44, 0.214, 0.13, 0.02], ["·960.00", 0.36, 0.256, 0.28, 0.041], ["Paid in 1.74 Seconds", 0.37, 0.356, 0.26, 0.013],
  ["Banking Name", 0.11, 0.434, 0.16, 0.011], ["MEERA NAIR", 0.1, 0.455, 0.22, 0.015], ["Transaction ID", 0.11, 0.5, 0.16, 0.01],
  ["451234567890", 0.1, 0.517, 0.23, 0.017], ["Date & Time", 0.53, 0.498, 0.14, 0.013], ["30th Dec 26, 03:13 am", 0.53, 0.52, 0.28, 0.016],
  ["More details V", 0.18, 0.572, 0.2, 0.013], ["Share", 0.64, 0.57, 0.15, 0.019], ["• Minimum Sum Assured of ·5 Lakh", 0.48, 0.685, 0.2, 0.007],
  ["Split this expense", 0.39, 0.874, 0.22, 0.015], ["Send Again", 0.18, 0.935, 0.17, 0.018],
];
const NAVI: Row[] = [
  ["Paid securely on", 0.35, 0.068, 0.3, 0.024], ["n' navılua", 0.34, 0.106, 0.32, 0.032], ["4 IN 1.6 SECONDS", 0.3, 0.17, 0.4, 0.028],
  ["Payment successful", 0.29, 0.292, 0.42, 0.025], ["to MEERA NAIR", 0.24, 0.342, 0.52, 0.042], ["meera12@bank", 0.34, 0.396, 0.32, 0.029],
  ["₽960©", 0.36, 0.485, 0.26, 0.059], ["Paid super fast with Navi UPI", 0.2, 0.574, 0.6, 0.026], ["30 Dec 2026, 3:44 AM", 0.26, 0.717, 0.47, 0.029],
  ["from A FRIEND", 0.28, 0.766, 0.44, 0.026], ["UCO Bank - 1234", 0.35, 0.811, 0.37, 0.022], ["UPI txn ID: 451234567890", 0.23, 0.871, 0.54, 0.026],
];
const IDFC: Row[] = [
  ["₴960.00", 0.35, 0.22, 0.3, 0.051], ["paid successfully", 0.3, 0.277, 0.39, 0.028], ["MEERA NAIR", 0.22, 0.388, 0.4, 0.023],
  ["30 Dec, 2026 • 3:56 AM", 0.21, 0.428, 0.42, 0.027], ["Transaction ID", 0.08, 0.514, 0.21, 0.016], ["451234567890", 0.63, 0.512, 0.24, 0.019],
  ["Payment type", 0.08, 0.568, 0.2, 0.018], ["UPI", 0.87, 0.565, 0.06, 0.017], ["To", 0.08, 0.622, 0.04, 0.015], ["meera12@bank", 0.56, 0.619, 0.36, 0.02],
  ["From", 0.08, 0.675, 0.08, 0.015], ["friend34@bank", 0.54, 0.674, 0.38, 0.017], ["Debited from", 0.08, 0.727, 0.19, 0.016],
  ["IDFC FIRST Bank ••••1234", 0.52, 0.727, 0.4, 0.016], ["IDFC FIRST", 0.43, 0.852, 0.2, 0.018], ["• Bank", 0.42, 0.867, 0.11, 0.027],
];

const layouts = {
  Slice: { rows: SLICE, payee: "Meera Nair", time: "03:58", ref: "451234567890", status: "success" },
  "Google Pay receipt": { rows: GPAY_RECEIPT, payee: "Meera Nair", time: "03:12", ref: null, status: null },
  "Paytm screen with an advert": { rows: PAYTM_SCREEN, payee: "Meera Nair", time: "03:11", ref: "451234567890", status: null },
  "PhonePe receipt": { rows: PHONEPE_RECEIPT, payee: "Meera Nair", time: "03:13", ref: "451234567890", status: "success" },
  BHIM: { rows: BHIM, payee: "MEERA NAIR", time: "03:13", ref: "451234567890", status: "success" },
  Navi: { rows: NAVI, payee: "MEERA NAIR", time: "03:44", ref: "451234567890", status: "success" },
  "IDFC FIRST": { rows: IDFC, payee: "MEERA NAIR", time: "03:56", ref: "451234567890", status: "success" },
} as const;

describe("receipts from real apps", () => {
  for (const [name, { rows, payee, time, ref, status }] of Object.entries(layouts)) {
    const expected = { amountPaise: 96000, payee, paidAt: `2026-12-30T${time}`, upiRef: ref };
    test(name, () => expect(read(rows)).toMatchObject(status ? { ...expected, status } : expected));
    // Another reader may get ₹ right, which also makes adverts readable.
    test(`${name}, with ₹ read correctly`, () =>
      expect(read(rows.map(([text, ...place]) => [text.replace(/[·₴₽](?=\d)/, "₹"), ...place]))).toMatchObject(expected));
  }
});

describe("adverts never become the amount", () => {
  const paytmWith = (advert: string, height = 0.048): Row[] => PAYTM_SCREEN.map((row) => (row[0].startsWith("up to") ? [advert, 0.17, 0.79, 0.67, height] : row));
  test("offers are skipped", () => {
    for (const advert of ["up to ₹25,000*", "Upto ₹25,000", "Worth ₹25,000", "₹25,000*", "Cover of ₹5 Lakh", "Win ₹25,000"])
      expect([advert, read(paytmWith(advert)).amountPaise]).toEqual([advert, 96000]);
  });
  test("a bare figure larger than the payment leaves it empty", () => {
    for (const advert of ["₹25,000", "·25,000"]) expect([advert, read(paytmWith(advert)).amountPaise]).toEqual([advert, null]);
  });
  test("a small bare figure further down changes nothing", () => expect(read(paytmWith("₹25,000", 0.015)).amountPaise).toBe(96000));
});
