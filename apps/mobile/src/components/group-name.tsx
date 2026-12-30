import { useRef } from "react";
import { Pressable, StyleSheet, View, type TextInputInstance } from "react-native";
import { GroupBadge } from "./group-look";
import { Ideas } from "./ideas";
import { TextInput } from "./text";
import { useColors } from "./theme";

const IDEAS = ["Goa trip", "Flat", "Party", "Food", "Office"];

/** A group's name in large letters, with its icon above it, and a few names to start from. */
export function GroupName({ value, onChange, onDone, autoFocus, ideas }: { value: string; onChange: (name: string) => void; onDone: () => void; autoFocus?: boolean; ideas?: boolean }) {
  const colors = useColors();
  const input = useRef<TextInputInstance>(null);
  return (
    <View style={styles.form}>
      <GroupBadge name={value} size={112} />
      <Pressable accessible={false} onPress={() => input.current?.focus()} style={styles.field}>
        <TextInput
          ref={input}
          accessibilityLabel="Group name"
          value={value}
          onChangeText={onChange}
          onSubmitEditing={onDone}
          placeholder="Name it"
          // It would stand in the middle of the placeholder.
          caretHidden={!value}
          placeholderTextColor={colors.mine}
          selectionColor={colors.bar}
          cursorColor={colors.brand}
          autoFocus={autoFocus}
          autoCapitalize="sentences"
          maxLength={60}
          returnKeyType="done"
          style={[styles.name, { color: colors.ink }]}
        />
      </Pressable>
      {ideas ? <Ideas ideas={IDEAS} value={value} onPick={onChange} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { alignItems: "center", gap: 14, paddingTop: 14 },
  field: { alignSelf: "stretch" },
  name: { minHeight: 56, padding: 0, fontSize: 36, fontWeight: "700", letterSpacing: -0.7, textAlign: "center" },
});
