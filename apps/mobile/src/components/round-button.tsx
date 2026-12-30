import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { Glass } from "./glass";
import { Press } from "./motion";

export const ROUND = 46;

/** A round glass button for the bar at the top. */
export function RoundButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Press accessibilityLabel={label} hitSlop={8} onPress={onPress}>
      <Glass style={styles.round}>{children}</Glass>
    </Press>
  );
}

const styles = StyleSheet.create({
  round: { width: ROUND, height: ROUND, borderRadius: ROUND / 2, alignItems: "center", justifyContent: "center" },
});
