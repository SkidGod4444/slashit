import { useObserve } from "expo-observe";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { Image, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from "react-native";
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withDelay, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useFirstScreen } from "../lib/first-screen";
import { feel } from "../lib/haptics";
import { isWinter } from "../lib/season";
import { BOUNCE } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

export const COIN = require("../../assets/images/opening/coin.png");
const HALVES = [require("../../assets/images/opening/half-top.png"), require("../../assets/images/opening/half-bottom.png")];
const SNOW = [require("../../assets/images/opening/snow-top.png"), require("../../assets/images/opening/snow-bottom.png")];

/** The width of the coin's picture. It has to match imageWidth of the splash screen in app.json, so that one takes over from the other unseen. */
const SIZE = 200;
/** The slash leans this much, as in the logo. */
const LEAN = 38;
const ACROSS = { x: Math.cos((LEAN * Math.PI) / 180), y: Math.sin((LEAN * Math.PI) / 180) };
/** How far each half ends up from the middle, across the cut and along it. */
const GAP = SIZE * 0.0242;
const SLIP = SIZE * 0.0968;

// In milliseconds, from the moment the cut may begin.
const CUT = 140;
const SNOWFALL = CUT + 260;
const LEAVE = { winter: 1030, other: 740 };

/** Building the first screen takes the phone long enough to be seen as a halt. So the coin waits until that is done, which is when this many frames in a row were on time. */
const CALM_FRAMES = 5;
/** But never for more frames than this, on a phone that is always busy. */
const MOST_FRAMES = 45;
/** Nor longer than this for a screen that is waiting for the internet. */
const LONGEST_WAIT = 2500;

