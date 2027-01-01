import { formatRupees, matchRepayment, niceName, readRepayment } from "@slashit/core";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Action } from "../components/action";
import { AmountGuesses } from "../components/amount-guesses";
import { LineBadge, PAGE_BADGE, StartBadge } from "../components/group-look";
import { Picture } from "../components/icons";
import { NoteField } from "../components/note-field";
import { SameNotice } from "../components/notice";
import { Message, Page } from "../components/screen";
import { Text } from "../components/text";
import { sheet, useColors } from "../components/theme";
import { HowTheyPay, useWho, Who } from "../components/who";
import { api, RequestError } from "../lib/api";
import { STATUS_WARNINGS, toReading, useDraft, type Draft } from "../lib/draft";
import { formatDay } from "../lib/format";
import { feel } from "../lib/haptics";
import { hasSharedImage, takeSharedImage } from "../lib/incoming-share";
import { useQuickSplits } from "../lib/quick-split";
import { useSame } from "../lib/same";
import { sendReceipt } from "../lib/receipts";
import { sayWhatItWas } from "../lib/sent-to";
import { useSession } from "../lib/session";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

/** Above what is said about a picture. */
function PictureBadge() {
  const colors = useColors();
  return (
    <LineBadge size={PAGE_BADGE}>
      <Picture color={colors.onAccent} />
    </LineBadge>
  );
}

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
  if (current?.imageUri) return <Choose key={current.id} draft={current} onLeave={setLeaving} onHandOver={() => (handedOver.current = true)} />;
  return (
    <Message picture={<PictureBadge />} title="No image came through" text="Share the screenshot again.">
      <Action label="Go to home" onPress={() => router.dismissTo("/")} />
    </Message>
  );
}

/** Whether the screenshot is of paying back all of what is open with a friend. It stays on the phone until that is answered. */
function useReceipt(draft: Draft) {
  const { reading, seen } = draft;
  const receipt = useMemo(() => (reading || !seen ? null : readRepayment(seen)), [reading, seen]);
  const [split, setSplit] = useState(false);
  const { data, error, reload } = useLoad(async () => {
    if (!receipt) return null;
    try {
      return { receipt, options: await api.repaymentOptions(receipt) };
    } catch (problem) {
      // A server from before repayment receipts still supports ordinary splits.
      if (problem instanceof RequestError && problem.code === "not_found") return { receipt, options: null };
      throw problem;
    }
  }, receipt?.upiRef);
  const known = data?.receipt === receipt ? data?.options : undefined;
  const open = receipt && !split;
  return {
    /** Nothing may be split before it is known. */
    waiting: reading || Boolean(open && known === undefined),
    failed: open && known === undefined ? error : undefined,
    used: Boolean(open && known?.used),
    repaid: open && known ? { receipt, match: matchRepayment(receipt, known.choices) } : null,
    reload,
    splitInstead: () => setSplit(true),
  };
}

/** What a screenshot of paying someone back asks, or null when it is one to split. */
function Receipt({ failed, used, repaid, reload, splitInstead, draft, onLeave }: ReturnType<typeof useReceipt> & { draft: Draft; onLeave: (draft: Draft) => void }) {
  const router = useRouter();
  const { me } = useSession();
  const { take } = useDraft();
  const { busy, error, run } = useAction();
  if (failed)
    return (
      <Message close title="Could not check the balance" text={failed}>
        <Action label="Try again" onPress={reload} />
        <Action variant="text" label="Split instead" onPress={splitInstead} />
      </Message>
    );
  if (used)
    return (
      <Message close picture={<PictureBadge />} title="Receipt already used" text="You already used this receipt for a repayment.">
        <Action label="Go to home" onPress={() => router.dismissTo("/")} />
      </Message>
    );
  if (!repaid?.match) return null;
  const { receipt, match } = repaid;
  const amount = formatRupees(receipt.amountPaise);
  const confirm = () =>
    run(async () => {
      try {
        await api.repay(match.key, { ...receipt, shareIds: match.shareIds, reading: toReading(draft, true) });
      } catch (problem) {
        if (problem instanceof RequestError && (problem.code === "balance_changed" || problem.code === "repaid")) await reload();
        throw problem;
      }
      const mine = take();
      if (mine) onLeave(mine);
      if (mine?.imageUri && me) sendReceipt({ userId: me.id, upiRef: receipt.upiRef, uri: mine.imageUri });
      feel.done();
      router.replace({ pathname: "/friend/[key]", params: { key: match.key } });
    });
  return (
    <Message close bar="Repayment" picture={<StartBadge icon="swap" size={PAGE_BADGE} />} title={receipt.received ? `Received ${amount} from ${match.name}?` : `Paid ${match.name} back ${amount}?`} text={error ?? `${match.covers === "loan" ? "This pays the loan back" : match.covers === "bills" ? "This covers everything but the loan" : "This covers the full balance"}. ${match.name} will be asked to confirm.\n\nSlashIt saves and learns from the screenshot. Friends can't see it.`}>
      <Action label={busy ? "Saving" : "Mark as paid"} disabled={busy} onPress={confirm} />
      <Action variant="text" label="Split instead" disabled={busy} onPress={splitInstead} />
    </Message>
  );
}

