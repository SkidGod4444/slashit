import { z } from "zod";
import type { SpendingKind } from "./kind";
import { MAX_PAISE } from "./money";
import { normalizePhone } from "./phone";
import { readingSchema } from "./reading";
import type { GroupPlan } from "./settlement";
import { usernameSchema } from "./username";

// ---------- requests

const phone = z.string().max(40).transform((text, ctx) => {
  const value = normalizePhone(text);
  if (value) return value;
  ctx.addIssue({ code: "custom", message: "Enter a valid phone number" });
  return z.NEVER;
});
const optionalPhone = phone.nullish().transform((value) => value ?? null);
export const emailSchema = z.string().trim().toLowerCase().max(200).pipe(z.email("Enter an email address like name@example.com"));
const name = z.string().trim().min(1, "Enter a name").max(60);
const text = (max: number) => z.string().trim().max(max).nullish().transform((value) => value || null);
const paise = z.number().int().positive().max(MAX_PAISE);

/** Only for what comes from a picture. Something wrong with it must never stop anything from being saved, so it is left out then, and the log says which part it was. */
const reading = readingSchema.optional().catch(({ error }) => {
  console.error("Left out what was read in a picture. Wrong:", error.issues[0]?.path.join(".") || "all of it");
  return undefined;
});

/** All of it is needed: friends find someone by the number, and pay them back with the UPI ID. */
export const profileSchema = z.object({
  name,
  phone,
  upiId: z.string().trim().max(100).regex(/^[\w.-]{2,}@[a-zA-Z][\w.-]*$/, "Enter a UPI ID like name@bank"),
});
export const personSchema = z.object({ name, phone: optionalPhone, email: emailSchema.nullish().transform((value) => value ?? null) });
/** `userId` is for someone I share a group with, or who has paid for me. */
export const newPersonSchema = personSchema.extend({ userId: z.uuid().nullish().transform((value) => value ?? null) });
export const setUsernameSchema = z.object({ username: usernameSchema });
/** With `personId` it is about a friend already on my list. Without it they are put there. */
export const byUsernameSchema = setUsernameSchema.extend({ personId: z.uuid().nullish().transform((value) => value ?? null) });
export const SEARCH_MIN = 2;
/** The most people one search finds. */
export const SEARCH_MOST = 10;
export const searchSchema = z.object({ text: z.string().trim().min(SEARCH_MIN, `Type at least ${SEARCH_MIN} letters`).max(100) });
export const groupSchema = z.object({ name });
export const settlementSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("vote"), yes: z.boolean() }),
  z.object({ action: z.literal("paid"), /** Made by the phone, so that trying again after a lost answer is not a second payment. */ id: z.uuid().optional(), to: z.uuid(), paise: z.number().int().positive(), version: z.string().max(100) }),
  z.object({ action: z.literal("answer"), id: z.uuid(), yes: z.boolean() }),
  z.object({ action: z.literal("clear"), version: z.string().max(100) }),
]);
export type SettlementInput = z.output<typeof settlementSchema>;
/** Payments of mine to split again, with people who joined their group later. */
export const earlierSchema = z.object({ userIds: z.array(z.uuid()).min(1).max(50), paymentIds: z.array(z.uuid()).min(1).max(500) });
/** Money given is all for one friend, and belongs to no group. */
export const canBeGiven = ({ amountPaise, groupId, shares }: { amountPaise: number; groupId: string | null; shares: { amountPaise: number }[] }) => !groupId && shares.length === 1 && shares[0]!.amountPaise === amountPaise;

export const paymentSchema = z
  .object({
    amountPaise: paise,
    payee: text(100),
    note: text(100),
    paidAt: z.iso.datetime({ offset: true }),
    upiRef: z.string().regex(/^\d{12}$/, "A UPI reference has 12 digits").nullish().transform((value) => value ?? null),
    sourceApp: z.enum(["gpay", "phonepe", "paytm"]).nullish().transform((value) => value ?? null),
    /** The group it was made for, if any. */
    groupId: z.uuid().nullish().transform((value) => value ?? null),
    shares: z.array(z.object({ personId: z.uuid(), amountPaise: paise })).min(1, "Add at least one friend").max(50),
    /** Money handed to a friend, to be used for what they pay for you, and not a bill of theirs. An older app does not say, and then it stays as it is. */
    given: z.boolean().optional(),
  })
  .refine((p) => !p.given || canBeGiven(p), "Money can be given to one friend at a time")
  .refine((p) => new Set(p.shares.map((s) => s.personId)).size === p.shares.length, "Someone is in the split twice")
  .refine((p) => p.shares.reduce((sum, s) => sum + s.amountPaise, 0) <= p.amountPaise, "The shares add up to more than the total");
