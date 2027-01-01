import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Face, type Someone } from "./faces";
import { GroupCover } from "./group-look";
import { Text } from "./text";

const SIZE = 76;

type Props = {
  /** The sum is what you owe. */
  owe?: boolean;
  /** Above the amount. It says who owes whom, so that nobody has to know what the colour means. */
  label?: string;
  figure?: string | null;
  /** What it is for. Without an amount, this is the whole headline. */
  title?: string;
  text?: string;
  /** Who or what it is about, on the right. */
  picture: ReactNode;
};

/** The top of a page that is about one sum: with a friend, of a payment, or of a loan. */
export function SumCover({ owe, label, figure, title, text, picture }: Props) {
  return (
    <GroupCover owe={owe}>
      <View style={styles.row}>
        <View accessible accessibilityRole="header" style={styles.words}>
          {label ? <Text style={styles.text}>{label}</Text> : null}
          {figure ? (
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.figure}>
              {figure}
            </Text>
          ) : null}
          {title ? <Text style={styles.title}>{title}</Text> : null}
        </View>
        {picture}
      </View>
      {text ? (
        <Text accessibilityLiveRegion="polite" style={[styles.text, styles.below]}>
          {text}
        </Text>
      ) : null}
    </GroupCover>
  );
}

/** A friend on the panel, in a white ring. */
export const CoverFace = ({ name, photo }: Someone) => (
  <View style={styles.ring}>
    <Face name={name} photo={photo} size={SIZE - 6} />
  </View>
);

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  words: { flex: 1 },
  text: { fontSize: 16, lineHeight: 22, color: "#FFFFFF" },
  figure: { fontSize: 44, lineHeight: 54, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1, color: "#FFFFFF" },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3, color: "#FFFFFF" },
  below: { marginTop: -8 },
  ring: { padding: 3, borderRadius: SIZE / 2, backgroundColor: "#FFFFFF" },
});
