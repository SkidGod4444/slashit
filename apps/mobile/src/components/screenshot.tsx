import type { Payment } from "@slashit/core";
import { Image, type ImageSource } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Press } from "./motion";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const APPS = { gpay: "Google Pay", phonepe: "PhonePe", paytm: "Paytm" };

/** A screenshot, or a photo of a bill, beside a few words about it. Tapping it shows it large enough to read. */
export function Screenshot({ source, app, text }: { source: ImageSource | string; app: Payment["sourceApp"]; text: string }) {
  const colors = useColors();
  const [large, setLarge] = useState(false);
  const tap = large ? "Tap to see it smaller." : "Tap to see it larger.";
  const from = app ? `From ${APPS[app]}` : "Your picture";
  return (
    <Press accessibilityRole="imagebutton" accessibilityLabel={`${from}. ${text} ${tap}`} onPress={() => setLarge(!large)} style={[sheet, styles.shot, large ? styles.large : null]}>
      {/* Payment details do not stay behind in the phone's storage. */}
      <Image source={source} cachePolicy="memory" contentFit={large ? "contain" : "cover"} contentPosition="top" style={large ? { height: 460 } : [styles.thumb, { borderColor: colors.line }]} />
      <View style={large ? null : { flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 17, fontWeight: "600", color: colors.ink }}>{from}</Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: colors.soft }}>{`${text} ${tap}`}</Text>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  shot: { flexDirection: "row", alignItems: "center", gap: 14, padding: 12, paddingRight: 18, borderRadius: 26 },
  large: { flexDirection: "column", alignItems: "stretch", padding: 18, paddingRight: 18 },
  thumb: { width: 62, height: 84, borderRadius: 16, borderWidth: 1 },
});
