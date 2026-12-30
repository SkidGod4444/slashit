import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { errorText, RequestError } from "./api";
import { useNotices } from "./notices";

/** How long to wait before trying again without a connection. The last one is kept for as long as it takes. */
const WAITS = [2_000, 4_000, 8_000, 15_000];

/**
 * Loads data each time the screen or the app comes into view, and keeps the last result on screen while it does. Without a
 * connection it tries again by itself, until there is one or the screen is left.
 */
export function useLoad<T>(load: () => Promise<T>, key = "") {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const latest = useRef(0);
  const again = useRef<{ tries: number; timer?: ReturnType<typeof setTimeout>; inView: boolean }>({ tries: 0, inView: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says when `load` means something new
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    clearTimeout(again.current.timer);
    try {
      const data = await load();
      if (turn !== latest.current) return;
      again.current.tries = 0;
      setState({ data });
    } catch (error) {
      if (turn !== latest.current) return;
      setState((old) => ({ data: old.data, error: errorText(error) }));
      if (again.current.inView && error instanceof RequestError && error.code === "offline")
        again.current.timer = setTimeout(() => void reload(), WAITS[Math.min(again.current.tries++, WAITS.length - 1)]);
    }
  }, [key]);
  useFocusEffect(
    useCallback(() => {
      const waiting = again.current;
      waiting.inView = true;
      waiting.tries = 0;
      void reload();
      const listener = AppState.addEventListener("change", (state) => {
        waiting.inView = state === "active";
        waiting.tries = 0;
        if (waiting.inView) void reload();
        else clearTimeout(waiting.timer);
      });
      return () => {
        waiting.inView = false;
        clearTimeout(waiting.timer);
        listener.remove();
      };
    }, [reload]),
  );
  // What a friend does, or what was answered on the banner, changes the page behind it.
  const { changes } = useNotices();
  const known = useRef(changes);
  useEffect(() => {
    if (changes === known.current) return;
    known.current = changes;
    if (again.current.inView) void reload(); // Otherwise it loads when it comes into view.
  }, [changes, reload]);
  const set = useCallback((data: T) => {
    latest.current++;
    setState({ data });
  }, []);
  return { ...state, reload, set };
}
