import { formatRupees, type BalanceItem } from "@slashit/core";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { summaryOf } from "../lib/adjusted";
import { roundRupees } from "../lib/format";
import { StartBadge, type Start } from "./group-look";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const GAP = 10;
const PAD = 13;
const LARGEST = 23;
/** From a lakh on, the paise would only make everything smaller. "How it adds up" still has them. */
const LAKH = 1_00_000_00;
/** Of the size of the rupees. */
const PAISE = 0.62;

/** How wide an amount is, in parts of its text size. A comma or a point is less than half as wide as a digit. */
const wide = (text: string) => [...text].reduce((sum, letter) => sum + (/[,.]/.test(letter) ? 0.29 : 0.64), 0);
const halves = (text: string) => {
  const [rupees, paise] = text.split(".");
  return { rupees: rupees!, paise: paise ? `.${paise}` : "" };
};

/** What a friend spent for you, what they owe you, and what of it needs no paying. */
export function FriendSum({ items }: { items: BalanceItem[] }) {
  const colors = useColors();
  const looks = { theirs: { icon: "cart", color: colors.owe }, mine: { icon: "coin", color: colors.accent }, none: { icon: "swap", color: colors.soft } } as const;
  return <SumCards parts={summaryOf(items).map(({ label, paise, side }) => ({ label, paise, ...looks[side] }))} />;
}

/** Three cards of one size, however large the amounts are. */
export function SumCards({ parts }: { parts: { label: string; paise: number; icon: Start; color: string }[] }) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const write = parts.some((part) => part.paise >= LAKH) ? roundRupees : formatRupees;
  const amounts = parts.map((part) => halves(write(part.paise)));
  // All three share one size, so that the longest one fits.
  const room = (width - 32 - 2 * GAP) / 3 - 2 * PAD;
  const size = Math.min(LARGEST, Math.floor(room / Math.max(...amounts.map(({ rupees, paise }) => wide(rupees) + PAISE * wide(paise)))));
  return (
    <View style={styles.row}>
      {parts.map(({ label, paise, icon, color }, i) => (
        <View key={label} accessible accessibilityLabel={`${label}, ${formatRupees(paise)}`} style={[sheet, styles.card]}>
          <StartBadge icon={icon} size={36} />
          <View>
            <Text style={{ fontSize: room < 90 ? 12.5 : 14, lineHeight: 19, color: colors.soft }} numberOfLines={1} adjustsFontSizeToFit>
              {label}
            </Text>
            <Text style={[styles.amount, { fontSize: size, color: paise ? color : colors.soft }]} numberOfLines={1} adjustsFontSizeToFit>
              {amounts[i]!.rupees}
              <Text style={{ fontSize: size * PAISE }}>{amounts[i]!.paise}</Text>
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: GAP },
  card: { flex: 1, height: 122, justifyContent: "space-between", padding: PAD, borderRadius: 24, boxShadow: "0 10px 22px rgba(140, 60, 10, 0.16), 0 0 1px rgba(90, 40, 10, 0.35)" },
  amount: { lineHeight: 29, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.3 },
});
