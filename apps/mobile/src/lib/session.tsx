import { useClerk } from "@clerk/expo";
import type { Me } from "@slashit/core";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, connect } from "./api";
import { useToken } from "./clerk";
import { loadSecret, saveSecret } from "./storage";

const KEY = "slashit.me";

type SessionState = {
  /** undefined while it is loading. It is kept on the phone, so the app opens without waiting for the internet. */
  me: Me | null | undefined;
  /** After the code was right. */
  enter: () => Promise<void>;
  signOut: () => Promise<void>;
  setMe: (me: Me) => Promise<void>;
};
const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const clerk = useClerk();
  const token = useToken();
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  /** Goes up with each change, so that an older answer does not undo a newer one. */
  const changes = useRef(0);

  const store = useCallback(async (next: Me | null) => {
    changes.current++;
    setMe(next);
    // The link to the picture stops working after some minutes, so it is not kept.
    await saveSecret(KEY, next && JSON.stringify({ ...next, photo: null }));
  }, []);

  useEffect(() => connect({ token, onSignedOut: () => void store(null) }), [token, store]);
  useEffect(() => {
    void loadSecret(KEY)
      .catch(() => null)
      .then((saved) => setMe(saved ? (JSON.parse(saved) as Me) : null));
  }, []);

  // What was kept may be old, and has no picture.
  const id = me?.id;
  useEffect(() => {
    if (!id) return;
    const refresh = async () => {
      const before = changes.current;
      const now = await api.me().catch(() => null);
      if (now && changes.current === before) await store(now);
    };
    void refresh();
    const listener = AppState.addEventListener("change", (state) => state === "active" && void refresh());
    return () => listener.remove();
  }, [id, store]);

  const state: SessionState = {
    me,
    enter: async () => store(await api.me()),
    signOut: async () => {
      // Signing out on this phone must work offline too. Clerk hears about it before the next sign-in at the latest.
      await api.forgetDevice().catch(() => {});
      await Promise.race([clerk.signOut(), new Promise((resolve) => setTimeout(resolve, 5000))]).catch(() => {});
      await store(null);
    },
    setMe: store,
  };
  return <SessionContext value={state}>{children}</SessionContext>;
}

export function useSession() {
  const state = use(SessionContext);
  if (!state) throw new Error("useSession needs SessionProvider");
  return state;
}

export function useMe(): Me {
  const { me } = useSession();
  if (!me) throw new Error("This screen needs a signed-in user");
  return me;
}
