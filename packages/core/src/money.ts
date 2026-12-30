const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "₹1,23,456" or "₹240.50". Whole rupees drop the decimals. */
export function formatRupees(paise: number): string {
  const text = inr.format(Math.abs(paise) / 100).replace(/\.00$/, "");
  return `${paise < 0 ? "-" : ""}₹${text}`;
}

/** Reads what a person types or a receipt shows. Returns paise, or null if it is not a clean amount above zero. */
export function parseRupees(text: string): number | null {
  const cleaned = text.trim().replace(/^(?:₹|rs\.?|inr)\s*/i, "").replace(/\s+/g, "");
  const match = /^(\d{1,3}(?:,\d{2,3})*|\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const rupees = Number(match[1]!.replaceAll(",", ""));
  const paise = rupees * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paise > 0 && paise <= MAX_PAISE ? paise : null;
}

/** One crore rupees. Far above any UPI limit, and still fits a Postgres integer. */
export const MAX_PAISE = 1_000_000_000;
