import { ClerkProvider } from "@clerk/expo";
import { resourceCache } from "@clerk/expo/resource-cache";
import { tokenCache } from "@clerk/expo/token-cache";
import { hasProfile, isSetUp, type Me } from "@slashit/core";
import { ObserveRoot } from "expo-observe";
import { DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { Appearance, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AskRepaid } from "../components/ask-repaid";
import { Banner } from "../components/banner";
import { Broken } from "../components/broken";
import { COIN, Opening } from "../components/opening";
import { OverlayHost } from "../components/overlay";
import { Permissions } from "../components/permissions";
import { Snowfall } from "../components/snowfall";
import { useColors } from "../components/theme";
import { TellWhatsNew } from "../components/whats-new";
import { KeepIcon } from "../lib/app-icon";
import { DraftProvider } from "../lib/draft";
import { NoticesProvider } from "../lib/notices";
import { permissionsToAsk, type Permission } from "../lib/permissions";
import { QuickSplitProvider } from "../lib/quick-split";
import { alwaysFresh } from "../lib/reach";
import { SessionProvider, useSession } from "../lib/session";
import { setHomeOpen } from "../lib/waiting-link";
import { sendTelemetry } from "../lib/telemetry";
import { KeepNew, useUpdate } from "../lib/updates";

// Home stays underneath when the app is opened straight into a shared screenshot.
export const unstable_settings = { anchor: "index" };

const ANDROID = Platform.OS === "android";

const CLERK_KEY = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY!;
// Clerk's address is in its key, followed by a "$".
if (CLERK_KEY) alwaysFresh(atob(CLERK_KEY.split("_")[2]!).slice(0, -1));

void SplashScreen.preventAutoHideAsync();
// The opening starts with the same picture, so the splash screen only has to step aside.
SplashScreen.setOptions({ duration: 100, fade: true });
// Keeps the keyboard and the phone's own pickers light on a phone in dark mode. Browsers have no such setting.
if (Platform.OS !== "web") Appearance.setColorScheme("light");

export default function Layout() {
  return (
    <GestureHandlerRootView>
      {/* Tells Expo Observe how fast the app opens, and about crashes. It is not told which screens are opened, because their links hold numbers and emails. */}
      <ObserveRoot errorBoundaryFallback={({ resetError }) => <Broken onRetry={resetError} />}>
        {/* With its own cache of who is signed in, Clerk also starts without internet, and tries again until there is some. */}
        <ClerkProvider publishableKey={CLERK_KEY} tokenCache={tokenCache} __experimental_resourceCache={resourceCache} updateRequiredViewEnabled={false}>
          <SessionProvider>
            <DraftProvider>
              <App />
            </DraftProvider>
          </SessionProvider>
        </ClerkProvider>
      </ObserveRoot>
    </GestureHandlerRootView>
  );
}

function App() {
  const colors = useColors();
  const update = useUpdate(COIN, colors.brand);
  const { me } = useSession();
  const [toAsk, setToAsk] = useState<Permission[]>();
  useEffect(() => void permissionsToAsk().then(setToAsk), []);
  const asked = useCallback(() => setToAsk([]), []);
  const [opened, setOpened] = useState(false);
  const open = useCallback(() => setOpened(true), []);
  const ready = me !== undefined && toAsk !== undefined;
  return (
    <>
      <StatusBar style="dark" />
      {/* The app starts after the questions, so what opened it, such as a shared screenshot or an invite, is still handled then. */}
      {!ready || toAsk.length ? null : (
        <NoticesProvider>
          <QuickSplitProvider>
            <OverlayHost over={<>{me && isSetUp(me) ? <AskRepaid /> : null}{me ? <TellWhatsNew me={me} opened={opened} /> : null}<Banner /></>}>
              <Navigator me={me} />
            </OverlayHost>
          </QuickSplitProvider>
        </NoticesProvider>
      )}
      {ready && toAsk.length ? <Permissions list={toAsk} onDone={asked} /> : null}
      <Snowfall started={opened} />
      <KeepNew picture={COIN} color={colors.brand} />
      <KeepIcon />
      <Opening ready={ready && !update.wait} updating={update.updating} onOver={open} />
    </>
  );
}

function Navigator({ me }: { me: Me | null }) {
  const colors = useColors();

  // Where to go when a screen is not open to this person. These are links, which the router warns about, because with
  // route names (expo-router 58.1.2) the next screen never gets its focus event, so Home would wait for its data forever.
  const complete = me !== null && isSetUp(me);
  const start = !me ? "/sign-in" : complete ? "/" : hasProfile(me) ? "/username" : "/welcome";
  const id = complete ? me.id : null;
  useEffect(() => setHomeOpen(complete), [complete]);
  useEffect(() => {
    if (id) void sendTelemetry(id);
  }, [id]);
  const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.accent, background: colors.background, card: colors.background, text: colors.ink } };
  return (
    <ThemeProvider value={theme}>
      {/* Every screen draws its own bar. */}
      <Stack screenOptions={{ headerShown: false, animation: ANDROID ? "ios_from_right" : "default" }}>
        <Stack.Protected guard={!me} redirectTo={start}>
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="verify" />
        </Stack.Protected>
        <Stack.Protected guard={me !== null && !hasProfile(me)} redirectTo={start}>
          <Stack.Screen name="welcome" />
        </Stack.Protected>
        <Stack.Protected guard={me !== null && hasProfile(me) && !complete} redirectTo={start}>
          <Stack.Screen name="username" />
        </Stack.Protected>
        <Stack.Protected guard={complete} redirectTo={start}>
          <Stack.Screen name="index" />
          <Stack.Screen name="friend/[key]" />
          <Stack.Screen name="history/[key]" />
          <Stack.Screen name="adjusted/[key]" />
          <Stack.Screen name="spending" />
          <Stack.Screen name="payment/[id]" />
          <Stack.Screen name="borrow/[key]" />
          <Stack.Screen name="loan/[id]" />
          <Stack.Screen name="group/[id]" />
          <Stack.Screen name="group-spending/[id]" />
          <Stack.Screen name="settlement/[id]" />
          <Stack.Screen name="edit-group" />
          <Stack.Screen name="new-group" options={{ presentation: "modal", animation: ANDROID ? "slide_from_bottom" : "default" }} />
          <Stack.Screen name="join" options={{ presentation: "modal", animation: ANDROID ? "slide_from_bottom" : "default" }} />
          <Stack.Screen name="pay" options={{ presentation: "modal", animation: ANDROID ? "slide_from_bottom" : "default" }} />
          <Stack.Screen name="handle-share" options={{ presentation: "modal", animation: ANDROID ? "slide_from_bottom" : "default" }} />
          <Stack.Screen name="new-payment" />
          <Stack.Screen name="review" />
          <Stack.Screen name="split" />
          <Stack.Screen name="add-friend" options={{ presentation: "modal", animation: ANDROID ? "slide_from_bottom" : "default" }} />
          <Stack.Screen name="person" options={{ presentation: "modal", animation: ANDROID ? "slide_from_bottom" : "default" }} />
          <Stack.Screen name="send/[id]" />
          <Stack.Screen name="notices" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="edit-profile" />
          <Stack.Screen name="edit-username" />
          <Stack.Screen name="delete-account" />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}
