import { StyleSheet } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useDerivedValue, withSpring } from "react-native-reanimated";
import { SPRING } from "./motion";
import { useColors } from "./theme";

/** How a switch looks. The row around it is what gets pressed. */
export function Toggle({ on }: { on: boolean }) {
  const { track, brand } = useColors();
  const at = useDerivedValue(() => withSpring(on ? 1 : 0, SPRING));
  const back = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(at.get(), [0, 1], [track, brand]) }));
  // The thumb stretches a little on its way, like a drop.
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: 22 * at.get() }, { scaleX: 1 + 0.5 * Math.sin(Math.PI * Math.min(1, Math.max(0, at.get()))) }] }));
  return (
    <Animated.View style={[styles.track, back]}>
      <Animated.View style={[styles.thumb, thumb]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  track: { width: 56, height: 34, padding: 3, borderRadius: 17, boxShadow: "inset 0 1px 4px rgba(90, 40, 10, 0.22)" },
  thumb: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#FFFFFF", boxShadow: "0 2px 6px rgba(90, 40, 10, 0.3)" },
});
