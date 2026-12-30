import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import type { PhoneApp } from "../../modules/handoff";
import { feel } from "../lib/haptics";
import { Action } from "./action";
import { Glass } from "./glass";
import { Forward } from "./icons";
import { present } from "./overlay";
import { Text } from "./text";
import { useColors } from "./theme";

/** Lets someone pick one of the apps on their phone. Null when they close it. `other` is a way without any of them. */
export function pickApp(title: string, apps: PhoneApp[], other?: { label: string; onPress: () => void }): Promise<PhoneApp | null> {
  return new Promise((resolve) => {
    present(
      (close) => {
        const answer = (app: PhoneApp | null) => {
          close();
          resolve(app);
        };
        return <Apps title={title} apps={apps} onPick={answer} other={other} />;
      },
      { onDismiss: () => resolve(null) },
    );
  });
}

function Apps({ title, apps, onPick, other }: { title: string; apps: PhoneApp[]; onPick: (app: PhoneApp | null) => void; other?: { label: string; onPress: () => void } }) {
  const colors = useColors();
  const { height } = useWindowDimensions();
  return (
    <View pointerEvents="box-none" style={styles.middle}>
      <Animated.View entering={ZoomIn.springify(420).dampingRatio(0.72)} style={styles.width}>
        <Glass thick style={styles.panel}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
            {title}
          </Text>
          <ScrollView bounces={false} style={{ maxHeight: height * 0.5 }}>
            {apps.map((app) => (
              <Pressable
                key={app.id}
                accessibilityRole="button"
                onPress={() => {
                  feel.tap();
                  onPick(app);
                }}
                style={({ pressed }) => [styles.app, pressed && { backgroundColor: "rgba(232, 85, 0, 0.1)" }]}
              >
                {app.icon ? <Image source={{ uri: app.icon }} style={styles.icon} /> : null}
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 18, fontWeight: "600", color: colors.ink }}>
                  {app.name}
                </Text>
                <Forward color={colors.mine} />
              </Pressable>
            ))}
          </ScrollView>
          <Action
            variant="outlined"
            label={other?.label ?? "Cancel"}
            onPress={() => {
              onPick(null);
              other?.onPress();
            }}
          />
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 24 },
  width: { width: "100%", maxWidth: 380 },
  panel: { gap: 14, padding: 20, borderRadius: 36 },
  title: { paddingHorizontal: 6, paddingTop: 6, fontSize: 23, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  app: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 8, borderRadius: 20 },
  icon: { width: 44, height: 44, borderRadius: 11 },
});
