import { use, useEffect, useImperativeHandle, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from "react";
import { Animated, Easing, Image, StyleSheet, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { feel } from "../lib/haptics";
import { useWinter } from "../lib/season";
import { crumbs, ROUND, type Ledge } from "../lib/snow";
import { air, buttons, lies, snowNow, useSnow } from "../lib/snowing";
import { InView, Press } from "./motion";
import { BESIDE, CORNER, EDGE, HIGH, LEFT, MIDDLE, OVER, RIGHT } from "./snow-cap";

/** How wide the picture of the snow between the corners is. */
const LONG = 720;
/** In milliseconds: how fast the snow is gone, how long the button stays bare, and how long the snow takes to grow again. */
const GONE = 140;
const BARE = 2_500;
const GROWS = 5_000;

type Props = Omit<ComponentProps<typeof Press>, "children" | "onTouched"> & { /** How round its ends are. */ radius: number; /** Never with snow, for what is no fun to press. */ plain?: boolean; children: ReactNode };

/** A button with snow on it in winter. Pressing it shakes the snow off. What it does never waits for that. */
export function SnowyPress({ radius, plain, children, ...props }: Props) {
  const winter = useWinter();
  const snow = useRef<Falls>(null);
  return (
    <Press {...props} onTouched={() => snow.current?.fall() ?? false}>
      {children}
      {winter && !plain ? <Snow ref={snow} radius={radius} /> : null}
    </Press>
  );
}

type Falls = { /** Returns whether there was any snow. */ fall: () => boolean };

/**
 * Lighter than the snow on cards, because there are many buttons: only pictures, which nobody pushes. They hold on to both ends
 * of the button, so that one that changes its size while the page scrolls takes them along without being built again.
 */
function Snow({ ref, radius }: { ref: Ref<Falls>; radius: number }) {
  const inView = use(InView);
  const still = useReducedMotion();
  const wide = useWindowDimensions().width > 440;
  const box = useRef<ComponentRef<typeof View>>(null);
  const [there] = useState(() => new Animated.Value(1, { useNativeDriver: true }));
  const [high] = useState(() => Animated.multiply(lies, there));
  const [bare, setBare] = useState(false);
  // No two buttons look the same.
  const [shift] = useState(() => Math.random() * 280);
  const size = radius / ROUND;

  useEffect(() => {
    if (!inView || bare) return;
    const where = (tell: (ledge: Ledge) => void) => box.current?.measureInWindow((x, y, width) => tell({ left: x, right: x + width, top: y + EDGE * size, radius }));
    buttons.add(where);
    return () => void buttons.delete(where);
  }, [inView, bare, size, radius]);

  useImperativeHandle(ref, () => ({
    fall() {
      if (bare || still || snowNow().depth === 0) return false;
      box.current?.measureInWindow((x, y, width) => air.drop(crumbs(x, y + EDGE * size, width, size, Math.random)));
      Animated.timing(there, { toValue: 0, duration: GONE, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
      setBare(true);
      feel.tick();
      return true;
    },
  }));
  function grow() {
    Animated.timing(there, { toValue: 1, duration: GROWS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start();
    setBare(false);
  }

  const corner = { position: "absolute", top: 0, width: CORNER * size, height: CORNER * size, opacity: high.interpolate({ inputRange: [0.3, 0.6], outputRange: [0, 1], extrapolate: "clamp" }) } as const;
  const picture = { width: CORNER * size, height: CORNER * size };
  return (
    <View ref={box} collapsable={false} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: "absolute", top: -EDGE * size, left: 0, right: 0, height: HIGH * size }}>
      <Animated.View style={[styles.middle, { left: radius - OVER * size, right: radius - OVER * size, borderBottomLeftRadius: 12 * size, borderBottomRightRadius: 12 * size, transformOrigin: ["50%", EDGE * size, 0], transform: [{ scaleY: high }] }]}>
        {(wide ? [0, LONG] : [0]).map((left) => (
          <Image key={left} source={MIDDLE} fadeDuration={0} resizeMode="stretch" style={{ position: "absolute", top: 0, left: (left - shift) * size, width: LONG * size, height: HIGH * size }} />
        ))}
      </Animated.View>
      <Animated.View style={[corner, { left: -BESIDE * size }]}>
        <Image source={LEFT} fadeDuration={0} style={picture} />
      </Animated.View>
      <Animated.View style={[corner, { right: -BESIDE * size }]}>
        <Image source={RIGHT} fadeDuration={0} style={picture} />
      </Animated.View>
      {bare ? <Again onSnow={grow} /> : null}
    </View>
  );
}

/** Waits for more snow, on a button that has none. Only those listen, so that the others are not built again for it. */
function Again({ onSnow }: { onSnow: () => void }) {
  const { falls } = useSnow();
  useEffect(() => {
    if (!falls) return;
    const timer = setTimeout(onSnow, BARE);
    return () => clearTimeout(timer);
  }, [falls, onSnow]);
  return null;
}

const styles = StyleSheet.create({
  middle: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
});