/** A changed amount or a missing friend goes through the split screen before saving. */
export const monthlyAnswerSchema = z.union([
  z.object({ yes: z.literal(false) }),
  /** This month's bill is saved already. It only counts for the month, and nothing is added. */
  z.object({ yes: z.literal(true), same: z.uuid() }),
  /** `sure` once the payer has said that it is none of those that are saved already. */
  z.object({ yes: z.literal(true), bill: paymentSchema, sure: z.boolean().optional() }),
]);
export type MonthlyAnswer = z.input<typeof monthlyAnswerSchema>;
export const newPaymentSchema = z
  .object({
    id: z.uuid(),
    reading,
    /** False from an app that can ask when it looks like one that is saved already, and true once someone said that it is another one. */
    sure: z.boolean().optional(),
  })
  .and(paymentSchema);
/** What is known of a payment that is not saved yet, to find out whether it already is. */
export const sameSchema = z.object({
  id: z.uuid(),
  amountPaise: paise.nullable(),
  paidAt: z.iso.datetime({ offset: true }),
  /** The time was read in a picture. */
  exact: z.boolean(),
  payee: text(100),
  note: text(100),
  upiRef: z.string().regex(/^\d{12}$/).nullable(),
  lines: readingSchema.shape.lines.optional(),
});
/** A screenshot can propose paying the whole balance. */
export const repaymentLookupSchema = z.object({ upiRef: z.string().regex(/^\d{12}$/), upiId: profileSchema.shape.upiId.nullable() });
export const repaymentReceiptSchema = repaymentLookupSchema.extend({ name, amountPaise: paise, received: z.boolean() });
export const repaymentSchema = repaymentReceiptSchema.extend({ shareIds: z.array(z.uuid()).min(1).max(500), reading });
export type RepaymentReceipt = z.output<typeof repaymentReceiptSchema>;
export type RepaymentInput = z.output<typeof repaymentSchema>;
export const payLinkSchema = z.object({ shareIds: z.array(z.uuid()).min(1).max(500) });
/** A day, as in "2027-01-15". It is the same one everywhere, whatever the time is there. */
const day = z.iso.date("Pick a day");
/** Asks a friend on my list for money. The payment gets the same ID once it is sent, so nothing makes a second loan. */
export const loanSchema = z.object({ id: z.uuid(), personId: z.uuid(), amountPaise: paise, dueOn: day, note: text(100), adjusts: z.boolean().default(true) });
export const laterSchema = z.object({ dueOn: day });
export const settledSchema = z.object({ settled: z.boolean() });
/** What a payment was for, when the payer says it later. */
export const noteSchema = z.object({ note: text(100) });
/** Whether a share is right, or was really paid. */
export const answerSchema = z.object({ yes: z.boolean() });
/** An app that sends this knows that the other side has to confirm a payment. For an older one a share is paid as soon as someone says so, as it was before. */
export const CONFIRMS = "x-slashit-confirms";
export const noticeSettingsSchema = z.object({ splits: z.boolean(), paid: z.boolean(), friends: z.boolean().default(true) });
/** Which notices were on screen. An older app sends nothing, and means all of them. */
export const seenSchema = z.object({ ids: z.array(z.uuid()).max(100) }).optional();
/** What a repayment was for, so that nothing added in the meantime counts as paid too. Without it, everything between the two is meant. */
export const settleSchema = z.object({ shareIds: z.array(z.uuid()).min(1).max(500) }).optional();
export const deviceSchema = z.object({ token: z.string().min(20).max(4096) });
/** What kind of phone the app runs on, and how it is doing. The app decides what is in it, so that something new needs no change to the server. */
export const telemetrySchema = z.object({
  /** The random ID that Expo's parts of the app use too, so that an error in Expo Observe can be found here. It says nothing about the phone. */
  installId: z.uuid(),
  data: z
    .record(z.string().regex(/^[a-zA-Z0-9]{1,40}$/), z.union([z.string().max(200), z.number(), z.boolean()]))
    .refine((data) => Object.keys(data).length <= 80, "That is too much at once"),
});
/** The largest picture that can be sent. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

export type ProfileInput = z.input<typeof profileSchema>;
export type PersonInput = z.input<typeof personSchema>;
export type NewPersonInput = z.input<typeof newPersonSchema>;
export type GroupInput = z.input<typeof groupSchema>;
export type EarlierInput = z.input<typeof earlierSchema>;
export type PaymentInput = z.input<typeof paymentSchema>;
export type NewPaymentInput = z.input<typeof newPaymentSchema>;
export type SameInput = z.input<typeof sameSchema>;
export type LoanInput = z.input<typeof loanSchema>;
export type Telemetry = z.input<typeof telemetrySchema>;

// ---------- responses

// `photo` and `image` are links to pictures. They work for some minutes, and each answer has new ones.

export type Me = {
  id: string;
  /** Proved with a code. */
  email: string;
  /** What they say it is. Nobody has checked it, so it never opens anything by itself. */
  phone: string | null;
  name: string;
  /** Others find them by it. */
  username: string | null;
  upiId: string | null;
  photo: string | null;
  /** They asked to delete their account, and it goes then at the latest. An older server does not say. */
  deletesAt?: string | null;
};
/** With whom I still have to settle up before my account can go. Above zero is what they owe me. Zero means that something between us waits for an answer. */
export type Leaving = { open: { key: FriendKey; name: string; paise: number }[] };
/** Someone new, or from before all of this was needed, fills in these and then picks a username before anything else. */
export const hasProfile = (me: Me) => Boolean(me.name && me.phone && me.upiId);
/** A phone that kept its user from before there were usernames has none at all, not null. It asks once the server has said that one is missing, so the app still opens without internet. */
export const isSetUp = (me: Me) => hasProfile(me) && me.username !== null;
export type Person = {
  id: string;
  /** Their account, if they are linked to one. It then sees the splits with them. */
  userId: string | null;
  name: string;
  /** Of their account. Before they have joined, it is that of the account that got a friend request and has not said yes. */
  username: string | null;
  phone: string | null;
  /** As you typed it. */
  email: string | null;
  joined: boolean;
};

