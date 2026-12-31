import { formatRupees, isSetUp, splitEqually, splitUnchecked, type Same } from "@slashit/core";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, errorText, passes, RequestError } from "./api";
import { readScreenshot, STATUS_WARNINGS, toPayment, toReading, type Draft } from "./draft";
import { keep, readKept, removeCopy } from "./files";
import { nameList } from "./format";
import { asFriend, friendsIn } from "./groups";
import { sendReceipts } from "./receipts";
import { askAbout, unclear } from "./sent-to";
import { useSession } from "./session";

const RETRY = 20_000;
/** A screenshot is much to send, so it is tried only this often each time the app is opened. */
const MOST_TRIES = 5;

/** A payment that is split equally on its own, after one tap on a shared screenshot. */
export type QuickSplit = {
  draft: Draft;
  /** Who started it. Nobody else signed in on this phone may save it. */
  userId: string;
  /** "waiting" is tried again by itself. "check" needs an answer first. The last two are over. */
  step: "working" | "waiting" | "check" | "saved" | "known";
  text: string;
  /** The payment to open once it is over. */
  paymentId?: string;
  /** The payment is saved, and only its screenshot is still to be sent. */
  made?: boolean;
  hidden?: boolean;
  /** The payment it looks like, until someone says whether it is the same. */
  same?: Same;
  /** Who pays what was set on a page. It is not worked out again, so after an answer that page goes on with it. */
  byHand?: boolean;
  /** Someone has it open on a page. Leaving that page lets it go, which must never happen to one that was handed over to be saved. */
  open?: boolean;
};
type Result = Pick<QuickSplit, "draft" | "step" | "text" | "paymentId" | "made" | "same">;
export const LOOKS_SAME = "It looks like one that is saved already. Tap to say if it is.";
const SPLIT_BEFORE = "This payment was split before. Tap to open it.";

const isOver = ({ step }: QuickSplit) => step === "saved" || step === "known";
export const withWhom = (draft: Draft) => draft.group?.name ?? nameList(draft.split.friends.map((friend) => friend.person.name));

/** Null when there is nothing left to do or to tell. */
async function work({ draft: given, made }: QuickSplit): Promise<Result | null> {
  // It is not saved a second time, because it may have been deleted since.
  if (made) return sendScreenshot(given);
  let draft = given;
  try {
    if (draft.reading) draft = { ...draft, ...(await readScreenshot(draft.imageUri!)) };
    const people = draft.group ? await friendsIn(await api.group(draft.group.id), draft.leftOut) : await Promise.all(draft.split.friends.map((friend) => asFriend(friend.person)));
    const given = draft.given && !draft.group && people.length === 1;
    draft = { ...draft, given, split: { payerIncluded: draft.split.payerIncluded, custom: false, friends: people.map((person) => ({ person, amountPaise: null })) } };
    const split = splitUnchecked(draft, people.length, !given && draft.split.payerIncluded);
    const { amountPaise } = draft;
    if (!split || amountPaise === null) return { draft, step: "check", text: whyCheck(draft) };
    const friend = unclear(draft, people);
    if (friend) return { draft, step: "check", text: askAbout(friend.name) };
    // Without a date in the screenshot it was paid when it was shared, also if saving takes until tomorrow.
    const paidAt = draft.paidAt ?? new Date();
    draft = { ...draft, paidAt };
    const shares = people.map((person, i) => ({ personId: person.id, amountPaise: split.friendPaise[i]! }));
    await api.createPayment({ id: draft.id, reading: toReading(draft, false), sure: draft.sure, ...toPayment({ ...draft, amountPaise, paidAt }, draft.group?.id ?? null, shares) });
  } catch (problem) {
    const { code, paymentId, same } = problem instanceof RequestError ? problem : { code: "", paymentId: undefined, same: undefined };
    if (same) return { draft, step: "check", same, text: LOOKS_SAME };
    if (code === "duplicate" && paymentId) return { draft, step: "known", paymentId, text: SPLIT_BEFORE };
    if (passes(problem)) return { draft, step: "waiting", text: "SlashIt tries again by itself. Tap to try now." };
    return { draft, step: "check", text: `${errorText(problem)}. Tap to check it.` };
  }
  return sendScreenshot(draft);
}

/** The split is saved by now, whatever happens to its screenshot. */
async function sendScreenshot(draft: Draft): Promise<Result | null> {
  const saved = { draft, made: true, step: "saved", paymentId: draft.id } as const;
  const { friends, payerIncluded } = draft.split;
  const each = draft.given || (friends.length === 1 && !payerIncluded) ? "" : `${formatRupees(splitEqually(draft.amountPaise!, friends.length, payerIncluded).friendPaise.at(-1)!)} each. `;
  try {
    if (draft.imageUri) await api.saveScreenshot(draft.id, draft.imageUri);
    return { ...saved, text: `${each}Tap to open it.` };
  } catch (problem) {
    const code = problem instanceof RequestError ? problem.code : "";
    // The payment was deleted since.
    if (code === "not_found") return null;
    if (passes(problem)) return { ...saved, step: "waiting", text: "Its screenshot follows by itself. Tap to try now." };
    return { ...saved, text: `${each}The screenshot could not be saved.` };
  }
}

function whyCheck({ amountPaise, status, split }: Draft): string {
  if (amountPaise === null) return "The amount could not be read. Tap to type it in.";
  if (status && STATUS_WARNINGS[status]) return `${STATUS_WARNINGS[status]} Tap to check it.`;
  return split.friends.length ? "The amount is too small to split equally. Tap to check it." : "Nobody you picked is in this group now. Tap to choose who to split with.";
}

