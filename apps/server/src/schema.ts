import { HISTORY_KINDS, type Cover, type Reading, type RepaymentReceipt } from "@slashit/core";
import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";

// Only this server talks to the database. Each table has row level security on and no policy, so that nobody else gets in
// if the database is ever opened to phones or browsers. The server owns the tables, and is not held back by it.

const LOAN_STATES = ["asked", "accepted", "refused", "withdrawn", "unsent", "done"] as const;

const time = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => time("created_at").notNull().defaultNow();
const updatedAt = () => time("updated_at").notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: id(),
    /** Their account at Clerk, which signs people in. */
    clerkId: text("clerk_id").unique(),
    /** The address they proved, and what makes this account theirs. Accounts from before Clerk have none, and nobody can sign in to them. */
    email: text("email").unique(),
    /** Not checked by anyone, so two accounts can have the same one. It never decides who sees what. */
    phone: text("phone"),
    name: text("name").notNull().default(""),
    /** What others find them by. They pick it, nobody else can have the same one, and it is always in small letters. */
    username: text("username").unique(),
    /** When it was picked or last changed. */
    usernameAt: timestamp("username_at", { withTimezone: true }),
    upiId: text("upi_id"),
    /** The name of the file with their picture. */
    photo: text("photo"),
    // What may be sent to someone's phone. The list in the app always has everything.
    notifySplits: boolean("notify_splits").notNull().default(true),
    notifyPaid: boolean("notify_paid").notNull().default(true),
    notifyFriends: boolean("notify_friends").notNull().default(true),
    /** They asked to delete their account while money was still open. It goes then at the latest, and sooner once they have settled up. */
    deletesAt: time("deletes_at"),
    /** The account is gone. The row stays, without anything about the person, because the bills of their friends hang on it. */
    deletedAt: time("deleted_at"),
    /** Only on a deleted account, and only as long as it owes something: what its address turns into with the server's key. The address cannot be read from it, but whoever proves it again gets their debts back. */
    returnMark: text("return_mark"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("users_phone").on(t.phone), check("users_username_check", sql`${t.username} ~ '^[a-z][a-z0-9_]{2,19}$'`)],
).enableRLS();

