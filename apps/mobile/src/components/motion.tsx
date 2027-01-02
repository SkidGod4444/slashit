import { createContext, use } from "react";
import { Pressable, View, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import Animated, { FadeInDown, FadeOutUp, LayoutAnimationConfig, LinearTransition, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { fontFor } from "./text";

/** Springs that settle the way iOS ones do. Phones set to reduce motion skip them. */
export const SPRING = { duration: 420, dampingRatio: 0.82 };
export const BOUNCE = { duration: 480, dampingRatio: 0.62 };

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** True on a page that scrolls. A finger there may be about to scroll, so nothing gives way under it until it has rested for a moment. */
export const Scrolls = createContext(false);
/** True on the page that is open, and not on those below it. */
export const InView = createContext(false);
const REST = 100;

/** In dp and milliseconds: to and fro, less each time. */
const SHAKE = [-5, 5, -4, 3, -1.5, 0];
const SWING = 42;

/** Something to press that gives a little under the finger. */
export function Press({ style, onTouched, ...props }: Omit<PressableProps, "style" | "onPressIn" | "onPressOut"> & { style?: StyleProp<ViewStyle>; /** Called as soon as a finger is on it. It shakes if this says so. */ onTouched?: () => boolean }) {
  const down = useSharedValue(0);
  const aside = useSharedValue(0);
  const scrolls = use(Scrolls);
  const give = useAnimatedStyle(() => ({ opacity: 1 - 0.2 * down.get(), transform: [{ translateX: aside.get() }, { scale: 1 - 0.05 * down.get() }] }));
  function touch() {
    down.set(withSpring(1, SPRING));
    if (onTouched?.()) aside.set(withSequence(...SHAKE.map((to) => withTiming(to, { duration: SWING }))));
  }
  return <AnimatedPressable accessibilityRole="button" unstable_pressDelay={scrolls ? REST : 0} {...props} onPressIn={touch} onPressOut={() => down.set(withSpring(0, BOUNCE))} style={[style, give]} />;
}

/** A figure whose digits roll over when it changes. */
export function RollingText({ text, style }: { text: string; style: StyleProp<TextStyle> }) {
  const characters = [...text];
  return (
    <LayoutAnimationConfig skipEntering>
      <View accessible accessibilityLabel={text} style={{ flexDirection: "row", overflow: "hidden" }}>
        {characters.map((character, i) => (
          // Counted from the right, so that the rupees stay in place when a figure gets longer.
          <Animated.View key={characters.length - i} layout={LinearTransition.duration(220)}>
            <Animated.Text key={character} entering={FadeInDown.duration(260)} exiting={FadeOutUp.duration(160)} style={[fontFor(40), style]}>
              {character}
            </Animated.Text>
          </Animated.View>
        ))}
      </View>
    </LayoutAnimationConfig>
  );
}
