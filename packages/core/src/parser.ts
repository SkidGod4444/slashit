import { MAX_PAISE, parseRupees } from "./money";

/** One line of recognised text. Positions run from 0 to 1, starting at the top left of the image. */
export type TextLine = { text: string; x: number; y: number; width: number; height: number };

export type SourceApp = "gpay" | "phonepe" | "paytm";
export type PaymentStatus = "success" | "failed" | "pending" | "received";

/** Every field is null unless the screenshot shows it clearly. */
export type ParsedPayment = {
  amountPaise: number | null;
  /** What the amount may be when it is not certain, the likeliest first. Only for asking: never to be saved as it is. */
  amountGuesses: number[];
  payee: string | null;
  /** Local time without a zone, such as "2026-12-28T21:14". */
  paidAt: string | null;
  upiRef: string | null;
  status: PaymentStatus | null;
  sourceApp: SourceApp | null;
};

export function parsePayment(input: TextLine[], now = new Date()): ParsedPayment {
  const lines = input
    .map((line) => ({ ...line, text: line.text.replace(/\s+/g, " ").trim() }))
    .filter((line) => line.text)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const [found, totals] = [findAmount(lines), billTotals(lines)];
  // On a bill, the only amount with a sign may be the cash that was handed over.
  const amountPaise = !totals.length || found === totals[0] ? found : null;
  const guesses = totals.length ? [...new Set([...totals, found].filter((paise) => paise !== null))].slice(0, 3) : guessAmounts(lines);
  return {
    amountPaise,
    amountGuesses: amountPaise === null ? guesses : [],
    payee: findPayee(lines),
    paidAt: findDate(lines, now),
    upiRef: findUpiRef(lines),
    status: findStatus(lines),
    sourceApp: findSource(lines),
  };
}

// ---------- amount

const NUMBER = String.raw`(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?`;
// "₹25,000*" and "₹5 Lakh" are how adverts write money.
const WITH_SYMBOL = new RegExp(String.raw`(?:₹|\brs\.?|\binr)\s*${NUMBER}(?![\d,.]*\d|\s*\*|\s*(?:lakhs?|lacs?|crores?|cr|k)\b)`, "gi");
// Text readers often turn ₹ into one of these, or into a sign or letter from another language.
// They are never digits, so the number after them is still whole. A tick beside the amount is read as ©,
// or as a single 0 or V after a space.
const TICK = String.raw`(?:\s?[©®✓✔✅☑•●○°]){0,2}(?:\s[0OoVv~])?`;
const MISREAD_SYMBOL = new RegExp(String.raw`^([%?{<&FRZz]|[^\x00-\x7F\p{Pd}\p{Nd}−×])\s?${NUMBER}${TICK}$`, "u");
// Dots also hide account numbers ("•1234"), so a number after one needs more evidence.
const DOT = /[·•∙●⋅]/;
const OTHER_MONEY = /cashback|reward|balance|discount|\boff\b|saved|\bw[io]n\b|limit|fee|charge|\bup\s?to\b|\bworth\b|assured|\bearn\b/i;

function findAmount(lines: TextLine[]): number | null {
  const found: Money[] = [];
  const add = (whole: string, decimals = "", line: TextLine) => {
    const paise = parseRupees(whole + decimals);
    if (paise !== null) found.push({ paise, height: line.height, y: line.y });
  };
  for (const line of lines) {
    if (OTHER_MONEY.test(line.text)) continue;
    for (const match of line.text.matchAll(WITH_SYMBOL)) add(match[1]!, match[2], line);
    const misread = MISREAD_SYMBOL.exec(line.text);
    if (misread && (!DOT.test(misread[1]!) || isProminent(line, lines))) add(misread[2]!, misread[3], line);
  }
  const symbol = mainAmount(found);
  const words = findWords(lines);
  if (words === null) return symbol;
  // The words are a second reading of the same amount. If the two disagree, neither is safe.
  return symbol === null || symbol === words ? words : null;
}

const BARE_NUMBER = new RegExp(String.raw`^${NUMBER}${TICK}$`, "u");

/**
 * Android's text reader often leaves out the ₹, or reads it as a 7, so ₹960 becomes "960" or "7960". Both readings of
 * such a number are possible. Apps write 7,960 with a comma, so without one the 7 is more likely the sign.
 */
