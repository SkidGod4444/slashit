import { use, useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { feel } from "../lib/haptics";
import { Pile } from "../lib/pile";
import { useWinter } from "../lib/season";
import { patternWide, PATTERN, placesOn, ROUND, type Bit, type Ledge, type Place } from "../lib/snow";
import { air, cards, lies, useSnow } from "../lib/snowing";
import { InView, Scrolls } from "./motion";

// Drawn in assets/logo/snow, from the same places that the snow moves on.
export const MIDDLE = require("../../assets/images/snow/cap.png");
export const LEFT = require("../../assets/images/snow/corner-left.png");
export const RIGHT = require("../../assets/images/snow/corner-right.png");
/** Where the edge of the card is in them, how high the middle is, and how large a corner is, and how much of it is beside the card. */
export const EDGE = 18;
export const HIGH = 34;
export const CORNER = 60;
export const BESIDE = 12;
/** The middle ends round, and a little under the corners. */
export const OVER = 7;
/** So much above and below the edge of the card takes touches for the snow. The rest stays for what is over the card and in it. */
const ABOVE = 11;
const BELOW = 8;
/** The places are drawn wider than they are, so that they run together. */
const SPREAD = 2.5;
const PUFF = 30;
/** Snow on a card. It goes right after the card, in a view that only holds the two. A finger can push it along and off. */
export function SnowCap({ radius }: { /** How round the card's corners are. */ radius: number }) {
  const winter = useWinter();
  const page = use(Scrolls);
  return winter && page ? <Snow radius={radius} /> : null;
}

/** What falls off as lumps: more snow makes more of them, and larger ones. */
function lumpsOf(amount: number, x: number, y: number, vx: number, vy: number): Bit[] {
  const count = Math.min(6, Math.ceil(amount / 9));
  return Array.from({ length: count }, () => ({
    x: x + (Math.random() - 0.5) * 12,
    y: y - Math.random() * 10,
    vx: vx * (0.5 + Math.random() * 0.6),
    vy: vy * (0.4 + Math.random() * 0.8),
    size: Math.min(18, 5 + Math.sqrt((amount / count) * 9) * (0.7 + Math.random() * 0.5)),
  }));
}

/** The snow of a card of this width while it moves, and how high it is at each place, on the phone's own side. */
type Heap = { width: number; pile: Pile; heights: Animated.Value[] };

/** It is a picture until someone touches it, because there is snow on every card and each place of its own takes time to draw. */
function Snow({ radius }: { radius: number }) {
  const { depth, falls } = useSnow();
  const inView = use(InView);
  const box = useRef<ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState(0);
  // No two cards look the same.
  const [shift] = useState(() => Math.floor(Math.random() * PATTERN));
  const [heap, setHeap] = useState<Heap | null>(null);
  /** The same one, for a finger that is faster than the screen. */
  const now = useRef<Heap | null>(null);
  const finger = useRef({ from: 0, felt: 0 });

  useEffect(() => {
    if (!inView || !width) return;
    const where = (tell: (ledge: Ledge) => void) => box.current?.measureInWindow((x, y, wide) => tell({ left: x, right: x + wide, top: y + EDGE, radius }));
    cards.add(where);
    return () => void cards.delete(where);
  }, [inView, width, radius, box]);

  const places = placesOn(width, radius, shift);
  const moving = heap?.width === width ? heap : null;
  const size = radius / ROUND;
  const room = width - 2 * radius;
  const pattern = patternWide(width, radius);
  const from = (-shift * pattern) / PATTERN;
  const corner = { position: "absolute", top: EDGE - EDGE * size, width: CORNER * size, height: CORNER * size } as const;

  function rest() {
    now.current?.pile.stop();
    now.current = null;
    setHeap(null);
  }
  function fall(amount: number, x: number, y: number, vx: number, vy: number) {
    box.current?.measureInWindow((left, top) => air.drop(lumpsOf(amount, left + x, top + EDGE + y, vx, vy)));
  }
  function start(): Pile {
    if (now.current?.width === width) return now.current.pile;
    now.current?.pile.stop();
    const deep = places.map((place) => place.deep * depth);
    const pile = new Pile(places, deep);
    const heights = deep.map((high) => new Animated.Value(high, { useNativeDriver: true }));
    pile.onShow = (i, high) => heights[i]!.setValue(high);
    pile.onFall = (amount, x, y, pushed) => fall(amount, x, y, (x < width / 2 ? -1 : 1) * (pushed ? 30 : 12), pushed ? -40 : 0);
    now.current = { width, pile, heights };
    setHeap(now.current);
    return pile;
  }

  const rub = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-4, 4])
    // Up or down is for scrolling the page.
    .failOffsetY([-14, 14])
    .hitSlop({ bottom: 8, left: 10, right: 10 })
    .onBegin(({ x }) => {
      finger.current = { from: x, felt: x };
    })
    .onStart(({ x }) => {
      const pile = start();
      pile.touch(finger.current.from);
      pile.move(x);
      pile.run();
      feel.tick();
    })
    .onUpdate(({ x }) => {
      now.current?.pile.move(x);
      if (Math.abs(x - finger.current.felt) < 26) return;
      finger.current.felt = x;
      feel.tick();
    })
    .onFinalize(() => now.current?.pile.lift());
  const poke = Gesture.Tap()
    .runOnJS(true)
    .onEnd(({ x }) => {
      const pile = start();
      fall(pile.tap(x), x, -4, x < width / 2 ? -50 : 50, -260);
      pile.run();
      feel.tick();
    });

  // What is missing comes back while it snows, and heaps sink. Once it is as it was, this is a picture again.
  useEffect(() => {
    if (!moving || !falls || !inView) return;
    const deep = places.map((place) => place.deep * depth);
    const timer = setInterval(() => {
      if (moving.pile.refill(deep, Math.random)) moving.pile.run();
      else rest();
    }, 400);
    return () => clearInterval(timer);
  });
  useEffect(() => () => now.current?.pile.stop(), []);

  return (
    <View ref={box} collapsable={false} pointerEvents="box-none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.cap}>
      {room > 0 ? (
        <>
          {moving ? (
            <View pointerEvents="none" style={styles.places}>
              {[true, false].map((behind) => places.map((place, i) => <Puff key={`${behind}${i}`} high={moving.heights[i]!} behind={behind} x={place.x} y={place.y} turn={place.turn} hang={place.hang} wide={place.wide} />))}
            </View>
          ) : (
            <>
              <Animated.View pointerEvents="none" style={[styles.middle, { left: radius - OVER, width: room + 2 * OVER, transform: [{ scaleY: lies }] }]}>
                {[from + OVER, from + OVER + pattern].map((left, i) => (left < room + 2 * OVER ? <Image key={i} source={MIDDLE} fadeDuration={0} resizeMode="stretch" style={{ position: "absolute", top: 0, left, width: pattern, height: HIGH }} /> : null))}
              </Animated.View>
              {[LEFT, RIGHT].map((source, i) => (
                <Animated.View key={i} pointerEvents="none" style={[corner, i ? { right: -BESIDE * size } : { left: -BESIDE * size }, { opacity: lies.interpolate({ inputRange: [0.3, 0.6], outputRange: [0, 1], extrapolate: "clamp" }) }]}>
                  <Image source={source} fadeDuration={0} style={{ width: corner.width, height: corner.height }} />
                </Animated.View>
              ))}
            </>
          )}
          <GestureDetector gesture={Gesture.Exclusive(rub, poke)}>
            <View style={styles.touch} />
          </GestureDetector>
        </>
      ) : null}
    </View>
  );
}

