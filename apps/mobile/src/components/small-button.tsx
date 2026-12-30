import { StyleSheet } from "react-native";
import { Press } from "./motion";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

/** Something to do with a whole part of a page, beside its heading. `name` is for screen readers, when the label alone says too little. */
export function SmallButton({ label, name = label, filled, disabled, onPress }: { label: string; name?: string; /** The one to choose first. */ filled?: boolean; disabled?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Press accessibilityLabel={name} hitSlop={4} disabled={disabled} onPress={onPress} style={[sheet, styles.button, filled && { backgroundColor: disabled ? colors.accentSoft : colors.brand, borderColor: "transparent" }]}>
      <Text style={{ fontSize: 15, fontWeight: filled ? "700" : "600", color: disabled ? colors.soft : filled ? colors.onAccent : colors.accent }}>{label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  button: { height: 40, justifyContent: "center", paddingHorizontal: 16, borderRadius: 20 },
});
