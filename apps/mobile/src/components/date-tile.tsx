import { StyleSheet, View } from "react-native";
import { shortMonth } from "../lib/format";
import { Text } from "./text";
import { useColors } from "./theme";

/** The day in front of a payment. */
export function DateTile({ date }: { date: Date }) {
  const colors = useColors();
  return (
    <View style={styles.date}>
      <Text style={{ fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"], color: colors.ink }}>{date.getDate()}</Text>
      <Text style={{ fontSize: 13, color: colors.soft }}>{shortMonth(date)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ date: { width: 44, alignItems: "center" } });
