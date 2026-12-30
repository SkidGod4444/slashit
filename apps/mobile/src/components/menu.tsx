import { useEffect, useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { feel } from "../lib/haptics";
import { Glass } from "./glass";
import { Down, Tick } from "./icons";
import { BOUNCE, Press } from "./motion";
import { present } from "./overlay";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const WIDTH = 244;
const ROW = 50;
const GAP = 8;

type MenuProps<T> = { title: string; value: T | null; options: { value: T | null; label: string }[]; onPick: (value: T | null) => void };
type Spot = { x: number; y: number; height: number };

/** A button that opens its choices out of itself. */
export function Menu<T extends string | boolean>({ title, value, options, onPick }: MenuProps<T>) {
  const colors = useColors();
  const button = useRef<ComponentRef<typeof View>>(null);
  const current = options.find((option) => option.value === value) ?? options[0]!;
  const color = value === null ? colors.ink : colors.accent;

  const open = () =>
    button.current?.measureInWindow((x, y, _width, height) => {
      feel.tap();
      present((close) => <Choices at={{ x, y, height }} value={value} options={options} onPick={(picked) => (onPick(picked), close())} />, { dim: false });
    });
  return (
    <View ref={button} collapsable={false}>
      <Press accessibilityLabel={`${title}: ${current.label}`} onPress={open} style={[sheet, styles.button]}>
        <Text style={{ fontSize: 15, fontWeight: value === null ? "500" : "700", color }}>{current.label}</Text>
        <Down color={color} />
      </Press>
    </View>
  );
}

function Choices<T>({ at, value, options, onPick }: { at: Spot } & Omit<MenuProps<T>, "title">) {
  const colors = useColors();
  const screen = useWindowDimensions();
  const grow = useSharedValue(0);
  useEffect(() => {
    grow.set(withSpring(1, BOUNCE));
  }, [grow]);
  // Under the button when there is room there, and above it when there is not.
  const height = Math.min(options.length * ROW + 12, screen.height * 0.46);
  const below = at.y + at.height + GAP + height < screen.height - 24;
  const place = { left: Math.min(Math.max(12, at.x), screen.width - WIDTH - 12), top: below ? at.y + at.height + GAP : at.y - GAP - height, height, transformOrigin: below ? "top left" : "bottom left" };
  const panel = useAnimatedStyle(() => ({ transform: [{ scale: 0.4 + 0.6 * grow.get() }] }));
  return (
    <Animated.View style={[styles.panel, place, panel]}>
      <Glass thick style={styles.glass}>
        <ScrollView bounces={false} style={styles.list} contentContainerStyle={{ paddingVertical: 6 }}>
          {options.map((option) => {
            const picked = option.value === value;
            return (
              <Pressable
                key={option.label}
                accessibilityRole="radio"
                accessibilityState={{ checked: picked }}
                onPress={() => {
                  feel.tick();
                  onPick(option.value);
                }}
                style={({ pressed }) => [styles.option, pressed && { backgroundColor: "rgba(232, 85, 0, 0.1)" }]}
              >
                <View style={styles.mark}>{picked ? <Tick color={colors.accent} /> : null}</View>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 17, fontWeight: picked ? "700" : "500", color: colors.ink }}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: { height: 42, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 16, borderRadius: 21 },
  panel: { position: "absolute", width: WIDTH },
  glass: { flex: 1, borderRadius: 28 },
  list: { borderRadius: 28 },
  option: { height: ROW, flexDirection: "row", alignItems: "center", paddingRight: 18 },
  mark: { width: 44, alignItems: "center" },
});
