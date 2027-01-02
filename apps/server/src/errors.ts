import { DrizzleQueryError } from "drizzle-orm";

/** An error the app can show. Anything else becomes a plain 500. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Also used when something exists but belongs to someone else, so that nothing is given away. */
export const notFound = () => new HttpError(404, "not_found", "Not found");

/** The app then asks them to sign in. */
export const signedOut = () => new HttpError(401, "signed_out", "Sign in again");

/** Whether a change failed because someone else already has that value. */
export function isTaken(error: unknown, constraint: string): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return (cause as { constraint?: string } | undefined)?.constraint === constraint;
}

/** What to write in the log. Drizzle puts the values of a query in its message, Postgres adds them as details, and those are people's numbers and codes. */
export function reason(error: unknown): string {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof Error ? (cause.stack ?? cause.message) : "Something that is not an error was thrown";
}