export type GroupMember = Person & {
  /** `id` is that of the friend on your own list, or "u_" and this one for someone who is not on it yet. */
  userId: string;
  photo: string | null;
  isMe: boolean;
  /** Above zero when they owe you for payments of this group, below zero when you owe them. */
  netPaise: number;
  /** The same without what one of you says is paid already. */
  restPaise: number;
  /** What is left of `netPaise` once what you two owe each other elsewhere is adjusted. An older server does not say. */
  leftPaise?: number;
  /** Something is still open between them and someone else in this group, so they cannot leave it yet. Only the one who made the group hears it of others. */
  unsettled?: true;
};
/** People who split together. Everyone in it sees who the others are, and every payment made for it. */
export type Group = { id: string; name: string; /** Whether you made it, and so can change it. */ mine: boolean; netPaise: number; /** What is left of it, see GroupMember. */ leftPaise?: number; members: GroupMember[] };
export type GroupPayment = { id: string; title: string; paidAt: string; amountPaise: number; payer: { name: string; isMe: boolean }; /** What is still open for you in it. */ netPaise: number; /** What is left of that, see GroupMember. */ leftPaise?: number; /** The part of it that nobody says is paid yet. */ restPaise: number; /** What was split between you and the others in it, paid or not. Zero when you have no part in it. */ sharePaise: number };
/** Whether everyone else wants to take someone out who has not settled up. `yes` of the `of` others agreed so far. Whoever has not answered at the end does not stop it. */
export type GroupVote = { userId: string; yes: number; of: number; /** Whether I said yes. */ voted: boolean; ends: string };
export type GroupDetail = Group & { plan?: GroupPlan; /** Only while there are any. */ votes?: GroupVote[]; /** Whoever has it can join. */ code: string; spentPaise: number; payments: GroupPayment[]; earlier: EarlierSplit };
/** What a group spent, for anyone in it. Repayments are left out, because they are nobody's spending. */
export type GroupSpending = {
  name: string;
  /** Everyone in the group, and whoever else paid or has a part: someone who left it, or a friend without an account. */
  people: { name: string; /** Only of those who are in the group. */ photo: string | null; isMe: boolean }[];
  /** The newest first. */
  bills: GroupBill[];
};
export type GroupBill = {
  paymentId: string;
  title: string;
  /** See Activity. */
  spentOn?: SpendingKind;
  paidAt: string;
  amountPaise: number;
  /** Who paid it, as their place in `people`. */
  payer: number;
  /** Everyone's part, the payer's own too. Together they are the amount. */
  parts: { who: number; paise: number }[];
};
/** Payments of yours from before someone joined, which can be split equally with them too. `paid` counts those that stay as they are, because someone has paid their share. */
export type EarlierSplit = { payments: EarlierPayment[]; paid: number };
export type EarlierPayment = {
  paymentId: string;
  amountPaise: number;
  /** How many friends share it now. */
  friends: number;
  payerIncluded: boolean;
  /** The accounts of those who joined later and are not in it. */
  missing: string[];
};
/** What someone sees before they join. */
export type Invite = {
  groupId: string;
  name: string;
  madeBy: string;
  madeAt: string;
  members: number;
  /** Those of them who are on your own list, by the names you gave them. */
  known: string[];
  joined: boolean;
};

