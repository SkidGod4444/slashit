import type { Friend } from "@slashit/core";
import type { ReactNode } from "react";
import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import type { PhoneApp } from "../../modules/handoff";
import { feel } from "../lib/haptics";
import { Action } from "./action";
import { Face } from "./faces";
import { Glass } from "./glass";
import { Forward } from "./icons";
import { present } from "./overlay";
import { Text } from "./text";
import { useColors } from "./theme";

type Choice<T> = { key: string; name: string; /** Tells two with the same name apart. */ text?: string | null; picture: ReactNode; value: T };
type Other = { label: string; onPress: () => void };

/** Lets someone pick one of the apps on their phone. Null when they close it. `other` is a way without any of them. */
export const pickApp = (title: string, apps: PhoneApp[], other?: Other) =>
  pick(title, apps.map((app) => ({ key: app.id, name: app.name, picture: app.icon ? <Image source={{ uri: app.icon }} style={styles.icon} /> : null, value: app })), other);

/** Lets someone pick one of their friends. Null when they close it. */
export const pickFriend = (title: string, friends: Friend[]) =>
  pick(title, friends.map((friend) => ({ key: friend.key, name: friend.name, text: friend.username && `@${friend.username}`, picture: <Face name={friend.name} photo={friend.photo} size={44} />, value: friend })));

function pick<T>(title: string, choices: Choice<T>[], other?: Other): Promise<T | null> {
  return new Promise((resolve) => {
    present(
      (close) => {
        const answer = (value: T | null) => {
          close();
          resolve(value);
        };
        return <Choices title={title} choices={choices} onPick={answer} other={other} />;
      },
      { onDismiss: () => resolve(null) },
    );
  });
}

function Choices<T>({ title, choices, onPick, other }: { title: string; choices: Choice<T>[]; onPick: (value: T | null) => void; other?: Other }) {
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
            {choices.map(({ key, name, text, picture, value }) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                onPress={() => {
                  feel.tap();
                  onPick(value);
                }}
                style={({ pressed }) => [styles.app, pressed && { backgroundColor: "rgba(232, 85, 0, 0.1)" }]}
              >
                {picture}
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ fontSize: 18, fontWeight: "600", color: colors.ink }}>
                    {name}
                  </Text>
                  {text ? (
                    <Text numberOfLines={1} style={{ fontSize: 14, color: colors.soft }}>
                      {text}
                    </Text>
                  ) : null}
                </View>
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
