import { formatRupees, matchRepayment, readRepayment, splitUnchecked, type RepaymentReceipt } from "@slashit/core";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Action } from "../components/action";
import { AmountGuesses } from "../components/amount-guesses";
import { Message, Page } from "../components/screen";
import { Text } from "../components/text";
import { sheet, useColors } from "../components/theme";
import { BillOrGiven, Each, useWho, Who } from "../components/who";
import { api, RequestError } from "../lib/api";
import { STATUS_WARNINGS, useDraft, type Draft } from "../lib/draft";
import { formatDay } from "../lib/format";
import { hasSharedImage, takeSharedImage } from "../lib/incoming-share";
import { useQuickSplits } from "../lib/quick-split";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

/** Opens when another app shares a screenshot. It asks who to split with, while the screenshot is being read. */
export default function HandleShare() {
  const router = useRouter();
  const { draft, startFromImage, finish } = useDraft();
  const [looked, setLooked] = useState(false);
  const taking = useRef(false);
  /** What to keep showing while the screen closes, once the draft has been handed to the split. */
  const [leaving, setLeaving] = useState<Draft | null>(null);
  /** Review goes on with the draft, so it must stay when this screen closes. */
  const handedOver = useRef(false);

  async function take(first: boolean) {
    if (taking.current || !(first || hasSharedImage())) return;
    taking.current = true;
    const uri = await takeSharedImage().catch(() => null);
    taking.current = false;
    if (uri) void startFromImage(uri);
    setLooked(true);
  }
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      void latest.current(!opened.current);
      opened.current = true;
      // The next screenshot can be shared while this one is still open.
      const listener = AppState.addEventListener("change", (state) => state === "active" && void latest.current(false));
      return () => listener.remove();
    }, []),
  );
  useEffect(
    () => () => {
      if (!handedOver.current) finish();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the screen closes
    [],
  );

  if (!looked) return <Message busy />;
  const current = draft ?? leaving;
  if (current?.imageUri) {
    const choose = <Choose key={current.id} draft={current} onLeave={setLeaving} onHandOver={() => (handedOver.current = true)} />;
    const receipt = current.seen && readRepayment(current.seen);
    return receipt ? <CheckReceipt key={current.id} receipt={receipt}>{choose}</CheckReceipt> : choose;
  }
  return (
    <Message title="No image came through" text="Share the screenshot again.">
      <Action label="Go to home" onPress={() => router.dismissTo("/")} />
    </Message>
  );
}

/** Keep the screenshot in the draft until the user chooses. A repayment never uploads it. */
function CheckReceipt({ receipt, children }: { receipt: RepaymentReceipt; children: React.ReactNode }) {
  const router = useRouter();
  const [split, setSplit] = useState(false);
  const { busy, error, run } = useAction();
  const lookup = useLoad(async () => {
    try {
      return await api.repaymentOptions(receipt);
    } catch (problem) {
      // A server from before repayment receipts still supports ordinary splits.
      if (problem instanceof RequestError && problem.code === "not_found") return null;
      throw problem;
    }
  });
  if (split) return children;
  if (lookup.data === undefined) {
    if (!lookup.error) return <Message close busy title="Checking the balance" />;
    return (
      <Message close title="Could not check the balance" text={lookup.error}>
        <Action label="Try again" onPress={lookup.reload} />
        <Action variant="text" label="Split instead" onPress={() => setSplit(true)} />
      </Message>
    );
  }
  if (lookup.data?.used) return (
    <Message close title="Receipt already used" text="You already used this receipt for a repayment.">
      <Action label="Go to home" onPress={() => router.dismissTo("/")} />
    </Message>
  );
  const match = lookup.data && matchRepayment(receipt, lookup.data.choices);
  if (!match) return children;
  const amount = formatRupees(receipt.amountPaise);
  const question = receipt.received ? `Received ${amount} from ${match.name}?` : `Paid ${match.name} back ${amount}?`;
  const confirm = () => run(async () => {
    try {
      await api.repay(match.key, { ...receipt, shareIds: match.shareIds });
    } catch (problem) {
      if (problem instanceof RequestError && (problem.code === "balance_changed" || problem.code === "repaid")) await lookup.reload();
      throw problem;
    }
    router.replace({ pathname: "/friend/[key]", params: { key: match.key } });
  });
  return (
    <Message close bar="Repayment" title={question} text={error ?? `This covers the full balance. ${match.name} will be asked to confirm.`}>
      <Action label={busy ? "Saving" : "Mark as paid"} disabled={busy} onPress={confirm} />
      <Action variant="text" label="Split instead" disabled={busy} onPress={() => setSplit(true)} />
    </Message>
  );
}