/** Someone on SlashIt, as a stranger sees them: no email address, number or picture, and no number inside the UPI ID. */
export type Found = { username: string; name: string; upiId: string | null; /** The friend on my own list, if they are one. */ personId: string | null; /** Whether that friend is linked to them. If not, they still have my request. */ joined: boolean };

/** "p_" and a person id for someone you added, or "u_" and a user id for someone who added you. */
export type FriendKey = string;
export type Friend = {
  key: FriendKey;
  personId: string | null;
  name: string;
  username: string | null;
  phone: string | null;
  email: string | null;
  joined: boolean;
  /** Only friends who have each other on their lists, and people who share a payment or a group, see each other's picture. */
  photo: string | null;
  /** Above zero when they owe you, below zero when you owe them. */
  netPaise: number;
  openCount: number;
  /** The same without what one of you says is paid already, so that nobody pays twice while the other has not confirmed it. */
  restPaise: number;
  /** All that is left is money that one of you gave the other. It waits for bills, so nobody has to pay it. An older server does not say. */
  onlyGiven?: boolean;
  /** Loans that bills do not change, and that nobody says are paid: what you have to give back, and what they have to. Both are in the amounts above too, for an older app. */
  apart?: { owePaise: number; owedPaise: number };
  /** Null when there is no payment between you yet. */
  lastPaidAt: string | null;
};
/** What makes a payment a loan. */
export type Loan = { /** The day it comes back, as in "2027-01-15". */ dueOn: string; /** Bills between the two make it smaller, as with other debts. Otherwise it stays whole until it is given back. */ adjusts: boolean };
/** Someone asks a friend for money. Nothing is borrowed before the friend has said yes and sent it. */
export type LoanRequest = {
  id: string;
  /** I am the one who asks. */
  mine: boolean;
  /** The other side. The UPI ID is only there for whoever said yes to sending the money. */
  friend: { key: FriendKey; name: string; upiId: string | null };
  amountPaise: number;
  note: string | null;
  /** Whether it waits for an answer or for the money. "unsent" is over, but whoever sent the money after all can still say so. */
  state: "asked" | "accepted" | "unsent";
  /** When it ends by itself. */
  ends: string;
} & Loan;
/** Where an answer leads: on to sending the money, or to the payment that it is about. */
export type Answered = { loanId: string } | { paymentId: string };
export type Balances = { owedPaise: number; owePaise: number; friends: Friend[] };
export type BalanceItem = {
  shareId: string;
  paymentId: string;
  title: string;
  paidAt: string;
  amountPaise: number;
  direction: "owed" | "owe";
  /** The group it was made for, and its name if you are in it. An older server does not say. */
  groupId?: string | null;
  group?: string | null;
  /** Money given, and not a bill. */
  given?: boolean;
  loan?: Loan;
  /** How much of it is adjusted, because you two owe each other: nobody has to pay that part. */
  cutPaise?: number;
  settledAt: string | null;
  settledBy: string | null;
  claim: Claim | null;
};
/**
 * What can happen to a share: it is added, gets another amount, or goes, alone or with its payment. "said" is one side saying
 * that it is paid, which changes nothing until the other has "confirmed" it, or was "silent" for too long. "paid" is the same
 * in one step, for a friend who is only a name or an older app. "open" is not paid after all, and "wrong" is the friend saying
 * that their share is not right.
 */
