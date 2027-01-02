import * as Device from "expo-device";
import { useEffect, useEffectEvent, useState } from "react";
import { Animated, AppState, Easing, Image, StyleSheet, useWindowDimensions, View } from "react-native";
import { useFrameCallback, useReducedMotion, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useWinter } from "../lib/season";
import { pathOf, topAt, type Bit, type Path } from "../lib/snow";
import { air, buttons, deepen, ledgesNow, setFalls } from "../lib/snowing";
import { useCovered } from "./overlay";

// In milliseconds. It snows for a while and not all the time, which would keep the screen busy and use up the battery.
const FALL = 30_000;
/** How much lies on the cards, and after how long. */
const GROWS = [[300, 0.6], [7_000, 0.8], [16_000, 1]] as const;
const GROW = 900;
/** Between two lumps that come loose by themselves, while it snows and after that. */
const SOON = [900, 2_600] as const;
const LATER = [3_000, 8_000] as const;
/** How long something lies where it came down, before it is part of the snow there. */
const REST = 700;

/** In bytes. Phones with less are slow ones, and get fewer flakes. */
const SMALL = 3.6e9;
const FLAKES = (Device.totalMemory ?? SMALL) < SMALL ? 9 : 20;
/** More than this don't fall at once. */
const LUMPS = 12;
/** A flake comes down with about 40 to 100 dp in a second. */
const SIZES = [2.6, 6] as const;
const FLAKE = require("../../assets/images/snow/flake.png");

const between = (low: number, high: number) => low + Math.random() * (high - low);
const started = Date.now();
/** In seconds, so that everything in the air is in the same wind. */
const now = () => (Date.now() - started) / 1000;

/** Set once a phone could not keep up, until the app is closed. */
let tooSlow = false;
const giveUp = () => void (tooSlow = true);

/**
 * Snow over the whole app, whenever it comes to the front, and lumps that fall off the cards and buttons. It lets every touch through. It is
 * above the pages and never in one: glass draws the page behind it again with every change there.
 *
 * All of it is played by the phone itself (the native driver). With Reanimated, each frame would put the whole page together
 * again on Android, and scrolling would stutter.
 */
export function Snowfall({ started }: { /** The opening is over. */ started: boolean }) {
  const winter = useWinter();
  const still = useReducedMotion();
  const [front, setFront] = useState(true);
  useEffect(() => {
    const heard = AppState.addEventListener("change", (state) => {
      if (state !== "inactive") setFront(state === "active");
    });
    return () => heard.remove();
  }, []);
  useEffect(() => {
    if (winter && still) deepen(1, 0);
  }, [winter, still]);
  return winter && started && front && !still ? <Air /> : null;
}

type Lump = { id: number; size: number; path: Path };
let ids = 0;

function Air() {
  const covered = useCovered();
  const { height } = useWindowDimensions();
  const [slow, setSlow] = useState(tooSlow);
  const [falls, setFalling] = useState(!tooSlow);
  const [lumps, setLumps] = useState<Lump[]>([]);

  useEffect(() => {
    const timers = GROWS.map(([after, depth]) => setTimeout(() => deepen(depth, GROW), after));
    const end = setTimeout(() => setFalling(false), FALL);
    return () => [...timers, end].forEach(clearTimeout);
  }, []);
  useEffect(() => {
    setFalls(falls);
    return () => setFalls(false);
  }, [falls]);

  useEffect(() => {
    air.drop = (bits) => {
      const ledges = ledgesNow();
      setLumps((old) => [...old, ...bits.map((bit) => ({ id: ++ids, size: bit.size, path: pathOf(bit, ledges, height + 20, now(), 0.04) }))].slice(-LUMPS));
    };
    return () => void (air.drop = () => {});
  }, [height]);

  // Now and then something comes loose, most often where it is steep.
  useEffect(() => {
    if (covered) return;
    const [low, high] = falls ? SOON : LATER;
    let timer: ReturnType<typeof setTimeout>;
    const loosen = () => {
      // Not under the bar, and not where it would be gone at once.
      const seen = [...ledgesNow(), ...ledgesNow(buttons)].filter((ledge) => ledge.top > 130 && ledge.top < height - 90);
      const ledge = seen[Math.floor(Math.random() * seen.length)];
      if (ledge) {
        const wide = ledge.right - ledge.left;
        const side = Math.random() < 0.6 ? (Math.random() < 0.5 ? between(5, 16) : wide - between(5, 16)) : between(0.25, 0.75) * wide;
        const x = ledge.left + side;
        air.drop([{ x, y: topAt(ledge, x)! + 3, vx: 0, vy: 0, size: between(6, 12) }]);
      }
      timer = setTimeout(loosen, between(low, high));
    };
    timer = setTimeout(loosen, between(low, high));
    return () => clearTimeout(timer);
  }, [falls, covered, height]);

  function stop() {
    giveUp();
    setSlow(true);
    setFalling(false);
  }
  /** It breaks on the next card, and is gone. */
  function landed({ id, size, path }: Lump) {
    setLumps((old) => old.filter((lump) => lump.id !== id));
    if (!path.lands || size < 9) return;
    const [x, y] = [path.x.at(-1)!, path.y.at(-1)! - 2];
    air.drop(Array.from({ length: 3 }, () => ({ x, y, vx: between(-90, 90), vy: between(-150, -60), size: size * between(0.3, 0.45) })));
  }

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.sky]}>
      {falls ? <Watch onSlow={stop} /> : null}
      {slow ? null : Array.from({ length: FLAKES }, (_, i) => <Flake key={i} i={i} falls={falls} />)}
      {lumps.map((lump) => (
        <Falling key={lump.id} path={lump.path} size={lump.size} spin={lump.id % 2 ? 140 : -140} onDone={() => landed(lump)} />
      ))}
    </View>
  );
}

