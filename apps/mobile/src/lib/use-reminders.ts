import type { Activity } from "@slashit/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { api } from "./api";
import { keep, readKept } from "./files";
import { setReminders } from "./push";
import { loanReminders, remindersFor, repaymentPlan, timesFor, type Times } from "./reminders";
import { loadSecret, saveSecret } from "./storage";

type Preferences = { enabled: boolean; muted: string[] };
const defaults: Preferences = { enabled: true, muted: [] };
export const remindersKey = (id: string) => `repayments.${id}`;
/** A browser cannot show anything later. */
const ABLE = Platform.OS !== "web";

function timesOf(owner: string): Times {
  try {
    const kept: { owner: string; times: Times } | null = JSON.parse(readKept("reminders") ?? "null");
    return kept?.owner === owner ? kept.times : {};
  } catch {
    return {};
  }
}

let set = "";
// One after the other, also when someone signs out and in again.
let writing = Promise.resolve();
/** Hands the phone what to show and when. It then needs neither the app nor the internet. Without an owner, it only takes away what there is. */
function write(owner: string, activity: Activity[], muted: string[] = []) {
  writing = writing
    .then(async () => {
      const now = Date.now();
      const plan = repaymentPlan(activity, muted);
      const times = timesFor(plan, timesOf(owner), now);
      const reminders = remindersFor(plan, times, loanReminders(activity, now, muted));
      const next = JSON.stringify([owner, reminders]);
      if (next === set) return;
      set = "";
      await setReminders(owner, reminders);
      if (owner) keep("reminders", JSON.stringify({ owner, times }));
      set = next;
    })
    .catch(() => console.warn("Could not set the reminders"));
  return writing;
}

/** Home and the reminders share one list of payments. Only the open app talks to the server. */
export function useReminders(id: string | null, changes: number) {
  const [prefs, setPrefs] = useState<Preferences>();
  const current = useRef<{ owner: string; prefs?: Preferences; rows?: Activity[]; loading?: Promise<Activity[]> } | undefined>(undefined);

  const publish = useCallback(() => {
    const state = current.current;
    if (!state?.prefs || !ABLE) return;
    // Until everything is loaded, those that were set before stay.
    if (state.prefs.enabled && !state.rows) return;
    return write(state.owner, state.prefs.enabled ? state.rows! : [], state.prefs.muted);
  }, []);

  const activity = useCallback(() => {
    const state = current.current;
    if (!state || state.owner !== id) return api.activity();
    if (state.loading) return state.loading;
    const loading = api
      .activity()
      .then((rows) => {
        if (current.current === state && state.loading === loading) {
          state.rows = rows;
          void publish();
        }
        return rows;
      })
      .finally(() => {
        if (state.loading === loading) state.loading = undefined;
      });
    state.loading = loading;
    return loading;
  }, [id, publish]);

  /** After a change was saved, an old amount must not stay set, also if loading the new one fails. */
  const changed = useCallback(() => {
    const state = current.current;
    if (!ABLE || !state || state.owner !== id) return;
    state.loading = undefined;
    state.rows = undefined;
    void write(state.owner, []);
    void activity().catch(() => {});
  }, [id, activity]);

  useEffect(() => {
    if (!ABLE) return;
    setPrefs(undefined);
    if (!id) return void write("", []);
    const state: NonNullable<typeof current.current> = { owner: id };
    current.current = state;
    void loadSecret(remindersKey(id))
      .then((value) => {
        if (current.current !== state) return;
        state.prefs = value ? JSON.parse(value) : defaults;
        setPrefs(state.prefs);
        void publish();
      })
      .catch(() => console.warn("Could not read what to remind of"));
    return () => {
      current.current = undefined;
    };
  }, [id, publish]);

  useEffect(() => {
    if (!ABLE || !id) return;
    const refresh = () => void activity().catch(() => {}); // Offline, what was set stays.
    refresh();
    const listener = AppState.addEventListener("change", (state) => state === "active" && refresh());
    return () => listener.remove();
  }, [id, activity, changes]);

  async function save(next: Preferences) {
    const state = current.current;
    if (!id || state?.owner !== id) return;
    await saveSecret(remindersKey(id), JSON.stringify(next));
    if (current.current !== state) return;
    state.prefs = next;
    setPrefs(next);
    await publish();
  }
  return { activity, changed, prefs, save };
}
