import { createHmac } from "node:crypto";
import { createClerkClient, verifyToken } from "@clerk/backend";
import type { Accounts } from "./auth";

/** Clerk signs people in and keeps their sessions. The key gives full control over every account, so it stays on the server. */
export function clerkAccounts(secretKey: string): Accounts {
  const clerk = createClerkClient({ secretKey });
  return {
    async check(token) {
      try {
        const { sub, sid } = await verifyToken(token, { secretKey });
        return { clerkId: sub, sessionId: sid };
      } catch (error) {
        if (isBadToken(error)) return null;
        throw error;
      }
    },
    async emailOf(clerkId) {
      const address = (await clerk.users.getUser(clerkId)).primaryEmailAddress;
      if (address?.verification?.status !== "verified") throw new Error("This account has no email address that was checked");
      return address.emailAddress.toLowerCase();
    },
    remove: (clerkId) => clerk.users.deleteUser(clerkId).catch((error) => (error?.status === 404 ? undefined : Promise.reject(error))),
    mark: (email) => createHmac("sha256", secretKey).update(`return ${email}`).digest("hex"),
  };
}

/** Anything else, such as no connection to Clerk, or a wrong key or a slow clock here, is not the fault of the person, and must not sign them out. */
const BAD_TOKEN = ["token-expired", "token-invalid", "token-invalid-algorithm", "token-invalid-issuer", "token-invalid-signature", "jwk-kid-mismatch"];
const isBadToken = (error: unknown) => error instanceof Error && "reason" in error && BAD_TOKEN.includes(String(error.reason));