export const HISTORY_KINDS = ["added", "changed", "removed", "deleted", "said", "confirmed", "silent", "paid", "open", "wrong"] as const;
export type HistoryItem = {
  id: number;
  /** Null once the payment is deleted. */
  paymentId: string | null;
  title: string;
  at: string;
  kind: (typeof HISTORY_KINDS)[number];
  /** "you", or their name. Null when nobody did it. */
  by: string | null;
  /** "owed" when you made the payment. */
  direction: "owed" | "owe";
  /** The friend's share, and what it was before when it got another amount. */
  amountPaise: number;
  wasPaise: number | null;
  /** What it did to what is left between you: above zero is good for you. */
  changePaise: number;
  /** It is money given, and not a bill. */
  given?: boolean;
  /** It is a loan. */
  loan?: boolean;
  /** Bills do not change that loan. It is counted in `balancePaise` all the same, for apps that do not know of it. */
  apart?: boolean;
  /** What was left after it. Above zero they owe you. */
  balancePaise: number;
};
/** Everything that changed what is left between you and one friend, the newest first. */
export type History = { name: string; netPaise: number; list: HistoryItem[] };
/** Someone says that a share is paid, and the other side has not confirmed it yet. */
export type Claim = { group?: boolean; /** When it counts as paid without an answer. Null when it waits for one, however long that takes. */ until: string | null; /** "you", or their name. */ by: string; /** It waits for my answer. */ forMe: boolean };
export type FriendDetail = Omit<Friend, "openCount" | "lastPaidAt"> & { upiId: string | null; /** False for someone who is not a friend any more. What was split with them is still there. */ connected: boolean; /** They deleted their account. What they still owe stays here. */ gone?: true; items: BalanceItem[]; /** What is asked between you two right now. It is only there when you can ask each other. */ loans?: LoanRequest[] };

/** What keeps me from changing my username. */
export type UsernameHeld = { /** Shares that have to be paid first. */ open: number; /** When it has been the same for long enough, if that is still to come. */ from: string | null };

/** What a link sent on WhatsApp opens: what people owe whoever sent it. */
export type PayRequest = {
  /** The UPI ID is there as long as something is open. */
  to: { name: string; upiId: string | null; isMe: boolean; /** Set when you two also owe each other something that is not in this link. Then what is left to pay is with them, not here. */ key?: FriendKey };
  /** One person, or everyone in the split when it was sent to a group. */
  people: PayRequestPerson[];
};
export type PayRequestPerson = {
  personId: string;
  name: string;
  isMe: boolean;
  /** Someone else's account. Only they can say that they have paid. */
  taken: boolean;
  /** Still to pay, without what they say is paid already. Below zero when they are the one to get money. */
  netPaise: number;
  /** "owe" is what they owe, "owed" is what they paid for whoever sent the link. */
  items: { shareId: string; title: string; paidAt: string; amountPaise: number; direction: "owe" | "owed"; settledAt: string | null; /** They say it is paid, and the other side has not confirmed it yet. */ claimed: boolean }[];
};

/** A payment you are part of, as Home counts it. */
export type Activity = {
  paymentId: string;
  title: string;
  /** What it was for, going by the shop's name too, which the title may not have. Not there when nothing says it, and older servers never do. */
  spentOn?: SpendingKind;
  paidAt: string;
  /** On a bill someone split with you. Older servers omit both fields. */
  splitAt?: string;
  disputed?: boolean;
  /** "given" when you paid for friends, "taken" when a friend paid for you. */
  kind: "given" | "taken";
  totalPaise: number;
  /** Your own part of the bill, whoever paid it. Money given and money lent is nobody's. */
  minePaise: number;
  given?: boolean;
  loan?: Loan;
  /** Who owes you and how much, or the one friend you owe. */
  friends: { key: FriendKey; name: string; amountPaise: number; settled: boolean; /** One of you says it is paid, and the other has not confirmed it yet. */ claimed: boolean; /** See BalanceItem. */ cutPaise?: number }[];
};

