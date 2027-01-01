import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useColors } from "./theme";

export function Intro({ picture, title, text }: { /** Above the title. */ picture?: ReactNode; title: string; text?: string }) {
  const colors = useColors();
  return (
    <View style={styles.box}>
      {picture}
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        {title}
      </Text>
      {text ? <Text style={[styles.text, { color: colors.soft }]}>{text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, paddingHorizontal: 6 },
  title: { fontSize: 32, lineHeight: 37, fontWeight: "700", letterSpacing: -0.6 },
  text: { fontSize: 17, lineHeight: 24 },
});
