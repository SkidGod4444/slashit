import { formatRupees, splitUnchecked } from "@slashit/core";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeOutUp, makeMutable, SlideInUp, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { errorText } from "../lib/api";
import { tell } from "../lib/dialogs";
import { useDraft, type Draft } from "../lib/draft";
import { feel } from "../lib/haptics";
import { answersOf } from "../lib/loans";
import { useNotices } from "../lib/notices";
import { useQuickSplits, withWhom, type QuickSplit } from "../lib/quick-split";
import { isSame } from "../lib/same";
import { sayWhatItWas, unclear } from "../lib/sent-to";
import { Glass } from "./glass";
import { Bell, Tick } from "./icons";
import { Press, SPRING } from "./motion";
import { SmallButton } from "./small-button";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { useColors } from "./theme";
import { useBarHeight } from "./title-bar";

const STAYS = 6000;
/** Long enough to answer. After that a question waits on Home. */
const STAYS_WITH_BUTTONS = 15_000;

/** How much of Home a waiting question takes up. */
const taken = makeMutable(0);
/** Moves the page down by as much, so that nothing lies under the question and is pressed by mistake. */
export function RoomForQuestion() {
  const room = useAnimatedStyle(() => ({ height: Math.max(0, taken.get()) }));
  return <Animated.View style={room} />;
}

const peopleOf = (draft: Draft) => draft.split.friends.map((friend) => friend.person);
/** Only one answer is missing: whether it was a bill, or whether it is the same as another payment. It goes on right after that. */
function isOneAnswerShort({ step, draft, same, byHand }: QuickSplit): boolean {
  if (step !== "check") return false;
  const people = peopleOf(draft);
  return Boolean(same) || ((byHand || splitUnchecked(draft, people.length, draft.split.payerIncluded) !== null) && unclear(draft, people) !== null);
}

/**
 * Tells about a split that is being saved, or else about a notice that came in while the app is open. A question waits on Home
 * until it is answered, also after the app was closed. On other pages it can be pushed away, because it covers their back button.
 */
export function Banner() {
  const router = useRouter();
  const path = usePathname();
  const colors = useColors();
  const home = path === "/";
  const { data, fresh, open, dismiss, answer } = useNotices();
  const { shown: told, asks, retry, skip, hide, drop, hold, release } = useQuickSplits();
  const { draft, resume } = useDraft();
  /** Answered here, and on their way to the server. */
  const [sent, setSent] = useState<string[]>([]);

  const popUp = useRef(false);
  async function sayIt({ draft, same, byHand }: QuickSplit) {
    if (popUp.current) return;
    popUp.current = true;
    try {
      if (same && (await isSame(same))) return skip(draft.id);
      const said = same ? { ...draft, sure: true } : await sayWhatItWas(draft, peopleOf(draft));
      if (!byHand) return retry(draft.id, said);
      hold(said, "It is not saved yet. Tap to go on with it.", { byHand });
      resume(said);
      router.push("/review");
    } finally {
      popUp.current = false;
    }
  }
  const filling = useRef<string | null>(null);
  useEffect(() => {
    const left = filling.current === draft?.id ? null : filling.current;
    filling.current = draft?.id ?? null;
    if (left) release(left);
    // The question opens by itself on Home, so it is also there again after the app was closed.
    if (home && !draft && asks && asks.draft.id !== left && isOneAnswerShort(asks)) void sayIt(asks);
  });

  const shown = told ?? (home ? asks : null);
  // Another payment that is being filled in comes first.
  if (shown && !(shown.step === "check" && draft)) {
    const { step, text, paymentId } = shown;
    const { id, amountPaise } = shown.draft;
    const over = step === "saved" || step === "known";
    const asking = step === "check";
    const title = {
      working: `${shown.draft.given ? "Saving for" : "Splitting with"} ${withWhom(shown.draft)}`,
      waiting: shown.made ? "Saved" : "Not saved yet",
      check: "Check this payment",
      saved: `${formatRupees(amountPaise ?? 0)} ${shown.draft.given ? "given to" : "split with"} ${withWhom(shown.draft)}`,
      known: "Already in SlashIt",
    }[step];
    const go = () => {
      if (step === "working") return;
      if (step === "waiting") return retry(id);
      if (isOneAnswerShort(shown)) return void sayIt(shown);
      if (over) drop(id);
      router.dismissTo("/");
      if (over) return router.push({ pathname: "/payment/[id]", params: { id: paymentId! } });
      // It is kept until it is saved, or left on purpose.
      hold(shown.draft, text, { same: shown.same, byHand: shown.byHand });
      resume(shown.draft);
      router.push("/review");
    };
    return <Pane key={id} news={step} icon={step === "working" ? <Spinner size={36} /> : over ? <Tick color={colors.accent} /> : <Bell color={colors.accent} />} title={title} text={text} touch={step === "saved" ? "done" : asking ? "wrong" : step === "working" ? null : "tap"} stays={step === "working" || asking} locked={asking && home} onPress={go} onClose={() => (over ? drop(id) : hide(id))} />;
  }
  // The page with all of them shows it already.
  if (path === "/notices") return null;
  const questions = data?.list.filter((notice) => (notice.requestId || notice.asks || notice.monthly) && !sent.includes(notice.id)) ?? [];
  const asked = questions.find((notice) => notice.id === fresh?.id) ?? (fresh ? null : home ? questions[0] : null);
  const notice = asked ?? (fresh && !sent.includes(fresh.id) ? fresh : null);
  // The page of the payment or of the loan asks the same.
  if (!notice || (asked?.paymentId && path === `/payment/${asked.paymentId}`) || (asked?.loan && path === `/loan/${asked.loan.id}`)) return null;
  const [yes, no] = answersOf(notice);
  const reply = (agrees: boolean) => {
    dismiss();
    setSent((old) => [...old, notice.id]);
    answer(notice, agrees)
      // A yes to lending leads on to sending it.
      .then(({ next }) => agrees && next && "loanId" in next && router.push({ pathname: "/loan/[id]", params: { id: next.loanId } }))
      .catch((problem) => tell("Your answer was not saved", errorText(problem)))
      .finally(() => setSent((old) => old.filter((id) => id !== notice.id)));
  };
  const more = questions.length - 1;
  return (
    <Pane key={notice.id} news={notice.id} icon={<Bell color={colors.accent} />} title={notice.title} text={notice.text} touch={fresh ? "news" : null} stays={!!asked && home} locked={!!asked && home} onPress={() => open(notice)} onClose={dismiss}>
      {asked ? (
        <>
          {notice.monthly ? (
            <SmallButton label="Open bill" name={`Open bill. ${notice.title}`} filled onPress={() => open(notice)} />
          ) : (
            <>
              <SmallButton label={yes} name={`${yes}. ${notice.title}`} filled onPress={() => reply(true)} />
              <SmallButton label={no} name={`${no}. ${notice.title}`} onPress={() => reply(false)} />
            </>
          )}
          {home && more ? (
            <Press accessibilityLabel={`${more} more questions`} hitSlop={12} onPress={() => router.push("/notices")} style={styles.more}>
              <Text style={{ fontSize: 15, fontWeight: "600", color: colors.accent }}>{`${more} more`}</Text>
            </Press>
          ) : null}
        </>
      ) : null}
    </Pane>
  );
}