function Choose({ draft, onLeave, onHandOver }: { draft: Draft; onLeave: (draft: Draft) => void; onHandOver: () => void }) {
  const router = useRouter();
  const colors = useColors();
  const { update, take } = useDraft();
  const { start } = useQuickSplits();
  const { busy, error, run } = useAction();
  const who = useWho(draft);
  const { group } = who;
  const count = who.chosen.length;
  const split = splitUnchecked(draft, count, !who.given);
  // Wait for the receipt check before handing anything to the background split queue.
  const quick = draft.reading || split !== null;

  function splitNow() {
    const mine = take();
    if (!mine) return;
    onLeave(mine);
    // Who is in the group is looked up when it is saved, so nobody is left out who joins until then.
    start({ ...mine, group: group && { id: group.id, name: group.name }, given: who.given, split: { payerIncluded: true, custom: false, friends: group ? [] : mine.split.friends } });
    router.dismissTo("/");
  }
  const checkFirst = () =>
    run(async () => {
      update(await who.split());
      onHandOver();
      router.replace("/review");
    });

  return (
    <Page
      close
      title="Split payment"
      footer={
        <>
          {who.canGive ? <BillOrGiven given={who.given} /> : null}
          {split && count ? <Each paise={split.friendPaise[0]!} givenTo={who.given ? who.chosen[0]!.name : undefined} /> : null}
          <Action
            label={!count ? (who.way === "group" ? "Choose a group" : "Choose friends") : !quick ? "Continue" : draft.amountPaise ? `${who.given ? "Save" : "Split"} ${formatRupees(draft.amountPaise)}` : who.given ? "Save" : "Split"}
            disabled={busy || draft.reading || !count}
            onPress={quick ? splitNow : checkFirst}
          />
          {quick ? <Action variant="text" label="Check details first" disabled={busy || draft.reading} onPress={checkFirst} /> : null}
        </>
      }
    >
      <View style={{ gap: 9 }}>
        <Shot draft={draft} />
        <Text style={{ paddingHorizontal: 8, fontSize: 14, lineHeight: 20, color: colors.soft }}>When you split, SlashIt saves the screenshot to learn from it. Friends can't see it.</Text>
      </View>
      {draft.amountGuesses.length ? <AmountGuesses guesses={draft.amountGuesses} value={draft.amountPaise} onPick={(amountPaise) => update({ amountPaise })} /> : null}
      <Who who={who} error={error} />
    </Page>
  );
}

/** The screenshot, and what could be read from it so far. */
function Shot({ draft }: { draft: Draft }) {
  const colors = useColors();
  const { reading, amountPaise, payee, paidAt, status } = draft;
  const warning = status ? STATUS_WARNINGS[status] : undefined;
  const guesses = draft.amountGuesses.length > 0;
  const details = [payee && `To ${payee}`, paidAt && formatDay(paidAt)].filter(Boolean).join(", ");
  return (
    <View style={[sheet, styles.shot]}>
      <Image source={draft.imageUri} contentFit="cover" contentPosition="top" accessibilityLabel="The shared screenshot" style={[styles.thumb, { borderColor: colors.line }]} />
      <View accessibilityLiveRegion="polite" style={styles.words}>
        {reading ? (
          <Text style={{ fontSize: 17, color: colors.soft }}>Reading the screenshot</Text>
        ) : (
          <>
            <Text numberOfLines={1} adjustsFontSizeToFit style={amountPaise ? [styles.amount, { color: colors.ink }] : { fontSize: 19, fontWeight: "700", color: colors.ink }}>
              {amountPaise ? formatRupees(amountPaise) : guesses ? "How much was it?" : "Amount not found"}
            </Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: warning ? colors.alert : colors.soft }}>{warning ?? (amountPaise ? details : guesses ? "Tap the right one." : "Choose who, then type it in.")}</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shot: { flexDirection: "row", alignItems: "center", gap: 18, padding: 14, borderRadius: 30 },
  thumb: { width: 84, height: 112, borderRadius: 18, borderWidth: 1 },
  words: { flex: 1, gap: 4 },
  amount: { fontSize: 38, lineHeight: 46, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.8 },
});
