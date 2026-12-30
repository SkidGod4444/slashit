import { Image } from "expo-image";
import { ImageManipulator, SaveFormat, type ImageRef } from "expo-image-manipulator";
import { Observe } from "expo-observe";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { coverScale, cropOf, keepCovered, zoomAround, type Placing } from "../lib/crop";
import { tell } from "../lib/dialogs";
import { feel } from "../lib/haptics";
import { Action } from "./action";
import { Turn } from "./icons";
import { Intro } from "./intro";
import { SPRING } from "./motion";
import { present } from "./overlay";
import { RoundButton } from "./round-button";
import { Spinner } from "./spinner";
import { useColors } from "./theme";

/** Large enough for the biggest place it is shown at, and quick to send. */
const SAVED = 768;
/** Photos from a camera are far larger than a screen. Working on a smaller one keeps the movement smooth. */
const WORKED_ON = 2048;
const MARGIN = 24;
const START: Placing = { zoom: 1, x: 0, y: 0 };

/** Lets someone place their photo under a round window. Gives a new file, or null when they changed their mind. */
export const cropPhoto = (uri: string) =>
  new Promise<string | null>((resolve) => {
    present(
      (close) => (
        <Cropper
          uri={uri}
          onDone={(cut) => {
            close();
            resolve(cut);
          }}
        />
      ),
      { dim: false, onDismiss: () => resolve(null) },
    );
  });

function Cropper({ uri, onDone }: { uri: string; onDone: (cut: string | null) => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [picture, setPicture] = useState<ImageRef | null>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState(false);
  const placing = useSharedValue(START);
  const zoomBefore = useSharedValue(1);

  useEffect(() => {
    let here = true;
    // This gives the photo standing the right way up, whichever way the camera was held.
    ImageManipulator.manipulate(uri, { maxWidth: WORKED_ON, maxHeight: WORKED_ON }).renderAsync().then(
      (opened) => here && setPicture(opened),
      () => {
        if (!here) return;
        onDone(null);
        tell("Could not open that picture", "Try another one.");
      },
    );
    return () => {
      here = false;
    };
    // Each photo gets its own screen, so this runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const window = Math.max(0, Math.min(stage.width - 2 * MARGIN, stage.height - 2 * MARGIN));
  const size = picture ? { width: picture.width, height: picture.height } : { width: 1, height: 1 };
  const scale = coverScale(size, window);

  const move = Gesture.Pan()
    .averageTouches(true)
    .onChange((event) => {
      const { zoom, x, y } = placing.get();
      placing.set(keepCovered(size, window, { zoom, x: x + event.changeX, y: y + event.changeY }));
    });
  const pinch = Gesture.Pinch()
    .onStart(() => zoomBefore.set(placing.get().zoom))
    .onUpdate((event) => {
      const point = { x: event.focalX - stage.width / 2, y: event.focalY - stage.height / 2 };
      placing.set(keepCovered(size, window, zoomAround(placing.get(), zoomBefore.get() * event.scale, point)));
    });
  const twice = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      const now = placing.get();
      const point = { x: event.x - stage.width / 2, y: event.y - stage.height / 2 };
      placing.set(withSpring(keepCovered(size, window, zoomAround(now, now.zoom > 1.05 ? 1 : 2, point)), SPRING));
    });
  const placed = useAnimatedStyle(() => {
    const { zoom, x, y } = placing.get();
    return { transform: [{ translateX: x }, { translateY: y }, { scale: zoom }] };
  });

  /** Runs one step on the photo, with everything else waiting for it. */
  async function run(step: (picture: ImageRef) => Promise<void>) {
    if (!picture || busy) return;
    setBusy(true);
    try {
      await step(picture);
    } catch (error) {
      Observe.reportError(error);
      tell("That did not work", "Try again, or pick another picture.");
    }
    setBusy(false);
  }
  const turn = () =>
    run(async (old) => {
      setPicture(await ImageManipulator.manipulate(old).rotate(90).renderAsync());
      placing.set(START);
      feel.tick();
    });
  const save = () =>
    run(async (whole) => {
      const cut = cropOf(size, window, placing.get());
      const context = ImageManipulator.manipulate(whole).crop(cut);
      if (cut.width > SAVED) context.resize({ width: SAVED, height: SAVED });
      const { uri: file } = await (await context.renderAsync()).saveAsync({ format: SaveFormat.WEBP, compress: 0.9 });
      onDone(file);
    });

  // One view with a very wide border leaves a round hole over the photo.
  const rim = Math.max(stage.width, stage.height);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.words}>
        <Intro title="Adjust your photo" text="Drag to move, pinch to zoom." />
      </View>
      <GestureDetector gesture={Gesture.Race(twice, Gesture.Simultaneous(move, pinch))}>
        <View accessible accessibilityRole="image" accessibilityLabel="Your photo in a round window" onLayout={(event) => setStage(event.nativeEvent.layout)} style={styles.stage}>
          {picture && window ? (
            <Animated.View style={placed}>
              <Image source={picture} contentFit="fill" style={{ width: size.width * scale, height: size.height * scale }} />
            </Animated.View>
          ) : (
            <Spinner />
          )}
          {picture && window ? (
            <>
              <View pointerEvents="none" style={[styles.over, { width: window + 2 * rim, height: window + 2 * rim, borderRadius: window / 2 + rim, borderWidth: rim, borderColor: `${colors.background}D9` }]} />
              <View pointerEvents="none" style={[styles.over, { width: window + 6, height: window + 6, borderRadius: window / 2 + 3, borderWidth: 3, borderColor: colors.brand }]} />
            </>
          ) : null}
        </View>
      </GestureDetector>
      <View style={styles.turn}>
        <RoundButton label="Turn the photo" onPress={turn}>
          <Turn color={colors.accent} />
        </RoundButton>
      </View>
      <View style={styles.row}>
        <View style={styles.half}>
          <Action variant="outlined" label="Cancel" onPress={() => onDone(null)} />
        </View>
        <View style={styles.half}>
          <Action label={busy ? "One moment" : "Use photo"} disabled={busy || !picture} onPress={save} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  words: { paddingHorizontal: 20 },
  stage: { flex: 1, marginVertical: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  over: { position: "absolute" },
  turn: { alignItems: "center", paddingBottom: 18 },
  row: { flexDirection: "row", gap: 10, paddingHorizontal: 20 },
  half: { flex: 1 },
});
