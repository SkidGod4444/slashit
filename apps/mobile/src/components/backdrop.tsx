import { StyleSheet, View } from "react-native";
import { useColors } from "./theme";

/** Paper with warm light falling across it at the angle of the slash. The glass above it needs something to catch. */
export function Backdrop({ footer }: { /** Leaves the bottom plain, so that the page can fade out into it above the buttons. */ footer?: boolean }) {
  const { background } = useColors();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <View style={[styles.light, styles.top, { backgroundImage: `linear-gradient(142deg, #FFD9C0 0%, #FFE9DA 22%, ${background}00 52%)` }]} />
      {footer ? null : <View style={[styles.light, styles.bottom, { backgroundImage: `linear-gradient(322deg, #FFE3D1 0%, ${background}00 46%)` }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { position: "absolute", left: 0, right: 0 },
  top: { top: 0, height: 460 },
  bottom: { bottom: 0, height: 420 },
});
