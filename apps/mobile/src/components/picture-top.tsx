import { formatRupees } from "@slashit/core";
import type { ComponentProps } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useColors } from "./theme";

export const COIN = require("../../assets/images/opening/coin.png");

/** The top of every picture that SlashIt makes. What follows lies over its lower edge, in `onTop`. */
export function PictureTop({ heading, paise, onReady }: { /** Like "You owe Asha". */ heading: string; paise: number; /** The coin is there, so a picture can be taken. */ onReady: () => void }) {
  const colors = useColors();
  return (
    <View style={[styles.top, { backgroundColor: colors.brand }]}>
      <View style={styles.name}>
        <Image source={COIN} fadeDuration={0} onLoadEnd={onReady} style={styles.coin} />
        <Words style={{ fontSize: 20, fontWeight: "700", color: "#FFFFFF" }}>SlashIt</Words>
      </View>
      <Words style={{ fontSize: 20, lineHeight: 26, fontWeight: "600", color: "#FFFFFF" }}>{heading}</Words>
      <Words style={styles.figure}>{formatRupees(paise)}</Words>
    </View>
  );
}

/** Words in a picture are the same size whatever text size the phone is set to. */
export const Words = (props: ComponentProps<typeof Text>) => <Text allowFontScaling={false} {...props} />;

export const onTop = { marginTop: -34, marginHorizontal: 16, borderRadius: 26 } as const;

const styles = StyleSheet.create({
  top: { gap: 4, paddingHorizontal: 26, paddingTop: 24, paddingBottom: 58 },
  name: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 18 },
  coin: { width: 38, height: 38 },
  figure: { fontSize: 56, lineHeight: 66, fontWeight: "700", letterSpacing: -1.2, color: "#FFFFFF" },
});
