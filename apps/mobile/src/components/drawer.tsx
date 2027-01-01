import type { ReactNode, Ref } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { SlideInDown, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Cross } from "./icons";
import { Press, Scrolls, SPRING } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

/** Pulled down this far, or flicked, it closes. */
const FAR = 120;
const FAST = 900;
const ABOVE = 20;

/** A whole page that comes from the bottom, over what was there. Show it with `present`, and pull its top down to close it. */
export function Drawer({ title, onClose, scroller, children }: { title: string; onClose: () => void; scroller?: Ref<ScrollViewInstance>; children: ReactNode }) {
  const colors = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const y = useSharedValue(0);
  const pull = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((event) => y.set(Math.max(0, event.translationY)))
    .onEnd((event) => {
      if (event.translationY > FAR || event.velocityY > FAST) y.set(withTiming(height, { duration: 200 }, () => scheduleOnRN(onClose)));
      else y.set(withSpring(0, SPRING));
    });
  const pulled = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <Animated.View entering={SlideInDown.springify(480).dampingRatio(0.9)} style={[styles.place, { top: top + ABOVE }]}>
      <Animated.View style={[styles.page, { backgroundColor: colors.background }, pulled]}>
        <GestureDetector gesture={pull}>
          <View style={styles.top}>
            <View style={[styles.handle, { backgroundColor: colors.line }]} />
            <View style={styles.head}>
              <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: colors.ink }]}>
                {title}
              </Text>
              <Press accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.close}>
                <Cross color={colors.accent} />
              </Press>
            </View>
          </View>
        </GestureDetector>
        <Scrolls value={true}>
          <ScrollView ref={scroller} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]}>
            {children}
          </ScrollView>
        </Scrolls>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 0, right: 0, bottom: 0 },
  page: { flex: 1, overflow: "hidden", borderTopLeftRadius: 36, borderTopRightRadius: 36, borderCurve: "continuous" },
  top: { paddingTop: 10, paddingBottom: 8 },
  handle: { alignSelf: "center", width: 44, height: 5, borderRadius: 3 },
  head: { flexDirection: "row", alignItems: "center", paddingLeft: 24, paddingRight: 12, paddingTop: 6 },
  title: { flex: 1, fontSize: 27, lineHeight: 36, fontWeight: "700", letterSpacing: -0.4 },
  close: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  content: { gap: 12, paddingHorizontal: 16, paddingTop: 4 },
});
