import { CONFIRMS, type Activity, type Answered, type ApiError, Balances, EarlierInput, Found, FriendDetail, FriendKey, Group, GroupDetail, GroupSpending, History, Invite, Leaving, type LoanInput, type LoanRequest, MAX_PICTURE_BYTES, Me, type MonthlyAnswer, NewPaymentInput, NewPersonInput, Notices, NoticeSettings, Payment, PaymentInput, type PayRequest, Person, PersonInput, ProfileInput, type RepaymentInput, type RepaymentOptions, type RepaymentReceipt, type Same, type SameInput, Telemetry, type UsernameHeld, type SettlementInput } from "@slashit/core";
import Constants from "expo-constants";
import { readPicture } from "./files";
import { reach, type Answer } from "./reach";

/** In development the server runs on the same Mac that serves the app. */
const devHost = Constants.expoConfig?.hostUri?.split(":")[0] ?? globalThis.location?.hostname;
export const BASE = process.env.EXPO_PUBLIC_API_URL || (__DEV__ && devHost ? `http://${devHost}:3000` : "");
/** What links that people send start with. It is our own short address once there is one, and leads to the same server. */
export const LINKS = process.env.EXPO_PUBLIC_LINK_URL || BASE;

export class RequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly paymentId?: string,
    /** The payment that a new one looks like. */
    readonly same?: Same,
  ) {
    super(message);
  }
}

export const offline = () => new RequestError("offline", "Could not reach SlashIt. Check your connection and try again");

type Session = {
  /** Shows the server who is asking, or is null when nobody is signed in. A new one is made when the last one was refused. */
  token: (refused: boolean) => Promise<string | null>;
  onSignedOut: () => void;
};
let session: Session = { token: async () => null, onSignedOut: () => {} };
export const connect = (next: Session) => {
  session = next;
};

/** Only asks, although it sends something. */
const SAME = "/payments/same";

let saved = () => {};
/** A saved change can affect both open questions and repayment reminders. */
export function onSaved(run: () => void) {
  saved = run;
  return () => {
    if (saved === run) saved = () => {};
  };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const answer = await send<T>(method, path, { type: "application/json", body: body === undefined ? undefined : JSON.stringify(body), wait: 15_000 });
  if (method !== "GET" && path !== SAME && /^\/(payments|shares|balances|pay-links|groups|people|requests|loans|notices\/[^/]+\/answer)\b/.test(path)) saved();
  return answer;
}

/** Sends a picture that is on this phone. */
async function upload<T>(path: string, uri: string): Promise<T> {
  const body = await readPicture(uri).catch(() => null);
  if (!body) throw new RequestError("no_picture", "This picture is not on the phone any more. Choose another one");
  if (body.byteLength > MAX_PICTURE_BYTES) throw new RequestError("too_large", "This picture is too large. Choose a smaller one");
  return send("PUT", path, { type: "application/octet-stream", body, wait: 60_000 });
}

