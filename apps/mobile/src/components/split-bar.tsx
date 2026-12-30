import { formatRupees, type Payment } from "@slashit/core";
import { StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useColors } from "./theme";

export type Piece = { key: string; paise: number; state: "mine" | "paid" | "open" };

export const piecesOf = (payment: Payment): Piece[] => [
  ...(payment.payerPaise > 0 ? [{ key: "payer", paise: payment.payerPaise, state: "mine" as const }] : []),
  ...payment.shares.map((share) => ({ key: share.id, paise: share.amountPaise, state: share.settledAt ? ("paid" as const) : ("open" as const) })),
];

/** The bill as one bar, cut at a slant between people. Grey is the payer's own part, and pieces fill in as friends pay. */
export function SplitBar({ pieces, caption: text }: { pieces: Piece[]; caption?: string }) {
  const colors = useColors();
  const sum = (states: Piece["state"][]) => pieces.filter((p) => states.includes(p.state)).reduce((total, p) => total + p.paise, 0);
  const paid = sum(["paid"]);
  const owed = sum(["paid", "open"]);
  const caption = text ?? (owed === 0 ? "Nothing to pay back" : paid === owed ? `All ${formatRupees(owed)} paid back` : `${formatRupees(paid)} of ${formatRupees(owed)} paid back`);
  const fill = { mine: colors.mine, paid: colors.brand, open: colors.accentSoft };
  return (
    <View accessible accessibilityLabel={caption} style={styles.box}>
      <View style={styles.clip}>
        <View style={styles.row}>
          {pieces.length === 0 ? <View style={[styles.piece, { flexGrow: 1, backgroundColor: colors.mine }]} /> : null}
          {pieces.map((piece) => (
            <View key={piece.key} style={[styles.piece, { flexGrow: piece.paise, backgroundColor: fill[piece.state] }]} />
          ))}
        </View>
      </View>
      <Text style={[styles.caption, { color: colors.soft }]}>{caption}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  clip: { height: 38, borderRadius: 14, borderCurve: "continuous", overflow: "hidden" },
  // The row is wider than its box so the slant shows between pieces but not at the ends.
  row: { flex: 1, flexDirection: "row", gap: 4, marginHorizontal: -8 },
  piece: { flexBasis: 0, minWidth: 10, transform: [{ skewX: "-20deg" }] },
  caption: { fontSize: 15 },
});
