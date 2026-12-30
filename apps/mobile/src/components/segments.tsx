import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { feel } from "../lib/haptics";
import { BOUNCE, SPRING } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

const EDGE = 3;

type SegmentsProps<T> = { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void };

/** A track with a thumb to tap or drag, for choosing one of a few. */
export function Segments<T>({ label, value, options, onChange }: SegmentsProps<T>) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const step = (width - 2 * EDGE) / options.length;
  const index = options.findIndex((option) => option.value === value);
  const x = useSharedValue(index * step);
  const lift = useSharedValue(0);
  const last = options.length - 1;

  useEffect(() => {
    x.set(withSpring(index * step, SPRING));
  }, [x, index, step]);

  const over = useSharedValue(index);
  const { tick } = feel;
  const pick = (i: number) => onChange(options[i]!.value);
  const drag = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .onStart(() => {
      over.set(Math.round(x.get() / step));
      lift.set(withSpring(1, SPRING));
    })
    .onUpdate((event) => {
      x.set(Math.min(last * step, Math.max(0, event.x - EDGE - step / 2)));
      const nearest = Math.round(x.get() / step);
      if (nearest === over.get()) return;
      over.set(nearest);
      scheduleOnRN(tick);
    })
    .onEnd(() => {
      const nearest = Math.round(x.get() / step);
      x.set(withSpring(nearest * step, BOUNCE));
      scheduleOnRN(pick, nearest);
    })
    .onFinalize(() => lift.set(withSpring(0, BOUNCE)));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { scaleX: 1 + 0.05 * lift.get() }, { scaleY: 1 + 0.16 * lift.get() }] }));

  return (
    <GestureDetector gesture={drag}>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.track}>
        {width ? <Animated.View style={[styles.thumb, { width: step, backgroundColor: colors.card }, thumb]} /> : null}
        {options.map((option, i) => (
          <Pressable key={option.label} accessibilityRole="radio" accessibilityState={{ checked: i === index }} onPress={() => {
              tick();
              pick(i);
            }} style={styles.option}>
            <Text style={{ fontSize: 15, fontWeight: i === index ? "700" : "500", color: i === index ? colors.ink : colors.soft }}>{option.label}</Text>
          </Pressable>
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: { height: 42, flexDirection: "row", padding: EDGE, borderRadius: 21, borderCurve: "continuous", backgroundColor: "rgba(120, 70, 30, 0.12)", boxShadow: "inset 0 1px 4px rgba(90, 40, 10, 0.16)" },
  thumb: { position: "absolute", left: EDGE, top: EDGE, bottom: EDGE, borderRadius: 18, borderCurve: "continuous", boxShadow: "0 2px 8px rgba(90, 40, 10, 0.16), 0 0 1px rgba(90, 40, 10, 0.25)" },
  option: { flex: 1, alignItems: "center", justifyContent: "center" },
});
