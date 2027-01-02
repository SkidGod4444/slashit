import { isSetUp, type Answered, type Notice, type Notices, type NoticeSettings, type Person } from "@slashit/core";
import { useRouter } from "expo-router";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, errorText, onSaved } from "./api";
import { tell } from "./dialogs";
import { feel } from "./haptics";
import { clearAsked, clearLastNotificationResponse, NO, onPhone, onPush, pushState, turnOnPush, useLastNotificationResponse, YES, type PushState } from "./push";
import { useReminders } from "./use-reminders";
import { useSession } from "./session";

/** A notification from the phone brings news at once. This is for when none comes. */
const EVERY = 15_000;

type NoticesState = {
  repayments: ReturnType<typeof useReminders>;
  data?: Notices;
  push?: PushState;
  /** One that came in while the app was open, until it is closed or opened. */
  fresh: Notice | null;
  dismiss: () => void;
  open: (notice: Notice) => void;
  reload: () => Promise<void>;
  /** Marks what was on screen. */
  markSeen: (ids: string[]) => Promise<void>;
  /** Goes up with everything new and every answer, so that the page on screen loads again. */
  changes: number;
  /** Loads the page on screen again. */
  renew: () => void;
  /** This phone hears about everything by itself, so there is no need to ask all the time. */
  told: boolean;
  /** Says yes or no to a friend request or a question, and returns the new friend, or where a loan goes on, if there is one. */
  answer: (notice: Asked, yes: boolean) => Promise<{ friend?: Person; next?: Answered }>;
  save: (settings: NoticeSettings) => Promise<void>;
  turnOn: () => Promise<void>;
};
/** What an answer needs to know. */
type Asked = Pick<Notice, "id" | "requestId">;
const NoticesContext = createContext<NoticesState | null>(null);

