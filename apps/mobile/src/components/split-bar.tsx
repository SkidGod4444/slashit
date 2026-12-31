import { formatRupees, type Payment } from "@slashit/core";
import { StyleSheet, View } from "react-native";
import { Tick } from "./icons";
import { Text } from "./text";
import { useColors } from "./theme";

/** Orange for each friend, in the order they are in. Light and dark take turns, so that parts beside each other look different. */
const SHADES = [
  { color: "#E85500", tick: "#FFFFFF" },
  { color: "#FFB27A", tick: "#1E1410" },
  { color: "#B53D00", tick: "#FFFFFF" },
  { color: "#FF8A3D", tick: "#1E1410" },
  { color: "#FFD3B8", tick: "#1E1410" },
  { color: "#8A2E00", tick: "#FFFFFF" },
];
export const shadeOf = (friend: number) => SHADES[friend % SHADES.length]!.color;

export type Piece = { key: string; paise: number; /** Which of the friends it is. Null is the payer. */ friend: number | null; paid?: boolean };

export const piecesOf = (payment: Payment): Piece[] => [
  ...(payment.payerPaise > 0 ? [{ key: "payer", paise: payment.payerPaise, friend: null }] : []),
  ...payment.shares.map((share, friend) => ({ key: share.id, paise: share.amountPaise, friend, paid: share.settledAt !== null })),
];

/** A cut of the bar in front of a name, to tell whose part is whose. */
export function Shade({ friend }: { friend: number | null }) {
  const colors = useColors();
  return <View style={[styles.shade, { backgroundColor: friend === null ? colors.mine : shadeOf(friend) }]} />;
}

/** The bill as one bar, cut at a slant between people. Grey is the payer's own part, each friend has a shade of orange, and a tick shows what is paid back. */
export function SplitBar({ pieces, caption: text }: { pieces: Piece[]; caption?: string }) {
  const colors = useColors();
  const sum = (some: Piece[]) => some.reduce((total, p) => total + p.paise, 0);
  const paid = sum(pieces.filter((p) => p.paid));
  const owed = sum(pieces.filter((p) => p.friend !== null));
  const total = sum(pieces);
  const caption = text ?? (owed === 0 ? "Nothing to pay back" : paid === owed ? `All ${formatRupees(owed)} paid back` : `${formatRupees(paid)} of ${formatRupees(owed)} paid back`);
  return (
    <View accessible accessibilityLabel={caption} style={styles.box}>
      <View style={styles.clip}>
        <View style={styles.row}>
          {pieces.length === 0 ? <View style={[styles.piece, { flexGrow: 1, backgroundColor: colors.mine }]} /> : null}
          {pieces.map((piece) => (
            <View key={piece.key} style={[styles.piece, { flexGrow: piece.paise, backgroundColor: piece.friend === null ? colors.mine : shadeOf(piece.friend) }]}>
              {piece.paid && piece.friend !== null && piece.paise > LEAST * total ? (
                <View style={styles.tick}>
                  <Tick color={SHADES[piece.friend % SHADES.length]!.tick} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      </View>
      <Text style={[styles.caption, { color: colors.soft }]}>{caption}</Text>
    </View>
  );
}

/** A smaller part of the bar has no room for a tick. */
const LEAST = 0.1;

const styles = StyleSheet.create({
  box: { gap: 8 },
  clip: { height: 38, borderRadius: 14, borderCurve: "continuous", overflow: "hidden" },
  // The row is wider than its box so the slant shows between pieces but not at the ends.
  row: { flex: 1, flexDirection: "row", gap: 4, marginHorizontal: -8 },
  piece: { flexBasis: 0, minWidth: 10, alignItems: "center", justifyContent: "center", transform: [{ skewX: "-20deg" }] },
  tick: { transform: [{ skewX: "20deg" }] },
  shade: { width: 9, height: 26, marginHorizontal: 5, borderRadius: 2.5, transform: [{ skewX: "-20deg" }] },
  caption: { fontSize: 15 },
});
