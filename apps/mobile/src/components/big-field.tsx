import { useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type TextInputInstance, type TextInputProps } from "react-native";
import { Text, TextInput } from "./text";
import { sheet, useColors } from "./theme";

type Props = Omit<TextInputProps, "style" | "accessibilityLabel"> & {
  label: string;
  /** In front of what is typed. */
  start: ReactNode;
  /** After it, such as a tick. */
  end?: ReactNode;
  /** Below the field. */
  note?: string | null;
  alert?: boolean;
  size?: number;
};

/** The one thing to type on a screen. Tapping anywhere on it starts typing. */
export function BigField({ label, start, end, note, alert, size = 26, ...props }: Props) {
  const colors = useColors();
  const input = useRef<TextInputInstance>(null);
  return (
    <View style={{ gap: 10 }}>
      <Pressable accessible={false} onPress={() => input.current?.focus()} style={[sheet, styles.field]}>
        {start}
        <TextInput
          {...props}
          ref={input}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          placeholderTextColor={colors.mine}
          selectionColor={colors.bar}
          cursorColor={colors.brand}
          style={[styles.text, { fontSize: size, color: colors.ink }]}
        />
        <View style={styles.end}>{end}</View>
      </Pressable>
      {/* Keeps its height, so that the page below stays where it is while someone types. */}
      <Text accessibilityLiveRegion="polite" style={[styles.note, { color: alert ? colors.alert : colors.soft }]}>
        {note ?? " "}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 22, paddingRight: 18, borderRadius: 36 },
  text: { flex: 1, minHeight: 48, padding: 0, fontWeight: "600", letterSpacing: -0.4 },
  end: { minWidth: 24, alignItems: "center", justifyContent: "center" },
  note: { paddingHorizontal: 22, fontSize: 15, lineHeight: 21 },
});
