import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

export type GlassProps = {
  /** Colours the glass, for the one thing on screen to press. */
  tint?: string;
  /** Milkier glass, for text to be read on. */
  thick?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/** The shadow under a pane, which lifts it off the page. */
export const LIFT = { clear: "0 6px 18px rgba(90, 40, 10, 0.16), 0 0 1px rgba(90, 40, 10, 0.35)", tinted: "0 8px 22px rgba(160, 60, 0, 0.34)" };

/** A see-through sheet with a lit edge, where there is no glass that bends what is behind it. */
export function TintedGlass({ tint, thick, style, children }: GlassProps) {
  return <View style={[styles.glass, tint ? [styles.tinted, { backgroundColor: `${tint}EB` }] : [styles.clear, { backgroundColor: `#FFFDF9${thick ? "F5" : "DB"}` }], style]}>{children}</View>;
}

const styles = StyleSheet.create({
  glass: { borderWidth: 1, borderCurve: "continuous" },
  clear: { borderColor: "#FFFFFF", boxShadow: LIFT.clear },
  tinted: { borderColor: "rgba(255, 255, 255, 0.45)", boxShadow: `${LIFT.tinted}, inset 0 1px 6px rgba(255, 255, 255, 0.45)` },
});
