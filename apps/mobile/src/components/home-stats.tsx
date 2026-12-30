import { monthStart, type Friend } from "@slashit/core";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { monthName, roundRupees, shortMonth } from "../lib/format";
import { feel } from "../lib/haptics";
import { Card, ListRow } from "./card";
import { Face } from "./faces";
import { BOUNCE, Press, RollingText } from "./motion";
import { SmallButton } from "./small-button";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const SIDE = 20;
const PLOT = 120;
type Month = { month: string; paise: number };

/** What you spent, as one figure and a bar for each month. Tap a bar, or slide a finger along them, to pick a month. */
export function Spending({ months, month, spentPaise, onPick }: { months: Month[]; month: string | null; spentPaise: number; onPick: (month: string | null) => void }) {
  const colors = useColors();
  const before = months[months.findIndex((m) => m.month === month) - 1];
  const figure = roundRupees(spentPaise);
  return (
    <View style={[sheet, styles.card]}>
      <View style={styles.side}>
        <Text style={{ fontSize: 17, color: colors.soft }}>{month ? `You spent in ${monthName(month)}` : "You spent in all months"}</Text>
        <RollingText text={figure} style={[styles.figure, { color: colors.ink, fontSize: figure.length <= 9 ? 46 : 34 }]} />
        <Text style={{ fontSize: 15, color: colors.soft }}>{before ? `${monthName(before.month)} was ${roundRupees(before.paise)}.` : "Your share only"}</Text>
      </View>
      <Bars months={months} month={month} onPick={onPick} />
    </View>
  );
}

