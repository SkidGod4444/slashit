import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SmallButton } from "./small-button";
import { Text } from "./text";
import { useColors } from "./theme";

type Props = {
  /** In front of the words. */
  start?: ReactNode;
  title: string;
  text?: string;
  yes: string;
  /** Without it there is only one thing to do. */
  no?: string;
  busy: boolean;
  /** Shows what it is about. */
  onOpen?: () => void;
  onAnswer: (yes: boolean) => void;
};

/** What a friend says or wants, and the answers to it. It goes into a card. */
export function Question({ start, title, text, yes, no, busy, onOpen, onAnswer }: Props) {
  const colors = useColors();
  return (
    <View style={styles.box}>
      <Pressable accessible accessibilityRole={onOpen ? "button" : undefined} disabled={!onOpen} onPress={onOpen} style={styles.about}>
        {start}
        <View style={styles.words}>
          <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: "500", color: colors.ink }}>{title}</Text>
          {text ? <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{text}</Text> : null}
        </View>
      </Pressable>
      <View style={styles.answers}>
        <SmallButton label={yes} name={`${yes}. ${title}`} filled disabled={busy} onPress={() => onAnswer(true)} />
        {no ? <SmallButton label={no} name={`${no}. ${title}`} disabled={busy} onPress={() => onAnswer(false)} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12, paddingHorizontal: 20, paddingTop: 13, paddingBottom: 16 },
  about: { flexDirection: "row", alignItems: "center", gap: 14 },
  words: { flex: 1, gap: 1 },
  answers: { flexDirection: "row", gap: 10 },
});