/** A friend as one user knows them. */
export const people = pgTable(
  "people",
  {
    id: id(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    phone: text("phone"),
    /** Whether the owner of this list gave the number themselves. Otherwise the app took it over from the account, or it is from before 2027-01-02 and nobody knows. */
    phoneTyped: boolean("phone_typed").notNull().default(false),
    /** Always typed by the owner of this list. */
    email: text("email"),
    /** Their account, which then sees the splits with them. It is set when they have proved the email address, when they said yes to a friend request, or when they share a group or a payment with the owner. */
    accountId: uuid("account_id").references(() => users.id, { onDelete: "set null" }),
    /** Set when they are no friend any more. They stay here for the payments that were split with them, and are on no list. */
    removedAt: time("removed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("people_owner_phone").on(t.ownerId, t.phone).where(sql`${t.phone} IS NOT NULL`),
    uniqueIndex("people_owner_email").on(t.ownerId, t.email).where(sql`${t.email} IS NOT NULL`),
    uniqueIndex("people_owner_account").on(t.ownerId, t.accountId).where(sql`${t.accountId} IS NOT NULL`),
    index("people_phone").on(t.phone),
    index("people_email").on(t.email),
    index("people_account").on(t.accountId),
  ],
).enableRLS();

/**
 * One person asking another to be their friend. It is deleted by a yes. It stays after a no, and after the friend is taken
 * off the list again, so that asking over and over does not tell the other person each time.
 */
export const friendRequests = pgTable(
  "friend_requests",
  {
    id: id(),
    fromId: uuid("from_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    toId: uuid("to_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The friend on the list of whoever asks. A yes links them to the account. Without a friend the request is taken back. */
    personId: uuid("person_id").unique().references(() => people.id, { onDelete: "set null" }),
    /** Whoever asked is not told. */
    rejectedAt: time("rejected_at"),
    createdAt: time("created_at").notNull(),
  },
  (t) => [unique("friend_requests_from_to").on(t.fromId, t.toId), index("friend_requests_to").on(t.toId)],
).enableRLS();

/** People who split together. Whoever has the code can join. */
export const groups = pgTable("groups", {
  id: id(),
  /** Who made it, and is the only one who can change it. */
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const groupMembers = pgTable(
  "group_members",
  {
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    simplify: boolean("simplify").notNull().default(false),
    joinedAt: time("joined_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("group_members_user").on(t.userId)],
).enableRLS();

export const payments = pgTable(
  "payments",
  {
    // The phone makes the id, so that saving again after a lost answer does not add a second payment.
    id: uuid("id").primaryKey(),
    payerId: uuid("payer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    amountPaise: integer("amount_paise").notNull(),
    payee: text("payee"),
    note: text("note"),
    paidAt: time("paid_at").notNull(),
    upiRef: text("upi_ref"),
    /** A confirmed group transfer that still offsets other debts. Never spending. */
    groupCredit: boolean("group_credit").notNull().default(false),
    sourceApp: text("source_app", { enum: ["gpay", "phonepe", "paytm"] }),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
    /** The name of the file with the screenshot. */
    image: text("image"),
    /** Money handed to one friend, and not a bill of theirs. It is used up by the payer's share of what that friend pays, and is nobody's spending. */
    given: boolean("given").notNull().default(false),
    /** Set for a loan, which is money for one friend too: the day it comes back. It has no time, so that no time zone moves it. */
    dueOn: date("due_on"),
    /** False for a loan that stays whole until it is given back. Anything else is adjusted with what the two owe each other. */
    adjusts: boolean("adjusts").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("payments_amount_paise_check", sql`${t.amountPaise} > 0`),
    uniqueIndex("payments_payer_ref").on(t.payerId, t.upiRef).where(sql`${t.upiRef} IS NOT NULL`),
    index("payments_payer").on(t.payerId),
    index("payments_group").on(t.groupId),
  ],
).enableRLS();

/** The latest confirmed bill is the starting point for the next split. */
export const monthlySplits = pgTable(
  "monthly_splits",
  {
    id: id(),
    templateId: uuid("template_id").notNull().unique().references(() => payments.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
    nextAt: time("next_at").notNull(),
    /** Who left the group since. Someone in the bill who was never in the group is not missing from it. */
    leftIds: uuid("left_ids").array().notNull().default([]),
  },
  (t) => [index("monthly_due").on(t.nextAt), check("monthly_day", sql`${t.day} BETWEEN 1 AND 31`)],
).enableRLS();

/** A month is either a private question or a link to a confirmed payment. Stopping removes only these links. */
export const splitMonths = pgTable(
  "split_months",
  {
    id: id(),
    repeatId: uuid("repeat_id").notNull().references(() => monthlySplits.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    dueAt: time("due_at").notNull(),
    askedAt: time("asked_at").notNull(),
    remindAt: time("remind_at"),
    paymentId: uuid("payment_id").unique().references(() => payments.id, { onDelete: "cascade" }),
  },
  (t) => [unique("once_each_month").on(t.repeatId, t.month), index("monthly_reminders").on(t.remindAt)],
).enableRLS();

export const shares = pgTable(
  "shares",
  {
    id: id(),
    paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
    personId: uuid("person_id").notNull().references(() => people.id),
    position: integer("position").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    /** The original amount stays intact for spending and receipts. */
    groupPaidPaise: integer("group_paid_paise").notNull().default(0),
    /** How much of it a group repayment covers that nobody has confirmed yet. As long as there is any, only that answer changes the share. */
    heldPaise: integer("held_paise").notNull().default(0),
    settledAt: time("settled_at"),
    settledBy: uuid("settled_by").references(() => users.id, { onDelete: "set null" }),
    /** One side says that it is paid, and the other has not confirmed it yet. Until then it still counts as open. */
    claimedAt: time("claimed_at"),
    claimedBy: uuid("claimed_by").references(() => users.id, { onDelete: "set null" }),
    /** When it counts as paid without an answer. Empty when it waits for one, however long that takes. */
    claimEnds: time("claim_ends"),
    /** What the friend says about their share: that it is right, or that it is not. Null as long as they have not said. */
    agreed: boolean("agreed"),
  },
  (t) => [check("shares_group_paid_check", sql`${t.groupPaidPaise} >= 0 AND ${t.heldPaise} >= 0 AND ${t.heldPaise} <= ${t.amountPaise} - ${t.groupPaidPaise}`), check("shares_amount_paise_check", sql`${t.amountPaise} > 0`), unique("shares_payment_person").on(t.paymentId, t.personId), index("shares_person").on(t.personId)],
).enableRLS();

/**
 * Everything that happened to a share, so that two people can see how what is left between them came about. Nothing in it is ever
 * changed. It has no reference to the payment, because it stays when that is deleted. Only history.ts writes to it.
 */
export const history = pgTable(
  "history",
  {
    /** In the order in which it happened, also within one moment. */
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    paymentId: uuid("payment_id").notNull(),
    payerId: uuid("payer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    personId: uuid("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    /** Who did it. Null when it happened because nobody answered. */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind", { enum: HISTORY_KINDS }).notNull(),
    /** What the payment was called then. */
    title: text("title").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    wasPaise: integer("was_paise"),
    /** How much more the friend owes the payer after it. */
    changePaise: integer("change_paise").notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [index("history_payer").on(t.payerId, t.personId), index("history_person").on(t.personId)],
).enableRLS();

/**
 * A link that asks someone to pay back, sent by hand. Whoever has it and is signed in sees these shares and can say they are paid,
 * also without being on anyone's list. It never shows a payment that was not in it when it was sent.
 */
export const payLinks = pgTable(
  "pay_links",
  {
    code: text("code").primaryKey(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** In order, so that asking for the same ones again gives the same link. */
    shareIds: uuid("share_ids").array().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("pay_links_owner").on(t.ownerId)],
).enableRLS();

/** Someone says that they sent money to another member, which settles shares across a group. The row goes away with the answer. */
export const groupTransfers = pgTable(
  "group_transfers",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    fromId: uuid("from_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    toId: uuid("to_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    paise: bigint("paise", { mode: "number" }).notNull(),
    /** What it settles, worked out when it was sent. In a chain the same money settles several shares, so this can add up to more. */
    covers: jsonb("covers").$type<Cover[]>().notNull(),
    /** What found nothing to settle, and becomes a credit. */
    restPaise: bigint("rest_paise", { mode: "number" }).notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [check("group_transfers_paise_check", sql`${t.paise} > 0 AND ${t.restPaise} BETWEEN 0 AND ${t.paise}`), index("group_transfers_group").on(t.groupId)],
).enableRLS();

/** Everyone else in a group decides whether to take someone out who has not settled up. The row goes away with the decision. */
export const groupVotes = pgTable(
  "group_votes",
  {
    id: id(),
    groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
    /** Who it is about. */
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The accounts that said yes. A no ends the vote. */
    yes: uuid("yes").array().notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [uniqueIndex("group_votes_about").on(t.groupId, t.userId)],
).enableRLS();

/**
 * Someone asks a friend to lend them money, or for more time to give it back. It is no debt: that starts with the payment, which
 * the lender makes by saying that the money was sent. Those that are over stay for a while, so that asking has a limit.
 */
export const loanRequests = pgTable(
  "loan_requests",
  {
    /** The payment gets the same one, so that there is never a second loan for one request. */
    id: uuid("id").primaryKey(),
    /** The borrower. */
    fromId: uuid("from_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The lender. */
    toId: uuid("to_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The loan that needs more time. Empty when it is about a new one. */
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "cascade" }),
    amountPaise: integer("amount_paise").notNull(),
    dueOn: date("due_on").notNull(),
    note: text("note"),
    adjusts: boolean("adjusts").notNull(),
    /** "asked" ends with "accepted", "refused" (also when nobody answers) or "withdrawn". "accepted" ends with "done" or "unsent", and "unsent" can still become "done". */
    state: text("state", { enum: LOAN_STATES }).notNull().default("asked"),
    changedAt: time("changed_at").notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [
    check("loan_requests_amount_paise_check", sql`${t.amountPaise} > 0`),
    uniqueIndex("loan_requests_open").on(t.fromId, t.toId).where(sql`${t.paymentId} IS NULL AND ${t.state} IN ('asked', 'accepted')`),
    uniqueIndex("loan_requests_later").on(t.paymentId).where(sql`${t.state} = 'asked'`),
    index("loan_requests_from").on(t.fromId, t.createdAt),
    index("loan_requests_to").on(t.toId),
  ],
).enableRLS();

/** What happened to someone's splits because of what a friend did, and who wants to be their friend. */
export const notices = pgTable(
  "notices",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["splits", "paid", "friends"] }).notNull(),
    title: text("title").notNull(),
    text: text("text").notNull(),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),
    /** What to open when it is about no single payment. */
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
    /** It shows only as long as the request waits for an answer. */
    requestId: uuid("request_id").references(() => friendRequests.id, { onDelete: "cascade" }),
    /** It asks whether these shares are right, or are really paid. The buttons show only as long as one of them waits for an answer. */
    shareIds: uuid("share_ids").array(),
    /** It asks whether this group repayment arrived, and goes away with it. */
    transferId: uuid("transfer_id").references(() => groupTransfers.id, { onDelete: "cascade" }),
    /** It is about this vote in a group, and goes away with it. */
    voteId: uuid("vote_id").references(() => groupVotes.id, { onDelete: "cascade" }),
    /** Someone asks for money. The buttons show only as long as that waits for whoever got the notice. */
    loanId: uuid("loan_id").references(() => loanRequests.id, { onDelete: "cascade" }),
    monthId: uuid("month_id").unique().references(() => splitMonths.id, { onDelete: "cascade" }),
    /** It is about this friend deleting their account. There is only one of these at a time, and it opens what is between the two. */
    friendId: uuid("friend_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: time("created_at").notNull(),
    seenAt: time("seen_at"),
    /** Set when it is handed over for sending, so that each one reaches a phone at most once. */
    pushedAt: time("pushed_at"),
  },
  (t) => [
    check("notices_kind_check", sql`${t.kind} IN ('splits', 'paid', 'friends')`),
    index("notices_user").on(t.userId, t.createdAt.desc().nullsFirst()),
    index("notices_to_push").on(t.createdAt).where(sql`${t.pushedAt} IS NULL`),
    index("notices_payment").on(t.paymentId),
    index("notices_request").on(t.requestId),
    index("notices_group").on(t.groupId),
    index("notices_transfer").on(t.transferId),
    index("notices_vote").on(t.voteId),
    index("notices_loan").on(t.loanId),
  ],
).enableRLS();

/** A phone that can be reached. Signing out there takes it away. */
export const devices = pgTable(
  "devices",
  {
    token: text("token").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The session at Clerk in which the phone was last seen. */
    sessionId: text("session_id").notNull(),
    /** Whether its app can ask a question and take the answer. */
    asks: boolean("asks").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("devices_user").on(t.userId), index("devices_session").on(t.sessionId)],
).enableRLS();

/**
 * What the phone read in the picture of a payment, to train a reader of our own. Together with the picture, it shows what
 * a reader gets, what it made of it and what was right. It goes when the picture is taken away or the payment is deleted.
 */
export const readings = pgTable("readings", {
  paymentId: uuid("payment_id").primaryKey().references(() => payments.id, { onDelete: "cascade" }),
  lines: jsonb("lines").$type<Reading["lines"]>().notNull(),
  found: jsonb("found").$type<Reading["found"]>().notNull(),
  /** What was saved at first. The payment itself may be changed later, for reasons that have nothing to do with the picture. */
  saved: jsonb("saved").$type<{ amountPaise: number; payee: string | null; paidAt: string; upiRef: string | null; sourceApp: string | null }>().notNull(),
  checked: boolean("checked").notNull(),
  reader: text("reader", { enum: ["mlkit", "vision"] }).notNull(),
  phone: text("phone"),
  app: text("app").notNull(),
  timeZone: text("time_zone"),
  createdAt: createdAt(),
}).enableRLS();

/** What kind of phone the app was opened on, and how it was doing. One row each time, for a while. No part of the app shows it. */
export const telemetry = pgTable(
  "telemetry",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** One installed app. Someone may have several phones. */
    installId: uuid("install_id").notNull(),
    data: jsonb("data").$type<Record<string, string | number | boolean>>().notNull(),
    createdAt: time("created_at").notNull(),
  },
  (t) => [index("telemetry_user").on(t.userId, t.createdAt.desc())],
).enableRLS();

/**
 * A receipt already used by this account, even after a claim is answered or undone. The picture and what the phone read in it are
 * kept as with a payment, to train a reader of our own.
 */
export const repayments = pgTable(
  "repayments",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    upiRef: text("upi_ref").notNull(),
    /** The name of the file with the screenshot. */
    image: text("image"),
    reading: jsonb("reading").$type<Reading>(),
    /** What the app asked about, and someone said yes to. */
    saved: jsonb("saved").$type<Pick<RepaymentReceipt, "amountPaise" | "name" | "received">>(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.upiRef] })],
).enableRLS();

/** Every table, in an order in which they can be filled. */
export const tables = [users, people, friendRequests, groups, groupMembers, payments, monthlySplits, splitMonths, shares, groupTransfers, groupVotes, loanRequests, history, payLinks, notices, devices, telemetry, readings, repayments];
