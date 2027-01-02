import { answerSchema, byUsernameSchema, laterSchema, loanSchema, CONFIRMS, deviceSchema, MAX_PICTURE_BYTES, monthlyAnswerSchema, newPaymentSchema, earlierSchema, groupSchema, newPersonSchema, noteSchema, noticeSettingsSchema, payLinkSchema, paymentSchema, PAY_CODE, personSchema, profileSchema, readInvite, repaymentLookupSchema, repaymentSchema, sameSchema, searchSchema, seenSchema, settleSchema, settledSchema, setUsernameSchema, telemetrySchema, type Me, settlementSchema } from "@slashit/core";
import { waitUntil } from "@neon/functions";
import type { z } from "zod";
import { changePhoto, findUser, updateProfile, type Accounts } from "./auth";
import { answerClaims, getActivity, getBalances, getFriend, settleAll, unfriend } from "./balances";
import type { Db } from "./db";
import { deleteAccount, endAccounts, getLeaving, keepAccount } from "./deletion";
import { splitEarlierPayments } from "./earlier";
import { HttpError, notFound, reason, signedOut } from "./errors";
import { writeLinks, type Files } from "./files";
import { changeCode, createGroup, deleteGroup, getGroup, getGroupSpending, getInvite, joinGroup, listGroups, removeMember, renameGroup } from "./groups";
import { getHistory } from "./history";
import { endVotes, voteOut } from "./leaving";
import { answerAny, answerLoan, askLater, askLoan, dropLoan, endLoans, getLoan, sentLoan } from "./loans";
import { checkMonthly, setMonthly } from "./monthly";
import { createPayLink, getPayRequest, payRequestPaid } from "./pay-links";
import { joinPage, payPage } from "./pages";
import { deliver, forgetDevices, hasUnsent, listNotices, markSeen, saveDevice, saveNoticeSettings, type Push } from "./notices";
import { addPerson, listPeople, updatePerson } from "./people";
import { answerMonthly, changeImage, createPayment, deletePayment, findByRef, getPayment, setGiven, setNote, updatePayment } from "./payments";
import { keepReceipt, repay, repaymentOptions } from "./repayments";
import { acceptRequest, askByUsername, rejectRequest } from "./requests";
import { findSame } from "./same";
import { endTransfers, settleGroup } from "./settlement";
import { setAgreed, setSettled } from "./shares";
import { endSilence } from "./silence";
import { saveTelemetry } from "./telemetry";
import { freeIdeas, isFree, search, setUsername, usernameHeldBy } from "./usernames";

export type AndroidApp = { id: string; print: string };
export type Deps = {
  db: Db;
  accounts: Accounts;
  /** Without it pictures cannot be saved, and none are shown. */
  files?: Files;
  /** The Android apps that open this server's links, with the SHA-256 print of the key each is signed with. */
  androidApps?: AndroidApp[];
  /** Sends notices to phones. Without it they are only in the app's list. */
  push?: Push;
  /** How long to wait before each new try when notifications could not be sent, in milliseconds. */
  tryAgain?: number[];
  /** Writes down each request that was refused. */
  note?: (line: string) => void;
  now?: () => Date;
  /** Lets a browser call the API. Only for trying the app on the web. */
  webOrigin?: string;
};

type Context = { db: Db; accounts: Accounts; files?: Files; androidApps: AndroidApp[]; now: Date; /** The app knows that the other side has to confirm a payment. */ confirms: boolean; params: string[]; body: <S extends z.ZodType>(schema: S, /** The most bytes. */ most?: number) => Promise<z.output<S>>; picture: () => Promise<Uint8Array> };
type Route = { method: string; path: RegExp } & ({ open: (c: Context) => Promise<unknown> } | { run: (c: Context, me: Me, sessionId: string) => Promise<unknown> });

const ID = "([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})";
/** What each address is called in the log, such as "/invites/:x/join". */
const names = new Map<RegExp, string>();
function path(text: string): RegExp {
  const made = new RegExp(`^${text.replaceAll(":id", ID)}$`);
  names.set(made, text.replace(/\([^)]*\)|:id/g, ":x"));
  return made;
}