function Bars({ months, month, onPick }: { months: Month[]; month: string | null; onPick: (month: string | null) => void }) {
  const colors = useColors();
  const scroller = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const most = Math.max(...months.map((m) => m.paise), 1);
  // Six months fit the screen. Older ones are a swipe away.
  const column = (width - 2 * SIDE) / 6;
  const last = useSharedValue(-1);
  const pick = (next: string | null) => {
    feel.tick();
    onPick(next);
  };
  const slide = (index: number) => pick(months[index]!.month);
  const count = months.length;
  const along = Gesture.Pan()
    .enabled(count <= 6)
    .activeOffsetX([-10, 10])
    .failOffsetY([-10, 10])
    .onUpdate((event) => {
      const index = Math.min(count - 1, Math.max(0, Math.floor((event.x - SIDE) / column)));
      if (index === last.get()) return;
      last.set(index);
      scheduleOnRN(slide, index);
    })
    .onFinalize(() => last.set(-1));
  return (
    <GestureDetector gesture={along}>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: PLOT + 30 }}>
        {width ? (
          <ScrollView ref={scroller} horizontal scrollEnabled={count > 6} showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: SIDE }} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
            {months.map((m, i) => {
              const picked = month === null || m.month === month;
              return (
                <Pressable
                  key={m.month}
                  accessibilityRole="button"
                  accessibilityState={{ selected: m.month === month }}
                  accessibilityLabel={`${monthName(m.month)}, ${roundRupees(m.paise)}`}
                  onPress={() => pick(m.month === month ? null : m.month)}
                  style={{ width: column }}
                >
                  <View style={[styles.plot, { borderBottomColor: colors.line }]}>
                    <Bar height={m.paise ? Math.max(4, (m.paise / most) * PLOT) : 0} picked={picked} delay={i * 45} />
                  </View>
                  <Text style={[styles.month, { color: picked ? colors.ink : colors.soft, fontWeight: picked ? "700" : "400" }]}>{shortMonth(monthStart(m.month))}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
    </GestureDetector>
  );
}

function Bar({ height, picked, delay }: { height: number; picked: boolean; delay: number }) {
  const colors = useColors();
  const tall = useSharedValue(0);
  const lit = useSharedValue(picked ? 1 : 0);
  const grown = useRef(false);
  useEffect(() => {
    // One after another the first time, and all together after that.
    tall.set(withDelay(grown.current ? 0 : delay, withSpring(height, BOUNCE)));
    grown.current = true;
  }, [tall, height, delay]);
  useEffect(() => {
    lit.set(withTiming(picked ? 1 : 0, { duration: 180 }));
  }, [lit, picked]);
  const [dim, bright] = [colors.bar, colors.brand];
  const look = useAnimatedStyle(() => ({ height: Math.max(0, tall.get()), backgroundColor: interpolateColor(lit.get(), [0, 1], [dim, bright]) }));
  return <Animated.View style={[styles.bar, look]} />;
}

type Side = { paise: number; openPaise: number };

/** Money given to friends and taken from them, in one panel cut by the slash. Tapping a side lists only those payments. */
export function GivenTaken({ given, taken, onPick }: { given: Side; taken: Side; onPick: (kind: "given" | "taken") => void }) {
  const colors = useColors();
  // Both figures share one size, small enough for the longer one.
  const longest = Math.max(roundRupees(given.paise).length, roundRupees(taken.paise).length);
  const size = longest <= 7 ? 27 : longest <= 9 ? 19 : 16;
  return (
    <View style={styles.block}>
      <View style={[sheet, styles.panel]}>
        <View style={styles.cut}>
          <View style={[styles.half, { backgroundColor: colors.accentSoft }]} />
          <View style={styles.half} />
        </View>
        <Total label="Given to friends" size={size} paise={given.paise} rest={given.openPaise ? `${roundRupees(given.openPaise)} unpaid` : given.paise ? "All paid" : "Nothing yet"} onPress={() => onPick("given")} />
        <Total label="Taken from friends" size={size} paise={taken.paise} rest={taken.openPaise ? `${roundRupees(taken.openPaise)} unpaid` : taken.paise ? "All paid" : "Nothing yet"} onPress={() => onPick("taken")} second />
      </View>
    </View>
  );
}

function Total({ label, size, paise, rest, onPress, second }: { label: string; size: number; paise: number; rest: string; onPress: () => void; second?: boolean }) {
  const colors = useColors();
  return (
    <Press accessibilityLabel={`${label}, ${roundRupees(paise)}. ${rest}`} onPress={onPress} style={[styles.total, second && styles.second]}>
      <Text style={{ fontSize: 14, color: colors.ink }} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Text>
      <Text style={[styles.amount, { color: colors.ink, fontSize: size }]} numberOfLines={1} adjustsFontSizeToFit>
        {roundRupees(paise)}
      </Text>
      <Text style={{ fontSize: 14, color: colors.ink }}>{rest}</Text>
    </Press>
  );
}

/** Everyone you have to pay back today, and the way to do it. */
export function YouOwe({ friends }: { friends: Friend[] }) {
  const router = useRouter();
  const owed = friends.filter((friend) => friend.netPaise < 0);
  if (!owed.length) return null;
  return (
    <View style={styles.owed}>
      <Card title="You owe">
        {owed.map((friend) => (
          <ListRow key={friend.key} title={friend.name} face={friend} text={friend.restPaise < 0 ? roundRupees(-friend.restPaise) : `${roundRupees(-friend.netPaise)}, not confirmed yet`} button={friend.restPaise < 0 ? "Repay" : undefined} onPress={() => router.push({ pathname: "/friend/[key]", params: { key: friend.key } })} />
        ))}
      </Card>
    </View>
  );
}

/** Everyone on your list and where you stand today, whatever month is picked, and the way to add one more. */
export function Friends({ friends }: { friends: Friend[] }) {
  const router = useRouter();
  const colors = useColors();
  const look = (paise: number, met: boolean) =>
    paise > 0
      ? { text: `owes ${roundRupees(paise)}`, color: colors.accent, face: colors.accentSoft, letter: colors.ink }
      : paise < 0
        ? { text: `you owe ${roundRupees(-paise)}`, color: colors.owe, face: colors.ink, letter: colors.background }
        : { text: met ? "settled" : "no splits yet", color: colors.soft, face: colors.line, letter: colors.soft };
  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.heading, { flex: 1, color: colors.ink }]}>
          Friends
        </Text>
        <SmallButton label="Add friend" onPress={() => router.push("/add-friend")} />
      </View>
      {friends.length ? null : <Text style={[styles.none, { color: colors.soft }]}>Find them by name or username.</Text>}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.friends}>
        {friends.map(({ key, name, photo, netPaise, lastPaidAt }) => {
          const { text, color, face, letter } = look(netPaise, lastPaidAt !== null);
          return (
            <Press key={key} accessibilityLabel={`${name}, ${text}`} onPress={() => router.push({ pathname: "/friend/[key]", params: { key } })} style={styles.friend}>
              <View style={styles.face}>
                <Face name={name} photo={photo} size={54} color={face} letter={letter} />
              </View>
              <Text style={[styles.name, { color: colors.ink }]} numberOfLines={1}>
                {name}
              </Text>
              <Text style={{ fontSize: 13, color }} numberOfLines={1}>
                {text}
              </Text>
            </Press>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  side: { paddingHorizontal: SIDE },
  card: { marginHorizontal: 16, marginBottom: 12, paddingTop: 18, paddingBottom: 14, gap: 12, borderRadius: 30 },
  block: { gap: 12, paddingBottom: 26 },
  owed: { paddingHorizontal: 16, paddingBottom: 26 },
  head: { flexDirection: "row", alignItems: "center", paddingLeft: SIDE, paddingRight: 16 },
  heading: { fontSize: 20, fontWeight: "700" },
  none: { paddingHorizontal: SIDE, fontSize: 15, lineHeight: 21 },
  figure: { fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
  plot: { height: PLOT, justifyContent: "flex-end", alignItems: "center", borderBottomWidth: 1 },
  bar: { width: 30, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderCurve: "continuous" },
  month: { fontSize: 13, textAlign: "center", paddingTop: 6 },
  panel: { flexDirection: "row", marginHorizontal: 16, borderRadius: 30, overflow: "hidden" },
  // Wider than the panel, so that the slant shows only in the middle.
  cut: { ...StyleSheet.absoluteFill, flexDirection: "row", gap: 5, marginHorizontal: -24 },
  half: { flex: 1, transform: [{ skewX: "-20deg" }] },
  total: { flex: 1, gap: 2, paddingVertical: 18, paddingLeft: 20, paddingRight: 16 },
  second: { paddingLeft: 24, paddingRight: 10 },
  amount: { lineHeight: 34, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.5 },
  friends: { paddingHorizontal: SIDE - 6, gap: 2 },
  // As wide as the amount needs, so that a figure is never cut short. Long names are.
  friend: { minWidth: 92, paddingHorizontal: 7, alignItems: "center", gap: 3 },
  name: { maxWidth: 110, fontSize: 15, fontWeight: "600" },
  face: { marginBottom: 3 },
});