/** Null for anything but JSON, such as a page of a Wi-Fi that wants you to sign in. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function send<T>(method: string, path: string, content: { type: string; body?: string | ArrayBuffer; /** How long, in milliseconds. */ wait: number }, refused = false): Promise<T> {
  if (!BASE) throw new RequestError("no_server", "This build has no server address");
  const token = await session.token(refused);
  let answer: Answer;
  try {
    answer = await reach(BASE + path, { method, headers: { "content-type": content.type, [CONFIRMS]: "1", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: content.body, wait: content.wait });
  } catch {
    throw offline();
  }
  if (answer.status === 204) return undefined as T;
  const data = parse(answer.text);
  if (answer.status >= 200 && answer.status < 300 && data !== null) return data as T;
  const error = data as ApiError | null;
  if (answer.status === 401) {
    if (!refused) return send(method, path, content, true); // It may have run out on the way.
    session.onSignedOut();
  }
  throw new RequestError(error?.error ?? "server_error", error?.message ?? "Something went wrong. Try again", error?.paymentId, error?.same);
}

export const api = {
  me: () => call<Me>("GET", "/me"),
  updateMe: (profile: ProfileInput) => call<Me>("PATCH", "/me", profile),
  savePhoto: (uri: string) => upload<Me>("/me/photo", uri),
  /** With whom something is still open before my account can go. */
  leaving: () => call<Leaving>("GET", "/me/leaving"),
  /** It is gone at once, or says when it goes. */
  deleteMe: () => call<{ deletesAt: string | null }>("DELETE", "/me"),
  keepMe: () => call<Me>("POST", "/me/keep"),
  removePhoto: () => call<Me>("DELETE", "/me/photo"),
  people: () => call<Person[]>("GET", "/people"),
  addPerson: (person: NewPersonInput) => call<Person>("POST", "/people", person),
  updatePerson: (id: string, person: PersonInput) => call<Person>("PATCH", `/people/${id}`, person),
  /** Asks whoever has this username to be my friend, or to say that they are this friend on my list. */
  askByUsername: (who: { username: string; personId?: string }) => call<Person>("POST", "/people/by-username", who),
  acceptRequest: (id: string) => call<Person>("POST", `/requests/${id}/accept`),
  rejectRequest: (id: string) => call<void>("POST", `/requests/${id}/reject`),
  search: (text: string) => call<Found[]>("POST", "/search", { text }),
  usernameHeldBy: () => call<UsernameHeld>("GET", "/me/username"),
  setUsername: (username: string) => call<Me>("PUT", "/me/username", { username }),
  usernameIdeas: () => call<string[]>("GET", "/me/username/ideas"),
  isUsernameFree: (username: string) => call<{ free: boolean }>("GET", `/usernames/${username}`),
  groups: () => call<Group[]>("GET", "/groups"),
  settleGroup: (id: string, input: SettlementInput) => call<GroupDetail>("POST", `/groups/${id}/settlement`, input),
  group: (id: string) => call<GroupDetail>("GET", `/groups/${id}`),
  groupSpending: (id: string) => call<GroupSpending>("GET", `/groups/${id}/spending`),
  createGroup: (name: string) => call<GroupDetail>("POST", "/groups", { name }),
  renameGroup: (id: string, name: string) => call<GroupDetail>("PATCH", `/groups/${id}`, { name }),
  changeGroupCode: (id: string) => call<GroupDetail>("POST", `/groups/${id}/code`),
  voteOut: (id: string, userId: string, yes: boolean) => call<GroupDetail>("POST", `/groups/${id}/members/${userId}/vote`, { yes }),
  deleteGroup: (id: string) => call<void>("DELETE", `/groups/${id}`),
  removeFromGroup: (id: string, userId: string) => call<void>("DELETE", `/groups/${id}/members/${userId}`),
  /** Splits payments of mine equally again, with people who joined the group later. */
  splitEarlier: (id: string, input: EarlierInput) => call<GroupDetail>("POST", `/groups/${id}/earlier`, input),
  invite: (code: string) => call<Invite>("GET", `/invites/${code}`),
  joinGroup: (code: string) => call<GroupDetail>("POST", `/invites/${code}/join`),
  activity: () => call<Activity[]>("GET", "/activity"),
  balances: () => call<Balances>("GET", "/balances"),
  friend: (key: FriendKey) => call<FriendDetail>("GET", `/balances/${key}`),
  history: (key: FriendKey) => call<History>("GET", `/balances/${key}/history`),
  /** Makes a link for what a friend owes, and gives the same one for the same shares. */
  payLink: (shareIds: string[]) => call<{ code: string }>("POST", "/pay-links", { shareIds }),
  payRequest: (code: string) => call<PayRequest>("GET", `/pay-links/${code}`),
  payRequestPaid: (code: string, personId: string) => call<PayRequest>("POST", `/pay-links/${code}/people/${personId}/paid`),
  /** Works only once everything between the two is settled. */
  unfriend: (key: FriendKey) => call<void>("DELETE", `/balances/${key}`),
  /** Everything between the two, or only these shares. */
  settleAll: (key: FriendKey, shareIds?: string[]) => call<FriendDetail>("POST", `/balances/${key}/settle`, shareIds && { shareIds }),
  /** Asks a friend for money. Nothing is borrowed before they say yes and send it. */
  askLoan: (loan: LoanInput) => call<LoanRequest>("POST", "/loans", loan),
  loan: (id: string) => call<LoanRequest>("GET", `/loans/${id}`),
  /** Takes back what I asked for, or says that I can't send it after all. */
  dropLoan: (id: string) => call<void>("DELETE", `/loans/${id}`),
  answerLoan: (id: string, yes: boolean) => call<LoanRequest | Payment | undefined>("POST", `/loans/${id}/answer`, { yes }),
  /** Says that I sent the money, which makes the loan. */
  sentLoan: (id: string) => call<Payment>("POST", `/loans/${id}/sent`),
  /** Asks for more time for a loan that is there already. It goes by the ID of its payment. */
  askLater: (paymentId: string, dueOn: string) => call<Payment>("POST", `/loans/${paymentId}/later`, { dueOn }),
  /** Whose balance a screenshot of paying someone back may be about. */
  repaymentOptions: ({ upiRef, upiId }: RepaymentReceipt) => call<RepaymentOptions>("POST", "/repayments/check", { upiRef, upiId }),
  repay: (key: FriendKey, input: RepaymentInput) => call<void>("POST", `/balances/${key}/repay`, input),
  saveReceipt: (upiRef: string, uri: string) => upload<void>(`/repayments/${upiRef}/image`, uri),
  payment: (id: string) => call<Payment>("GET", `/payments/${id}`),
  /** The payment that one that is not saved yet may be the same as. */
  same: (input: SameInput) => call<{ same: Same | null }>("POST", SAME, input),
  createPayment: (payment: NewPaymentInput) => call<Payment>("POST", "/payments", payment),
  setMonthly: (id: string, yes: boolean) => call<Payment>("POST", `/payments/${id}/monthly`, { yes }),
  answerMonthly: (id: string, question: string, answer: MonthlyAnswer) => call<Payment>("POST", `/payments/${id}/monthly/${question}`, answer),
  updatePayment: (id: string, payment: PaymentInput) => call<Payment>("PUT", `/payments/${id}`, payment),
  deletePayment: (id: string) => call<void>("DELETE", `/payments/${id}`),
  saveScreenshot: (id: string, uri: string) => upload<Payment>(`/payments/${id}/image`, uri),
  removeScreenshot: (id: string) => call<Payment>("DELETE", `/payments/${id}/image`),
  /** Says that a share is paid or not, or confirms what the other side says. */
  setSettled: (shareId: string, settled: boolean) => call<Payment>("POST", `/shares/${shareId}/settled`, { settled }),
  /** Answers everything that a friend says is paid, at once. */
  answerClaims: (key: FriendKey, yes: boolean) => call<FriendDetail>("POST", `/balances/${key}/answer`, { yes }),
  /** Says what a payment was for. */
  setNote: (id: string, note: string) => call<Payment>("POST", `/payments/${id}/note`, { note }),
  /** Says that a payment was money given, or that it was a bill. */
  setGiven: (id: string, yes: boolean) => call<Payment>("POST", `/payments/${id}/given`, { yes }),
  /** Says whether my own share is right. */
  setAgreed: (shareId: string, yes: boolean) => call<Payment>("POST", `/shares/${shareId}/agreed`, { yes }),
  notices: () => call<Notices>("GET", "/notices"),
  answerNotice: (id: string, yes: boolean) => call<Answered | undefined>("POST", `/notices/${id}/answer`, { yes }),
  markSeen: (ids: string[]) => call<void>("POST", "/notices/seen", { ids }),
  saveNoticeSettings: (settings: NoticeSettings) => call<void>("PUT", "/notices/settings", settings),
  saveDevice: (token: string) => call<void>("PUT", "/devices", { token }),
  forgetDevice: () => call<void>("DELETE", "/devices"),
  saveTelemetry: (telemetry: Telemetry) => call<void>("POST", "/telemetry", telemetry),
};

/** Errors that go away by themselves. */
export const passes = (problem: unknown) => problem instanceof RequestError && ["offline", "server_error", "signed_out"].includes(problem.code);

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again");