function Choose({ draft, onLeave, onHandOver }: { draft: Draft; onLeave: (draft: Draft) => void; onHandOver: () => void }) {
  const router = useRouter();
  const colors = useColors();
  const { update, take } = useDraft();
  const { start, hold } = useQuickSplits();
  const { busy, error, run } = useAction();
  const same = useSame(draft);
  const receipt = useReceipt(draft);
  /** There is no doubt that it is saved, so all that is left is to open it. */
  const saved = same?.certain && !same.by;
  const who = useWho(draft);
  const { group } = who;
  const count = who.chosen.length;
  const split = who.equal;
  // Saved without another look only when the reading leaves no doubt.
  const quick = draft.reading || split !== null;

  const splitNow = () =>
    run(async () => {
      // Who is in the group is looked up when it is saved, so nobody is left out who joins until then.
      const picked: Draft = { ...draft, group: group && { id: group.id, name: group.name }, given: who.given, split: { payerIncluded: draft.split.payerIncluded, custom: false, friends: group ? [] : draft.split.friends } };
      const said = await sayWhatItWas(picked, who.chosen, hold);
      const mine = take();
      if (!mine) return;
      onLeave(mine);
      start(said);
      router.dismissTo("/");
    });
  /** Goes on to type what each one pays. Without a date in the screenshot it was paid today, as in a split without a look at it. */
  const amounts = () =>
    run(async () => {
      update({ ...(await who.amounts()), paidAt: draft.paidAt ?? new Date() });
      onHandOver();
      // Back leads to the details then.
      router.replace("/review");
      router.push("/split");
    });
  const checkFirst = () =>
    run(async () => {
      update(await who.split());
      onHandOver();
      router.replace("/review");
    });

  // Asked from here, so that whoever was picked in the meantime is still picked when it is split after all.
  if (receipt.failed || receipt.used || receipt.repaid?.match) return <Receipt {...receipt} draft={draft} onLeave={onLeave} />;
  return (
    <Page
      close
      title="Split payment"
      footer={
        saved ? null : (
          <>
            {split && !receipt.waiting ? <HowTheyPay who={who} draft={draft} onAmounts={amounts} /> : null}
            <Action
              label={!count ? (who.way === "group" ? "Choose a group" : "Choose friends") : receipt.waiting ? "Checking the screenshot" : !quick ? "Continue" : draft.amountPaise ? `${who.given ? "Save" : "Split"} ${formatRupees(draft.amountPaise)}` : who.given ? "Save" : "Split"}
              disabled={busy || receipt.waiting || !count}
              onPress={quick ? splitNow : checkFirst}
            />
            {quick ? <Action variant="text" label="Check details first" disabled={busy || receipt.waiting} onPress={checkFirst} /> : null}
          </>
        )
      }
    >
      <View style={{ gap: 9 }}>
        <Shot draft={draft} />
        {same ? <SameNotice same={same} /> : null}
        {saved ? null : <Text style={{ paddingHorizontal: 8, fontSize: 14, lineHeight: 20, color: colors.soft }}>SlashIt saves and learns from it. Friends can't see it.</Text>}
      </View>
      {draft.amountGuesses.length && !saved ? <AmountGuesses guesses={draft.amountGuesses} value={draft.amountPaise} onPick={(amountPaise) => update({ amountPaise })} /> : null}
      {saved ? null : (
        <>
          <NoteField value={draft.note} onChange={(note) => update({ note })} />
          <Who who={who} error={error} />
        </>
      )}
    </Page>
  );
}

/** The screenshot, and what could be read from it so far. */
function Shot({ draft }: { draft: Draft }) {
  const colors = useColors();
  const { reading, amountPaise, payee, paidAt, status } = draft;
  const warning = status ? STATUS_WARNINGS[status] : undefined;
  const guesses = draft.amountGuesses.length > 0;
  const details = [payee && `To ${niceName(payee)}`, paidAt && formatDay(paidAt)].filter(Boolean).join(", ");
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
  shot: { flexDirection: "row", alignItems: "center", gap: 16, padding: 12, borderRadius: 28 },
  thumb: { width: 60, height: 80, borderRadius: 16, borderWidth: 1 },
  words: { flex: 1, gap: 4 },
  amount: { fontSize: 34, lineHeight: 41, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.8 },
});
