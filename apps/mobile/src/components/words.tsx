import { isSetUp } from "@slashit/core";
import { usePathname } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSession } from "../lib/session";
import { wordsFor, type Word } from "../lib/words";
import { Drawer } from "./drawer";
import { IconBadge, LineBadge, StartBadge } from "./group-look";
import { Bell, Bubble, Clock, Person, Phone } from "./icons";
import { present } from "./overlay";
import { RoundButton } from "./round-button";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const LINES = { bell: Bell, bubble: Bubble, clock: Clock, person: Person, phone: Phone };
const BADGE = 44;

/** The "?" at the top of every page: what the words on it mean. Before someone is set up, there are none of them yet. */
export function WordsButton() {
  const colors = useColors();
  const { me } = useSession();
  const path = usePathname();
  if (!me || !isSetUp(me)) return null;
  return (
    <RoundButton label="What the words mean" onPress={() => present((close) => <Words path={path} onClose={close} />)}>
      <Text maxFontSizeMultiplier={1} style={{ fontSize: 22, lineHeight: 28, fontWeight: "700", color: colors.accent }}>
        ?
      </Text>
    </RoundButton>
  );
}

function Words({ path, onClose }: { path: string; onClose: () => void }) {
  const { here, more } = wordsFor(path);
  return (
    <Drawer title="What it means" onClose={onClose}>
      {here.length ? <List title="On this page" words={here} /> : null}
      <List title={here.length ? "More words" : undefined} words={more} />
    </Drawer>
  );
}

function List({ title, words }: { title?: string; words: Word[] }) {
  const colors = useColors();
  return (
    <>
      {title ? (
        <Text accessibilityRole="header" style={[styles.part, { color: colors.soft }]}>
          {title}
        </Text>
      ) : null}
      {words.map(({ id, title, icon, text, example }) => (
        <View key={id} style={[sheet, styles.word]}>
          <Badge icon={icon} />
          <View style={styles.words}>
            <Text accessibilityRole="header" style={{ fontSize: 18, lineHeight: 24, fontWeight: "700", color: colors.ink }}>
              {title}
            </Text>
            {text.map((part) => (
              <Text key={part} style={[styles.text, { color: colors.ink }]}>
                {part}
              </Text>
            ))}
            {example ? <Text style={[styles.text, styles.example, { color: colors.ink, backgroundColor: colors.accentSoft }]}>{example}</Text> : null}
          </View>
        </View>
      ))}
    </>
  );
}

function Badge({ icon }: Pick<Word, "icon">) {
  const colors = useColors();
  if (icon in LINES) {
    const Line = LINES[icon as keyof typeof LINES];
    return (
      <LineBadge size={BADGE}>
        <Line color={colors.onAccent} />
      </LineBadge>
    );
  }
  if (icon === "friend" || icon === "ticket" || icon === "swap") return <StartBadge icon={icon} size={BADGE} />;
  return <IconBadge still icon={icon as Exclude<Word["icon"], keyof typeof LINES | "friend" | "ticket" | "swap">} size={BADGE} />;
}

const styles = StyleSheet.create({
  part: { paddingHorizontal: 8, paddingTop: 8, fontSize: 16, fontWeight: "600" },
  word: { flexDirection: "row", gap: 14, padding: 18, borderRadius: 28 },
  words: { flex: 1, gap: 6 },
  text: { fontSize: 16, lineHeight: 23 },
  example: { marginTop: 4, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, overflow: "hidden" },
});
