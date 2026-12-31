import { formatRupees, splitEqually } from "@slashit/core";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { feel } from "../lib/haptics";
import { Glass } from "./glass";
import { Down, Forward, Tick } from "./icons";
import { Press } from "./motion";
import { present } from "./overlay";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

type HowProps = {
  total: number;
  /** The names of the friends in it. */
  names: string[];
  /** I pay a part too. */
  withMe: boolean;
  /** What each one pays is typed in. */
  custom: boolean;
  /** All of it was money for a friend, which only one alone can get. */
  given: boolean;
  onPick: (withMe: boolean) => void;
  onGiven: () => void;
  /** Goes on to type what each one pays. */
  onAmounts: () => void;
};

const alone = (names: string[], withMe: boolean) => !withMe && names.length === 1;
/** "₹305 each" */
const each = (total: number, names: string[], withMe: boolean) =>
  alone(names, withMe) ? `${names[0]} pays all ${formatRupees(total)}` : `${formatRupees(splitEqually(total, names.length, withMe).friendPaise.at(-1)!)} each`;

/** How a payment is split, right above the button that makes it so. Tapping it opens the other ways. */
export function How(props: HowProps) {
  const colors = useColors();
  const { total, names, withMe, custom, given } = props;
  const text = given ? `Gave ${names[0]} ${formatRupees(total)}` : custom ? "Different amounts" : `${each(total, names, withMe)}${alone(names, withMe) ? "" : withMe ? ", with you" : ", without you"}`;
  const open = () => {
    feel.tap();
    present((close) => <Ways {...props} onPick={(withMe) => (close(), props.onPick(withMe))} onGiven={() => (close(), props.onGiven())} onAmounts={() => (close(), props.onAmounts())} />);
  };
  return (
    <Press accessibilityLabel={`${text}. Change how it is split`} onPress={open} style={[sheet, styles.pill]}>
      <Text accessibilityLiveRegion="polite" style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}>
        {text}
      </Text>
      <Down color={colors.accent} />
    </Press>
  );
}

function Ways({ total, names, withMe, custom, given, onPick, onGiven, onAmounts }: HowProps) {
  const colors = useColors();
  const way = (title: string, text: string, picked: boolean, onPress: () => void, opens?: boolean) => (
    <Pressable
      accessibilityRole={opens ? "button" : "radio"}
      accessibilityState={opens ? undefined : { checked: picked }}
      onPress={() => {
        feel.tick();
        onPress();
      }}
      style={({ pressed }) => [styles.way, { borderColor: picked ? colors.brand : colors.line, backgroundColor: pressed ? "rgba(232, 85, 0, 0.1)" : colors.card }]}
    >
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: "700", color: colors.ink }}>{title}</Text>
        <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{text}</Text>
      </View>
      {opens ? <Forward color={colors.accent} /> : picked ? <View style={[styles.tick, { backgroundColor: colors.brand }]}><Tick color={colors.onAccent} /></View> : null}
    </Pressable>
  );
  return (
    <View pointerEvents="box-none" style={styles.middle}>
      <Animated.View entering={ZoomIn.springify(420).dampingRatio(0.72)} style={styles.width}>
        <Glass thick style={styles.panel}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            Who pays what?
          </Text>
          {way("Equally, with me", each(total, names, true), withMe && !custom && !given, () => onPick(true))}
          {way(alone(names, false) ? `Only ${names[0]}` : "Equally, without me", each(total, names, false), !withMe && !custom && !given, () => onPick(false))}
          {names.length === 1 ? way(`Gave ${names[0]} money`, "Not a bill. It is used for bills later", given, onGiven) : null}
          {way("Different amounts", "Type what each one pays", custom && !given, onAmounts, true)}
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: "center", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 20, paddingRight: 16, borderRadius: 22 },
  middle: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 24 },
  width: { width: "100%", maxWidth: 380 },
  panel: { gap: 10, padding: 20, borderRadius: 36 },
  title: { paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4, fontSize: 23, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  way: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 22, borderWidth: 1.5, borderCurve: "continuous" },
  tick: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
});
