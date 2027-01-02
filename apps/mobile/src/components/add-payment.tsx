import type { Group } from "@slashit/core";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, withSpring, ZoomIn, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText } from "../lib/api";
import { tell } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { friendsIn } from "../lib/groups";
import { feel } from "../lib/haptics";
import { pickPicture, takePicture } from "../lib/pick";
import { Glass } from "./glass";
import { Camera, Picture } from "./icons";
import { BOUNCE, Press, SPRING } from "./motion";
import { present } from "./overlay";
import { SnowyPress } from "./snowy-press";
import { Text } from "./text";
import { useColors } from "./theme";

/** The room to leave at the end of a list, so that its last row is not under the button. */
export const ADD_PAYMENT_SPACE = 104;

/** Starts a payment from a picture. */
export function usePictureStart(group?: Group) {
  const router = useRouter();
  const { startFromImage } = useDraft();
  const [reading, setReading] = useState(false);
  async function from(get: () => Promise<string | null>) {
    setReading(true);
    try {
      const uri = await get();
      if (!uri) return;
      await startFromImage(uri, await forGroup(group));
      router.push("/review");
    } catch (problem) {
      tell("Could not open that picture", errorText(problem));
    } finally {
      setReading(false);
    }
  }
  return { reading, fromPhoto: () => from(takePicture), fromScreenshot: () => from(pickPicture) };
}

/** Starts a payment without one. */
export function useTypedStart(group?: Group) {
  const router = useRouter();
  const { startEmpty } = useDraft();
  return () => {
    // Everyone in the group is ticked there, so nobody has to be looked up yet.
    startEmpty(group && { group, friends: [] });
    router.push("/new-payment");
  };
}
const forGroup = async (group?: Group) => group && { group, friends: await friendsIn(group) };

/** A glass button that floats over Home, or over a group to add a payment for it. It shrinks while you scroll down, and opens into the ways to add a payment. */
export function AddPayment({ small, group }: { /** 1 to shrink it to a plus sign, 0 for its full size. */ small?: SharedValue<number>; group?: Group }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const typeIn = useTypedStart(group);
  const { reading, fromPhoto, fromScreenshot } = usePictureStart(group);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(0);
  const turned = useDerivedValue(() => withSpring(open ? 1 : 0, BOUNCE));
  const folded = useDerivedValue(() => withSpring(open || (small?.get() && !reading) ? 1 : 0, SPRING));
  const plus = useAnimatedStyle(() => ({ transform: [{ rotate: `${135 * turned.get()}deg` }] }));
  const words = useAnimatedStyle(() => ({ width: Math.max(0, label * (1 - folded.get())), opacity: 1 - folded.get() }));

  function show() {
    feel.tap();
    setOpen(true);
    present(
      (close) => {
        const then = (go: () => void) => () => {
          close();
          setOpen(false);
          go();
        };
        return <Ways bottom={insets.bottom + 16} onPhoto={then(fromPhoto)} onScreenshot={then(fromScreenshot)} onHand={then(typeIn)} onClose={then(() => {})} />;
      },
      { onDismiss: () => setOpen(false) },
    );
  }
  const text = reading ? "Reading picture" : "Add payment";
  return (
    <View style={[styles.corner, { bottom: insets.bottom + 16 }]} pointerEvents="box-none">
      <SnowyPress radius={29} accessibilityLabel={text} accessibilityState={{ expanded: open, disabled: reading }} disabled={reading || open} onPress={show}>
        <Glass tint={colors.brand} style={styles.add}>
          <Animated.View style={plus}>
            <Plus />
          </Animated.View>
          <Animated.View style={[styles.words, words]}>
            <View style={styles.room}>
              <Text numberOfLines={1} onLayout={(event) => setLabel(event.nativeEvent.layout.width)} style={[styles.label, { color: colors.onAccent }]}>
                {text}
              </Text>
            </View>
          </Animated.View>
        </Glass>
      </SnowyPress>
    </View>
  );
}

/** The ways, above the page, with a cross where the button was. */
function Ways({ bottom, onPhoto, onScreenshot, onHand, onClose }: { bottom: number; onPhoto: () => void; onScreenshot: () => void; onHand: () => void; onClose: () => void }) {
  const colors = useColors();
  const way = (name: string, icon: ReactNode, onPress: () => void, order: number) => (
    <Animated.View entering={ZoomIn.springify(BOUNCE.duration).dampingRatio(BOUNCE.dampingRatio).delay(order * 45)} style={{ transformOrigin: "bottom right" }}>
      <Press onPress={onPress}>
        <Glass thick style={styles.way}>
          <View style={styles.icon}>{icon}</View>
          <Text style={{ fontSize: 18, fontWeight: "700", color: colors.accent }}>{name}</Text>
        </Glass>
      </Press>
    </Animated.View>
  );
  return (
    <View style={[styles.corner, { bottom }]} pointerEvents="box-none">
      {way("Take a photo", <Camera color={colors.accent} />, onPhoto, 2)}
      {way("Pick a screenshot", <Picture color={colors.accent} />, onScreenshot, 1)}
      {way("Type the amount", <Text style={{ fontSize: 23, lineHeight: 28, fontWeight: "700", color: colors.accent }}>₹</Text>, onHand, 0)}
      <Press accessibilityLabel="Close" onPress={onClose}>
        <Glass tint={colors.brand} style={styles.add}>
          <View style={{ transform: [{ rotate: "45deg" }] }}>
            <Plus />
          </View>
        </Glass>
      </Press>
    </View>
  );
}

function Plus() {
  const { onAccent } = useColors();
  return (
    <View style={styles.plus}>
      <View style={[styles.stroke, { backgroundColor: onAccent }]} />
      <View style={[styles.stroke, styles.upright, { backgroundColor: onAccent }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  corner: { position: "absolute", right: 16, alignItems: "flex-end", gap: 10 },
  add: { height: 58, minWidth: 58, flexDirection: "row", alignItems: "center", paddingHorizontal: 18, borderRadius: 29 },
  plus: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  stroke: { position: "absolute", width: 18, height: 3, borderRadius: 1.5 },
  upright: { transform: [{ rotate: "90deg" }] },
  words: { height: 26, overflow: "hidden" },
  // Always wide enough for the words, so that they are measured at full length while the button around them changes size.
  room: { position: "absolute", left: 0, width: 320, alignItems: "flex-start" },
  label: { paddingLeft: 10, fontSize: 19, lineHeight: 26, fontWeight: "700" },
  way: { height: 58, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 20, paddingRight: 24, borderRadius: 29 },
  icon: { width: 24, alignItems: "center" },
});
