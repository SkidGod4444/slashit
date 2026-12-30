import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import { Platform, processColor, StyleSheet, View, type ViewProps } from "react-native";
import { LIFT, TintedGlass, type GlassProps } from "./tinted-glass";

/** Our own glass, in modules/glass. It needs Android 13. */
const REAL = Number(Platform.Version) >= 33 && requireOptionalNativeModule("SlashitGlass") !== null;
const Pane = REAL ? requireNativeView<ViewProps & { radius: number; blur: number; tint: number }>("SlashitGlass", "GlassPane") : null;

/** What glass shows through. Glass has to be beside it, not in it, or it would have to show itself. */
export const GlassBackdrop: ComponentType<ViewProps> = REAL ? requireNativeView("SlashitGlass", "GlassBackdrop") : View;

/** Glass that blurs what is behind it and bends it at the edge. */
export function Glass(props: GlassProps) {
  if (!Pane) return <TintedGlass {...props} />;
  const { tint, thick, style, children } = props;
  const { borderRadius } = StyleSheet.flatten(style) ?? {};
  const color = tint ? `${tint}E0` : `#FFFDF9${thick ? "B0" : "57"}`;
  return (
    <View style={[{ borderCurve: "continuous", boxShadow: tint ? LIFT.tinted : LIFT.clear }, style]}>
      <Pane pointerEvents="none" radius={Number(borderRadius ?? 0)} blur={thick ? 14 : 4} tint={processColor(color) as number} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}
