import type { Activity } from "@slashit/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { reminders as nativeReminders } from "../../modules/notices";
import { api } from "./api";
import { repaymentPlan } from "./reminders";
import { loadSecret, saveSecret } from "./storage";

type Preferences = { enabled: boolean; muted: string[] };
const reminders = nativeReminders;
const defaults: Preferences = { enabled: true, muted: [] };
const storageKey = (id: string) => `repayments.${id}`;

// Keep native writes in order, even across sign-out and sign-in.
let writing = Promise.resolve();
function write(run: () => Promise<void>) {
  writing = writing.then(run).catch(() => console.warn("Could not update local repayment reminders"));
  return writing;
}

/** Home and the reminder worker share one snapshot. Only the open app talks to the API. */
export function useReminders(id: string | null, changes: number) {
  const [prefs, setPrefs] = useState<Preferences>();
  const current = useRef<{ owner: string; prefs?: Preferences; rows?: Activity[]; loading?: Promise<Activity[]> } | undefined>(undefined);

  const publish = useCallback(() => {
    const state = current.current;
    if (!state?.prefs || !reminders) return;
    const plan = state.prefs.enabled && state.rows ? repaymentPlan(state.rows, state.prefs.muted) : {};
    return write(() => reminders.replace(state.owner, JSON.stringify(plan)));
  }, []);

  const activity = useCallback(() => {
    const state = current.current;
    if (!state || state.owner !== id) return api.activity();
    if (state.loading) return state.loading;
    const loading = api.activity().then((rows) => {
      if (current.current === state && state.loading === loading) {
        state.rows = rows;
        void publish();
      }
      return rows;
    }).finally(() => {
      if (state.loading === loading) state.loading = undefined;
    });
    state.loading = loading;
    return loading;
  }, [id, publish]);

  // A failed refresh after a successful edit must never leave an old amount scheduled.
  const changed = useCallback(() => {
    const state = current.current;
    if (!reminders || !state || state.owner !== id) return;
    state.loading = undefined;
    state.rows = undefined;
    void write(() => reminders.replace(state.owner, "{}"));
    void activity().catch(() => {});
  }, [id, activity]);

  useEffect(() => {
    if (!reminders) return;
    setPrefs(undefined);
    void write(() => reminders.selectAccount(id ?? ""));
    if (!id) return;
    current.current = { owner: id };
    const state = current.current;
    void loadSecret(storageKey(id)).then((value) => {
      if (current.current !== state) return;
      state.prefs = value ? JSON.parse(value) : defaults;
      setPrefs(state.prefs);
      if (state.rows) void publish();
    }).catch(() => console.warn("Could not read reminder preferences"));
    return () => { current.current = undefined; };
  }, [id, publish]);

  useEffect(() => {
    if (!reminders || !id) return;
    const refresh = () => void activity().catch(() => {}); // Offline, keep the last successful sync.
    refresh();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => listener.remove();
  }, [id, activity, changes]);

  async function save(next: Preferences) {
    const state = current.current;
    if (!id || state?.owner !== id) return;
    await saveSecret(storageKey(id), JSON.stringify(next));
    if (current.current !== state) return;
    state.prefs = next;
    setPrefs(next);
    await publish();
  }
  return { activity, changed, prefs, save };
}
