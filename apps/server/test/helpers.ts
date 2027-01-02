import { createHash, randomUUID } from "node:crypto";
import { CONFIRMS, type Me, type NewPaymentInput, type Person } from "@slashit/core";
import { Client as Postgres } from "pg";
import type { Accounts } from "../src/auth";
import { onThisComputer, openPostgres, type OpenDb } from "../src/db";
import type { Files } from "../src/files";
import { createApp } from "../src/http";
import type { PushMessage } from "../src/notices";
import { tables } from "../src/schema";
import { openLocal, updateTables } from "../src/tables";

/** Tests use Postgres inside this process, or a server on this computer when TEST_DATABASE_URL is set. That database is emptied. */
export async function openTestDb(): Promise<OpenDb> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return openLocal();
  const { pathname } = new URL(url);
  if (!onThisComputer(new URL(url)) || pathname === "/slashit_dev") throw new Error("TEST_DATABASE_URL has to be on this computer, and not the database for development, because the tests delete everything in it");
  const client = new Postgres({ connectionString: url });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await client.end();
  await updateTables(url);
  return openPostgres(url);
}

export type Reply = { status: number; body: any };
type Call = (method: string, path: string, body?: unknown) => Promise<Reply>;
export type Client = { me: Me; /** As the first version of the app does it. */ call: Call; /** As an app does it that knows that payments are confirmed. */ callNew: Call };

/** Everyone in the tests has an address that goes with their number. */
export const mail = (phone: string) => `n${phone.replace(/\D/g, "").slice(-10)}@example.com`;

/** Stands in for Clerk: who has which token, and which address they proved. */
export function fakeClerk() {
  const signedIn = new Map<string, { clerkId: string; sessionId: string }>();
  const emails = new Map<string, string>();
  const state = { down: false, asked: 0, /** It knows who people are, but does not delete them for now. */ keeps: false };
  const removed: string[] = [];
  const accounts: Accounts = {
    check: async (token) => (state.down ? Promise.reject(new Error("down")) : (signedIn.get(token) ?? null)),
    emailOf: async (clerkId) => {
      state.asked++;
      return state.down ? Promise.reject(new Error("down")) : emails.get(clerkId)!;
    },
    // As at Clerk, a token that was given out before goes on working for a while.
    remove: async (clerkId) => (state.down || state.keeps ? Promise.reject(new Error("down")) : removed.push(clerkId)),
    mark: (email) => createHash("sha256").update(email).digest("hex"),
  };
  /** Returns a token for a new session. */
  const enter = (email: string, clerkId = `user_${email}`) => {
    const token = randomUUID();
    signedIn.set(token, { clerkId, sessionId: `sess_${token}` });
    emails.set(clerkId, email);
    return token;
  };
  return { accounts, state, enter, /** Whoever was deleted there. */ removed };
}

/** Stands in for the storage of pictures. */
export function fakeFiles() {
  /** By bucket and name. */
  const kept = new Map<string, Uint8Array>();
  const state = { down: false, /** Runs while a picture is on its way. */ meanwhile: async () => {} };
  const up = () => (state.down ? Promise.reject(new Error("down")) : Promise.resolve());
  const files: Files = {
    put: async (bucket, key, bytes) => {
      await up();
      kept.set(`${bucket}/${key}`, bytes);
      await state.meanwhile();
    },
    link: (bucket, key) => `https://files.test/${bucket}/${key}?signed`,
    remove: async (bucket, key) => {
      await up();
      kept.delete(`${bucket}/${key}`);
    },
  };
  return { files, kept, state };
}

export async function setup() {
  const { db, close } = await openTestDb();
  const clerk = fakeClerk();
  const storage = fakeFiles();
  const clock = { now: new Date("2026-12-30T12:00:00Z") };
  /** What was sent to phones, the addresses to answer that the app is gone from, and those that nothing gets to for now. */
  const phones = { sent: [] as PushMessage[], gone: [] as string[], missed: [] as string[], down: false };
  const push = async (messages: PushMessage[]) => {
    if (phones.down) throw new Error("down");
    const missed = messages.filter((message) => phones.missed.includes(message.to));
    phones.sent.push(...messages.filter((message) => !missed.includes(message)));
    return { gone: messages.map((message) => message.to).filter((to) => phones.gone.includes(to)), missed };
  };
  /** What the server writes down about requests that it refused. */
  const log: string[] = [];
  const app = createApp({ db, push, tryAgain: [50], note: (line) => log.push(line), now: () => clock.now, accounts: clerk.accounts, files: storage.files });

  const call = async (method: string, path: string, body?: unknown, token?: string, confirms = false): Promise<Reply> => {
    const res = await app(
      new Request(`http://test${path}`, {
        method,
        headers: { "content-type": body instanceof Uint8Array ? "application/octet-stream" : "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(confirms ? { [CONFIRMS]: "1" } : {}) },
        body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body),
      }),
    );
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };

  const signUp = async (phone: string, name: string, upiId = `${name.toLowerCase().replace(/\W/g, "")}@bank`): Promise<Client> => {
    const token = clerk.enter(mail(phone));
    const { body: me } = await call("PATCH", "/me", { name, phone, upiId }, token);
    return { me, call: (method, path, data) => call(method, path, data, token), callNew: (method, path, data) => call(method, path, data, token, true) };
  };
  const reset = async () => {
    clock.now = new Date("2026-12-30T12:00:00Z");
    Object.assign(phones, { sent: [], gone: [], missed: [], down: false });
    Object.assign(clerk.state, { down: false, asked: 0, keeps: false });
    Object.assign(storage.state, { down: false, meanwhile: async () => {} });
    storage.kept.clear();
    clerk.removed.length = 0;
    log.length = 0;
    // Not TRUNCATE, which locks whole tables and gets in the way of notices still being sent from the last test.
    for (const table of tables.toReversed()) await db.delete(table);
  };
  return { db, app, log, close, clerk, storage, phones, clock, call, signUp, reset };
}

/** With a number they get the address that goes with it, which links them to the account of that person. */
export async function addFriend(client: Client, name: string, phone?: string): Promise<Person> {
  return (await client.call("POST", "/people", { name, phone, email: phone && mail(phone) })).body;
}

export function payment(shares: [Person, number][], extra: Partial<NewPaymentInput> = {}): NewPaymentInput {
  return {
    id: randomUUID(),
    amountPaise: 96000,
    payee: "Pizza Hut",
    note: "Dinner",
    paidAt: "2026-12-28T15:44:00Z",
    shares: shares.map(([person, amountPaise]) => ({ personId: person.id, amountPaise })),
    ...extra,
  };
}