/** Thin snow holds on to less of the edge. From here on it holds on to all of it. */
const THICK = 5;

/** One place. It stands on the outline of the card and only gets higher and lower, which the phone does without the page being laid out again. */
function Puff({ high, behind, x, y, turn, hang, wide }: { high: Animated.Value; /** The blue that shows around the white. */ behind: boolean } & Pick<Place, "x" | "y" | "turn" | "hang" | "wide">) {
  const a = (turn * Math.PI) / 180;
  // Each of these is a straight line below THICK, and another one above it.
  const along = (value: (middle: number, part: number, more: number, tall: number) => number) =>
    high.interpolate({
      inputRange: [0, THICK, THICK + 100],
      outputRange: [0, THICK, THICK + 100].map((h) => {
        const part = Math.min(1, h / THICK);
        const down = hang * part;
        const more = behind ? 0.8 * part : 0;
        return value((h - down) / 2, part, more, h + down);
      }),
    });
  return (
    <Animated.View
      style={[
        styles.puff,
        behind ? styles.behind : styles.white,
        {
          opacity: high.interpolate({ inputRange: [0.2, 0.25], outputRange: [0, 1], extrapolate: "clamp" }),
          transform: [
            { translateX: along((middle) => x + Math.sin(a) * middle) },
            { translateY: along((middle, _, more) => y - Math.cos(a) * middle + more) },
            { rotate: `${turn}deg` },
            { scaleX: along((_, part, more) => (wide * SPREAD * (0.6 + 0.4 * part) + 2 * more) / PUFF) },
            { scaleY: along((_middle, _part, more, tall) => (tall + 2 * more) / PUFF) },
          ],
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  cap: { position: "absolute", top: -EDGE, left: 0, right: 0, height: HIGH },
  middle: { position: "absolute", top: 0, height: HIGH, overflow: "hidden", borderBottomLeftRadius: 12, borderBottomRightRadius: 12, transformOrigin: ["50%", EDGE, 0] },
  places: { position: "absolute", top: EDGE, left: 0 },
  puff: { position: "absolute", left: -PUFF / 2, top: -PUFF / 2, width: PUFF, height: PUFF, borderRadius: PUFF / 2 },
  behind: { backgroundColor: "#B4CDEE" },
  white: { experimental_backgroundImage: "linear-gradient(180deg, #FFFFFF 50%, #E4EEFB 100%)" },
  touch: { position: "absolute", top: EDGE - ABOVE, left: 0, right: 0, height: ABOVE + BELOW },
});
