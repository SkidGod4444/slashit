import { formatRupees, upiLink } from "@slashit/core";
import { useState } from "react";
import { Image, PixelRatio, StyleSheet, View } from "react-native";
import { encode } from "uqr";
import { DRAWN_WIDTH, Drawn, type OnDrawn } from "./drawn";
import { COIN } from "./opening";
import { CutCoin, onTop, useAll, Words } from "./picture-top";
import { useColors } from "./theme";

export type Payable = { upiId: string; name: string; paise: number; note: string };

/** A corner of the code is this many squares wide, and the light edge that has to be around the code this many. */
const CORNER = 7;
const EDGE = 4;
/** The most room there is for the code, and the height of what is above and below the middle of the picture. */
const ROOM = 266;
const ENDS = 62;

/**
 * A UPI QR code as a picture. Readers need dark squares on light paper, so only the three corners are orange, and a deep one: a brighter one is not read in dim light. The coin hides
 * a few squares in the middle, which the code has enough spare ones for.
 *
 * Galleries show only the square in the middle of a picture, so who gets how much is in there with the code.
 */
export function PayCode({ to, onDrawn }: { to: Payable; onDrawn: OnDrawn }) {
  const colors = useColors();
  const [ready, setReady] = useState(false);
  const loaded = useAll(2, () => setReady(true));
  const { data, size } = encode(upiLink(to), { ecc: "Q", border: 0 });
  // Whole pixels, or thin lines show up between the squares.
  const one = Math.floor(PixelRatio.getPixelSizeForLayoutSize(ROOM) / (size + 2 * EDGE)) / PixelRatio.get();
  // An odd number, like the size, so that it is exactly in the middle.
  const hidden = 2 * Math.round(size * 0.1) + 1;
  const middle = (size - 1) / 2;
  const far = size - CORNER;
  const dark = (x: number, y: number) => {
    const corner = (x < CORNER && (y < CORNER || y >= far)) || (x >= far && y < CORNER);
    return Boolean(data[y]?.[x]) && !corner && Math.hypot(x - middle, y - middle) > hidden / 2;
  };
  return (
    <Drawn exact ready={ready} onDrawn={onDrawn}>
      <View style={{ backgroundColor: colors.background }}>
        <View style={[styles.orange, { backgroundColor: colors.brand }]} />
        <View style={styles.top}>
          <CutCoin size={116} style={styles.coin} onReady={loaded} />
          <Words style={{ fontSize: 24, fontWeight: "700", letterSpacing: -0.5, color: "#FFFFFF" }}>SlashIt</Words>
        </View>
        <View style={styles.who}>
          <Words numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.name, { flex: 1 }]}>{`Pay ${to.name}`}</Words>
          <Words style={styles.name}>{formatRupees(to.paise)}</Words>
        </View>
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={{ width: one * size, height: one * size }}>
            {data.map((_, y) => runs(size, (x) => dark(x, y)).map(([x, length]) => <Squares key={`${x},${y}`} x={x} y={y} length={length} one={one} dark={dark} color={colors.ink} />))}
            {[[0, 0], [far, 0], [0, far]].map(([x, y]) => (
              <View key={`${x},${y}`} style={[styles.corner, { left: x! * one, top: y! * one, width: CORNER * one, height: CORNER * one, borderWidth: one, borderRadius: 2.2 * one, borderColor: colors.accent }]}>
                <View style={{ width: 3 * one, height: 3 * one, borderRadius: one, backgroundColor: colors.accent }} />
              </View>
            ))}
            <Image source={COIN} fadeDuration={0} onLoadEnd={loaded} style={{ position: "absolute", left: (size - hidden + 1) * one * 0.5, top: (size - hidden + 1) * one * 0.5, width: (hidden - 1) * one, height: (hidden - 1) * one }} />
          </View>
        </View>
        <View style={styles.end}>
          <Words style={{ fontSize: 16, lineHeight: 21, fontWeight: "700", color: colors.accent }}>Scan with any UPI app</Words>
          <Words numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>
            {to.note}
          </Words>
        </View>
      </View>
    </Drawn>
  );
}

/** Dark squares next to each other. A corner is round where nothing dark touches it, so that they flow into the ones above and below. */
function Squares({ x, y, length, one, dark, color }: { x: number; y: number; length: number; one: number; dark: (x: number, y: number) => boolean; color: string }) {
  const end = x + length - 1;
  const round = (free: boolean) => (free ? one / 2 : 0);
  return (
    <View
      style={{
        position: "absolute",
        left: x * one,
        top: y * one,
        width: length * one,
        height: one,
        backgroundColor: color,
        borderTopLeftRadius: round(!dark(x, y - 1)),
        borderTopRightRadius: round(!dark(end, y - 1)),
        borderBottomLeftRadius: round(!dark(x, y + 1)),
        borderBottomRightRadius: round(!dark(end, y + 1)),
      }}
    />
  );
}

/** Where dark squares begin in a row, and how many follow each other. */
function runs(size: number, dark: (x: number) => boolean): [start: number, length: number][] {
  const found: [number, number][] = [];
  for (let x = 0; x < size; x++) {
    if (!dark(x)) continue;
    const last = found.at(-1);
    if (last && last[0] + last[1] === x) last[1]++;
    else found.push([x, 1]);
  }
  return found;
}

const styles = StyleSheet.create({
  orange: { position: "absolute", left: 0, right: 0, top: 0, height: ENDS + 150 },
  top: { height: ENDS, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 22, paddingTop: 10 },
  coin: { position: "absolute", top: -36, right: -22 },
  // Together as high as the picture is wide.
  who: { height: DRAWN_WIDTH - ROOM - 14, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 22 },
  name: { fontSize: 32, lineHeight: 40, fontWeight: "700", letterSpacing: -0.6, color: "#FFFFFF" },
  sheet: { height: ROOM, marginBottom: 14, marginHorizontal: onTop.marginHorizontal, alignItems: "center", justifyContent: "center", borderRadius: onTop.borderRadius },
  corner: { position: "absolute", alignItems: "center", justifyContent: "center" },
  end: { height: ENDS, alignItems: "center", paddingHorizontal: 22, paddingTop: 2 },
});
