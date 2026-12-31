import { useEffect } from "react";
import { Image } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";

const COIN = require("../../assets/images/opening/coin.png");
/** Large enough to be the one thing on a page that is loading. */
const SIZE = 104;

/** The coin, turned by hand: 1 is one full turn. */
export function Coin({ turn, size = SIZE }: { turn: SharedValue<number>; size?: number }) {
  const spin = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.cos(2 * Math.PI * turn.get()) }] }));
  return (
    <Animated.View style={spin}>
      <Image source={COIN} fadeDuration={0} style={{ width: size, height: size }} />
    </Animated.View>
  );
}

/** A coin that keeps spinning while something loads. */
export function Spinner({ size }: { size?: number }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1));
  }, [turn]);
  return <Coin turn={turn} size={size} />;
}
