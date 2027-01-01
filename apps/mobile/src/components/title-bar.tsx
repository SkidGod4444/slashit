import { useNavigation } from "expo-router";
import { useLayoutEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "./glass";
import { Back, Cross } from "./icons";
import { ROUND, RoundButton } from "./round-button";
import { Text } from "./text";
import { useColors } from "./theme";
import { WordsButton } from "./words";

const BAR = 60;

/** The room the bar takes at the top of a page that runs under it. */
export const useBarHeight = () => useSafeAreaInsets().top + BAR;

/** Glass that floats over the page: a way back on the left, the title in the middle, and on the right what the words mean. */
export function TitleBar({ title, close }: { title?: string; /** The screen came up from below, so it is closed instead of gone back from. */ close?: boolean }) {
  const colors = useColors();
  const { top } = useSafeAreaInsets();
  const navigation = useNavigation();
  const [back, setBack] = useState(false);
  // It is never set back to false, so the button does not disappear while the screen slides away.
  useLayoutEffect(() => {
    if (navigation.canGoBack()) setBack(true);
  }, [navigation]);
  return (
    <View pointerEvents="box-none" style={[barStyles.bar, { top }]}>
      {back ? (
        <RoundButton label={close ? "Close" : "Back"} onPress={() => navigation.goBack()}>
          {close ? <Cross color={colors.accent} /> : <Back color={colors.accent} />}
        </RoundButton>
      ) : (
        <View style={styles.side} />
      )}
      {title ? (
        <Glass style={styles.title}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ fontSize: 18, fontWeight: "700", letterSpacing: -0.1, color: colors.ink }}>
            {title}
          </Text>
        </Glass>
      ) : null}
      <View style={styles.side}>
        <WordsButton />
      </View>
    </View>
  );
}

/** Lets the page fade out behind the clock and the bar, once it has moved. */
export function TopFade({ scrolled }: { scrolled: SharedValue<number> }) {
  const { background } = useColors();
  const height = useBarHeight();
  // Solid behind the clock, and gone halfway down the bar, so that the glass there has the page behind it.
  const clock = Math.round(((height - BAR) / height) * 100);
  const look = useAnimatedStyle(() => ({ opacity: interpolate(scrolled.get(), [0, 28], [0, 1], "clamp") }));
  return <Animated.View pointerEvents="none" style={[styles.fade, { height, backgroundImage: `linear-gradient(to bottom, ${background} 0%, ${background}F0 ${clock - 6}%, ${background}00 ${clock + 24}%)` }, look]} />;
}

export const barStyles = StyleSheet.create({
  bar: { position: "absolute", left: 0, right: 0, height: BAR, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 14 },
});
const styles = StyleSheet.create({
  side: { width: ROUND },
  title: { flexShrink: 1, height: ROUND, justifyContent: "center", paddingHorizontal: 22, borderRadius: ROUND / 2 },
  fade: { position: "absolute", top: 0, left: 0, right: 0 },
});
