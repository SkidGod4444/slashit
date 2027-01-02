import { Image, StyleSheet, useWindowDimensions, View } from "react-native";
import { useWinter } from "../lib/season";
import { useColors } from "./theme";

/** As high as its picture is for its width. */
const GROUND = 150 / 430;

/** Paper with warm light falling across it at the angle of the slash, and snow on the ground in winter. The glass above it needs something to catch. */
export function Backdrop({ footer }: { /** Leaves the bottom plain, so that the page can fade out into it above the buttons. */ footer?: boolean }) {
  const { background } = useColors();
  const { width } = useWindowDimensions();
  const winter = useWinter();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <View style={[styles.light, styles.top, { backgroundImage: `linear-gradient(142deg, #FFD9C0 0%, #FFE9DA 22%, ${background}00 52%)` }]} />
      {footer ? null : <View style={[styles.light, styles.bottom, { backgroundImage: `linear-gradient(322deg, #FFE3D1 0%, ${background}00 46%)` }]} />}
      {winter && !footer ? <Image source={require("../../assets/images/snow/ground.png")} fadeDuration={0} style={{ position: "absolute", bottom: 0, width, height: width * GROUND }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { position: "absolute", left: 0, right: 0 },
  top: { top: 0, height: 460 },
  bottom: { bottom: 0, height: 420 },
});
