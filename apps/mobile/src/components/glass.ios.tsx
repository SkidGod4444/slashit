import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { View } from "react-native";
import { TintedGlass, type GlassProps } from "./tinted-glass";

/** What glass shows through. Apple's glass finds that by itself. */
export const GlassBackdrop = View;

const REAL = isLiquidGlassAvailable();

/** Apple's own Liquid Glass, from iOS 26. */
export function Glass(props: GlassProps) {
  if (!REAL) return <TintedGlass {...props} />;
  const { tint, style, children } = props;
  return (
    <GlassView isInteractive colorScheme="light" tintColor={tint} style={style}>
      {children}
    </GlassView>
  );
}
