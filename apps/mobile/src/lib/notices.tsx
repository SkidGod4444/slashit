import { isSetUp, type Notice, type Notices, type NoticeSettings, type Person } from "@slashit/core";
import { useRouter } from "expo-router";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, errorText } from "./api";
import { tell } from "./dialogs";
import { feel } from "./haptics";
import { ACCEPT, clearLastNotificationResponse, clearRequest, onPush, pushState, REJECT, turnOnPush, useLastNotificationResponse, type PushState } from "./push";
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
  /** Says yes or no to a friend request, and returns the new friend, if there is one. */
  answer: (requestId: string, yes: boolean) => Promise<Person | null>;
  save: (settings: NoticeSettings) => Promise<void>;
  turnOn: () => Promise<void>;
};
const NoticesContext = createContext<NoticesState | null>(null);

/** Keeps the list of notices up to date while the app is open, and takes you to what a tapped notification is about. */
export function NoticesProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { me } = useSession();
  const id = me && isSetUp(me) ? me.id : null;
  const [data, setData] = useState<Notices>();
  const [push, setPush] = useState<PushState>();
  const [fresh, setFresh] = useState<Notice | null>(null);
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
    async (requestId: string, yes: boolean) => {
      try {
        const friend = yes ? await api.acceptRequest(requestId) : (await api.rejectRequest(requestId), null);
        feel[yes ? "done" : "tap"]();
        return friend;
      } finally {
        setFresh((old) => (old?.requestId === requestId ? null : old));
        void clearRequest(requestId).catch(() => {});
        await reload();
      }
    },
    [reload],
  );

  const tapped = useLastNotificationResponse();
  useEffect(() => {
    if (!id || !tapped) return;
    const { paymentId, requestId } = tapped.notification.request.content.data ?? {};
    const action = tapped.actionIdentifier;
    clearLastNotificationResponse();
    if (typeof requestId === "string" && (action === ACCEPT || action === REJECT))
      answer(requestId, action === ACCEPT).then(
        (friend) => friend && router.push({ pathname: "/friend/[key]", params: { key: `p_${friend.id}` } }),
        (problem) => tell("Your answer was not saved", errorText(problem)),
      );
    else if (typeof paymentId === "string") router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
    else router.push("/notices");
  }, [id, tapped, router, answer]);

  const state: NoticesState = {
    data,
    push,
    fresh,
    dismiss,
    open: ({ paymentId }) => {
      setFresh(null);
      if (paymentId) router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
      else router.push("/notices");
    },
    reload,
    markSeen,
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
