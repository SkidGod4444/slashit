import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Action } from "./action";
import { Intro } from "./intro";
import { useColors } from "./theme";

/** Takes the place of the whole app when a screen cannot be drawn. It uses as little of the app as it can, so that it does not break too. */
export function Broken({ onRetry }: { onRetry: () => void }) {
  const { background } = useColors();
  useEffect(() => void SplashScreen.hide(), []);
  return (
    <View style={[styles.page, { backgroundColor: background }]}>
      <Intro title="Something went wrong" text="It has been reported. Everything you saved is safe." />
      <Action label="Open again" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, justifyContent: "center", gap: 28, padding: 24 } });
