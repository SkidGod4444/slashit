import { z } from "zod";
import type { ParsedPayment, TextLine } from "./parser";

// What a phone made of a payment screenshot. It is kept with the picture, to train a reader of our own later.

/** A long bill has some 200 lines. */
const MOST_LINES = 300;
const LONGEST_LINE = 200;
const clip = (text: string) => text.slice(0, LONGEST_LINE);

const line = z.object({ text: z.string().max(LONGEST_LINE), x: z.number(), y: z.number(), width: z.number(), height: z.number() }) satisfies z.ZodType<TextLine>;
const found = z.object({
  amountPaise: z.number().nullable(),
  amountGuesses: z.array(z.number()).max(10),
  payee: z.string().max(LONGEST_LINE).nullable(),
  paidAt: z.string().max(30).nullable(),
  upiRef: z.string().max(30).nullable(),
  status: z.enum(["success", "failed", "pending", "received"]).nullable(),
  sourceApp: z.enum(["gpay", "phonepe", "paytm"]).nullable(),
}) satisfies z.ZodType<ParsedPayment>;

export const readingSchema = z.object({
  /** Every line as the phone's text reader gave it, mistakes included. */
  lines: z.array(line).max(MOST_LINES),
  /** What the app understood, before anyone changed it. */
  found,
  /** Someone went through the details by hand before saving. If not, the saved values are only what the app found. */
  checked: z.boolean(),
  reader: z.enum(["mlkit", "vision"]),
  phone: z.string().max(100).nullable(),
  /** The version of the app, and of the update it runs. */
  app: z.string().max(100),
  /** `found.paidAt` is in this one. */
  timeZone: z.string().max(60).nullable(),
});
export type Reading = z.output<typeof readingSchema>;

const round = (part: number) => Math.round(part * 10_000) / 10_000;

/** What was read from a picture, small enough to send along with the payment. */
export const makeSeen = (lines: TextLine[], found: ParsedPayment): Pick<Reading, "lines" | "found"> => ({
  lines: lines.slice(0, MOST_LINES).map(({ text, x, y, width, height }) => ({ text: clip(text), x: round(x), y: round(y), width: round(width), height: round(height) })),
  found: { ...found, payee: found.payee && clip(found.payee) },
});