/** The first thing you see: the coin from the splash screen is sliced, and the orange behind it parts along the same line to show the app. */
export function Opening({ ready, updating, onOver }: { /** Whether the app behind it can be shown. */ ready: boolean; /** Whether that is because a new version is on its way. */ updating: boolean; onOver: () => void }) {
  const colors = useColors();
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const [snow] = useState(() => (isWinter() ? SNOW : []));
  const leave = snow.length ? LEAVE.winter : LEAVE.other;
  const [drawn, setDrawn] = useState(0);
  const [over, setOver] = useState(false);
  const blade = useSharedValue(0);
  const apart = useSharedValue(0);
  const fallen = useSharedValue(0);
  const gone = useSharedValue(0);
  const shown = useFirstScreen();
  const [waited, setWaited] = useState(false);
  const [calm, setCalm] = useState(false);
  const frames = useSharedValue({ onTime: 0, all: 0 });
  const covered = drawn >= 1 + HALVES.length + snow.length;
  const start = covered && calm;
  const far = Math.hypot(width, height);

  useEffect(() => {
    if (covered) SplashScreen.hide();
  }, [covered]);

  useEffect(() => {
    if (over) onOver();
  }, [over, onOver]);

  // From here on the first screen can be used, whichever one it is. Expo Observe measures how long that took.
  const { markInteractive } = useObserve();
  useEffect(() => {
    if (over && shown) markInteractive();
  }, [over, shown, markInteractive]);

  useEffect(() => {
    if (!ready) return;
    const enough = setTimeout(() => setWaited(true), LONGEST_WAIT);
    return () => clearTimeout(enough);
  }, [ready]);

  const watch = useFrameCallback(({ timeSincePreviousFrame }) => {
    const { onTime, all } = frames.get();
    const now = { onTime: timeSincePreviousFrame !== null && timeSincePreviousFrame < 25 ? onTime + 1 : 0, all: all + 1 };
    frames.set(now);
    if (now.onTime === CALM_FRAMES || now.all === MOST_FRAMES) scheduleOnRN(setCalm, true);
  }, false);
  const watching = covered && ready && (shown || waited) && !calm;
  useEffect(() => watch.setActive(watching), [watch, watching]);

  useEffect(() => {
    if (!start) return;
    if (!still) {
      blade.set(withDelay(CUT - 130, withTiming(1, { duration: 260, easing: Easing.inOut(Easing.quad) })));
      apart.set(withDelay(CUT, withSpring(1, BOUNCE)));
      fallen.set(withDelay(SNOWFALL, withTiming(1, { duration: 420, easing: Easing.out(Easing.back(1.4)) })));
      gone.set(withDelay(leave, withTiming(1, { duration: 440, easing: Easing.in(Easing.cubic) })));
    }
    const cut = still ? undefined : setTimeout(feel.tap, CUT);
    const end = setTimeout(() => setOver(true), still ? 0 : leave + 460);
    return () => {
      clearTimeout(cut);
      clearTimeout(end);
    };
  }, [start, still, leave, blade, apart, fallen, gone]);

  // The coin spins while a new version is on its way, as it does wherever something loads, and faces you again before it is cut.
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!updating || still) return;
    turn.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1));
    return () => turn.set(withTiming(turn.get() < 0.5 ? 0 : 1, { duration: 200 }));
  }, [updating, still, turn]);

  const whole = useAnimatedStyle(() => ({ opacity: apart.get() > 0 ? 0 : 1, transform: [{ scaleX: Math.cos(2 * Math.PI * turn.get()) }] }));
  const halves = useAnimatedStyle(() => ({ opacity: apart.get() > 0 ? 1 : 0 }));
  const streak = useAnimatedStyle(() => ({
    opacity: Math.sin(Math.PI * blade.get()),
    transform: [{ translateX: -ACROSS.y * SIZE * 1.5 * (blade.get() - 0.5) }, { translateY: ACROSS.x * SIZE * 1.5 * (blade.get() - 0.5) }, { rotate: `${LEAN}deg` }],
  }));

  if (over) return null;
  const count = () => setDrawn((n) => n + 1);
  return (
    <View accessibilityElementsHidden={!updating} importantForAccessibility={updating ? "auto" : "no-hide-descendants"} style={[StyleSheet.absoluteFill, styles.middle]}>
      {[-1, 1].map((side) => (
        <Sheet key={side} side={side} far={far} gone={gone} color={colors.brand} />
      ))}
      <Animated.View style={[styles.picture, whole]}>
        <Picture source={COIN} onDrawn={count} />
      </Animated.View>
      <Animated.View style={[styles.picture, halves]}>
        {HALVES.map((half, i) => (
          <Half key={i} side={i ? 1 : -1} far={far} apart={apart} gone={gone}>
            <Picture source={half} onDrawn={count} />
            {snow[i] ? (
              <Falling fallen={fallen}>
                <Picture source={snow[i]} onDrawn={count} />
              </Falling>
            ) : null}
          </Half>
        ))}
      </Animated.View>
      <Animated.View style={[styles.streak, streak]} />
      {updating ? (
        <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(150)} style={styles.updating}>
          <Text accessibilityLiveRegion="polite" style={styles.words}>
            Updating SlashIt
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

type Value = ReturnType<typeof useSharedValue<number>>;

/** One side of the orange behind the coin. The two sides overlap a little, so that no line shows between them before the cut. */
function Sheet({ side, far, gone, color }: { side: number; far: number; gone: Value; color: string }) {
  const move = useAnimatedStyle(() => {
    const away = side * (far - 1 + 0.62 * far * gone.get());
    return { transform: [{ translateX: ACROSS.x * away }, { translateY: ACROSS.y * away }, { rotate: `${LEAN}deg` }] };
  });
  return <Animated.View style={[{ position: "absolute", width: 2 * far, height: 2 * far, backgroundColor: color }, move]} />;
}

function Half({ side, far, apart, gone, children }: { side: number; far: number; apart: Value; gone: Value; children: React.ReactNode }) {
  const move = useAnimatedStyle(() => {
    const across = side * (GAP * apart.get() + 0.62 * far * gone.get());
    const along = side * SLIP * apart.get();
    return { transform: [{ translateX: ACROSS.x * across - ACROSS.y * along }, { translateY: ACROSS.y * across + ACROSS.x * along }] };
  });
  return <Animated.View style={[styles.picture, move]}>{children}</Animated.View>;
}

function Falling({ fallen, children }: { fallen: Value; children: React.ReactNode }) {
  const fall = useAnimatedStyle(() => ({ opacity: Math.min(1, fallen.get() * 3), transform: [{ translateY: -SIZE * 0.3 * (1 - fallen.get()) }] }));
  return <Animated.View style={[styles.picture, fall]}>{children}</Animated.View>;
}

function Picture({ source, onDrawn }: { source: ImageSourcePropType; onDrawn: () => void }) {
  return <Image source={source} onLoadEnd={onDrawn} fadeDuration={0} style={{ width: SIZE, height: SIZE }} />;
}

const styles = StyleSheet.create({
  middle: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  picture: { position: "absolute", width: SIZE, height: SIZE },
  updating: { position: "absolute", top: "50%", marginTop: SIZE / 2 + 26 },
  words: { fontSize: 19, lineHeight: 26, fontWeight: "600", color: "#FFFFFF" },
  streak: { position: "absolute", width: 5, height: SIZE * 1.3, borderRadius: 3, backgroundImage: "linear-gradient(to bottom, #FFFFFF00, #FFFFFF 50%, #FFFFFF00)" },
});
