import { StyleSheet, View } from "react-native";
import { shortMonth } from "../lib/format";
import { Text } from "./text";
import { useColors } from "./theme";

/** The day in front of a payment. `year` is for a list without headings, where a day of another year would look like one of this year. */
export function DateTile({ date, year }: { date: Date; year?: boolean }) {
  const colors = useColors();
  const other = year && date.getFullYear() !== new Date().getFullYear();
  return (
    <View style={styles.date}>
      <Text style={{ fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"], color: colors.ink }}>{date.getDate()}</Text>
      <Text style={{ fontSize: 13, color: colors.soft }}>{shortMonth(date)}</Text>
      {other ? <Text style={{ fontSize: 12, lineHeight: 15, color: colors.soft }}>{date.getFullYear()}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({ date: { width: 44, alignItems: "center" } });
