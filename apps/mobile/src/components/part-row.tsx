import { formatRupees, parseRupees } from "@slashit/core";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { feel } from "../lib/haptics";
import { Face, type Someone } from "./faces";
import { Tick } from "./icons";
import { Text, TextInput } from "./text";
import { useColors } from "./theme";

type PartRowProps = {
  face: Someone;
  text?: string;
  /** Whether they pay a part of it. Tapping the name changes that. */
  ticked: boolean;
  onTick: () => void;
  /** Their part. */
  paise: number | null;
  /** Typed in here, instead of worked out. */
  typed?: boolean;
  autoFocus?: boolean;
  onType?: (paise: number | null) => void;
  /** Someone wants to type it. */
  onEdit?: () => void;
};

const figures = (paise: number | null) => (paise ? formatRupees(paise).slice(1) : "");

/** Someone in a split, with what they pay in a small box at the end. */
export function PartRow({ face, text, ticked, onTick, paise, typed, autoFocus, onType, onEdit }: PartRowProps) {
  const colors = useColors();
  const amount = formatRupees(paise ?? 0);
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: ticked }}
        accessibilityLabel={face.name}
        onPress={() => {
          feel.tick();
          onTick();
        }}
        style={({ pressed }) => [styles.who, pressed && { opacity: 0.6 }]}
      >
        <View style={[styles.tick, ticked ? { backgroundColor: colors.brand, borderColor: colors.brand } : { borderColor: colors.bar }]}>{ticked ? <Tick color={colors.onAccent} /> : null}</View>
        <Face {...face} size={42} />
        <View style={styles.name}>
          <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 23, fontWeight: "500", color: ticked ? colors.ink : colors.soft }}>
            {face.name}
          </Text>
          {text ? <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{text}</Text> : null}
        </View>
      </Pressable>
      {!ticked ? null : typed && onType ? (
        <Box name={face.name} paise={paise} autoFocus={autoFocus} onType={onType} />
      ) : onEdit ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${face.name} pays ${amount}. Change it`} onPress={onEdit} style={[styles.box, { borderColor: colors.line, backgroundColor: colors.background }]}>
          <Text style={[styles.figure, { color: colors.accent }]}>{amount}</Text>
        </Pressable>
      ) : (
        <Text style={[styles.figure, styles.fixed, { color: colors.ink }]}>{amount}</Text>
      )}
    </View>
  );
}

function Box({ name, paise, autoFocus, onType }: { name: string; paise: number | null; autoFocus?: boolean; onType: (paise: number | null) => void }) {
  const colors = useColors();
  const [text, setText] = useState(figures(paise));
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.box, { borderColor: focused ? colors.brand : colors.bar, backgroundColor: colors.card }]}>
      <Text style={[styles.figure, { color: text ? colors.ink : colors.mine }]}>₹</Text>
      <View>
        {/* Not seen. It makes the box as wide as what is typed in it. */}
        <Text numberOfLines={1} accessibilityElementsHidden importantForAccessibility="no" style={[styles.figure, styles.measure]}>
          {text || "0"}
        </Text>
        <TextInput
          accessibilityLabel={`What ${name} pays, in rupees`}
          value={text}
          placeholder="0"
          placeholderTextColor={colors.mine}
          selectionColor={colors.bar}
          cursorColor={colors.brand}
          keyboardType="decimal-pad"
          maxLength={12}
          // The next amount takes the place of the old one, without deleting it first.
          selectTextOnFocus
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            const typed = parseRupees(text);
            if (typed) setText(figures(typed));
          }}
          onChangeText={(next) => {
            setText(next);
            onType(parseRupees(next));
          }}
          style={[styles.figure, styles.typed, { color: colors.ink }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 66, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 20, paddingRight: 14 },
  who: { flex: 1, minHeight: 66, flexDirection: "row", alignItems: "center", gap: 12 },
  tick: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, gap: 1 },
  box: { minWidth: 76, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 1, paddingHorizontal: 13, borderRadius: 15, borderCurve: "continuous", borderWidth: 1.5 },
  figure: { fontSize: 17, lineHeight: 23, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  fixed: { paddingHorizontal: 8 },
  measure: { opacity: 0, paddingRight: 4 },
  typed: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, padding: 0 },
});
