import { groupIcon, kindOf, periodBefore, periodOf, unitOf, whatFor, type Counted, type GroupIcon, type SpendingKind, type Spent, type Unit } from "@slashit/core";
import { useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { inPeriod, periodName, roundRupees, underBars } from "../lib/format";
import { feel } from "../lib/haptics";
import { IconBadge, ROW_BADGE } from "./group-look";
import { Forward } from "./icons";
import { BOUNCE, Press, RollingText } from "./motion";
import { Segments } from "./segments";
import { SnowCap } from "./snow-cap";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const SIDE = 20;
const PLOT = 112;
const BELOW = 14;
/** The names below the bars. Only years have a single line. */
const under = (unit: Unit) => (unit === "year" ? 30 : 46);
const UNIT_NAMES: { value: Unit; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

type SpendingProps = {
  unit: Unit;
  bars: Spent[];
  /** Null for all of them. */
  period: string | null;
  figure: string;
  /** Whose it is, in front of the time. */
  spent?: string;
  /** Says what counts, as long as there is no time before to compare with. */
  note?: string;
  onUnit: (unit: Unit) => void;
  onPick: (period: string | null) => void;
  /** Offers everything at once, next to the days, weeks, months and years. */
  all?: boolean;
  /** Shows where it comes from. */
  onMore?: () => void;
};

/** What you or a group spent, as one figure and a bar for each day, week, month or year. Tap a bar, or slide a finger along them, to pick one. */
export function Spending({ unit, bars, period, figure, spent = "You spent", note = "Your share only", onUnit, onPick, all, onMore }: SpendingProps) {
  const colors = useColors();
  const now = new Date();
  const before = period && bars.find((bar) => bar.period === periodBefore(period));
  const title = `${spent} ${period ? inPeriod(period, now) : "in all"}`;
  return (
    <View>
      <View style={[sheet, styles.card]}>
        <Image source={require("../../assets/images/wall.png")} resizeMode="cover" style={[styles.wall, { bottom: BELOW + under(unit) }]} />
        <View style={styles.side}>
          {all ? (
            <Segments label="Time" value={period ? unit : null} options={[{ value: null, label: "All" }, ...UNIT_NAMES]} onChange={(next) => (next ? onUnit(next) : onPick(null))} />
          ) : (
            <Segments label="Bars for each" value={unit} options={UNIT_NAMES} onChange={onUnit} />
          )}
        </View>
        <View style={styles.side}>
          <Press accessibilityLabel={`${title}, ${figure}${onMore ? ". See where it went" : ""}`} disabled={!onMore} onPress={onMore}>
            <View style={styles.title}>
              <Text style={{ flex: 1, fontSize: 17, color: colors.soft }}>{title}</Text>
              {onMore ? (
                <>
                  <Text style={{ fontSize: 15, fontWeight: "600", color: colors.accent }}>See more</Text>
                  <Forward color={colors.accent} />
                </>
              ) : null}
            </View>
            <RollingText text={figure} style={[styles.figure, { color: colors.ink, fontSize: figure.length <= 9 ? 46 : 34 }]} />
          </Press>
          <Text style={{ fontSize: 15, color: colors.soft }}>{before && before.paise ? `${periodName(before.period, now)} was ${roundRupees(before.paise)}.` : note}</Text>
        </View>
        <Bars key={unit} bars={bars} period={period} onPick={onPick} />
      </View>
      <SnowCap radius={30} />
    </View>
  );
}

function Bars({ bars, period, onPick }: { bars: Spent[]; period: string | null; onPick: (period: string | null) => void }) {
  const colors = useColors();
  const now = new Date();
  const scroller = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const most = Math.max(...bars.map((bar) => bar.paise), 1);
  const count = bars.length;
  // A week of days fits the screen, or six of anything else. Older ones are a swipe away.
  const fit = unitOf(bars[0]!.period) === "day" ? 7 : Math.min(count, 6);
  const column = (width - 2 * SIDE) / fit;
  const names = underBars(bars.map((bar) => bar.period), count - fit);
  const last = useSharedValue(-1);
  const pick = (next: string | null) => {
    feel.tick();
    onPick(next);
  };
  const slide = (index: number) => pick(bars[index]!.period);
  const along = Gesture.Pan()
    .enabled(count <= fit)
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
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: PLOT + under(unitOf(bars[0]!.period)) }}>
        {width ? (
          <ScrollView ref={scroller} horizontal scrollEnabled={count > fit} showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: SIDE }} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
            {bars.map((bar, i) => {
              const picked = period === null || bar.period === period;
              const height = bar.paise ? Math.max(4, (bar.paise / most) * PLOT) : 0;
              const [name, date] = names[i]!;
              const seen = i - (count - fit);
              return (
                <Pressable
                  key={bar.period}
                  accessibilityRole="button"
                  accessibilityState={{ selected: bar.period === period }}
                  accessibilityLabel={`${periodName(bar.period, now)}, ${roundRupees(bar.paise)}`}
                  onPress={() => pick(bar.period === period ? null : bar.period)}
                  style={{ width: column }}
                >
                  <View style={[styles.plot, { borderBottomColor: colors.line }]}>
                    {/* Those that nobody sees yet need not move. */}
                    {seen < 0 ? <View style={[styles.bar, { height, backgroundColor: picked ? colors.brand : colors.bar }]} /> : <Bar height={height} picked={picked} delay={seen * 40} />}
                  </View>
                  <Text numberOfLines={1} style={[styles.under, { color: picked ? colors.ink : colors.soft, fontWeight: picked ? "700" : "400" }]}>
                    {name}
                  </Text>
                  {date ? <Text style={[styles.date, { color: picked ? colors.ink : colors.soft }]}>{date}</Text> : null}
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

/** The days of a month or a week, or the months of a year, small enough for all of them to fit. Tapping one shows it. */
export function Smaller({ bars, onPick }: { bars: Spent[]; onPick: (period: string) => void }) {
  const colors = useColors();
  const now = new Date();
  const most = Math.max(...bars.map((bar) => bar.paise), 1);
  const every = bars.length > 12 ? 7 : 1;
  const names = underBars(bars.map((bar) => bar.period));
  const dayOf = (period: string) => String(Number(period.slice(-2)));
  return (
    <View style={styles.smaller}>
      {bars.map((bar, i) => {
        return (
          <Pressable
            key={bar.period}
            accessibilityRole="button"
            accessibilityLabel={`${periodName(bar.period, now)}, ${roundRupees(bar.paise)}`}
            onPress={() => {
              feel.tick();
              onPick(bar.period);
            }}
            style={{ flex: 1 }}
          >
            <View style={[styles.low, { borderBottomColor: colors.line }]}>
              <View style={[styles.thin, { height: bar.paise ? Math.max(3, (bar.paise / most) * LOW) : 0, backgroundColor: colors.brand }]} />
            </View>
            {/* A label is wider than the bar of one day in a month, so only one a week has it. */}
            <View style={styles.label}>{i % every === 0 ? <Text style={{ width: 40, textAlign: "center", fontSize: 12, color: colors.soft }}>{every > 1 ? dayOf(bar.period) : names[i]![0]}</Text> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

const KINDS: Record<SpendingKind, { icon: GroupIcon; name: string }> = {
  food: { icon: "food", name: "Food" },
  shopping: { icon: "cart", name: "Shopping" },
  rides: { icon: "car", name: "Rides" },
  trips: { icon: "plane", name: "Trips" },
  home: { icon: "home", name: "Home and bills" },
  fun: { icon: "party", name: "Fun" },
  health: { icon: "health", name: "Health and care" },
  study: { icon: "college", name: "Studies" },
  other: { icon: "coin", name: "Other" },
};
export const kindName = (kind: SpendingKind) => KINDS[kind].name;
export const kindIcon = (kind: SpendingKind) => KINDS[kind].icon;
/** The picture beside what someone types, so that they see at once what it counts as. */
export function noteIcon(note: string): GroupIcon {
  const icon = groupIcon(note);
  return icon === "coin" ? KINDS[kindOf(note)].icon : icon;
}
/** The same picture in front of a payment in a list. Money that was handed over is no bill, and has a coin. */
export const BillBadge = ({ title, money }: { title: string; money?: boolean }) => <IconBadge still icon={money ? "coin" : noteIcon(title)} size={ROW_BADGE} />;

/** Whether enough payments say what they were for. One bar for "Other" would tell nobody anything. */
export const saysWhatFor = (list: Counted[]) => whatFor(list).some((part) => part.kind !== "other");

/** What counts of each kind of spending, as a bar beside its icon. Only the largest ones, if `most` says so. */
export function WhatFor({ list, most, picked, onPick }: { list: Counted[]; most?: number; picked?: SpendingKind | null; onPick: (kind: SpendingKind) => void }) {
  const colors = useColors();
  const parts = whatFor(list);
  const top = Math.max(...parts.map((part) => part.paise));
  return parts.slice(0, most).map(({ kind, paise, count }) => {
    const { icon, name } = KINDS[kind];
    const dim = picked && picked !== kind;
    return (
      <Pressable
        key={kind}
        accessibilityRole="button"
        accessibilityState={{ selected: picked === kind }}
        accessibilityLabel={`${name}, ${roundRupees(paise)}, ${count === 1 ? "1 payment" : `${count} payments`}`}
        onPress={() => {
          feel.tick();
          onPick(kind);
        }}
        style={({ pressed }) => [styles.kind, pressed && { opacity: 0.7 }]}
      >
        <IconBadge icon={icon} size={42} />
        <View style={{ flex: 1, gap: 7 }}>
          <View style={styles.words}>
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, fontWeight: "500", color: dim ? colors.soft : colors.ink }}>
              {name}
            </Text>
            <Text style={{ fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"], color: dim ? colors.soft : colors.ink }}>{roundRupees(paise)}</Text>
          </View>
          <View style={[styles.track, { backgroundColor: colors.track }]}>
            <View style={{ width: `${Math.max(2, (100 * paise) / top)}%`, borderRadius: 4, backgroundColor: dim ? colors.bar : colors.brand }} />
          </View>
        </View>
      </Pressable>
    );
  });
}

/** Today's day, week, month or year. */
export const current = (unit: Unit) => periodOf(unit, new Date());

const LOW = 76;
const styles = StyleSheet.create({
  side: { paddingHorizontal: SIDE },
  card: { paddingTop: 16, paddingBottom: BELOW, gap: 14, borderRadius: 30 },
  // Our own icons between short zigzags. They stand on the line of the bars, and fade away where there is text.
  wall: { position: "absolute", left: 0, width: "100%", height: 196 },
  title: { flexDirection: "row", alignItems: "center", gap: 6 },
  figure: { fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
  plot: { height: PLOT, justifyContent: "flex-end", alignItems: "center", borderBottomWidth: 1 },
  bar: { width: 30, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderCurve: "continuous" },
  under: { fontSize: 13, textAlign: "center", paddingTop: 6 },
  date: { fontSize: 12, lineHeight: 16, textAlign: "center" },
  smaller: { flexDirection: "row", paddingHorizontal: SIDE - 4, paddingTop: 18, paddingBottom: 12 },
  low: { height: LOW, justifyContent: "flex-end", paddingHorizontal: 1, borderBottomWidth: 1 },
  thin: { alignSelf: "center", width: "100%", maxWidth: 22, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  label: { height: 20, alignItems: "center", justifyContent: "flex-end", overflow: "visible" },
  kind: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 18, paddingVertical: 12 },
  words: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { height: 8, flexDirection: "row", borderRadius: 4, overflow: "hidden" },
});