function guessAmounts(lines: TextLine[]): number[] {
  const guesses = lines.filter((line) => isProminent(line, lines)).flatMap((line) => {
    const [, whole, decimals = ""] = BARE_NUMBER.exec(line.text) ?? [];
    // Longer numbers without a comma are references and phone numbers.
    if (!whole || /^\d{8,}$/.test(whole)) return [];
    const rest = whole.slice(1);
    const readings = !/^7[1-9]/.test(whole) ? [whole] : /^\d{4}$/.test(whole) ? [rest, whole] : [whole, rest];
    return readings.map((text) => parseRupees(text + decimals));
  });
  return [...new Set([...twinAmounts(lines), ...guesses].filter((paise) => paise !== null))].slice(0, 3);
}

/**
 * PhonePe shows the amount twice. When the ₹ is left out in one place and read as a 2 or 7 in the other, "7,960" stands
 * beside "27,960". The one without the extra digit comes first.
 */
function twinAmounts(lines: TextLine[]): (number | null)[] {
  const texts = lines.map((line) => line.text).filter((text) => text.length > 1 && text.length < 13 && BARE_NUMBER.test(text));
  const amount = texts.find((text) => texts.some((other) => other === `2${text}` || other === `7${text}`));
  return amount ? texts.filter((text) => text.slice(1) === amount || text === amount).sort((a, b) => a.length - b.length).map(parseRupees) : [];
}

const TOTAL = /^(?:grand total|net (?:amount|payable|total)|(?:total |bill |net )?amount (?:payable|due|to pay)|bill (?:amount|total)|total(?: amount| bill| payable)?)\b\s*(?:\([^)]*\))?[\s:.=-]*(.*)$/i;
const PRICE = new RegExp(String.raw`^(?:₹|rs\.?|inr)?\s*${NUMBER}$`, "i");

/**
 * What a photographed bill says is to be paid, the final total first. A bill has many amounts in the same size, and the
 * ₹ can be read as a 7 here too, so these never become the amount by themselves.
 */
function billTotals(lines: TextLine[]): number[] {
  const totals = lines.flatMap((line) => {
    const rest = TOTAL.exec(line.text)?.[1];
    if (rest === undefined) return [];
    const [, whole, decimals = ""] = PRICE.exec(rest || (besideOf(lines, line)?.text ?? "")) ?? [];
    const paise = whole ? parseRupees(whole + decimals) : null;
    return paise === null ? [] : [{ paise, final: /grand|net|payable|due|to pay/i.test(line.text) }];
  });
  return totals.reverse().sort((a, b) => Number(b.final) - Number(a.final)).map((total) => total.paise);
}

/** True when a line is much larger than most others, or is shown twice, as payment apps do with the amount. */
function isProminent(line: TextLine, lines: TextLine[]): boolean {
  const heights = lines.map((other) => other.height).sort((a, b) => a - b);
  const middle = heights[Math.floor((heights.length - 1) / 2)]!;
  return line.height > middle * 1.6 || lines.some((other) => other !== line && other.text === line.text);
}

/** Reads an amount in words, which can wrap onto the lines below. */
function findWords(lines: TextLine[]): number | null {
  for (const start of lines.keys()) {
    for (let count = 1; count <= 3; count++) {
      const paise = rupeesInWords(lines.slice(start, start + count).map((line) => line.text).join(" "));
      if (paise !== null) return paise;
    }
  }
  return null;
}

type Money = { paise: number; height: number; y: number };

/**
 * The amount in the largest text. Null when a different amount is about the same size, or is above it in text at least
 * half as large: payment apps show the payment first, so the larger one may be an advert.
 */
function mainAmount(list: Money[]): number | null {
  const first = [...list].sort((a, b) => b.height - a.height)[0];
  if (!first) return null;
  const rival = list.some((other) => other.paise !== first.paise && other.height > first.height * (other.y < first.y ? 0.5 : 0.8));
  return rival ? null : first.paise;
}

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const SCALES: Record<string, number> = { thousand: 1_000, lakh: 100_000, lakhs: 100_000, crore: 10_000_000 };

