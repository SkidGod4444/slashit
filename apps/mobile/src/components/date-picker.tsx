import { calendarWeeks, monthOf, monthStart, to12, to24 } from "@slashit/core";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import Animated, { SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatDay, monthName } from "../lib/format";
import { feel } from "../lib/haptics";
import { Action } from "./action";
import { Glass } from "./glass";
import { Back, Forward } from "./icons";
import { Press } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

const ITEM = 38;
const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

type Props = { start: Date; /** Only days after this one can be picked, up to the last one, and there is no clock. */ ahead?: { after: Date; last: Date; label: string }; onCancel: () => void; onPick: (date: Date) => void };

/** A calendar and a clock in one sheet. Days that have not come yet cannot be picked, unless it is about those. */
export function DatePicker({ start, ahead, onCancel, onPick }: Props) {
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  const [now] = useState(() => new Date());
  const [day, setDay] = useState(() => new Date(start.getFullYear(), start.getMonth(), start.getDate()));
  const [month, setMonth] = useState(() => monthOf(start));
  const [clock, setClock] = useState(() => ({ ...to12(start.getHours()), minute: start.getMinutes() }));
  const latest = monthOf(ahead?.last ?? now);
  const earliest = ahead && monthOf(ahead.after);

  function turn(by: number) {
    const from = monthStart(month);
    feel.tick();
    setMonth(monthOf(new Date(from.getFullYear(), from.getMonth() + by, 1)));
  }
  function done() {
    if (ahead) return onPick(day);
    const picked = new Date(day.getFullYear(), day.getMonth(), day.getDate(), to24(clock.hour, clock.pm), clock.minute);
    onPick(picked > now ? now : picked);
  }

  const { year, index } = { year: monthStart(month).getFullYear(), index: monthStart(month).getMonth() };
  return (
    <Animated.View entering={SlideInDown.springify(480).dampingRatio(0.86)} style={[styles.place, { bottom: bottom + 10 }]}>
      <Glass thick style={styles.sheet}>
        <View style={styles.head}>
          <Press accessibilityLabel="Earlier month" hitSlop={8} disabled={month === earliest} onPress={() => turn(-1)} style={[styles.turn, month === earliest && { opacity: 0.25 }]}>
            <Back color={colors.accent} />
          </Press>
          <Text accessibilityLiveRegion="polite" style={{ fontSize: 21, fontWeight: "700", color: colors.ink }}>
            {monthName(month, now)}
          </Text>
          <Press accessibilityLabel="Later month" hitSlop={8} disabled={month >= latest} onPress={() => turn(1)} style={[styles.turn, month >= latest && { opacity: 0.25 }]}>
            <Forward color={colors.accent} />
          </Press>
        </View>
        <View>
          <View style={styles.week}>
            {["S", "M", "T", "W", "T", "F", "S"].map((letter, i) => (
              <Text key={i} style={[styles.cell, styles.letter, { color: colors.soft }]}>
                {letter}
              </Text>
            ))}
          </View>
          {calendarWeeks(month).map((week, row) => (
            <View key={row} style={styles.week}>
              {week.map((number, i) => {
                if (!number) return <View key={i} style={styles.cell} />;
                const date = new Date(year, index, number);
                const picked = date.getTime() === day.getTime();
                const closed = ahead ? date <= ahead.after || date > ahead.last : date > now;
                return (
                  <Pressable
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={formatDay(date)}
                    accessibilityState={{ selected: picked, disabled: closed }}
                    disabled={closed}
                    onPress={() => {
                      feel.tick();
                      setDay(date);
                    }}
                    style={styles.cell}
                  >
                    <View style={[styles.day, picked && { backgroundColor: colors.brand, boxShadow: "0 3px 10px rgba(200, 75, 0, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.6)" }]}>
                      <Text style={{ fontSize: 17, fontWeight: picked ? "700" : "500", fontVariant: ["tabular-nums"], color: picked ? colors.onAccent : closed ? colors.mine : colors.ink, opacity: closed ? 0.5 : 1 }}>{number}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
        {ahead ? null : (
          <View style={styles.clock}>
            <View pointerEvents="none" style={[styles.band, { backgroundColor: "rgba(232, 85, 0, 0.1)" }]} />
            <Wheel label="Hour" items={HOURS} index={clock.hour - 1} onChange={(i) => setClock((old) => ({ ...old, hour: i + 1 }))} />
            <Text style={{ fontSize: 22, fontWeight: "700", color: colors.ink }}>:</Text>
            <Wheel label="Minute" items={MINUTES} index={clock.minute} onChange={(minute) => setClock((old) => ({ ...old, minute }))} />
            <Wheel label="AM or PM" items={["am", "pm"]} index={clock.pm ? 1 : 0} onChange={(i) => setClock((old) => ({ ...old, pm: i === 1 }))} />
          </View>
        )}
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <Action variant="outlined" label="Cancel" onPress={onCancel} />
          </View>
          <View style={{ flex: 1 }}>
            <Action label={ahead?.label ?? "Set date"} onPress={done} />
          </View>
        </View>
      </Glass>
    </Animated.View>
  );
}

/** A drum of choices that turns under the finger and stops on one. */
function Wheel({ label, items, index, onChange }: { label: string; items: string[]; index: number; onChange: (index: number) => void }) {
  const colors = useColors();
  const drum = useRef<ScrollViewInstance>(null);
  const [first] = useState(index);
  const last = useRef(index);
  function pass(y: number) {
    const next = Math.min(items.length - 1, Math.max(0, Math.round(y / ITEM)));
    if (next === last.current) return;
    last.current = next;
    feel.tick();
    onChange(next);
  }
  const step = (by: number) => drum.current?.scrollTo({ y: (last.current + by) * ITEM, animated: false });
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: items[index] }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => step(event.nativeEvent.actionName === "increment" ? 1 : -1)}
      style={styles.wheel}
    >
      <ScrollView
        ref={drum}
        contentOffset={{ x: 0, y: first * ITEM }}
        snapToInterval={ITEM}
        decelerationRate="fast"
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        onScroll={(event) => pass(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingVertical: ITEM }}
      >
        {items.map((item, i) => (
          <View key={item} style={styles.item}>
            <Text style={{ fontSize: 22, fontWeight: i === index ? "700" : "600", fontVariant: ["tabular-nums"], color: i === index ? colors.ink : colors.mine }}>{item}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 10, right: 10 },
  sheet: { gap: 12, padding: 18, borderRadius: 36 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  turn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  week: { flexDirection: "row" },
  cell: { flex: 1, height: 43, alignItems: "center", justifyContent: "center" },
  letter: { height: 26, fontSize: 13, fontWeight: "600", textAlign: "center" },
  day: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  clock: { height: ITEM * 3, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  band: { position: "absolute", left: 0, right: 0, top: ITEM, height: ITEM, borderRadius: 14 },
  wheel: { width: 74, height: ITEM * 3 },
  item: { height: ITEM, alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", gap: 10 },
});
