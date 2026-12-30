import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text, TextInput } from "./text";
import { sheet, useColors } from "./theme";

type CodeBoxesProps = { label: string; length: number; /** Not only digits. */ letters?: boolean; autoFocus?: boolean; value: string; error: string | null; onChange: (value: string) => void };

/** A box for each character of a code. One unseen text box lies over them all, so pasting and filling in from a message work. */
export function CodeBoxes({ label, length, letters, autoFocus = true, value, error, onChange }: CodeBoxesProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 10 }}>
      <View>
        <View style={[styles.row, length > 6 && { gap: 6 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length }, (_, i) => {
            const next = focused && i === Math.min(value.length, length - 1);
            return (
              <View key={i} style={[sheet, styles.box, length > 6 && styles.narrow, error ? { borderColor: colors.alert } : next ? { borderColor: colors.brand, borderWidth: 2 } : null]}>
                <Text maxFontSizeMultiplier={1.2} style={{ fontSize: length > 6 ? 23 : 28, fontWeight: "700", color: colors.ink }}>
                  {value[i] ?? ""}
                </Text>
              </View>
            );
          })}
        </View>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...(letters ? { autoCapitalize: "characters", autoComplete: "off", autoCorrect: false } : { keyboardType: "number-pad", autoComplete: "one-time-code" })}
          autoFocus={autoFocus}
          caretHidden
          style={styles.input}
        />
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: 8, fontSize: 15, color: colors.alert }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  box: { flex: 1, height: 64, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  narrow: { height: 56, borderRadius: 15 },
  input: { ...StyleSheet.absoluteFill, opacity: 0.02, color: "transparent" },
});
