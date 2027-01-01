import { isSetUp, type Me } from "@slashit/core";
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useDraft } from "../lib/draft";
import { useFirstScreen } from "../lib/first-screen";
import { formatDay } from "../lib/format";
import { feel } from "../lib/haptics";
import { useQuickSplits } from "../lib/quick-split";
import { heldRepayment } from "../lib/repayment";
import { loadSecret, saveSecret } from "../lib/storage";
import { RELEASES, untold, type Change, type Release } from "../lib/whats-new";
import { Action } from "./action";
import { Drawer } from "./drawer";
import { Glass } from "./glass";
import { IconBadge } from "./group-look";
import { Forward } from "./icons";
import { present, useCovered } from "./overlay";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const TOLD = "slashit.told";
const allTold = () => saveSecret(TOLD, String(RELEASES[0]!.id));
/** The opening is over by then, and someone who came for something else has gone on with it. */
const CALM = 2_000;

/** After an update, says once what changed. It waits for a calm moment on Home. To someone who has just signed up, nothing is new. */
export function TellWhatsNew({ me }: { me: Me }) {
  const home = usePathname() === "/";
  const loaded = useFirstScreen();
  const covered = useCovered();
  const { draft } = useDraft();
  const { shown, asks } = useQuickSplits();
  const joined = isSetUp(me);
  const calm = joined && home && loaded && !covered && !draft && !shown && !asks;
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!joined) void allTold().catch(() => {});
  }, [joined]);
  useEffect(() => {
    if (!calm || done) return;
    let late = false;
    const timer = setTimeout(async () => {
      const releases = await loadSecret(TOLD).then(untold).catch(() => []);
      if (late || heldRepayment(me.id)) return;
      setDone(true);
      if (!releases.length) return;
      // Kept first, so that it can never come back at each start.
      await allTold().then(() => present((close) => <Window releases={releases} onClose={close} />)).catch(() => {});
    }, CALM);
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [calm, done, me.id]);
  return null;
}

/** Everything that was told so far, with the change that was tapped in view. */
export const showWhatsNew = (picked?: Change) => present((close) => <Everything picked={picked} onClose={close} />);

const Tag = ({ kind }: Pick<Change, "kind">) => {
  const colors = useColors();
  const fresh = kind === "new";
  return (
    <View style={[styles.tag, { backgroundColor: fresh ? colors.accentSoft : colors.track }]}>
      <Text style={{ fontSize: 13, lineHeight: 17, fontWeight: "700", color: fresh ? colors.accent : colors.soft }}>{fresh ? "New" : "Fixed"}</Text>
    </View>
  );
};

/** The small window after an update. Each line opens its details, and closing them leads back here. */
function Window({ releases, onClose }: { releases: Release[]; onClose: () => void }) {
  const colors = useColors();
  const { height } = useWindowDimensions();
  return (
    <View pointerEvents="box-none" style={styles.middle}>
      <Animated.View entering={ZoomIn.springify(420).dampingRatio(0.72)} style={styles.width}>
        <Glass thick style={styles.panel}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            What's new
          </Text>
          <ScrollView bounces={false} style={{ maxHeight: height * 0.5 }}>
            {releases.flatMap(({ changes }) => changes).map((change) => (
              <Pressable
                key={change.title}
                accessibilityRole="button"
                accessibilityHint="Opens the details"
                onPress={() => {
                  feel.tap();
                  showWhatsNew(change);
                }}
                style={({ pressed }) => [styles.line, pressed && { backgroundColor: "rgba(232, 85, 0, 0.1)" }]}
              >
                <IconBadge icon={change.icon} size={46} />
                <View style={styles.words}>
                  <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: "600", color: colors.ink }}>{change.title}</Text>
                  <Tag kind={change.kind} />
                </View>
                <Forward color={colors.mine} />
              </Pressable>
            ))}
          </ScrollView>
          <Action label="Got it" onPress={onClose} />
        </Glass>
      </Animated.View>
    </View>
  );
}

function Everything({ picked, onClose }: { picked?: Change; onClose: () => void }) {
  const colors = useColors();
  const scroller = useRef<ScrollViewInstance>(null);
  return (
    <Drawer title="What's new" onClose={onClose} scroller={scroller}>
      {RELEASES.flatMap(({ id, date, changes }) => [
        <Text key={id} accessibilityRole="header" style={[styles.day, { color: colors.soft }]}>
          {formatDay(new Date(`${date}T12:00`))}
        </Text>,
        ...changes.map((change) => (
          <View
            key={`${id} ${change.title}`}
            onLayout={(event) => {
              if (change !== picked) return;
              const { y } = event.nativeEvent.layout;
              // The page knows how long it is only after this.
              requestAnimationFrame(() => scroller.current?.scrollTo({ y: y - 4, animated: false }));
            }}
            style={[sheet, styles.change, change === picked && { borderWidth: 2, borderColor: colors.brand }]}
          >
            <View style={styles.head}>
              <IconBadge icon={change.icon} size={52} />
              <View style={styles.words}>
                <Text accessibilityRole="header" style={{ fontSize: 20, lineHeight: 26, fontWeight: "700", color: colors.ink }}>
                  {change.title}
                </Text>
                <Tag kind={change.kind} />
              </View>
            </View>
            {change.text.map((part) => (
              <Text key={part} style={{ fontSize: 17, lineHeight: 25, color: colors.ink }}>
                {part}
              </Text>
            ))}
          </View>
        )),
      ])}
    </Drawer>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 24 },
  width: { width: "100%", maxWidth: 380 },
  panel: { gap: 14, padding: 20, borderRadius: 36 },
  title: { paddingHorizontal: 6, paddingTop: 6, fontSize: 23, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  line: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 6, paddingVertical: 10, borderRadius: 20 },
  words: { flex: 1, alignItems: "flex-start", gap: 5 },
  tag: { paddingHorizontal: 9, paddingVertical: 2, borderRadius: 11 },
  day: { paddingHorizontal: 8, paddingTop: 12, fontSize: 16, fontWeight: "600" },
  change: { gap: 12, padding: 20, borderRadius: 28 },
  head: { flexDirection: "row", alignItems: "center", gap: 14 },
});
