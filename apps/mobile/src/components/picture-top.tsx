import { useRef, type ComponentProps } from "react";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "./text";
import { useColors } from "./theme";

const HALVES = [require("../../assets/images/opening/half-top.png"), require("../../assets/images/opening/half-bottom.png")];

/** Calls `onAll` once it was called this many times itself: once for each thing in a picture that has to load. */
export function useAll(count: number, onAll?: () => void): () => void {
  const left = useRef(count);
  return () => {
    left.current -= 1;
    if (!left.current) onAll?.();
  };
}

/** The coin from the logo, in two halves. */
export function CutCoin({ size, style, onReady }: { size: number; style?: StyleProp<ViewStyle>; onReady?: () => void }) {
  const loaded = useAll(HALVES.length, onReady);
  return (
    <View style={[{ width: size, height: size }, style]}>
      {HALVES.map((half, i) => {
        const side = i ? 1 : -1;
        return <Image key={i} source={half} fadeDuration={0} onLoadEnd={loaded} style={{ position: "absolute", left: side * size * -0.0405, top: side * size * 0.0912, width: size, height: size }} />;
      })}
    </View>
  );
}

/** The top of every picture that SlashIt makes. What follows lies over its lower edge, in `onTop`. */
export function PictureTop({ heading, figure, onReady }: { /** Like "You owe Asha". */ heading: string; figure: string; /** The coin is there, so a picture can be taken. */ onReady: () => void }) {
  const colors = useColors();
  return (
    <View style={[styles.top, { backgroundColor: colors.brand }]}>
      <CutCoin size={165} style={styles.coin} onReady={onReady} />
      <Words style={styles.name}>SlashIt</Words>
      <Words numberOfLines={2} style={{ fontSize: 20, lineHeight: 26, fontWeight: "600", color: "#FFFFFF" }}>
        {heading}
      </Words>
      <Words numberOfLines={1} adjustsFontSizeToFit style={styles.figure}>
        {figure}
      </Words>
    </View>
  );
}

/** Words in a picture are the same size whatever text size the phone is set to. */
export const Words = (props: ComponentProps<typeof Text>) => <Text allowFontScaling={false} {...props} />;

export const onTop = { marginTop: -34, marginHorizontal: 16, borderRadius: 26 } as const;

// The coin ends above the heading, which may be as wide as the picture.
const styles = StyleSheet.create({
  top: { gap: 4, paddingHorizontal: 26, paddingTop: 30, paddingBottom: 58, overflow: "hidden" },
  name: { marginBottom: 46, fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.5, color: "#FFFFFF" },
  coin: { position: "absolute", top: -48, right: -34 },
  figure: { fontSize: 56, lineHeight: 66, fontWeight: "700", letterSpacing: -1.2, color: "#FFFFFF" },
});
