import { useCallback, useEffect, useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { feel } from "../lib/haptics";
import { Press, SPRING } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

const WIDTH = 92;
/** How far a finger goes sideways before the row follows it. */
const ACROSS = 14;
/** How far it goes up or down before the list has it. From then on the row stays where it is, however slanted the scroll is. */
const ALONG = 8;

export type AsideMethods = { close: () => void };
type Button = { text: string; label: string; strong: boolean; onPress: () => void };

/** A row in a list that is pushed to the left to get to the buttons behind it. Without buttons it stays in place. */
export function Aside({ ref, buttons, children }: { ref?: Ref<AsideMethods>; buttons: Button[]; children: ReactNode }) {
  const colors = useColors();
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const [open, setOpen] = useState(false);
  /** The buttons are made when they are needed, because a list has many rows and few of them are ever pushed. */
  const [shown, setShown] = useState(false);
  const { tap } = feel;
  const width = buttons.length * WIDTH;

  const close = useCallback(() => {
    setOpen(false);
    x.set(withSpring(0, SPRING, (done) => done && scheduleOnRN(setShown, false)));
  }, [x]);
  useImperativeHandle(ref, () => ({ close }), [close]);
  useEffect(() => {
    if (open && !width) close();
  }, [open, width, close]);

  const push = Gesture.Pan()
    .enabled(width > 0)
    .activeOffsetX(open ? [-ACROSS, ACROSS] : [-ACROSS, Number.MAX_SAFE_INTEGER])
    .failOffsetY([-ALONG, ALONG])
    .onStart(() => {
      from.set(x.get());
      scheduleOnRN(setShown, true);
    })
    .onUpdate((event) => {
      const to = Math.min(0, from.get() + event.translationX);
      // Past its buttons it gets heavy.
      x.set(to < -width ? -width + (to + width) / 8 : to);
    })
    .onEnd((event) => {
      const opens = x.get() + event.velocityX * 0.1 < -width / 2;
      if (opens && !open) scheduleOnRN(tap);
      scheduleOnRN(setOpen, opens);
      x.set(withSpring(opens ? -width : 0, { ...SPRING, velocity: event.velocityX }, (done) => done && !opens && scheduleOnRN(setShown, false)));
    });

  const move = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <GestureDetector gesture={push}>
      <View style={styles.row}>
        {shown ? (
          <View style={styles.behind}>
            {buttons.map(({ text, label, strong, onPress }) => (
              <Press key={text} accessibilityLabel={label} onPress={onPress} style={[styles.button, { backgroundColor: strong ? colors.brand : colors.accentSoft }]}>
                <Text style={{ fontSize: 19, fontWeight: "700", color: strong ? colors.onAccent : colors.ink }}>{text}</Text>
              </Press>
            ))}
          </View>
        ) : null}
        <Animated.View style={move}>
          {children}
          {open ? <Pressable accessibilityLabel="Close" onPress={close} style={StyleSheet.absoluteFill} /> : null}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: { overflow: "hidden" },
  behind: { ...StyleSheet.absoluteFill, flexDirection: "row", justifyContent: "flex-end" },
  button: { width: WIDTH, alignItems: "center", justifyContent: "center" },
});