const routes: Route[] = [
  { method: "GET", path: path("/health"), open: async ({ db }) => (await db.execute("SELECT 1"), { ok: true }) },
  { method: "GET", path: path("/me"), run: async (_, me) => me },
  { method: "PATCH", path: path("/me"), run: async (c, me) => updateProfile(c.db, me, await c.body(profileSchema)) },
  { method: "DELETE", path: path("/me"), run: (c, me) => deleteAccount(c.db, c.accounts, c.files, me, c.now) },
  { method: "GET", path: path("/me/leaving"), run: (c, me) => getLeaving(c.db, me) },
  { method: "POST", path: path("/me/keep"), run: (c, me) => keepAccount(c.db, me, c.now) },
  { method: "PUT", path: path("/me/photo"), run: async (c, me) => changePhoto(c.db, c.files, me, await c.picture()) },
  { method: "DELETE", path: path("/me/photo"), run: (c, me) => changePhoto(c.db, c.files, me, null) },
  { method: "GET", path: path("/me/username"), run: (c, me) => usernameHeldBy(c.db, me, c.now) },
  { method: "PUT", path: path("/me/username"), run: async (c, me) => setUsername(c.db, me, (await c.body(setUsernameSchema)).username, c.now) },
  { method: "GET", path: path("/me/username/ideas"), run: (c, me) => freeIdeas(c.db, me) },
  { method: "GET", path: path("/usernames/([a-z0-9_]{1,20})"), run: (c, me) => isFree(c.db, me, c.params[0]!) },
  // What is searched for can be someone's UPI ID, so it does not go into the address, which ends up in logs.
  { method: "POST", path: path("/search"), run: async (c, me) => search(c.db, me, (await c.body(searchSchema)).text) },
  { method: "GET", path: path("/people"), run: (c, me) => listPeople(c.db, me) },
  { method: "POST", path: path("/people"), run: async (c, me) => addPerson(c.db, me, await c.body(newPersonSchema)) },
  { method: "POST", path: path("/people/by-username"), run: async (c, me) => askByUsername(c.db, me, await c.body(byUsernameSchema), c.now) },
  { method: "POST", path: path("/requests/:id/accept"), run: (c, me) => acceptRequest(c.db, me, c.params[0]!, c.now) },
  { method: "POST", path: path("/requests/:id/reject"), run: (c, me) => rejectRequest(c.db, me, c.params[0]!, c.now) },
  { method: "PATCH", path: path("/people/:id"), run: async (c, me) => updatePerson(c.db, me, c.params[0]!, await c.body(personSchema)) },
  { method: "GET", path: path("/groups"), run: (c, me) => listGroups(c.db, me) },
  { method: "POST", path: path("/groups"), run: async (c, me) => createGroup(c.db, me, (await c.body(groupSchema)).name) },
  { method: "GET", path: path("/groups/:id"), run: (c, me) => getGroup(c.db, me, c.params[0]!) },
  { method: "GET", path: path("/groups/:id/spending"), run: (c, me) => getGroupSpending(c.db, me, c.params[0]!) },
  { method: "PATCH", path: path("/groups/:id"), run: async (c, me) => renameGroup(c.db, me, c.params[0]!, (await c.body(groupSchema)).name) },
  { method: "DELETE", path: path("/groups/:id"), run: (c, me) => deleteGroup(c.db, me, c.params[0]!, c.now) },
  { method: "POST", path: path("/groups/:id/code"), run: (c, me) => changeCode(c.db, me, c.params[0]!) },
  {
    method: "POST", path: path("/groups/:id/settlement"),
    run: async (c, me) => {
      const id = c.params[0]!;
      await settleGroup(c.db, me, id, await c.body(settlementSchema), c.now);
      return getGroup(c.db, me, id);
    },
  },
  { method: "POST", path: path("/groups/:id/earlier"), run: async (c, me) => splitEarlierPayments(c.db, me, c.params[0]!, await c.body(earlierSchema), c.now) },
  {
    method: "POST", path: path("/groups/:id/members/:id/vote"),
    run: async (c, me) => {
      await voteOut(c.db, me, c.params[0]!, c.params[1]!, (await c.body(answerSchema)).yes, c.now);
      return getGroup(c.db, me, c.params[0]!);
    },
  },
  { method: "DELETE", path: path("/groups/:id/members/:id"), run: (c, me) => removeMember(c.db, me, c.params[0]!, c.params[1]!, c.now) },
  { method: "GET", path: path("/invites/([0-9A-Za-z-]{1,20})"), run: (c, me) => getInvite(c.db, me, c.params[0]!) },
  { method: "POST", path: path("/invites/([0-9A-Za-z-]{1,20})/join"), run: (c, me) => joinGroup(c.db, me, c.params[0]!, c.now) },
  {
    method: "GET",
    path: path("/j/([0-9A-Za-z-]{1,20})"),
    open: async (c) => {
      const code = readInvite(c.params[0]!);
      if (!code) throw notFound();
      return joinPage(code);
    },
  },
  { method: "GET", path: path(`/p/(${PAY_CODE})`), open: async (c) => payPage(c.params[0]!) },
  { method: "POST", path: path("/pay-links"), run: async (c, me) => createPayLink(c.db, me, (await c.body(payLinkSchema)).shareIds) },
  { method: "GET", path: path(`/pay-links/(${PAY_CODE})`), run: (c, me) => getPayRequest(c.db, me, c.params[0]!) },
  { method: "POST", path: path(`/pay-links/(${PAY_CODE})/people/:id/paid`), run: (c, me) => payRequestPaid(c.db, me, c.params[0]!, c.params[1]!, c.now, c.confirms) },
  // Android asks for this before it opens links to this address in the app, without a question in between.
  { method: "GET", path: path("/.well-known/assetlinks.json"), open: async (c) => c.androidApps.map(({ id, print }) => ({ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: id, sha256_cert_fingerprints: [print] } })) },
  { method: "GET", path: path("/activity"), run: (c, me) => getActivity(c.db, me) },
  { method: "POST", path: path("/repayments/check"), run: async (c, me) => repaymentOptions(c.db, me, await c.body(repaymentLookupSchema)) },
  { method: "POST", path: path("/balances/([pu]_[0-9a-fA-F-]{36})/repay"), run: async (c, me) => repay(c.db, me, c.params[0]!, await c.body(repaymentSchema, 256 * 1024), c.now) },
  { method: "PUT", path: path("/repayments/(\\d{12})/image"), run: async (c, me) => keepReceipt(c.db, c.files, me, c.params[0]!, await c.picture()) },
  { method: "GET", path: path("/balances"), run: (c, me) => getBalances(c.db, me) },
  { method: "GET", path: path("/balances/([pu]_[0-9a-fA-F-]{36})"), run: (c, me) => getFriend(c.db, me, c.params[0]!) },
  { method: "GET", path: path("/balances/([pu]_[0-9a-fA-F-]{36})/history"), run: (c, me) => getHistory(c.db, me, c.params[0]!) },
  { method: "DELETE", path: path("/balances/([pu]_[0-9a-fA-F-]{36})"), run: (c, me) => unfriend(c.db, me, c.params[0]!, c.now) },
  { method: "POST", path: path("/balances/([pu]_[0-9a-fA-F-]{36})/settle"), run: async (c, me) => settleAll(c.db, me, c.params[0]!, c.now, c.confirms, (await c.body(settleSchema))?.shareIds) },
  { method: "POST", path: path("/balances/([pu]_[0-9a-fA-F-]{36})/answer"), run: async (c, me) => answerClaims(c.db, me, c.params[0]!, (await c.body(answerSchema)).yes, c.now) },
  { method: "POST", path: path("/loans"), run: async (c, me) => askLoan(c.db, me, await c.body(loanSchema), c.now) },
  { method: "GET", path: path("/loans/:id"), run: (c, me) => getLoan(c.db, me, c.params[0]!) },
  { method: "DELETE", path: path("/loans/:id"), run: (c, me) => dropLoan(c.db, me, c.params[0]!, c.now) },
  {
    method: "POST", path: path("/loans/:id/answer"),
    run: async (c, me) => {
      const { yes } = await c.body(answerSchema);
      const next = await answerLoan(c.db, me, c.params[0]!, yes, c.now);
      return "paymentId" in next ? getPayment(c.db, me, next.paymentId, c.now) : yes ? getLoan(c.db, me, next.loanId) : undefined;
    },
  },
  { method: "POST", path: path("/loans/:id/sent"), run: (c, me) => sentLoan(c.db, me, c.params[0]!, c.now) },
  // This loan is there already, so it goes by the ID of its payment.
  { method: "POST", path: path("/loans/:id/later"), run: async (c, me) => askLater(c.db, me, c.params[0]!, (await c.body(laterSchema)).dueOn, c.now) },
  { method: "POST", path: path("/payments/same"), run: async (c, me) => ({ same: await findSame(c.db, me, await c.body(sameSchema, 256 * 1024).then((paid) => ({ ...paid, amountPaise: paid.amountPaise ?? 0 }))) }) },
  { method: "GET", path: path("/payments/by-ref/(\\d{12})"), run: (c, me) => findByRef(c.db, me, c.params[0]!) },
  {
    method: "POST",
    path: path("/payments"),
    run: async (c, me) => {
      // What was read in a long bill takes some room.
      const { id, reading, sure, ...fields } = await c.body(newPaymentSchema, 256 * 1024);
      return createPayment(c.db, me, id, fields, c.now, reading, sure);
    },
  },
  { method: "GET", path: path("/payments/:id"), run: (c, me) => getPayment(c.db, me, c.params[0]!, c.now) },
  { method: "PUT", path: path("/payments/:id"), run: async (c, me) => updatePayment(c.db, me, c.params[0]!, await c.body(paymentSchema), c.now) },
  { method: "DELETE", path: path("/payments/:id"), run: (c, me) => deletePayment(c.db, c.files, me, c.params[0]!, c.now) },
  {
    method: "POST", path: path("/payments/:id/monthly"),
    run: async (c, me) => {
      await setMonthly(c.db, me, c.params[0]!, (await c.body(answerSchema)).yes, c.now);
      return getPayment(c.db, me, c.params[0]!, c.now);
    },
  },
  { method: "POST", path: path("/payments/:id/monthly/:id"), run: async (c, me) => answerMonthly(c.db, me, c.params[0]!, c.params[1]!, await c.body(monthlyAnswerSchema), c.now) },
  { method: "POST", path: path("/payments/:id/note"), run: async (c, me) => setNote(c.db, me, c.params[0]!, (await c.body(noteSchema)).note, c.now) },
  { method: "POST", path: path("/payments/:id/given"), run: async (c, me) => setGiven(c.db, me, c.params[0]!, (await c.body(answerSchema)).yes, c.now) },
  { method: "PUT", path: path("/payments/:id/image"), run: async (c, me) => changeImage(c.db, c.files, me, c.params[0]!, await c.picture(), c.now) },
  { method: "DELETE", path: path("/payments/:id/image"), run: (c, me) => changeImage(c.db, c.files, me, c.params[0]!, null, c.now) },
  { method: "POST", path: path("/shares/:id/settled"), run: async (c, me) => getPayment(c.db, me, await setSettled(c.db, me, c.params[0]!, (await c.body(settledSchema)).settled, c.now, c.confirms), c.now) },
  { method: "POST", path: path("/shares/:id/agreed"), run: async (c, me) => getPayment(c.db, me, await setAgreed(c.db, me, c.params[0]!, (await c.body(answerSchema)).yes, c.now), c.now) },
  { method: "GET", path: path("/notices"), run: (c, me) => listNotices(c.db, me, c.now, c.confirms) },
  { method: "POST", path: path("/notices/seen"), run: async (c, me) => markSeen(c.db, me, c.now, (await c.body(seenSchema))?.ids) },
  { method: "POST", path: path("/notices/:id/answer"), run: async (c, me) => answerAny(c.db, me, c.params[0]!, (await c.body(answerSchema)).yes, c.now) },
  { method: "PUT", path: path("/notices/settings"), run: async (c, me) => saveNoticeSettings(c.db, me, await c.body(noticeSettingsSchema)) },
  { method: "PUT", path: path("/devices"), run: async (c, me, sessionId) => saveDevice(c.db, me, sessionId, (await c.body(deviceSchema)).token, c.confirms) },
  // Signing out happens at Clerk. Before that the app says that this phone should not be reached any more.
  { method: "DELETE", path: path("/devices"), run: (c, _, sessionId) => forgetDevices(c.db, sessionId) },
  { method: "POST", path: path("/telemetry"), run: async (c, me) => saveTelemetry(c.db, me, await c.body(telemetrySchema), c.now) },
];

