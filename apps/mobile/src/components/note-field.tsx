import { useRef } from "react";
import { Pressable, StyleSheet, View, type TextInputInstance } from "react-native";
import { nearDay } from "../lib/format";
import { openCalendar } from "./date-row";
import { IconBadge } from "./group-look";
import { Ideas } from "./ideas";
import { Press } from "./motion";
import { noteIcon } from "./spending";
import { Text, TextInput } from "./text";
import { sheet, useColors } from "./theme";

const IDEAS = ["Food", "Cab", "Groceries", "Movie", "Rent"];
type Props = { value: string; onChange: (text: string) => void; /** It is final: an idea was tapped, or the keyboard is done. */ onDone?: (text: string) => void; /** The day is only asked for when no picture says it. */ day?: { date: Date; onChange: (date: Date) => void } };

/**
 * Asks what a payment was for, in one tap or typed. It can stay empty. A bank's name for who got the money says little to
 * friends, so it is asked wherever a payment is added. An icon follows the words.
 */
export function NoteField({ value, onChange, onDone, day }: Props) {
  const colors = useColors();
  const box = useRef<TextInputInstance>(null);
  const when = day && nearDay(day.date, new Date());
  return (
    <View style={{ gap: 10 }}>
      <Pressable accessible={false} onPress={() => box.current?.focus()} style={[sheet, styles.field]}>
        <IconBadge icon={noteIcon(value)} size={42} />
        <TextInput
          ref={box}
          accessibilityLabel="What was it for? You can skip it"
          value={value}
          onChangeText={onChange}
          onSubmitEditing={() => onDone?.(value)}
          placeholder="What was it for?"
          placeholderTextColor={colors.mine}
          selectionColor={colors.bar}
          cursorColor={colors.brand}
          autoCapitalize="sentences"
          maxLength={100}
          returnKeyType="done"
          style={[styles.text, { color: colors.ink }]}
        />
        {day ? (
          <Press accessibilityLabel={`Paid: ${when}`} hitSlop={10} onPress={() => openCalendar(day.date, day.onChange)}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: colors.accent }}>{when}</Text>
          </Press>
        ) : null}
      </Pressable>
      <Ideas
        oneRow
        ideas={IDEAS}
        value={value}
        onPick={(idea) => {
          const note = idea === value ? "" : idea;
          onChange(note);
          onDone?.(note);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 10, paddingRight: 20, borderRadius: 26 },
  text: { flex: 1, minHeight: 42, padding: 0, fontSize: 18, fontWeight: "500" },
});