export type PaymentShare = {
  /** Included in cutPaise while open. */
  groupPaidPaise?: number;
  id: string;
  /** Only the payer gets the person, their account and their phone number. */
  personId: string | null;
  userId: string | null;
  phone: string | null;
  name: string;
  joined: boolean;
  isMe: boolean;
  amountPaise: number;
  settledAt: string | null;
  settledBy: string | null;
  claim: Claim | null;
  /** Whether this friend says that their share is right. Null as long as they have not said. */
  agreed: boolean | null;
  /** See BalanceItem. Only for what is between you and someone else. */
  cutPaise?: number;
};
/** A screenshot leaves the app this long after everything in its payment is paid. SlashIt keeps the file, because its reader learns from it. */
export const IMAGE_DAYS = 30;
export function imageEnded(shares: { settledAt: Date | string | null }[], now: Date): boolean {
  const last = Math.max(...shares.map(({ settledAt }) => (settledAt ? new Date(settledAt).getTime() : Infinity)));
  return shares.length > 0 && now.getTime() - last >= IMAGE_DAYS * 86_400_000;
}

export type SplitMonth = { id: string; dueAt: string; expiresAt: string };
export type MonthlySplit = { templateId: string; nextAt: string; questions: SplitMonth[]; missing: string[] };
export type Payment = {
  /** Only on the payer's bills. Null when switched off. */
  monthly?: MonthlySplit | null;
  groupLocked?: boolean;
  id: string;
  title: string;
  amountPaise: number;
  payee: string | null;
  note: string | null;
  paidAt: string;
  upiRef: string | null;
  sourceApp: "gpay" | "phonepe" | "paytm" | null;
  /** The screenshot. Only the payer gets it, because it shows more than the split does. */
  image: string | null;
  /** There is a screenshot that is not shown any more. The payer can still delete it. */
  imageKept: boolean;
  payer: { name: string; upiId: string | null; isMe: boolean; /** Set for someone with a share in it, to see everything between the two. */ key?: FriendKey };
  /** Only for someone who is in it. */
  group: { id: string; name: string } | null;
  payerPaise: number;
  /** Money given to one friend, and not a bill. An older server does not say. */
  given?: boolean;
  /** With `later`, the borrower asks for more time, and the day stays until the lender says yes. */
  loan?: Loan & { later?: { id: string; dueOn: string; mine: boolean } };
  shares: PaymentShare[];
};
/** Something a friend did to a split you are in, or someone who wants to be your friend. */
export type Notice = { id: string; /** Which switch in the settings it belongs to. An older server does not say. */ kind?: keyof NoticeSettings; title: string; text: string; /** What to open. */ paymentId: string | null; /** What to open when it is about no single payment. */ groupId: string | null; /** A friend request that waits for a yes or a no. */ requestId: string | null; /** Whether its question still waits for a yes or a no. */ asks: boolean; /** It is about money that someone asks for: whether to lend it, or whether it was sent. */ loan?: { id: string; asks: "answer" | "sent" | null }; /** It asks whether a bill was paid again this month. The answer is given on the bill. */ monthly?: true; /** It is about a friend who deletes their account, and opens what is between you two. */ friend?: FriendKey; createdAt: string; seen: boolean };
/** Which notices may also be sent to the phone. */
export type NoticeSettings = z.infer<typeof noticeSettingsSchema>;
export type Notices = { list: Notice[]; settings: NoticeSettings };
/** What Android calls each kind. It never changes how a channel sounds or vibrates once a phone has it, so doing that takes a new name. */
export const channelId = (kind: keyof NoticeSettings) => `${kind}_3`;

export type ApiError = { error: string; message: string; paymentId?: string; same?: Same };
/** A payment that is already saved, and that a new one may be the same as. */
export type Same = {
  paymentId: string;
  /** It has the same UPI reference, so there is no doubt. */
  certain: boolean;
  title: string;
  amountPaise: number;
  paidAt: string;
  /** The friend who added it, or null when it was me. */
  by: string | null;
};