/** One flake after the other, as long as it snows. */
function Flake({ i, falls }: { i: number; falls: boolean }) {
  const { width, height } = useWindowDimensions();
  const fresh = (first: boolean) => {
    const size = between(...SIZES);
    // The first ones are on their way at different heights. Small ones are far away and fall behind the cards.
    const y = first ? between(-height * 0.6, height * 0.2) : between(-60, -10);
    return { id: ++ids, size, path: pathOf({ x: between(-20, width + 20), y, vx: 0, vy: 40, size }, size > 3.6 ? ledgesNow() : [], height + 12, now(), 0.5) };
  };
  const [flake, setFlake] = useState(() => (falls ? fresh(true) : null));
  return flake ? <Falling key={flake.id} path={flake.path} size={flake.size} star={i % 6 === 0} spin={i % 2 ? 90 : -90} onDone={() => setFlake(falls ? fresh(false) : null)} /> : null;
}

const SIZE = 12;
function Falling({ path, size, spin, star, onDone }: { path: Path; size: number; /** In degrees, on the whole way. */ spin: number; star?: boolean; onDone: () => void }) {
  const [time] = useState(() => new Animated.Value(0));
  const done = useEffectEvent(onDone);
  const lump = path.ms < 4_000 && !star && size > 6;
  useEffect(() => {
    const fall = Animated.timing(time, { toValue: 1, duration: path.ms, easing: Easing.linear, useNativeDriver: true });
    const melt = Animated.timing(time, { toValue: 2, duration: path.lands ? (lump ? 120 : REST) : 0, easing: Easing.linear, useNativeDriver: true });
    const all = Animated.sequence([fall, melt]);
    all.start(({ finished }) => finished && done());
    return () => all.stop();
  }, [time, path, lump]);
  const along = (places: number[]) => time.interpolate({ inputRange: path.at, outputRange: places, extrapolate: "clamp" });
  const look = {
    opacity: time.interpolate({ inputRange: [1, 2], outputRange: [1, 0], extrapolate: "clamp" }),
    transform: [{ translateX: along(path.x) }, { translateY: along(path.y) }, { rotate: time.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${spin}deg`], extrapolate: "clamp" }) }, { scale: ((star ? 2.6 : 1) * size) / SIZE }],
  };
  return <Animated.View style={[styles.bit, star ? null : lump ? styles.lump : styles.dot, look]}>{star ? <Image source={FLAKE} fadeDuration={0} style={styles.star} /> : null}</Animated.View>;
}

/** Looks for a few seconds how well the phone keeps up, once the app has settled. */
const WAIT = 4_000;
const LONG = 4_000;
/** In milliseconds between two frames. Under 40 in a second it is not worth it. */
const SLOW = 25;
function Watch({ onSlow }: { onSlow: () => void }) {
  const seen = useSharedValue({ frames: 0, ms: 0 });
  const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
    const { frames: count, ms } = seen.get();
    if (ms > LONG) return;
    // A single long wait is the app loading something.
    const next = { frames: count + 1, ms: ms + Math.min(100, timeSincePreviousFrame ?? 0) };
    seen.set(next);
    if (next.ms > LONG && next.ms / next.frames > SLOW) scheduleOnRN(onSlow);
  }, false);
  useEffect(() => {
    const start = setTimeout(() => frames.setActive(true), WAIT);
    const stop = setTimeout(() => frames.setActive(false), WAIT + 2 * LONG);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [frames]);
  return null;
}

const styles = StyleSheet.create({
  sky: { overflow: "hidden" },
  bit: { position: "absolute", left: -SIZE / 2, top: -SIZE / 2, width: SIZE, height: SIZE },
  star: { width: SIZE, height: SIZE },
  dot: { borderRadius: SIZE / 2, backgroundColor: "#B9D2F3" },
  lump: { borderTopLeftRadius: 7, borderTopRightRadius: 5, borderBottomLeftRadius: 5, borderBottomRightRadius: 6, experimental_backgroundImage: "linear-gradient(170deg, #EDF4FD 10%, #CFE0F7 60%, #A9C6EC 100%)" },
});
