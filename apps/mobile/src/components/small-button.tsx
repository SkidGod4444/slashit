import { StyleSheet } from "react-native";
import { StartBadge, type Start } from "./group-look";
import { SnowyPress } from "./snowy-press";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

/** Something to do with a whole part of a page, beside its heading. `name` is for screen readers, when the label alone says too little. */
export function SmallButton({ label, name = label, filled, disabled, onPress }: { label: string; name?: string; /** The one to choose first. */ filled?: boolean; disabled?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <SnowyPress radius={20} accessibilityLabel={name} hitSlop={4} disabled={disabled} onPress={onPress} style={[sheet, styles.button, filled && { backgroundColor: disabled ? colors.accentSoft : colors.brand, borderColor: "transparent" }]}>
      <Text style={{ fontSize: 15, fontWeight: filled ? "700" : "600", color: disabled ? colors.soft : filled ? colors.onAccent : colors.accent }}>{label}</Text>
    </SnowyPress>
  );
}

/** The same with a drawing, for a friend or a group to add. It is a little larger, because it starts something new. */
export function StartButton({ icon, label, name = label, onPress }: { icon: Start; label: string; name?: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <SnowyPress radius={23} accessibilityLabel={name} hitSlop={4} onPress={onPress} style={[sheet, styles.start]}>
      <StartBadge icon={icon} size={32} />
      <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: "700", color: colors.ink }}>
        {label}
      </Text>
    </SnowyPress>
  );
}

const styles = StyleSheet.create({
  start: { height: 46, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 7, paddingRight: 15, borderRadius: 23 },
  button: { height: 40, justifyContent: "center", paddingHorizontal: 16, borderRadius: 20 },
});
