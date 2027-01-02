import { canBeGiven, makeSeen, parsePayment, splitEqually, type Group, type ParsedPayment, type Payment, type PaymentInput, type PaymentStatus, type Person, type Reading, type SameInput, type SplitMonth } from "@slashit/core";
import * as Application from "expo-application";
import { randomUUID } from "expo-crypto";
import * as Device from "expo-device";
import { getCalendars } from "expo-localization";
import { Observe } from "expo-observe";
import { updateId } from "expo-updates";
import { createContext, use, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { readText } from "../../modules/text-reader";
import { removeCopy } from "./files";

/** A payment being added or edited. It is saved only when the split is finished. */
export type Draft = {
  id: string;
  editing: boolean;
  /** A new split that answers a particular month's question when saved. */
  monthly?: { templateId: string; questionId: string };
  imageUri: string | null;
  /** The image is still being read. */
  reading: boolean;
  /** Set when the image could not be read at all. */
  readFailed: boolean;
  /** What was read, before anyone changes it. */
  seen: Pick<Reading, "lines" | "found"> | null;
  status: ParsedPayment["status"];
  sourceApp: ParsedPayment["sourceApp"];
  amountPaise: number | null;
  /** What it may be, to choose from, when the screenshot is not clear about it. */
  amountGuesses: number[];
  payee: string;
  note: string;
  paidAt: Date | null;
  upiRef: string;
  /** The group it is for. */
  group: { id: string; name: string } | null;
  /** The accounts of those in the group who have no share in it. */
  leftOut: string[];
  split: { payerIncluded: boolean; custom: boolean; friends: { person: Person; amountPaise: number | null }[] };
  /** Money given, and not a bill. It counts only as long as there is one friend and no group. */
  given: boolean;
  /** Someone said that it is a bill, although it went to one of the people in it. So nobody is asked twice. */
  isBill: boolean;
  /** Someone said that it is not the same as one that looks like it. */
  sure: boolean;
  /** Shares already marked as paid before this edit, confirmed or not. Changing one makes it unpaid again. */
  paid: { personId: string; name: string; amountPaise: number }[];
};

const empty = (): Draft => ({
  id: randomUUID(),
  editing: false,
  imageUri: null,
  reading: false,
  readFailed: false,
  seen: null,
  status: null,
  sourceApp: null,
  amountPaise: null,
  amountGuesses: [],
  payee: "",
  note: "",
  paidAt: null,
  upiRef: "",
  group: null,
  leftOut: [],
  split: { payerIncluded: true, custom: false, friends: [] },
  given: false,
  isBill: false,
  sure: false,
  paid: [],
});

/** A payment for a group starts with these people in it. */
export type ForGroup = { group: Group; friends: Person[] };
const startFor = (its?: ForGroup): Partial<Draft> =>
  its ? { group: { id: its.group.id, name: its.group.name }, split: { payerIncluded: true, custom: false, friends: its.friends.map((person) => ({ person, amountPaise: null })) } } : {};

/** Why a payment needs a second look. */
export const STATUS_WARNINGS: Partial<Record<PaymentStatus, string>> = {
  failed: "This picture shows a failed payment. Check that the money left your account.",
  pending: "This picture shows a payment that has not finished yet.",
  received: "This picture shows money you received, not money you paid.",
};

/** What a screenshot says. What it does not show clearly stays empty, to be typed in. */
export async function readScreenshot(uri: string): Promise<Partial<Draft>> {
  try {
    const lines = await readText(uri);
    const found = parsePayment(lines);
    return {
      reading: false,
      seen: makeSeen(lines, found),
      status: found.status,
      sourceApp: found.sourceApp,
      amountPaise: found.amountPaise,
      amountGuesses: found.amountGuesses,
      payee: found.payee ?? "",
      paidAt: found.paidAt ? new Date(found.paidAt) : null,
      upiRef: found.upiRef ?? "",
      readFailed: Object.values(found).every((value) => value === null || (Array.isArray(value) && !value.length)),
    };
  } catch (error) {
    Observe.reportError(error);
    return { reading: false, readFailed: true };
  }
}

/** What was read in the picture, which is saved along with a new payment. `checked` says whether someone went through the details. */
export const toReading = ({ seen }: Draft, checked: boolean): Reading | undefined =>
  seen
    ? { ...seen, checked, reader: Platform.OS === "ios" ? "vision" : "mlkit", phone: Device.modelName, app: [Application.nativeApplicationVersion, updateId].filter(Boolean).join(" "), timeZone: getCalendars()[0].timeZone }
    : undefined;

/** What is sent to save a draft. */
export const toPayment = (draft: Draft & { amountPaise: number; paidAt: Date }, groupId: string | null, shares: PaymentInput["shares"]): PaymentInput => ({
  amountPaise: draft.amountPaise,
  payee: draft.payee,
  note: draft.note,
  paidAt: draft.paidAt.toISOString(),
  upiRef: draft.upiRef || null,
  sourceApp: draft.sourceApp,
  groupId,
  shares,
  given: draft.given && canBeGiven({ amountPaise: draft.amountPaise, groupId, shares }),
});

/** What is known of a draft, to find out whether it is saved already. */
export const toSame = ({ id, amountPaise, paidAt, seen, payee, note, upiRef }: Draft): SameInput => ({
  id,
  amountPaise,
  paidAt: (paidAt ?? new Date()).toISOString(),
  exact: Boolean(seen?.found.paidAt),
  payee,
  note,
  upiRef: /^\d{12}$/.test(upiRef) ? upiRef : null,
  lines: seen?.lines,
});

type DraftState = {
  draft: Draft | null;
  startEmpty: (its?: ForGroup) => void;
  /** The draft is there at once, and this is done when the image has been read into it. */
  startFromImage: (uri: string, its?: ForGroup) => Promise<void>;
  startFromPayment: (payment: Payment, month?: SplitMonth, amountPaise?: number) => void;
  /** Goes on with a draft that was taken away. */
  resume: (draft: Draft) => void;
  update: (change: Partial<Draft> | ((old: Draft) => Partial<Draft>)) => void;
  /** Hands the draft over, together with its image. */
  take: () => Draft | null;
  finish: () => void;
};
const DraftContext = createContext<DraftState | null>(null);

export function DraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  /** The draft as it is now, also for a screen that is closing and was drawn with an older one. */
  const held = useRef<Draft | null>(null);

  function put(next: Draft | null) {
    held.current = next;
    setDraft(next);
  }
  function replace(next: Draft | null) {
    const old = held.current?.imageUri;
    if (old && old !== next?.imageUri) removeCopy(old);
    put(next);
  }
  const update: DraftState["update"] = (change) => {
    const old = held.current;
    if (old) put({ ...old, ...(typeof change === "function" ? change(old) : change) });
  };

  const state: DraftState = {
    draft,
    startEmpty: (its) => replace({ ...empty(), ...startFor(its), paidAt: new Date() }),
    startFromImage: async (uri, its) => {
      const next: Draft = { ...empty(), ...startFor(its), imageUri: uri, reading: true };
      replace(next);
      const found = await readScreenshot(uri);
      if (held.current?.id === next.id) update(found);
    },
    startFromPayment: (payment, month, amountPaise = payment.amountPaise) => {
      const friends = month ? payment.shares.filter((one) => !payment.monthly?.missing.includes(one.personId!)) : payment.shares;
      const payerIncluded = payment.payerPaise > 0;
      const equal = splitEqually(payment.amountPaise, payment.shares.length, payerIncluded).friendPaise;
      replace({
        ...empty(),
        ...(month ? { monthly: { templateId: payment.id, questionId: month.id } } : { id: payment.id, editing: true, sourceApp: payment.sourceApp, upiRef: payment.upiRef ?? "" }),
        amountPaise,
        payee: payment.payee ?? "",
        note: payment.note ?? "",
        paidAt: new Date(month?.dueAt ?? payment.paidAt),
        group: payment.group,
        given: payment.given ?? false,
        isBill: !payment.given,
        split: {
          // As a bill it would be split with the payer, like any other.
          payerIncluded: payerIncluded || payment.given === true,
          custom: payment.shares.some((share, i) => share.amountPaise !== equal[i]),
          friends: friends.map((share) => ({
            person: { id: share.personId!, userId: share.userId, name: share.name, username: null, phone: share.phone, email: null, joined: share.joined },
            amountPaise: share.amountPaise,
          })),
        },
        paid: month ? [] : payment.shares
          .filter((share) => share.settledAt || share.claim)
          .map((share) => ({ personId: share.personId!, name: share.name, amountPaise: share.amountPaise })),
      });
    },
    resume: replace,
    update,
    take: () => {
      const old = held.current;
      put(null);
      return old;
    },
    finish: () => replace(null),
  };
  return <DraftContext value={state}>{children}</DraftContext>;
}

export function useDraft() {
  const state = use(DraftContext);
  if (!state) throw new Error("useDraft needs DraftProvider");
  return state;
}
