/** Returns the number as "+" and digits, or null. Ten-digit numbers are taken as Indian. */
export function normalizePhone(input: string): string | null {
  const international = /^\s*(\+|00)/.test(input);
  let digits = input.replace(/\D/g, "");
  if (international) {
    digits = digits.replace(/^00/, "");
  } else {
    digits = digits.replace(/^0+/, "");
    if (digits.length === 10) digits = `91${digits}`;
    else if (!(digits.length === 12 && digits.startsWith("91"))) return null;
  }
  // "+91 098765 43210" is a common way to write a number with an extra zero.
  if (digits.startsWith("910") && digits.length === 13) digits = `91${digits.slice(3)}`;
  if (digits.startsWith("91")) return /^91[6-9]\d{9}$/.test(digits) ? `+${digits}` : null;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

export function formatPhone(phone: string): string {
  const india = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return india ? `+91 ${india[1]} ${india[2]}` : phone;
}