const LOOK_EVERY = 10 * 60_000;
/** Sooner when a notification still could not be sent after all tries. */
const LOOK_SOON = 30_000;

export function createApp({ db, accounts, files, push, tryAgain = [1_000, 4_000, 15_000], androidApps = [], note = () => {}, now = () => new Date(), webOrigin }: Deps): (req: Request) => Promise<Response> {
  const headers: Record<string, string> = webOrigin
    ? { "access-control-allow-origin": webOrigin, "access-control-allow-headers": `authorization, content-type, ${CONFIRMS}`, "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE" }
    : {};
  const links = writeLinks(files);
  const reply = (status: number, body?: unknown) =>
    body === undefined ? new Response(null, { status, headers }) : new Response(JSON.stringify(body, links), { status, headers: { ...headers, "content-type": "application/json;charset=utf-8" } });

  /** Looks now and then for questions that nobody answers and notifications that did not get out. Nothing on Neon runs by itself, so the requests of others keep it going. */
  let looked: { at: number; news: Promise<boolean> } | null = null;
  const whatIsDue = async (at: Date) => {
    const answers = await endSilence(db, at);
    const transfers = await endTransfers(db, at);
    const votes = await endVotes(db, at);
    const loans = await endLoans(db, at);
    const monthly = await checkMonthly(db, at);
    const accountsGone = await endAccounts(db, accounts, files, at);
    return (await hasUnsent(db, at)) || answers || transfers || votes || loans || monthly || accountsGone;
  };
  const look = (at: Date) => {
    if (!looked || Math.abs(at.getTime() - looked.at) >= LOOK_EVERY)
      looked = { at: at.getTime(), news: whatIsDue(at).catch((error) => (console.error("Could not look for unanswered questions:", reason(error)), false)) };
    return looked.news;
  };

  async function send(push: Push) {
    for (const wait of [0, ...tryAgain]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      if (await deliver(db, push, now()).catch((error) => (console.error("Could not send notifications:", reason(error)), false))) return;
    }
    looked = { at: now().getTime() - LOOK_EVERY + LOOK_SOON, news: Promise.resolve(false) };
  }

  return async (req) => {
    if (webOrigin && req.method === "OPTIONS") return reply(204);
    let asked = "an unknown address";
    try {
      const { pathname } = new URL(req.url);
      for (const route of routes) {
        const match = route.method === req.method ? route.path.exec(pathname) : null;
        if (!match) continue;
        asked = names.get(route.path)!;
        const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
        const context: Context = { db, accounts, files, androidApps, now: now(), confirms: req.headers.has(CONFIRMS), params: match.slice(1), body: (schema, most) => readBody(req, schema, most), picture: () => readBytes(req, MAX_PICTURE_BYTES, "This picture is too large. Choose a smaller one") };
        let result: unknown;
        if ("open" in route) result = await route.open(context);
        else {
          const user = token ? await findUser(db, accounts, token, context.now) : null;
          if (!user) throw signedOut();
          const news = await look(context.now);
          // The time of their own account may just have been up.
          if (user.me.deletesAt && !(await findUser(db, accounts, token!, context.now))) throw signedOut();
          result = await route.run(context, user.me, user.sessionId);
          // The change is saved by now, so the answer does not wait for the notifications, or fail with them. Neon keeps running until they are sent.
          if (push && (news || req.method !== "GET")) waitUntil(send(push));
        }
        if (result instanceof Response) return result;
        return result === undefined ? reply(204) : reply(200, result);
      }
      throw notFound();
    } catch (error) {
      if (error instanceof HttpError) {
        // Only which kind of request it was and why it was refused. The address itself can hold names and codes.
        note(`Refused ${req.method} ${asked}: ${error.status} ${error.code}`);
        return reply(error.status, { error: error.code, message: error.message, ...error.extra });
      }
      console.error(reason(error));
      return reply(500, { error: "server_error", message: "Something went wrong. Try again" });
    }
  };
}

/** Reads what was sent, and stops as soon as it is more than it may be. */
async function readBytes(req: Request, most: number, message: string): Promise<Uint8Array> {
  const tooLarge = () => new HttpError(413, "too_large", message);
  if (Number(req.headers.get("content-length")) > most) throw tooLarge();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of req.body ?? []) {
    size += part.length;
    if (size > most) throw tooLarge();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function readBody<S extends z.ZodType>(req: Request, schema: S, most = 64 * 1024): Promise<z.output<S>> {
  const bytes = await readBytes(req, most, "That is too much at once");
  let json: unknown;
  try {
    json = bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : undefined;
  } catch {
    throw new HttpError(400, "invalid", "The request is not valid JSON");
  }
  const result = schema.safeParse(json);
  if (!result.success) throw new HttpError(400, "invalid", result.error.issues[0]?.message ?? "Check what you entered");
  return result.data;
}
