import { channelId } from "@slashit/core";
import { createSign } from "node:crypto";
import type { Push, PushMessage } from "./notices";

type Account = { project_id: string; client_email: string; private_key: string };
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Sends notifications to Android phones through Firebase, with the key file of a service account. */
export function firebasePush(account: Account, request: Fetch = fetch): Push {
  let pass: { token: string; until: number } | null = null;

  async function signIn(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (pass && pass.until > now + 60) return pass.token;
    const claim = `${base64({ alg: "RS256", typ: "JWT" })}.${base64({ iss: account.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
    const assertion = `${claim}.${createSign("RSA-SHA256").update(claim).sign(account.private_key, "base64url")}`;
    const response = await request(TOKEN_URL, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Firebase sign-in failed with ${response.status}`);
    const { access_token, expires_in } = (await response.json()) as { access_token: string; expires_in: number };
    pass = { token: access_token, until: now + expires_in };
    return access_token;
  }

  /** "gone": the app is no longer on that phone. "missed": Firebase is busy or out of reach, so it may work later. */
  async function send({ to, title, text, tag, noticeId, channel, paymentId, groupId, requestId, loanId, friend, asks, accepts }: PushMessage): Promise<"done" | "gone" | "missed"> {
    const token = await signIn();
    // Only data, in the shape expo-notifications reads, so that it draws every notification itself and knows what a tap opens.
    // The app has given each category its two buttons: Accept and Reject, or Yes and No.
    const data = { title, message: text, tag, channelId: channelId(channel), body: JSON.stringify({ paymentId, groupId, requestId, loanId, friend, noticeId }), ...(requestId || accepts ? { categoryId: "request" } : asks ? { categoryId: "question" } : {}) };
    const response = await request(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: { token: to, data, android: { priority: "HIGH", ttl: "86400s" } } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return "done";
    const problem = await response.text();
    if (response.status === 404 && problem.includes("UNREGISTERED")) return "gone";
    // The address of a phone is private, so only the reason is written down.
    console.error(`Firebase refused a notification with ${response.status}`);
    return response.status === 429 || response.status >= 500 ? "missed" : "done";
  }

  return async (messages) => {
    await signIn().catch(() => {}); // Once for all of them. When it fails, each of them tries again.
    const results = await Promise.all(messages.map((message) => send(message).catch((error) => (console.error("Could not reach Firebase:", error instanceof Error ? error.message : error), "missed" as const))));
    return { gone: messages.filter((_, i) => results[i] === "gone").map((message) => message.to), missed: messages.filter((_, i) => results[i] === "missed") };
  };
}
