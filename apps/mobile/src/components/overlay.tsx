import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { BackHandler, Keyboard, Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { feel } from "../lib/haptics";
import { GlassBackdrop } from "./glass";

type Options = { /** Runs when it is closed without a choice: a tap outside it, or Android's back. */ onDismiss?: () => void; /** It asks something, so only its own buttons close it. */ locked?: boolean; /** Darkens the page behind it. */ dim?: boolean };
type Entry = Options & { id: number; render: (close: () => void) => ReactNode };

let entries: Entry[] = [];
let count = 0;
const listeners = new Set<() => void>();
function set(next: Entry[]) {
  entries = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const remove = (id: number) => set(entries.filter((entry) => entry.id !== id));

/** Shows something above every screen, until it calls close. */
export function present(render: Entry["render"], options: Options = {}) {
  Keyboard.dismiss();
  set([...entries, { ...options, id: ++count, render }]);
}

/** Whether something is shown above the screens. */
export const useCovered = () => useSyncExternalStore(subscribe, () => entries.length > 0, () => false);

/** Holds the app, and what is shown above it. It is part of the same window, so glass in it can bend the page behind. */
export function OverlayHost({ over, children }: { /** Glass above every screen that lets the rest be used. */ over?: ReactNode; children: ReactNode }) {
  const open = useSyncExternalStore(subscribe, () => entries);
  const top = open.at(-1);
  useEffect(() => {
    if (!top) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      dismiss(top);
      return true;
    });
    return () => back.remove();
  }, [top]);
  return (
    <View style={styles.fill}>
      {/* It has to be right beside what is above it, or the glass there does not find it. */}
      <GlassBackdrop style={styles.fill} accessibilityElementsHidden={Boolean(top)} importantForAccessibility={top ? "no-hide-descendants" : "auto"}>
        {children}
      </GlassBackdrop>
      {over}
      {open.map((entry) => (
        <Animated.View key={entry.id} entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} accessibilityViewIsModal style={StyleSheet.absoluteFill}>
          <Pressable accessible={!entry.locked} accessibilityLabel={entry.locked ? undefined : "Close"} onPress={() => dismiss(entry)} style={[StyleSheet.absoluteFill, entry.dim === false ? null : styles.dim]} />
          {entry.render(() => remove(entry.id))}
        </Animated.View>
      ))}
    </View>
  );
}

function dismiss(entry: Entry) {
  if (entry.locked) return feel.tick();
  remove(entry.id);
  entry.onDismiss?.();
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dim: { backgroundColor: "rgba(40, 22, 12, 0.3)" },
});
