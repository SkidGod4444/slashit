import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { feel } from "../lib/haptics";
import { SPRING } from "./motion";
import { Coin, Spinner } from "./spinner";
import { useBarHeight } from "./title-bar";

const COIN = 68;
const REST = 96;

/** A list that loads again when it is pulled down. The coin turns with the finger, and spins until the new data is here. */
export function Pull({ scrolled, onRefresh, children }: { scrolled: SharedValue<number>; onRefresh: () => Promise<void>; children: ReactNode }) {
  const bar = useBarHeight();
  const [busy, setBusy] = useState(false);
  const pulled = useSharedValue(0);
  const from = useSharedValue({ x: 0, y: 0 });
  const enough = useSharedValue(false);
  const { tap } = feel;

  async function refresh() {
    setBusy(true);
    await onRefresh();
    setBusy(false);
    pulled.set(withSpring(0, SPRING));
  }

  const pull = Gesture.Pan()
    .enabled(!busy)
    .manualActivation(true)
    .onTouchesDown((event) => {
      const touch = event.allTouches[0]!;
      from.set({ x: touch.absoluteX, y: touch.absoluteY });
    })
    .onTouchesMove((event, state) => {
      const touch = event.allTouches[0]!;
      const down = touch.absoluteY - from.get().y;
      // Only from the very top, and only straight down. Anything else is a scroll or a swipe on a row.
      if (scrolled.get() > 1 || down < -8 || Math.abs(touch.absoluteX - from.get().x) > 14) state.fail();
      else if (down > 14) state.activate();
    })
    .onUpdate((event) => {
      // It gets heavier the further it is pulled.
      pulled.set(190 * (1 - Math.exp(-Math.max(0, event.translationY) / 185)));
      const now = pulled.get() >= REST;
      if (now && !enough.get()) scheduleOnRN(tap);
      enough.set(now);
    })
    .onEnd(() => {
      pulled.set(withSpring(enough.get() ? REST : 0, SPRING));
      if (enough.get()) scheduleOnRN(refresh);
      enough.set(false);
    });

  const turn = useDerivedValue(() => pulled.get() / 110);
  const list = useAnimatedStyle(() => ({ transform: [{ translateY: pulled.get() }] }));
  const coin = useAnimatedStyle(() => ({ opacity: Math.min(1, pulled.get() / 60), transform: [{ translateY: pulled.get() - COIN - 8 }, { scale: Math.min(1, 0.5 + pulled.get() / 140) }] }));
  return (
    <GestureDetector gesture={pull}>
      <View style={styles.fill}>
        <Animated.View pointerEvents="none" accessibilityLabel={busy ? "Loading" : undefined} style={[styles.coin, { top: bar }, coin]}>
          {busy ? <Spinner size={COIN} /> : <Coin turn={turn} size={COIN} />}
        </Animated.View>
        <Animated.View style={[styles.fill, list]}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  coin: { position: "absolute", left: 0, right: 0, alignItems: "center" },
});