/** Keeps the list of notices up to date while the app is open, and takes you to what a tapped notification is about. */
export function NoticesProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { me } = useSession();
  const id = me && isSetUp(me) ? me.id : null;
  const [data, setData] = useState<Notices>();
  const [push, setPush] = useState<PushState>();
  const [fresh, setFresh] = useState<Notice | null>(null);
  const [changes, setChanges] = useState(0);
  const repayments = useReminders(id, changes);
  const { changed } = repayments;
  /** Everything loaded so far. Null until the first list, which is old news. */
  const known = useRef<Set<string> | null>(null);
  /** Counts the requests for the list. When two are on their way at once, the older one must not undo the newer one. */
  const turns = useRef({ last: 0, shown: 0 });
  /** Those that waited for an answer when the list was last loaded. */
  const questions = useRef(new Set<string>());
  const told = push === "on" && !!data && Object.values(data.settings).every(Boolean);
  const dismiss = useCallback(() => setFresh(null), []);
  const renew = useCallback(() => setChanges((count) => count + 1), []);

  const reload = useCallback(async () => {
    const turn = ++turns.current.last;
    // Read first: one that comes in while the list is on its way may not be in it yet.
    const shown = await onPhone().catch(() => []);
    const next = await api.notices().catch(() => null); // Being offline is said by the screens themselves.
    if (!next || turn < turns.current.shown) return;
    turns.current.shown = turn;
    // A question that is asked again is news too.
    const mark = (notice: Notice) => `${notice.id} ${notice.createdAt}`;
    const before = known.current;
    known.current = new Set(next.list.map(mark));
    const news = before ? next.list.filter((notice) => !before.has(mark(notice))) : [];
    const over = [...(before ?? [])].some((one) => !known.current!.has(one));
    setData((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    // The phone keeps a notification until someone takes it away, also when it is not true any more or was answered on another page.
    for (const id of shown) {
      const notice = next.list.find((one) => one.id === id);
      if (!notice || (questions.current.has(id) && !notice.asks)) void clearAsked({ id, requestId: null }).catch(() => {});
    }
    questions.current = new Set(next.list.filter((notice) => notice.asks).map((notice) => notice.id));
    setFresh((old) => (old && !next.list.some((notice) => notice.id === old.id) ? null : old));
    if (news.length || over) setChanges((count) => count + 1);
    const first = news.find((notice) => !notice.seen);
    if (first) setFresh(first);
  }, []);

  useEffect(() => {
    known.current = null;
    questions.current = new Set();
    turns.current.shown = turns.current.last + 1; // What is still on its way belongs to whoever was signed in before.
    setData(undefined);
    setFresh(null);
    if (!id) return;
    const check = () => void pushState().then(setPush, () => setPush("unavailable"));
    const load = () => AppState.currentState === "active" && void reload();
    load();
    check();
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      load();
      check(); // It may have been changed in the phone's settings.
    });
    const stops = [onPush(load), onSaved(() => { changed(); load(); })];
    return () => {
      listener.remove();
      stops.forEach((stop) => stop());
    };
  }, [id, reload, changed]);

  useEffect(() => {
    if (!id || told) return;
    const timer = setInterval(() => AppState.currentState === "active" && void reload(), EVERY);
    return () => clearInterval(timer);
  }, [id, told, reload]);

  const markSeen = useCallback(async (ids: string[]) => {
    await api.markSeen(ids);
    setData((old) => old && { ...old, list: old.list.map((notice) => (ids.includes(notice.id) ? { ...notice, seen: true } : notice)) });
  }, []);

  const answer = useCallback(
    async (notice: Asked, yes: boolean) => {
      const { id, requestId } = notice;
      try {
        const result = !requestId ? { next: await api.answerNotice(id, yes) } : yes ? { friend: await api.acceptRequest(requestId) } : (await api.rejectRequest(requestId), {});
        feel[yes ? "done" : "tap"]();
        setChanges((count) => count + 1);
        return result;
      } finally {
        setFresh((old) => (old?.id === id || (requestId && old?.requestId === requestId) ? null : old));
        void clearAsked(notice).catch(() => {});
        await reload();
      }
    },
    [reload],
  );

  const tapped = useLastNotificationResponse();
  useEffect(() => {
    if (!id || !tapped) return;
    const { paymentId, groupId, requestId, loanId, friend: friendKey, noticeId, repayFriend, repayOwner } = tapped.notification.request.content.data ?? {};
    const action = tapped.actionIdentifier;
    const answers = YES.includes(action) || NO.includes(action);
    const notice = typeof requestId === "string" ? { id: "", requestId } : typeof noticeId === "string" ? { id: noticeId, requestId: null } : null;
    clearLastNotificationResponse();
    if (typeof repayFriend === "string") {
      if (repayOwner === id) router.push({ pathname: "/friend/[key]", params: { key: repayFriend } });
      return;
    }
    const open = () => {
      if (typeof paymentId === "string") router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
      else if (typeof groupId === "string") router.push({ pathname: "/group/[id]", params: { id: groupId } });
      else if (typeof loanId === "string") router.push({ pathname: "/loan/[id]", params: { id: loanId } });
      else if (typeof friendKey === "string") router.push({ pathname: "/friend/[key]", params: { key: friendKey } });
      else router.push("/notices");
    };
    const yes = YES.includes(action);
    if (notice && answers)
      answer(notice, yes).then(
        // Shows what the answer did. After a "No" to someone who asks for something there is nothing to show.
        ({ friend, next }) => {
          if (friend) router.push({ pathname: "/friend/[key]", params: { key: `p_${friend.id}` } });
          else if (next && "paymentId" in next) router.push({ pathname: "/payment/[id]", params: { id: next.paymentId } });
          else if (yes || !(notice.requestId || loanId)) open();
        },
        (problem) => tell("Your answer was not saved", errorText(problem)),
      );
    else open();
  }, [id, tapped, router, answer]);

  const state: NoticesState = {
    repayments,
    data,
    push,
    fresh,
    told,
    dismiss,
    open: ({ paymentId, groupId, loan, friend }) => {
      setFresh(null);
      if (paymentId) router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
      else if (groupId) router.push({ pathname: "/group/[id]", params: { id: groupId } });
      else if (loan) router.push({ pathname: "/loan/[id]", params: { id: loan.id } });
      else if (friend) router.push({ pathname: "/friend/[key]", params: { key: friend } });
      else router.push("/notices");
    },
    reload,
    markSeen,
    changes,
    renew,
    answer,
    save: async (settings) => {
      const before = data?.settings;
      setData((old) => old && { ...old, settings });
      try {
        await api.saveNoticeSettings(settings);
      } catch (problem) {
        if (before) setData((old) => old && { ...old, settings: before });
        throw problem;
      }
    },
    turnOn: async () => setPush(await turnOnPush()),
  };
  return <NoticesContext value={state}>{children}</NoticesContext>;
}

export function useNotices() {
  const state = use(NoticesContext);
  if (!state) throw new Error("useNotices needs NoticesProvider");
  return state;
}
