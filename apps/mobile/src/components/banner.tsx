import { formatRupees } from "@slashit/core";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeOutUp, SlideInUp, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { errorText } from "../lib/api";
import { tell } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { feel } from "../lib/haptics";
import { useNotices } from "../lib/notices";
import { useQuickSplits, withWhom } from "../lib/quick-split";
import { Glass } from "./glass";
import { Bell, Tick } from "./icons";
import { Press, SPRING } from "./motion";
import { SmallButton } from "./small-button";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { useColors } from "./theme";

const STAYS = 6000;
/** Long enough to decide about a friend request. */
const STAYS_WITH_BUTTONS = 15_000;

/** Tells about a split that is being saved, or else about a notice that came in while the app is open. */
export function Banner() {
  const router = useRouter();
  const path = usePathname();
  const colors = useColors();
  const { fresh, open, dismiss, answer } = useNotices();
  const { shown, retry, hide, drop } = useQuickSplits();
  const { draft, resume } = useDraft();

  // Another payment that is being filled in comes first.
  if (shown && !(shown.step === "check" && draft)) {
    const { step, text, paymentId } = shown;
    const { id, amountPaise } = shown.draft;
    const over = step === "saved" || step === "known";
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
      drop(id);
      router.dismissTo("/");
      if (over) return router.push({ pathname: "/payment/[id]", params: { id: paymentId! } });
      resume(shown.draft);
      router.push("/review");
    };
    return <Pane key={id} news={step} icon={step === "working" ? <Spinner size={28} /> : over ? <Tick color={colors.accent} /> : <Bell color={colors.accent} />} title={title} text={text} touch={step === "saved" ? "done" : step === "check" ? "wrong" : step === "working" ? null : "tap"} stays={step === "working" || step === "check"} onPress={go} onClose={() => (over ? drop(id) : hide(id))} />;
  }
  // The page with all of them shows it already.
  if (!fresh || path === "/notices") return null;
  const [yes, no] = fresh.requestId ? ["Accept", "Reject"] : ["Yes", "No"];
  const reply = (agrees: boolean) => {
    dismiss();
    answer(fresh, agrees).catch((problem) => tell("Your answer was not saved", errorText(problem)));
  };
  return (
    <Pane key={fresh.id} news={fresh.id} icon={<Bell color={colors.accent} />} title={fresh.title} text={fresh.text} touch="news" onPress={() => open(fresh)} onClose={dismiss}>
      {fresh.requestId || fresh.asks ? (
        <>
          <SmallButton label={yes!} name={`${yes}. ${fresh.title}`} filled onPress={() => reply(true)} />
          <SmallButton label={no!} name={`${no}. ${fresh.title}`} onPress={() => reply(false)} />
        </>
      ) : null}
    </Pane>
  );
}

type PaneProps = { /** Changes when there is something new to read in it. */ news: string; icon: ReactNode; title: string; text: string; /** How it feels when it shows. */ touch: "tap" | "done" | "wrong" | "news" | null; /** It does not go away by itself. */ stays?: boolean; /** Buttons to answer it with. */ children?: ReactNode; onPress: () => void; onClose: () => void };

/** Glass at the top of the screen. Tap it to open it, or push it up to close it. */
function Pane({ news, icon, title, text, touch, stays, children, onPress, onClose }: PaneProps) {
  const colors = useColors();
  const { top } = useSafeAreaInsets();
  const y = useSharedValue(0);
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
    .onUpdate((event) => y.set(Math.min(event.translationY, 12)))
    .onEnd((event) => {
      if (event.translationY < -24) scheduleOnRN(onClose);
      else y.set(withSpring(0, SPRING));
    });
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <GestureDetector gesture={push}>
      <Animated.View entering={SlideInUp.springify(460).dampingRatio(0.8)} exiting={FadeOutUp.duration(180)} style={[styles.place, { top: top + 8 }]}>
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
  buttons: { flexDirection: "row", gap: 10, paddingLeft: 62, paddingRight: 20, paddingBottom: 16 },
  icon: { width: 28, alignItems: "center" },
  words: { flex: 1, gap: 2 },
});