/** Reads "Rupees Nine Hundred Sixty Only". Returns null if a word is unfamiliar, or if "Only" is missing, as the end may be cut off. */
export function rupeesInWords(text: string): number | null {
  const match = /^(?:rupees\s+(.+?)|(.+?)\s+rupees)\s+only\.?$/i.exec(text.trim());
  if (!match) return null;
  const [rupeeWords, paiseWords] = (match[1] ?? match[2])!.toLowerCase().split(/\s+and\s+(?=.*\bpaise\b)/);
  const rupees = wordsToNumber(rupeeWords!);
  const paise = paiseWords ? wordsToNumber(paiseWords.replace(/\s*\bpaise\b\s*/, " ").trim()) : 0;
  if (rupees === null || paise === null || paise > 99) return null;
  const total = rupees * 100 + paise;
  return total > 0 && total <= MAX_PAISE ? total : null;
}

function wordsToNumber(text: string): number | null {
  let total = 0;
  let group = 0;
  for (const word of text.split(/[\s-]+/)) {
    if (word === "and" || !word) continue;
    if (UNITS.includes(word)) group += UNITS.indexOf(word);
    else if (TENS.includes(word) && word !== "_") group += TENS.indexOf(word) * 10;
    else if (word === "hundred") group *= 100;
    else if (SCALES[word]) {
      total += group * SCALES[word];
      group = 0;
    } else return null;
  }
  return total + group;
}

// ---------- payee

const PAID_TO = /^(?:paid|sent|payment|transferred|money sent)\s+to\b\s*:?\s*(.*)$/i;
const TO = /^to\b\s*:?\s*(.*)$/i;
const BANKING_NAME = /^banking name\b\s*:?\s*(.*)$/i;
const OTHER_LABEL = /^(?:from|to|date|time|share|payment type|(?:debited|paid|sent) (?:from|to)|banking name|.*\btransaction id)$/i;
const STATUS_LINE = /\b(?:paid|payment|transaction|success(?:ful(?:ly)?)?|completed)\b/i;

function findPayee(lines: TextLine[]): string | null {
  for (const label of [PAID_TO, TO, BANKING_NAME]) {
    for (const line of lines) {
      const rest = label.exec(line.text)?.[1]?.trim();
      if (rest === undefined) continue;
      const name = cleanName(rest || (valueOf(lines, line)?.text ?? ""));
      if (name) return name;
    }
  }
  return nameWithoutLabel(lines);
}

/** Some apps show the name alone: right above the UPI ID, or between "paid successfully" and the date. */
function nameWithoutLabel(lines: TextLine[]): string | null {
  const id = lines.findIndex((line) => /^upi id\b|\S@\S/i.test(line.text));
  const date = lines.findIndex((line) => readDate(line.text));
  const aboveId = lines.slice(0, Math.max(id, 0)).filter((line) => overlaps(line, lines[id]!)).at(-1);
  const aboveDate = date > 1 && STATUS_LINE.test(lines[date - 2]!.text) ? lines[date - 1] : undefined;
  for (const line of [aboveId, aboveDate]) {
    if (line && !/^from\b/i.test(line.text) && !STATUS_LINE.test(line.text) && cleanName(line.text)) return cleanName(line.text);
  }
  return null;
}

function cleanName(text: string): string | null {
  const name = text
    // Icons beside a name are read as dots and signs.
    .replace(/^[\s:|•·●]+|[\s|•·●©®✓✔✅☑]+$/g, "")
    .replace(new RegExp(String.raw`\s*(?:₹|\brs\.?|\binr|\s[^\x00-\x7F\p{L}\p{N}])\s*${NUMBER}\s*$`, "iu"), "")
    // Bank names are in capitals, and their I is often read as a small L: "CHATTERJl".
    .replace(/[\p{L}]+/gu, (word) => (/^[\p{Lu}l]*$/u.test(word) && /\p{Lu}.*\p{Lu}/u.test(word) ? word.replaceAll("l", "I") : word))
    .trim();
  if (name.length < 2 || !/\p{L}{2}/u.test(name)) return null;
  if (/@|^(?:upi|bank|your|a\/c|account)\b/i.test(name) || /[xX*•]{3,}/.test(name) || OTHER_LABEL.test(name)) return null;
  return name;
}