/** What was not finished when the app was last closed. */
function loadWaiting(): QuickSplit[] {
  try {
    const list: QuickSplit[] = JSON.parse(readKept("waiting-splits") ?? "[]");
    return list.map((one) => ({ ...one, hidden: false, draft: { ...one.draft, leftOut: one.draft.leftOut ?? [], given: one.draft.given ?? false, isBill: one.draft.isBill ?? false, sure: one.draft.sure ?? false, paidAt: one.draft.paidAt && new Date(one.draft.paidAt) } }));
  } catch {
    return [];
  }
}

type QuickSplits = {
  /** The one to tell about, if any. */
  shown: QuickSplit | null;
  /** The one that waits for an answer, also when it was pushed away. */
  asks: QuickSplit | null;
  /** Goes up each time one is saved. */
  saved: number;
  /** False when nobody is signed in to save it for. */
  start: (draft: Draft) => boolean;
  /** Tries again, with what was said about it in the meantime. */
  retry: (id: string, draft?: Draft) => void;
  hide: (id: string) => void;
  /** It is the same as the payment it looks like, so it is not saved. */
  skip: (id: string) => void;
  /** Forgets one that is over. */
  drop: (id: string) => void;
  /** Keeps a payment that waits for an answer, in case the app is closed before there is one. */
  hold: (draft: Draft, text: string, more?: Pick<QuickSplit, "same" | "byHand">) => void;
  /** The page it was open on is closed: it is saved, or was left on purpose. */
  release: (id: string) => void;
};
const QuickSplitContext = createContext<QuickSplits | null>(null);

/** Saves quick splits while the app is used for something else, and goes on with them when it is opened again. */
export function QuickSplitProvider({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const userId = me && isSetUp(me) ? me.id : null;
  const [list, setList] = useState(loadWaiting);
  const [saved, setSaved] = useState(0);
  const held = useRef(list);
  const running = useRef(new Set<string>());
  const tries = useRef(new Map<string, number>());

  const put = useCallback((next: QuickSplit[]) => {
    held.current = next;
    setList(next);
    const open = next.filter((one) => !isOver(one));
    try {
      keep("waiting-splits", open.length ? JSON.stringify(open) : null);
    } catch {
      // A full phone cannot keep it for later. It is still saved now.
    }
  }, []);
  const change = useCallback((id: string, part: Partial<QuickSplit>) => put(held.current.map((one) => (one.draft.id === id ? { ...one, ...part } : one))), [put]);

  const run = useCallback(
    async (id: string) => {
      const one = held.current.find(({ draft }) => draft.id === id);
      if (!one || running.current.has(id)) return;
      running.current.add(id);
      if (one.made) tries.current.set(id, (tries.current.get(id) ?? 0) + 1);
      const result = await work(one);
      running.current.delete(id);
      // One that keeps waiting has been told about already.
      if (result) change(id, { ...result, hidden: result.step === "waiting" && one.step === "waiting" && one.hidden });
      else put(held.current.filter(({ draft }) => draft.id !== id));
      if (result?.made && !one.made) setSaved((count) => count + 1);
      if ((!result || result.step === "saved" || result.step === "known") && one.draft.imageUri) removeCopy(one.draft.imageUri);
    },
    [change, put],
  );

  useEffect(() => {
    if (!userId) return;
    const open = () => held.current.filter((one) => one.userId === userId && !isOver(one));
    const again = () => {
      if (AppState.currentState !== "active") return;
      for (const one of open()) if (one.step !== "check" && (tries.current.get(one.draft.id) ?? 0) < MOST_TRIES) void run(one.draft.id);
    };
    again();
    void sendReceipts(userId);
    const timer = setInterval(again, RETRY);
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      tries.current.clear();
      void sendReceipts(userId);
      for (const one of open()) if (one.hidden) change(one.draft.id, { hidden: false });
      again();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [userId, run, change]);

  const drop = useCallback((id: string) => put(held.current.filter(({ draft }) => draft.id !== id)), [put]);
  const release = useCallback((id: string) => held.current.some((one) => one.draft.id === id && one.step === "check" && one.open) && drop(id), [drop]);
  const skip = (id: string) => {
    const one = held.current.find(({ draft }) => draft.id === id);
    if (!one?.same) return;
    if (one.draft.imageUri) removeCopy(one.draft.imageUri);
    change(id, { step: "known", paymentId: one.same.paymentId, same: undefined, text: SPLIT_BEFORE, hidden: false });
  };
  const add = (one: QuickSplit) => put([...held.current.filter(({ draft }) => draft.id !== one.draft.id), one]);
  const mine = list.filter((one) => one.userId === userId);
  const state: QuickSplits = {
    shown: mine.findLast((one) => !one.hidden) ?? null,
    asks: mine.findLast((one) => one.step === "check") ?? null,
    saved,
    start: (draft) => {
      if (!userId) return false;
      add({ draft, userId, step: "working", text: draft.amountPaise ? formatRupees(draft.amountPaise) : "Reading the screenshot" });
      void run(draft.id);
      return true;
    },
    retry: (id, draft) => {
      change(id, draft ? { draft, same: undefined, open: false, step: "working", text: formatRupees(draft.amountPaise ?? 0) } : { step: "working", text: "Trying again" });
      void run(id);
    },
    hide: (id) => change(id, { hidden: true }),
    skip,
    drop,
    hold: (draft, text, more) => userId && add({ draft, userId, step: "check", text, hidden: true, open: true, ...more }),
    release,
  };
  return <QuickSplitContext value={state}>{children}</QuickSplitContext>;
}

export function useQuickSplits() {
  const state = use(QuickSplitContext);
  if (!state) throw new Error("useQuickSplits needs QuickSplitProvider");
  return state;
}
