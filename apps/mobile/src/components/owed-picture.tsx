import { formatRupees } from "@slashit/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { onTop, PictureTop, Words } from "./picture-top";
import { Drawn, type OnDrawn } from "./drawn";
import { useColors } from "./theme";

/** With more rows the picture would be too long to read in a chat. */
const MOST = 12;

export type Owed = {
  /** Like "You owe Asha". */
  heading: string;
  paise: number;
  /** Below zero for what is taken off. */
  rows: { title: string; text: string; paise: number }[];
};

/** Draws what someone owes, out of sight, and hands over the file. It has no numbers, UPI IDs or references in it, because pictures get forwarded. */
export function OwedPicture({ owed, onDrawn }: { owed: Owed; onDrawn: OnDrawn }) {
  const colors = useColors();
  const [coin, setCoin] = useState(false);
  const { heading, paise, rows } = owed;
  const shown = rows.length > MOST ? rows.slice(0, MOST - 1) : rows;
  const rest = rows.slice(shown.length);
  const lines = rest.length ? [...shown, { title: `${rest.length} more`, text: "", paise: rest.reduce((sum, row) => sum + row.paise, 0) }] : shown;
  return (
    <Drawn ready={coin} onDrawn={onDrawn}>
      <View style={{ backgroundColor: colors.background }}>
        <PictureTop heading={heading} figure={formatRupees(paise)} onReady={() => setCoin(true)} />
        <View style={[onTop, styles.sheet, { backgroundColor: colors.card }]}>
          {lines.map((row, i) => (
            <View key={i} style={[styles.row, i ? { borderTopWidth: 1, borderTopColor: colors.line } : null]}>
              <View style={{ flex: 1 }}>
                <Words numberOfLines={2} style={{ fontSize: 17, lineHeight: 23, fontWeight: "600", color: colors.ink }}>
                  {row.title}
                </Words>
                {row.text ? <Words style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{row.text}</Words> : null}
              </View>
              <Words style={{ fontSize: 17, fontWeight: "700", color: row.paise < 0 ? colors.soft : colors.accent }}>{row.paise < 0 ? `-${formatRupees(-row.paise)}` : formatRupees(row.paise)}</Words>
            </View>
          ))}
        </View>
        <Words style={[styles.end, { color: colors.soft }]}>Tap the link below to repay in SlashIt</Words>
      </View>
    </Drawn>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  end: { paddingTop: 18, paddingBottom: 24, fontSize: 14, textAlign: "center" },
});
