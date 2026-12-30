import { formatRupees, parseRupees } from "@slashit/core";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, View, type TextInputInstance } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { feel } from "../lib/haptics";
import { Text, TextInput } from "./text";
import { useColors } from "./theme";

const figures = (paise: number) => formatRupees(paise).slice(1);

/** An amount that is being typed. `onChange` gets nothing as long as it is not a real amount. */
export function useAmount(start: number | null, onChange: (paise: number | null) => void) {
  const [text, setText] = useState(start ? figures(start) : "");
  /** Set by the first try to go on, so that nobody is told off while still typing. */
  const [tried, setTried] = useState(false);
  const box = useRef<TextInputInstance>(null);
  const shake = useSharedValue(0);
  const paise = parseRupees(text);
  return {
    text,
    box,
    shake,
    error: paise || (!text && !tried) ? null : text ? "Enter an amount like 960 or 1,240.50" : "Enter the amount first",
    type: (next: string) => {
      setText(next);
      onChange(parseRupees(next));
    },
    set: (next: number) => {
      setText(figures(next));
      onChange(next);
    },
    tidy: () => {
      if (paise) setText(figures(paise));
    },
    /** Asks for it when it is missing. */
    ask: () => {
      setTried(true);
      feel.wrong();
      shake.set(withSequence(...[-9, 8, -6, 4, 0].map((x) => withTiming(x, { duration: 55 }))));
      box.current?.focus();
    },
  };
}

/** The amount, as large as the space allows. */
export function AmountField({ amount, label, autoFocus }: { amount: ReturnType<typeof useAmount>; label: string; autoFocus: boolean }) {
  const colors = useColors();
  const { text, box, shake, error } = amount;
  const size = text.length <= 7 ? 58 : text.length <= 10 ? 46 : 34;
  const figure = [styles.figure, { fontSize: size, lineHeight: size * 1.25 }];
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));
  return (
    <Pressable accessible={false} onPress={() => box.current?.focus()} style={styles.amount}>
      <Text style={{ fontSize: 15, color: colors.soft }}>{label}</Text>
      <Animated.View style={[styles.sum, move]}>
        <Text maxFontSizeMultiplier={1.15} style={[figure, { color: text ? colors.ink : colors.mine }]}>
          ₹
        </Text>
        <View>
          {/* Not seen. It makes the box exactly as wide as what is typed in it, so that the whole figure stays in the middle. */}
          <Text maxFontSizeMultiplier={1.15} numberOfLines={1} accessibilityElementsHidden importantForAccessibility="no" style={[figure, styles.measure]}>
            {text || "0"}
          </Text>
          <TextInput
            ref={box}
            accessibilityLabel="Amount in rupees"
            maxFontSizeMultiplier={1.15}
            value={text}
            placeholder="0"
            placeholderTextColor={colors.mine}
            selectionColor={colors.bar}
            cursorColor={colors.brand}
            keyboardType="decimal-pad"
            maxLength={14}
            autoFocus={autoFocus}
            onChangeText={amount.type}
            onBlur={amount.tidy}
            style={[figure, styles.typed, { color: colors.ink }]}
          />
        </View>
      </Animated.View>
      {error ? <Text style={{ fontSize: 15, color: colors.alert }}>{error}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  amount: { alignItems: "center", gap: 2, paddingTop: 10, paddingBottom: 6 },
  sum: { flexDirection: "row", alignItems: "center", gap: 3 },
  figure: { fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1, includeFontPadding: false },
  measure: { opacity: 0, paddingRight: 10 },
  typed: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, padding: 0 },
});
