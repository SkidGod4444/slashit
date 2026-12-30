import { useState, type ComponentType } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeOut, ZoomIn } from "react-native-reanimated";
import { feel } from "../lib/haptics";
import { askFor, type Permission } from "../lib/permissions";
import { Action } from "./action";
import { Bell, Camera, Cross, Person, Tick } from "./icons";
import { Intro } from "./intro";
import { BOUNCE } from "./motion";
import { Page } from "./screen";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const ABOUT: Record<Permission, { icon: ComponentType<{ color: string }>; title: string; text: string }> = {
  notifications: { icon: Bell, title: "Notifications", text: "New splits and payments, even when it's closed." },
  camera: { icon: Camera, title: "Camera", text: "Snap a bill and split it." },
  contacts: { icon: Person, title: "Contacts", text: "Pick a friend, don't type. Only the one you pick is read." },
};

/** Long enough to see an answer before the next question covers it, or the screen goes. */
const LOOK = 450;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Comes before the rest of the app. One tap brings up the phone's own questions, one after the other.
 * There is no way around them, because Apple wants every answer, also a no, to be given to the phone itself.
 */
export function Permissions({ list, onDone }: { list: Permission[]; onDone: () => void }) {
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [asking, setAsking] = useState(false);
  const now = list[answers.length];

  async function askAll() {
    setAsking(true);
    for (const permission of list) {
      const yes = await askFor(permission);
      (yes ? feel.done : feel.tick)();
      setAnswers((old) => [...old, yes]);
      await wait(LOOK);
    }
    onDone();
  }

  return (
    <Animated.View exiting={FadeOut.duration(260)} style={StyleSheet.absoluteFill}>
      <Page over={<></>} footer={<Action label="Continue" disabled={asking} onPress={askAll} />}>
        <Intro title="Before you start" text={`Your phone asks for ${list.length > 1 ? "these" : "this"} next. You can say no.`} />
        <View style={{ gap: 12 }}>
          {list.map((permission, i) => (
            <Step key={permission} permission={permission} answer={answers[i]} now={permission === now} />
          ))}
        </View>
        <Hint>To fix problems, SlashIt saves details of your phone, like model and battery, and any crash.</Hint>
      </Page>
    </Animated.View>
  );
}

function Step({ permission, answer, now }: { permission: Permission; answer: boolean | undefined; now: boolean }) {
  const colors = useColors();
  const { icon: Icon, title, text } = ABOUT[permission];
  const state = answer === undefined ? null : answer ? "Allowed" : "Not allowed";
  return (
    <View accessible accessibilityLabel={[title, state, text].filter(Boolean).join(". ")} style={[sheet, styles.step, now ? { borderColor: colors.bar } : null]}>
      <View style={[styles.icon, { backgroundColor: now ? colors.accentSoft : colors.track }]}>
        <Icon color={now ? colors.accent : colors.soft} />
        {answer === undefined ? null : (
          <Animated.View entering={ZoomIn.springify(BOUNCE.duration).dampingRatio(BOUNCE.dampingRatio)} style={[StyleSheet.absoluteFill, styles.answer, { backgroundColor: answer ? colors.brand : colors.track }]}>
            {answer ? <Tick color={colors.onAccent} /> : <Cross color={colors.soft} />}
          </Animated.View>
        )}
      </View>
      <View style={styles.words}>
        <Text style={{ fontSize: 18, lineHeight: 24, fontWeight: "700", color: colors.ink }}>{title}</Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: colors.soft }}>{text}</Text>
      </View>
    </View>
  );
}

function Hint({ children }: { children: string }) {
  const { soft } = useColors();
  return <Text style={{ paddingHorizontal: 8, fontSize: 14, lineHeight: 20, color: soft }}>{children}</Text>;
}

const ICON = 48;
const styles = StyleSheet.create({
  step: { flexDirection: "row", alignItems: "center", gap: 16, padding: 16, borderRadius: 26 },
  icon: { width: ICON, height: ICON, borderRadius: ICON / 2, alignItems: "center", justifyContent: "center" },
  answer: { borderRadius: ICON / 2, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, gap: 2 },
});
