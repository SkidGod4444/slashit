import { z } from "zod";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
/** How long a username stays before it can be changed again. */
export const USERNAME_DAYS = 30;

/** Names that would look as if they belong to SlashIt itself. */
const RESERVED = new Set(["admin", "administrator", "everyone", "help", "moderator", "official", "payment", "payments", "root", "security", "staff", "support", "system", "team", "undefined"]);

/** A username however it was typed: without the @, and in small letters. */
export const cleanUsername = (text: string) => text.trim().replace(/^@/, "").toLowerCase();

/** What is wrong with a username, or null when nothing is. Someone else may still have it. */
export function usernameProblem(username: string): string | null {
  if (/[^a-z0-9_]/.test(username)) return "Use only letters, numbers and _";
  if (!/^[a-z]/.test(username)) return "Start with a letter";
  if (username.length < USERNAME_MIN) return `Use at least ${USERNAME_MIN} characters`;
  if (username.length > USERNAME_MAX) return `Use at most ${USERNAME_MAX} characters`;
  return RESERVED.has(username) || username.includes("slashit") ? "This username cannot be used" : null;
}

export const usernameSchema = z
  .string()
  .max(100)
  .transform(cleanUsername)
  .superRefine((username, ctx) => {
    const problem = usernameProblem(username);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** Usernames made of someone's name, the nicest first. Never of their email address or number, which stay private. */
export function usernameIdeas(name: string): string[] {
  const words = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const first = words[0];
  if (!first) return [];
  const last = words.length > 1 ? words.at(-1)! : "";
  const whole = first + last;
  return [...new Set([whole, last && `${first}_${last}`, first, last && first + last[0], ...Array.from({ length: 9 }, (_, i) => `${whole}${i + 1}`)])].filter((idea) => idea && !usernameProblem(idea));
}

/** Many UPI IDs are a phone number. Someone who only searched sees no more of it than what tells two people apart. */
export const hideNumber = (upiId: string) => upiId.replace(/\d{10,}/g, (digits) => `${digits.slice(0, 2)}${"•".repeat(digits.length - 4)}${digits.slice(-2)}`);
