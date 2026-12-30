import { formatRupees } from "@slashit/core";
import { StyleSheet, View } from "react-native";
import { feel } from "../lib/haptics";
import { Press } from "./motion";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

/** The amounts that an unclear screenshot may show. One tap says which it was. */
export function AmountGuesses({ guesses, value, onPick }: { guesses: number[]; value: number | null; onPick: (paise: number) => void }) {
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="How much was it?" style={styles.row}>
      {guesses.map((paise) => {
        const picked = paise === value;
        return (
          <Press
            key={paise}
            accessibilityRole="radio"
            accessibilityState={{ checked: picked }}
            onPress={() => {
              feel.tick();
              onPick(paise);
            }}
            style={[sheet, styles.guess, picked ? { backgroundColor: colors.brand, borderColor: colors.brand } : null]}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"], color: picked ? colors.onAccent : colors.ink }}>
              {formatRupees(paise)}
            </Text>
          </Press>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  guess: { flexGrow: 1, minWidth: 104, height: 58, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, borderRadius: 29 },
});
