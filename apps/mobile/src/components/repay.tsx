import { formatRupees, QR_MOST_PAISE, upiNote } from "@slashit/core";
import * as Clipboard from "expo-clipboard";
import { AppState, Share } from "react-native";
import { handoff, type PhoneApp } from "../../modules/handoff";
import { ask, tell } from "../lib/dialogs";
import { feel } from "../lib/haptics";
import { keepApp, lastApp, payers, SCANNERS, wayInto } from "../lib/pay";
import { confirmRepayment, holdRepayment, isPassing, type Repaid, type Repayment } from "../lib/repayment";
import { useMe } from "../lib/session";
import { useAction } from "../lib/use-action";
import { Action } from "./action";
import { pickApp } from "./app-sheet";
import { didItGoThrough, setAsking } from "./ask-repaid";
import { useDrawing } from "./drawn";
import { PayCode } from "./pay-code";
import { Text } from "./text";
import { useColors } from "./theme";

type Props = { to: { name: string; upiId: string | null }; paise: number; /** What it is for, which goes into the payment's note. */ titles: string[]; /** It is their money, kept for bills. It can go back, but nobody has to pay it. */ kept?: boolean; what: Repaid; /** They say that it went through, and it is saved. */ onPaid: () => Promise<void> };

/** Pays someone back, or sends what they want to borrow, in one of the phone's UPI apps, with a QR code that has everything in it. The app that worked last time is taken again. */
export function Repay({ to: { name, upiId }, paise, titles, kept, what, onPaid }: Props) {
  const { id: userId } = useMe();
  const { busy, error, run } = useAction();
  const colors = useColors();
  const { draw, picture } = useDrawing();
  const amount = formatRupees(paise);
  const lends = "loan" in what;

  /** Hands the payment to the app. False when they want another one. Just before that, it is written down that there is something to ask. */
  async function handOver(app: PhoneApp, id: string, code: () => Promise<string>, hold: () => void): Promise<boolean> {
    if (wayInto(app.id, paise) === "shared") {
      const picture = await code();
      hold();
      await handoff!.send(app.id, null, picture, null);
      return true;
    }
    const drawn = wayInto(app.id, paise) === "gallery" ? await code() : undefined;
    const saved = drawn !== undefined && (await handoff!.saveToGallery(drawn, `Pay ${name} ${amount}`));
    if (!saved) await Clipboard.setStringAsync(id);
    const scanner = saved ? SCANNERS[app.id] : undefined;
    const answer = saved
      ? await ask(`Pick this in ${app.name}`, scanner ? `Tap ${scanner.button}. It's your newest picture.` : "Tap Scan, then the gallery. It's your newest picture.", `Open ${app.name}`, { no: "Other app", picture: drawn })
      : await ask("UPI ID copied", `Paste it in ${app.name} and type ${amount}.${paise > QR_MOST_PAISE ? ` QR pictures work only up to ${formatRupees(QR_MOST_PAISE)}.` : ""}`, `Open ${app.name}`, { no: "Other app" });
    if (answer) {
      hold();
      await handoff!.open(app.id, scanner?.link ?? null);
    }
    return answer;
  }

  const start = () =>
    run(async () => {
      if (!upiId) return tell("No UPI ID yet", `Pay ${name} where you usually do, then ${lends ? "say that you sent it" : "mark it as paid"}.`);
      const code = () => draw((onDrawn) => <PayCode to={{ name, upiId, paise, note: upiNote(titles) }} onDrawn={onDrawn} />);
      const apps = await payers();
      if (!apps) return void (await Share.share({ url: await code() }));
      const copy = async () => {
        await Clipboard.setStringAsync(upiId);
        feel.done();
        tell("UPI ID copied", upiId);
      };
      if (!apps.length) return copy();
      const last = await lastApp();
      let app = apps.find((one) => one.id === last) ?? null;
      for (;;) {
        app ??= await pickApp(`Pay ${amount} with`, apps, { label: "Copy UPI ID", onPress: () => void copy() });
        if (!app) return;
        const back = returned();
        const repayment: Repayment = { userId, app: app.id, name, paise, what };
        setAsking(true);
        try {
          const opened = await handOver(app, upiId, code, () => holdRepayment(repayment)).catch(() => null);
          if (opened) {
            await back.wait;
            // A UPI app does not tell anyone else for certain whether a payment went through.
            if (!(await didItGoThrough(repayment))) return;
            const waits = await confirmRepayment(repayment).then(() => false, (problem) => {
              if (isPassing(problem)) return true;
              throw problem;
            });
            // They have paid, so nothing here may look as if they should do it again.
            if (waits) return tell("No internet", lends ? "It's saved as soon as you're online." : "It's marked as paid as soon as you're online.");
            feel.done();
            return await onPaid();
          }
          holdRepayment(null);
          if (opened === null) return keepApp(null), tell(`${app.name} did not open`, "Try another app.");
        } finally {
          back.stop();
          setAsking(false);
        }
        app = null;
      }
    });
  return (
    <>
      {picture}
      {error ? <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, textAlign: "center", color: colors.alert }}>{error}</Text> : null}
      {kept ? <Action variant="text" label={`Give back ${amount}`} disabled={busy} onPress={start} /> : <Action label={`${lends ? "Send" : "Repay"} ${amount}`} disabled={busy} onPress={start} />}
    </>
  );
}

/** Waits until this app is in front again after another one was opened. */
function returned() {
  let left = false;
  let stop = () => {};
  const wait = new Promise<void>((resolve) => {
    const watch = AppState.addEventListener("change", (state) => {
      if (state !== "active") left = true;
      else if (left) {
        stop();
        resolve();
      }
    });
    stop = () => watch.remove();
  });
  return { wait, stop: () => stop() };
}
