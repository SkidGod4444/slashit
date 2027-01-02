import { useIsFocused } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { useSharedValue, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { screenShown } from "../lib/first-screen";
import { Action } from "./action";
import { ADD_PAYMENT_SPACE } from "./add-payment";
import { Backdrop } from "./backdrop";
import { GlassBackdrop } from "./glass";
import { InView, Scrolls } from "./motion";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { useColors } from "./theme";
import { TitleBar, TopFade, useBarHeight } from "./title-bar";

type FrameProps = { title?: string; close?: boolean; /** Glass over the page. It is the title bar unless something else is given. */ over?: ReactNode; /** A button over the bottom corner. */ float?: ReactNode; scrolled?: SharedValue<number>; children: ReactNode; footer?: ReactNode; /** It only says that something is loading. */ busy?: boolean };

/**
 * Where the keyboard starts, if it was already open when this page came. KeyboardAvoidingView hears only of a keyboard that
 * opens or closes later, and from then on it is left to it.
 */
function useEarlyKeyboard(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    // On most pages it is just closing, as the page before had it. The page must not jump for that.
    const timer = setTimeout(() => setTop(Keyboard.metrics()?.screenY ?? null), 350);
    const changed = () => {
      clearTimeout(timer);
      setTop(null);
    };
    const listeners = [Keyboard.addListener("keyboardDidShow", changed), Keyboard.addListener("keyboardDidHide", changed)];
    return () => {
      clearTimeout(timer);
      listeners.forEach((listener) => listener.remove());
    };
  }, []);
  return top;
}

/** Of its own, so that a page is not built again when another one opens or closes above it. */
const Seen = ({ children }: { children: ReactNode }) => <InView value={useIsFocused()}>{children}</InView>;

/** A page on paper with glass floating over it. Its footer stays in view, and moves up with the keyboard. */
export function Frame({ title, close, over, float, scrolled, children, footer, busy }: FrameProps) {
  useEffect(() => {
    if (!busy) screenShown();
  }, [busy]);
  const insets = useSafeAreaInsets();
  const { background } = useColors();
  const [height, setHeight] = useState(0);
  const keyboardTop = useEarlyKeyboard();
  return (
    <Seen>
      <KeyboardAvoidingView style={[styles.fill, { backgroundColor: background }]} behavior="padding">
        <View style={[styles.fill, keyboardTop === null ? null : { paddingBottom: Math.max(0, height - keyboardTop) }]} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
          <GlassBackdrop style={styles.fill}>
            <Backdrop footer={Boolean(footer)} />
            <Scrolls value={true}>
              <View style={styles.fill}>{children}</View>
            </Scrolls>
            {footer ? (
              <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                <View pointerEvents="none" style={[styles.fade, { backgroundImage: `linear-gradient(to top, ${background}, ${background}00)` }]} />
                {footer}
              </View>
            ) : null}
            {scrolled ? <TopFade scrolled={scrolled} /> : null}
          </GlassBackdrop>
          {over ?? <TitleBar title={title} close={close} />}
          {float}
        </View>
      </KeyboardAvoidingView>
    </Seen>
  );
}

/** A page of cards that scrolls. */
export function Page({ children, footer, ...frame }: Omit<FrameProps, "scrolled">) {
  const top = useBarHeight();
  const { bottom } = useSafeAreaInsets();
  const scrolled = useSharedValue(0);
  return (
    <Frame {...frame} footer={footer} scrolled={scrolled}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[styles.page, { paddingTop: top + 10, paddingBottom: footer ? 28 : bottom + (frame.float ? ADD_PAYMENT_SPACE : 28) }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScroll={(event) => scrolled.set(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
      >
        {children}
      </ScrollView>
    </Frame>
  );
}

/** A full-screen message: something is loading, went wrong, or is empty. */
export function Message({ bar, close, picture, title, text, children, busy, over }: { /** The name of the screen, for the bar at its top. */ bar?: string; close?: boolean; /** What it is about, above the title. */ picture?: ReactNode; title?: string; text?: string; children?: ReactNode; busy?: boolean; over?: ReactNode }) {
  const colors = useColors();
  return (
    <Frame title={bar} close={close} footer={children} over={over} busy={busy}>
      <View style={styles.message}>
        {busy ? <Spinner /> : null}
        {picture}
        {title ? <Text style={[styles.title, { color: colors.ink }]}>{title}</Text> : null}
        {text ? <Text style={[styles.body, { color: colors.soft }]}>{text}</Text> : null}
      </View>
    </Frame>
  );
}

/** What to show until data arrives. */
export function Loading({ error, retry, over }: { error?: string; retry: () => void; over?: ReactNode }) {
  if (!error) return <Message busy over={over} />;
  return (
    <Message title="Not loaded" text={error} over={over}>
      <Action label="Try again" onPress={retry} />
    </Message>
  );
}

const FADE = 26;
const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { paddingHorizontal: 16, gap: 24 },
  footer: { paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  fade: { position: "absolute", left: 0, right: 0, top: -FADE, height: FADE },
  message: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 32 },
  title: { fontSize: 26, fontWeight: "700", textAlign: "center", letterSpacing: -0.3 },
  body: { fontSize: 17, lineHeight: 24, textAlign: "center" },
});
