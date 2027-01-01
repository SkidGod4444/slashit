import { use, useEffect, useRef, useState } from "react";
import { Animated as Native, Image, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { measure, useAnimatedRef, useAnimatedStyle, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { feel } from "../lib/haptics";
import { useWinter } from "../lib/season";
import { knock, land, patternWide, PATTERN, placesOn, push, ROUND, sink, slide, type Bit, type Ledge, type Place } from "../lib/snow";
import { air, cards, lies, useSnow } from "../lib/snowing";
import { InView, Scrolls } from "./motion";

// Drawn in assets/logo/snow, from the same places that the snow moves on.
const MIDDLE = require("../../assets/images/snow/cap.png");
const LEFT = require("../../assets/images/snow/corner-left.png");
const RIGHT = require("../../assets/images/snow/corner-right.png");
/** Where the edge of the card is in them, how high the middle is, and how large a corner is, and how much of it is beside the card. */
const EDGE = 18;
const HIGH = 34;
const CORNER = 60;
const BESIDE = 12;
/** The middle ends round, and a little under the corners. */
const OVER = 7;
/** So much above and below the edge of the card takes touches for the snow. The rest stays for what is over the card and in it. */
const ABOVE = 11;
const BELOW = 8;
/** The places are drawn wider than they are, so that they run together. */
const SPREAD = 2.5;
const PUFF = 30;
/** In dp of snow: how much makes a lump of its own when it falls. */
const LUMP = 9;

/** Snow on a card. It goes right after the card, in a view that only holds the two. A finger can push it along and off. */
export function SnowCap({ radius }: { /** How round the card's corners are. */ radius: number }) {
  const winter = useWinter();
  const page = use(Scrolls);
  return winter && page ? <Snow radius={radius} /> : null;
}

const drop = (lumps: Bit[]) => air.drop(lumps);

/** It is a picture until someone touches it, because there is snow on every card and each place of its own takes time to draw. */
function Snow({ radius }: { radius: number }) {
  const { depth, falls } = useSnow();
  const inView = use(InView);
  const box = useAnimatedRef<View>();
  const [width, setWidth] = useState(0);
  // No two cards look the same.
  const [shift] = useState(() => Math.floor(Math.random() * PATTERN));
  const [moves, setMoves] = useState(false);

  useEffect(() => {
    if (!inView || !width) return;
    const where = (tell: (ledge: Ledge) => void) => box.current?.measureInWindow((x, y, wide) => tell({ left: x, right: x + wide, top: y + EDGE, radius }));
    cards.add(where);
    return () => void cards.delete(where);
  }, [inView, width, radius, box]);

  const places = placesOn(width, radius, shift);
  const size = radius / ROUND;
  const room = width - 2 * radius;
  const pattern = patternWide(width, radius);
  const from = (-shift * pattern) / PATTERN;
  const corner = { position: "absolute", top: EDGE - EDGE * size, width: CORNER * size, height: CORNER * size } as const;
  return (
    <View ref={box} collapsable={false} pointerEvents="box-none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.cap}>
      {room > 0 ? (
        <>
          {moves ? null : (
            <>
              <Native.View pointerEvents="none" style={[styles.middle, { left: radius - OVER, width: room + 2 * OVER, transform: [{ scaleY: lies }] }]}>
                {[from + OVER, from + OVER + pattern].map((left, i) => (left < room + 2 * OVER ? <Image key={i} source={MIDDLE} fadeDuration={0} resizeMode="stretch" style={{ position: "absolute", top: 0, left, width: pattern, height: HIGH }} /> : null))}
              </Native.View>
              {[LEFT, RIGHT].map((source, i) => (
                <Native.View key={i} pointerEvents="none" style={[corner, i ? { right: -BESIDE * size } : { left: -BESIDE * size }, { opacity: lies.interpolate({ inputRange: [0.3, 0.6], outputRange: [0, 1], extrapolate: "clamp" }) }]}>
                  <Image source={source} fadeDuration={0} style={{ width: corner.width, height: corner.height }} />
                </Native.View>
              ))}
            </>
          )}
          <Moving key={places.length} box={box} places={places} depth={depth} falls={falls && inView} moves={moves} setMoves={setMoves} />
        </>
      ) : null}
    </View>
  );
}

/** The snow as it slides, and the finger that pushes it. */
function Moving({ box, places, depth, falls, moves, setMoves }: { box: ReturnType<typeof useAnimatedRef<View>>; places: Place[]; depth: number; falls: boolean; moves: boolean; setMoves: (moves: boolean) => void }) {
  const xs = places.map((place) => place.x);
  const ys = places.map((place) => place.y);
  const most = places.map((place) => place.most);
  const deep = places.map((place) => place.deep * depth);
  const snow = useSharedValue<number[]>([]);
  const finger = useSharedValue({ x: 0, last: 0, way: 1, on: false, felt: 0 });

  function start() {
    setMoves(true);
    frames.setActive(true);
    feel.tick();
  }
  function rest() {
    frames.setActive(false);
  }
  /** What goes over an edge comes off as lumps, so a little waits there until there is enough for one. */
  const waits = useSharedValue({ left: 0, right: 0 });
  const spill = (amount: number, x: number, y: number, vx: number, vy: number) => {
    "worklet";
    const at = measure(box);
    if (!at) return;
    const count = Math.min(6, Math.ceil(amount / LUMP));
    const lumps: Bit[] = [];
    for (let i = 0; i < count; i++) {
      const size = 5 + Math.sqrt((amount / count) * 9) * (0.7 + Math.random() * 0.5);
      lumps.push({ x: at.pageX + x + (Math.random() - 0.5) * 12, y: at.pageY + EDGE + y - Math.random() * 10, vx: vx * (0.5 + Math.random() * 0.6), vy: vy * (0.4 + Math.random() * 0.8), size: Math.min(18, size) });
    }
    scheduleOnRN(drop, lumps);
  };
  // It only runs while something slides: each change inside of a page has the glass above it drawn again.
  const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
    if (!snow.get().length) return;
    const seconds = Math.min(0.05, (timeSincePreviousFrame ?? 16) / 1000);
    const { x, last, way, on } = finger.get();
    const end = xs.length - 1;
    let moving = on;
    let { left, right } = waits.get();
    snow.modify((all) => {
      // The same speed on a screen that draws more often.
      for (let i = 0; i < Math.max(1, Math.round(seconds * 120)); i++) {
        if (on) {
          // Each time, or it slides past the finger and lies behind it again.
          const off = push(all, xs, i ? x : last, x, way);
          if (way < 0) left += off;
          else right += off;
        }
        const slid = slide(all, most);
        left += slid.left;
        right += slid.right;
        moving = moving || slid.moves;
      }
      return all;
    });
    if (left > LUMP || (!moving && left > 1)) {
      spill(left, xs[0]!, ys[0]!, on ? -30 : -12, on ? -40 : 0);
      left = 0;
    }
    if (right > LUMP || (!moving && right > 1)) {
      spill(right, xs[end]!, ys[end]!, on ? 30 : 12, on ? -40 : 0);
      right = 0;
    }
    waits.set({ left, right });
    if (on) finger.set({ ...finger.get(), last: x });
    if (!moving) scheduleOnRN(rest);
  }, false);

  const begin = () => {
    "worklet";
    if (!snow.get().length) snow.set([...deep]);
    scheduleOnRN(start);
  };
  const rub = Gesture.Pan()
    .activeOffsetX([-4, 4])
    // Up or down is for scrolling the page.
    .failOffsetY([-14, 14])
    .hitSlop({ bottom: 8, left: 10, right: 10 })
    .onBegin(({ x }) => finger.set({ x, last: x, way: 1, on: false, felt: x }))
    .onStart(() => {
      // From here on, or the snow comes to rest before the finger has moved on.
      finger.set({ ...finger.get(), on: true });
      begin();
    })
    .onUpdate(({ x, velocityX }) => {
      const { last, felt } = finger.get();
      const far = Math.abs(x - felt) > 26;
      finger.set({ x, last, way: velocityX < 0 ? -1 : 1, on: true, felt: far ? x : felt });
      if (far) scheduleOnRN(feel.tick);
    })
    .onFinalize(() => finger.set({ ...finger.get(), on: false }));
  const poke = Gesture.Tap().onEnd(({ x }) => {
    begin();
    snow.modify((all) => {
      const off = knock(all, xs, x);
      spill(off, x, -4, x < xs[xs.length - 1]! / 2 ? -50 : 50, -260);
      return all;
    });
  });

  // What is missing comes back while it snows, and heaps sink. Once it is as it was, this is a picture again.
  useEffect(() => {
    if (!moves || !falls) return;
    const timer = setInterval(() => {
      snow.modify((all) => {
        "worklet";
        let more = sink(all, deep, 1);
        for (let i = 0; i < 3; i++) more = land(all, deep, 1.4, Math.random()) || more;
        if (!more && !finger.get().on) scheduleOnRN(setMoves, false);
        return all;
      });
      frames.setActive(true);
    }, 400);
    return () => clearInterval(timer);
  });
  useEffect(() => {
    if (!moves) snow.set([]);
  }, [moves, snow]);

  return (
    <>
      {moves ? (
        <View pointerEvents="none" style={styles.places}>
          {[true, false].map((behind) => places.map((place, i) => <Puff key={`${behind}${i}`} snow={snow} i={i} behind={behind} x={place.x} y={place.y} turn={place.turn} hang={place.hang} wide={place.wide} />))}
        </View>
      ) : null}
      <GestureDetector gesture={Gesture.Exclusive(rub, poke)}>
        <View style={styles.touch} />
      </GestureDetector>
    </>
  );
}

/** One place. It stands on the outline of the card and only gets higher and lower. */
function Puff({ snow, i, behind, x, y, turn, hang, wide }: { snow: SharedValue<number[]>; i: number; /** The blue that shows around the white. */ behind: boolean } & Pick<Place, "x" | "y" | "turn" | "hang" | "wide">) {
  const a = (turn * Math.PI) / 180;
  const style = useAnimatedStyle(() => {
    const high = snow.get()[i] ?? 0;
    // Thin snow holds on to less of the edge.
    const part = Math.min(1, high / 5);
    const down = hang * part;
    const middle = (high - down) / 2;
    const more = behind ? 0.8 * part : 0;
    return {
      opacity: high < 0.25 ? 0 : 1,
      transform: [
        { translateX: x + Math.sin(a) * middle },
        { translateY: y - Math.cos(a) * middle + more },
        { rotate: `${turn}deg` },
        { scaleX: (wide * SPREAD * (0.6 + 0.4 * part) + 2 * more) / PUFF },
        { scaleY: (high + down + 2 * more) / PUFF },
      ],
    };
  });
  return <Animated.View style={[styles.puff, behind ? styles.behind : styles.white, style]} />;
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
