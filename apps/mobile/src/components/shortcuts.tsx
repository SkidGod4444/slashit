import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Press } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

export type Shortcut = { label: string; icon: ReactNode; onPress: () => void };
/** How large the icon of each is. */
export const SHORTCUT = 54;

/** What can be done from here, side by side with the words below, as payment apps show it. */
export function Shortcuts({ list }: { list: Shortcut[] }) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      {list.map(({ label, icon, onPress }) => (
        <View key={label} style={styles.one}>
          <Press hitSlop={6} onPress={onPress} style={styles.press}>
            {icon}
            <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
          </Press>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "center", gap: 8 },
  one: { flex: 1, maxWidth: 130 },
  press: { alignItems: "center", gap: 8 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: "500", textAlign: "center" },
});