type PaneProps = { /** Changes when there is something new to read in it. */ news: string; icon: ReactNode; title: string; text: string; /** How it feels when it shows. */ touch: "tap" | "done" | "wrong" | "news" | null; /** It does not go away by itself. */ stays?: boolean; /** It cannot be pushed away either, only answered. */ locked?: boolean; /** Buttons to answer it with. */ children?: ReactNode; onPress: () => void; onClose: () => void };

/** Glass at the top of the screen. Tap it to open it, or push it up to close it. One that is locked springs back. */
function Pane({ news, icon, title, text, touch, stays, locked, children, onPress, onClose }: PaneProps) {
  const colors = useColors();
  const { top } = useSafeAreaInsets();
  const bar = useBarHeight();
  const y = useSharedValue(0);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!locked || !height) return;
    taken.set(withSpring(height + 12, SPRING));
    return () => taken.set(withSpring(0, SPRING));
  }, [locked, height]);
  const buttons = Boolean(children);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    y.set(0);
    if (touch) feel[touch]();
    if (stays) return;
    const timer = setTimeout(() => close.current(), buttons ? STAYS_WITH_BUTTONS : STAYS);
    return () => clearTimeout(timer);
  }, [news, touch, stays, buttons, y]);
  const push = Gesture.Pan()
    .activeOffsetY([-8, 8])
    .onUpdate((event) => y.set(locked ? Math.max(-12, Math.min(event.translationY / 6, 12)) : Math.min(event.translationY, 12)))
    .onEnd((event) => {
      if (!locked && event.translationY < -24) scheduleOnRN(onClose);
      else y.set(withSpring(0, SPRING));
    });
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <GestureDetector gesture={push}>
      <Animated.View entering={SlideInUp.springify(460).dampingRatio(0.8)} exiting={FadeOutUp.duration(180)} onLayout={(event) => setHeight(event.nativeEvent.layout.height)} style={[styles.place, { top: locked ? bar + 8 : top + 8 }]}>
        <Animated.View style={move}>
          <Glass thick style={styles.pane}>
            <Press accessibilityLiveRegion="assertive" accessibilityLabel={`${title}. ${text}`} onPress={onPress} style={styles.row}>
              <View style={styles.icon}>{icon}</View>
              <View style={styles.words}>
                <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}>
                  {title}
                </Text>
                <Text numberOfLines={3} style={{ fontSize: 14, lineHeight: 19, color: colors.ink }}>
                  {text}
                </Text>
              </View>
            </Press>
            {buttons ? <View style={styles.buttons}>{children}</View> : null}
          </Glass>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 12, right: 12 },
  pane: { borderRadius: 30 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 14 },
  more: { marginLeft: "auto", justifyContent: "center" },
  buttons: { flexDirection: "row", gap: 10, paddingLeft: 62, paddingRight: 20, paddingBottom: 16 },
  icon: { width: 36, alignItems: "center" },
  words: { flex: 1, gap: 2 },
});
