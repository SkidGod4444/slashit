import { useRef, useState } from "react";
import { errorText } from "./api";
import { feel } from "./haptics";

/** Runs one request at a time, so a double tap does nothing twice, and keeps the error to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  async function run(task: () => Promise<unknown>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (problem) {
      feel.wrong();
      setError(errorText(problem));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}
