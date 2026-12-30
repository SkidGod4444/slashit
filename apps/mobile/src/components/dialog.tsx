import { Image, StyleSheet, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { Action } from "./action";
import { Glass } from "./glass";
import { Text } from "./text";
import { useColors } from "./theme";

type Choice = { label: string; onPress: () => void; danger?: boolean };

/** A question or a message in the middle of the screen. */
export function Dialog({ title, message, picture, choice, cancel }: { title: string; message?: string; /** A file. Its middle is shown, like in a gallery. */ picture?: string; choice: Choice; cancel?: { label: string; onPress: () => void } }) {
  const colors = useColors();
  return (
    <View pointerEvents="box-none" style={styles.middle}>
      <Animated.View entering={ZoomIn.springify(420).dampingRatio(0.72)} accessibilityRole="alert" style={styles.width}>
        <Glass thick style={styles.panel}>
          <View style={styles.words}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
              {title}
            </Text>
            {message ? <Text style={{ fontSize: 16, lineHeight: 23, color: colors.ink }}>{message}</Text> : null}
          </View>
          {picture ? <Image source={{ uri: picture }} fadeDuration={0} style={[styles.picture, { borderColor: colors.line }]} /> : null}
          <View style={styles.row}>
            {cancel ? (
              <View style={styles.half}>
                <Action variant="outlined" label={cancel.label} onPress={cancel.onPress} />
              </View>
            ) : null}
            <View style={styles.half}>
              <Action label={choice.label} danger={choice.danger} onPress={choice.onPress} />
            </View>
          </View>
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 24 },
  width: { width: "100%", maxWidth: 380 },
  panel: { gap: 22, padding: 20, borderRadius: 36 },
  words: { gap: 8, paddingHorizontal: 6, paddingTop: 6 },
  title: { fontSize: 23, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  picture: { alignSelf: "center", width: 172, height: 172, borderWidth: 1, borderRadius: 22 },
  row: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
});