/** The text beside a label, or else the first text under it. The initials in a round picture are skipped if a name follows. */
function valueOf(lines: TextLine[], label: TextLine): TextLine | undefined {
  const beside = besideOf(lines, label);
  if (beside) return beside;
  const below = lines
    .filter((other) => other !== label && other.y >= label.y + label.height * 0.5 && other.y - label.y < label.height * 6)
    .filter((other) => other.x < label.x + label.width + 0.15 && label.x < other.x + other.width);
  return below.find((other) => !/^\p{Lu}{1,3}$/u.test(other.text)) ?? below[0];
}

const besideOf = (lines: TextLine[], line: TextLine) =>
  lines.find((other) => other !== line && other.x > line.x && Math.abs(other.y - line.y) < line.height * 0.6);

const overlaps = (a: TextLine, b: TextLine) => a.x < b.x + b.width && b.x < a.x + a.width;

function lineBelow(lines: TextLine[], line: TextLine): TextLine | undefined {
  return lines
    .filter((other) => other !== line && other.y >= line.y + line.height * 0.5 && other.y - line.y < line.height * 6)
    .filter((other) => overlaps(other, line))
    .sort((a, b) => a.y - b.y)[0];
}

// ---------- date

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*";
const DAY_FIRST = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s*${MONTH}\.?,?\s*'?(\d{4}|\d{2}(?![:.]\d))\b`, "i");
const NO_YEAR = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s*${MONTH}\.?,?\s*(?=\d{1,2}[:.]\d{2}\s*[ap]\.?\s?m\b)`, "i");
const MONTH_FIRST = new RegExp(String.raw`\b${MONTH}\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})\b`, "i");
const NUMERIC = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/;
const TIME = /\b(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*([ap])\.?\s?m\b/i;

function findDate(lines: TextLine[], now: Date): string | null {
  for (const [index, line] of lines.entries()) {
    const date = readDate(line.text) ?? readRecentDate(line.text, now);
    if (!date) continue;
    const time = readTime(line.text) ?? readTime(lines[index + 1]?.text ?? "") ?? readTime(lines[index - 1]?.text ?? "");
    if (!time) return null;
    const [year, month, day] = date;
    const [hour, minute] = time;
    const when = new Date(year, month, day, hour, minute);
    const real = when.getMonth() === month && when.getDate() === day;
    // A day of slack covers a phone set to another time zone.
    if (!real || when.getTime() > now.getTime() + 86_400_000 || year < 2016) return null;
    const two = (n: number) => String(n).padStart(2, "0");
    return `${year}-${two(month + 1)}-${two(day)}T${two(hour)}:${two(minute)}`;
  }
  return null;
}

const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

/** Paytm leaves the year out of new payments. It is filled in only when that puts the date within the last month. */
function readRecentDate(text: string, now: Date): [number, number, number] | null {
  const match = NO_YEAR.exec(text);
  if (!match) return null;
  const [day, month] = [Number(match[1]), monthIndex(match[2]!)];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const year of [now.getFullYear(), now.getFullYear() - 1]) {
    const daysAgo = Math.round((today - new Date(year, month, day).getTime()) / 86_400_000);
    if (daysAgo >= 0 && daysAgo <= 31) return [year, month, day];
  }
  return null;
}

function readDate(text: string): [number, number, number] | null {
  let match = DAY_FIRST.exec(text);
  if (match) return [Number(match[3]) + (match[3]!.length === 2 ? 2000 : 0), monthIndex(match[2]!), Number(match[1])];
  match = MONTH_FIRST.exec(text);
  if (match) return [Number(match[3]), monthIndex(match[1]!), Number(match[2])];
  match = NUMERIC.exec(text);
  return match ? [Number(match[3]), Number(match[2]) - 1, Number(match[1])] : null;
}

function readTime(text: string): [number, number] | null {
  const match = TIME.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  return [(hour % 12) + (match[3]!.toLowerCase() === "p" ? 12 : 0), minute];
}

// ---------- UPI reference

const REF_LABEL = /\b(?:up[il1t]\s*(?:transaction|txn|ref(?:erence)?)\.?\s*(?:id|no|number)?|utr(?:\s*(?:no|number))?|ref(?:erence)?\.?\s*(?:id|no|number))\b/i;
// BHIM and some banks call it this. Google Pay and PhonePe use the words for an ID of their own, which is longer and has letters.
const TRANSACTION_ID = /^transaction id\b/i;

function findUpiRef(lines: TextLine[]): string | null {
  for (const pattern of [REF_LABEL, TRANSACTION_ID]) {
    for (const line of lines) {
      const label = pattern.exec(line.text);
      if (!label) continue;
      const found = referenceAt(lines, line, label);
      if (found) return found;
    }
  }
  return null;
}

function referenceAt(lines: TextLine[], line: TextLine, label: RegExpExecArray) {
  const same = twelveDigits(line.text.slice(label.index + label[0].length));
  return same ?? twelveDigits(besideOf(lines, line)?.text ?? "") ?? twelveDigits(lineBelow(lines, line)?.text ?? "");
}

function twelveDigits(text: string): string | null {
  const digits = text.replace(/^[\s.:#-]+/, "").replace(/(?<=\d)\s(?=\d)/g, "");
  return /^(\d{12})(?!\d)/.exec(digits)?.[1] ?? null;
}

// ---------- status and app

function findStatus(lines: TextLine[]): PaymentStatus | null {
  const any = (pattern: RegExp) => lines.some((line) => pattern.test(line.text));
  if (any(/\b(?:payment|transaction|transfer)?\s*(?:failed\b|declined\b|unsuccess)/i)) return "failed";
  if (any(/\b(?:pending|processing|in progress)\b/i)) return "pending";
  if (any(/^(?:received from|money received|payment received|from\b.*\bto you\b)|credited to/i)) return "received";
  if (any(/\b(?:success|completed\b)|^paid\b/i)) return "success";
  return null;
}

function findSource(lines: TextLine[]): SourceApp | null {
  // UPI IDs name banks and apps ("shop@paytm") that say nothing about where the screenshot was taken.
  const text = lines.map((line) => line.text.replace(/\S*@\S*/g, "")).join("\n");
  if (/google\s*(?:pay|transaction)|\bg\s?pay\b/i.test(text)) return "gpay";
  if (/phone\s?pe\b/i.test(text) || (/\butr\b/i.test(text) && /\bT\d{15,}\b/.test(text))) return "phonepe";
  if (/\bpaytm\b/i.test(text)) return "paytm";
  return null;
}

// ---------- repayments

const FROM = /^(?:(?:money |payment )?received )?from\b\s*:?\s*(.*)$/i;
const UPI_ADDRESS = /^[\w.-]{2,}@[a-zA-Z][\w.-]*$/;

/** Read only the other end of a completed transfer. A receipt may show both people's names and UPI IDs. */
export function readRepayment({ lines, found }: { lines: TextLine[]; found: ParsedPayment }) {
  const { status, amountPaise, upiRef } = found;
  if ((status !== "success" && status !== "received") || !amountPaise || !upiRef || found.amountGuesses.length) return null;
  const received = status === "received";
  let name: string | null = null;
  const ids = new Set<string>();
  const ordered = [...lines].sort((a, b) => a.y - b.y || a.x - b.x);
  let other = false;
  for (const line of ordered) {
    const text = line.text.trim().replace(/\s+/g, " ");
    const to = PAID_TO.exec(text) ?? TO.exec(text);
    const from = FROM.exec(text);
    if (to || from) {
      other = received ? !!from : !!to;
      if (!other) continue;
      const label = (received ? from : to)!;
      const value = label[1] || valueOf(ordered, line)?.text || "";
      const candidate = cleanName(value.replace(/\s+to you$/i, ""));
      if (candidate) {
        if (name && name.toLowerCase() !== candidate.toLowerCase()) return null;
        name ??= candidate;
      } else if (!value.includes("@")) return null;
    } else if (/^(?:debited from|credited to)\b/i.test(text)) {
      other = false;
    }
    if (other && text.includes("@")) {
      for (const word of text.split(/\s+/).filter((word) => word.includes("@"))) {
        const id = word.replace(/^.*?:(?=[^:]+@)/, "");
        if (!UPI_ADDRESS.test(id) || id.length > 100) return null;
        ids.add(id.toLowerCase());
      }
    }
    const ref = REF_LABEL.exec(line.text);
    if (ref && referenceAt(ordered, line, ref) !== upiRef) return null;
  }
  if (!name || name.length > 60 || ids.size > 1) return null;
  return { name, upiId: [...ids][0] ?? null, received, amountPaise, upiRef };
}
