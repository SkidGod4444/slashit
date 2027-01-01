import { formatRupees } from "@slashit/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Drawn, type OnDrawn } from "./drawn";
import { Face } from "./faces";
import { IconBadge } from "./group-look";
import { Down } from "./icons";
import { onTop, PictureTop, useAll, Words } from "./picture-top";
import { noteIcon } from "./spending";
import { useColors } from "./theme";

/** With more rows the picture would be too long to read in a chat. */
const MOST = 12;
const BADGE = 42;

export type Owed = {
  /** Like "You owe Asha". */
  heading: string;
  paise: number;
  /** Below zero for what is taken off. A row about a friend says so, and has their first letter instead of a picture of what it was for. */
  rows: { title: string; text: string; paise: number; friend?: boolean }[];
};

/** Draws what someone owes, out of sight, and hands over the file. It has no numbers, UPI IDs or references in it, because pictures get forwarded. */
export function OwedPicture({ owed, onDrawn }: { owed: Owed; onDrawn: OnDrawn }) {
  const colors = useColors();
  const { heading, paise, rows } = owed;
  const shown = rows.length > MOST ? rows.slice(0, MOST - 1) : rows;
  const rest = rows.slice(shown.length);
  const [ready, setReady] = useState(false);
  const loaded = useAll(1 + shown.filter((row) => !row.friend).length, () => setReady(true));
  const amount = (sum: number) => <Words style={{ fontSize: 19, lineHeight: 25, fontWeight: "700", color: sum < 0 ? colors.soft : colors.accent }}>{sum < 0 ? `-${formatRupees(-sum)}` : formatRupees(sum)}</Words>;
  return (
    <Drawn ready={ready} onDrawn={onDrawn}>
      <View style={{ backgroundColor: colors.background }}>
        <PictureTop heading={heading} figure={formatRupees(paise)} onReady={loaded} />
        <View style={[onTop, styles.sheet, { backgroundColor: colors.card }]}>
          {shown.map((row, i) => (
            <View key={i} style={[styles.row, i ? { borderTopWidth: 1, borderTopColor: colors.line } : null]}>
              {row.friend ? <Face name={row.title} size={BADGE} /> : <IconBadge still icon={noteIcon(row.title)} size={BADGE} onReady={loaded} />}
              <View style={{ flex: 1 }}>
                <Words numberOfLines={2} style={{ fontSize: 17, lineHeight: 23, fontWeight: "600", color: colors.ink }}>
                  {row.title}
                </Words>
                {row.text ? <Words style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{row.text}</Words> : null}
              </View>
              {amount(row.paise)}
            </View>
          ))}
          {rest.length ? (
            <View style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.line }]}>
              <Words style={{ flex: 1, fontSize: 17, lineHeight: 23, fontWeight: "600", color: colors.ink }}>{`${rest.length} more`}</Words>
              {amount(rest.reduce((sum, row) => sum + row.paise, 0))}
            </View>
          ) : null}
        </View>
        <View style={styles.end}>
          <Words style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", color: colors.accent }}>Tap the link below to repay in SlashIt</Words>
          <View style={{ transform: [{ scale: 1.7 }] }}>
            <Down color={colors.accent} />
          </View>
        </View>
      </View>
    </Drawn>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  end: { alignItems: "center", gap: 14, paddingTop: 20, paddingBottom: 24 },
});
