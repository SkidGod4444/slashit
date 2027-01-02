import { StyleSheet } from "react-native";
import { SnowyPress } from "./snowy-press";
import { Text } from "./text";
import { useColors } from "./theme";

export type ActionProps = { label: string; onPress: () => void; disabled?: boolean; /** Red, for what cannot be undone. */ danger?: boolean; variant?: "filled" | "outlined" | "text" };

/** A full-width button. Filled ones look like a drop of coloured glass. */
export function Action({ label, onPress, disabled, danger, variant = "filled" }: ActionProps) {
  const colors = useColors();
  const main = danger ? colors.alert : colors.brand;
  const filled = variant === "filled";
  const look = !filled ? (variant === "outlined" ? styles.outlined : null) : disabled ? { backgroundColor: colors.accentSoft } : [styles.filled, { backgroundColor: main, boxShadow: `${GLOSS}, 0 8px 20px ${main}4D` }];
  const color = filled ? (disabled ? colors.soft : colors.onAccent) : disabled ? colors.soft : danger ? colors.alert : colors.accent;
  return (
    <SnowyPress radius={28} plain={variant === "text" || danger} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} style={[styles.button, look]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 18, fontWeight: filled ? "700" : "600", color }}>
        {label}
      </Text>
    </SnowyPress>
  );
}

const GLOSS = "inset 0 1px 1px rgba(255, 255, 255, 0.6), inset 0 -10px 18px rgba(120, 30, 0, 0.16)";

const styles = StyleSheet.create({
  button: { minHeight: 56, alignItems: "center", justifyContent: "center", paddingHorizontal: 20, borderRadius: 28, borderCurve: "continuous" },
  filled: { backgroundImage: "linear-gradient(to bottom, rgba(255, 255, 255, 0.26), rgba(255, 255, 255, 0) 58%)" },
  outlined: { borderWidth: 1, borderColor: "#FFFFFF", backgroundColor: "rgba(255, 253, 249, 0.8)", boxShadow: "0 3px 12px rgba(90, 40, 10, 0.12), 0 0 1px rgba(90, 40, 10, 0.35)" },
});
