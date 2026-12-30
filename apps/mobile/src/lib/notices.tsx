import { isSetUp, type Notice, type Notices, type NoticeSettings, type Person } from "@slashit/core";
import { useRouter } from "expo-router";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, errorText } from "./api";
import { tell } from "./dialogs";
import { feel } from "./haptics";
import { clearAsked, clearLastNotificationResponse, NO, onPush, pushState, turnOnPush, useLastNotificationResponse, YES, type PushState } from "./push";
import { useSession } from "./session";

const EVERY = 45_000;

type NoticesState = {
  data?: Notices;
  push?: PushState;
  /** One that came in while the app was open, until it is closed or opened. */
  fresh: Notice | null;
  dismiss: () => void;
  open: (notice: Notice) => void;
  reload: () => Promise<void>;
  markSeen: () => Promise<void>;
  /** Goes up with every answer, so that a page with what it was about can load it again. */
  answered: number;
  /** Says yes or no to a friend request or a question, and returns the new friend, if there is one. */
  answer: (notice: Asked, yes: boolean) => Promise<Person | null>;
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
  const [answered, setAnswered] = useState(0);
  /** Everything loaded so far. Null until the first list, which is old news. */
  const known = useRef<Set<string> | null>(null);
  const dismiss = useCallback(() => setFresh(null), []);

  const reload = useCallback(async () => {
    const next = await api.notices().catch(() => null); // Being offline is said by the screens themselves.
    if (!next) return;
    const first = known.current ? next.list.find((notice) => !notice.seen && !known.current!.has(notice.id)) : undefined;
    known.current = new Set(next.list.map((notice) => notice.id));
    setData(next);
    if (first) setFresh(first);
  }, []);

  useEffect(() => {
    known.current = null;
    setData(undefined);
    setFresh(null);
    if (!id) return;
    const check = () => void pushState().then(setPush, () => setPush("unavailable"));
    const load = () => AppState.currentState === "active" && void reload();
    load();
    check();
    const timer = setInterval(load, EVERY);
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      load();
      check(); // It may have been changed in the phone's settings.
    });
    const stop = onPush(load);
    return () => {
      clearInterval(timer);
      listener.remove();
      stop();
    };
  }, [id, reload]);

  const markSeen = useCallback(async () => {
    await api.markSeen();
    setData((old) => old && { ...old, list: old.list.map((notice) => ({ ...notice, seen: true })) });
  }, []);

  const answer = useCallback(
    async (notice: Asked, yes: boolean) => {
      const { id, requestId } = notice;
      try {
        const friend = !requestId ? (await api.answerNotice(id, yes), null) : yes ? await api.acceptRequest(requestId) : (await api.rejectRequest(requestId), null);
        feel[yes ? "done" : "tap"]();
        setAnswered((count) => count + 1);
        return friend;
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
    const { paymentId, groupId, requestId, noticeId } = tapped.notification.request.content.data ?? {};
    const action = tapped.actionIdentifier;
    const answers = YES.includes(action) || NO.includes(action);
    const notice = typeof requestId === "string" ? { id: "", requestId } : typeof noticeId === "string" ? { id: noticeId, requestId: null } : null;
    clearLastNotificationResponse();
    const open = () => {
      if (typeof paymentId === "string") router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
      else if (typeof groupId === "string") router.push({ pathname: "/group/[id]", params: { id: groupId } });
      else router.push("/notices");
    };
    if (notice && answers)
      answer(notice, YES.includes(action)).then(
        // Shows what the answer did. After a "No" to a friend request there is nothing to show.
        (friend) => (friend ? router.push({ pathname: "/friend/[key]", params: { key: `p_${friend.id}` } }) : !notice.requestId && open()),
        (problem) => tell("Your answer was not saved", errorText(problem)),
      );
    else open();
  }, [id, tapped, router, answer]);

  const state: NoticesState = {
    data,
    push,
    fresh,
    dismiss,
    open: ({ paymentId, groupId }) => {
      setFresh(null);
      if (paymentId) router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
      else if (groupId) router.push({ pathname: "/group/[id]", params: { id: groupId } });
      else router.push("/notices");
    },
    reload,
    markSeen,
    answered,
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
