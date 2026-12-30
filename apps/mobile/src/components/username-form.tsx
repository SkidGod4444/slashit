import { cleanUsername, USERNAME_MAX, USERNAME_MIN, usernameProblem } from "@slashit/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { api, RequestError } from "../lib/api";
import { feel } from "../lib/haptics";
import { useMe, useSession } from "../lib/session";
import { useAction } from "../lib/use-action";
import { Action } from "./action";
import { BigField } from "./big-field";
import { Tick } from "./icons";
import { Page } from "./screen";
import { SmallButton } from "./small-button";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { useColors } from "./theme";

/** What someone gets to see who does not know you. */
export const FOUND_BY = "Anyone on SlashIt can find you by name, username or UPI ID, and sees only these. A phone number in your UPI ID is mostly hidden.";

/** Asks for a username and says while typing whether it is free. */
export function UsernameForm({ title, header, label, onSaved }: { title?: string; header?: ReactNode; label: string; onSaved?: () => void }) {
  const colors = useColors();
  const me = useMe();
  const { setMe } = useSession();
  const { busy, error, setError, run } = useAction();
  const [text, setText] = useState(me.username ?? "");
  // The box keeps its own text, so a new key is how an idea gets into it.
  const [filled, setFilled] = useState(0);
  const [ideas, setIdeas] = useState<string[]>([]);
  /** Whether they wrote something themselves. */
  const typed = useRef(Boolean(me.username));
  /** The last answer from the server. It counts only for the username it is about. */
  const [answer, setAnswer] = useState<{ username: string; free: boolean } | null>(null);

  const username = cleanUsername(text);
  const problem = username ? usernameProblem(username) : null;
  const mine = username === me.username;
  const free = mine || (answer?.username === username ? answer.free : null);
  const asking = Boolean(username) && !problem && free === null;

  useEffect(() => {
    // They only help, so it is fine without them.
    api.usernameIdeas().then(
      (found) => {
        setIdeas(found);
        // The first one is filled in, so that one tap is enough.
        if (found[0] && !typed.current) use(found[0]);
      },
      () => {},
    );
  }, []);
  useEffect(() => {
    if (!asking) return;
    let wanted = true;
    // Without an answer it can still be saved, and the server says then if it is taken.
    const timer = setTimeout(() => api.isUsernameFree(username).then(({ free }) => wanted && setAnswer({ username, free }), () => {}), 300);
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
  }, [asking, username]);

  function use(idea: string) {
    type(idea);
    setAnswer({ username: idea, free: true });
    setFilled((count) => count + 1);
  }
  function type(next: string) {
    typed.current = true;
    setText(next);
    setError(null);
  }
  const save = () =>
    run(async () => {
      try {
        await setMe(await api.setUsername(username));
      } catch (failure) {
        if (failure instanceof RequestError && failure.code === "username_taken") setAnswer({ username, free: false });
        throw failure;
      }
      feel.done();
      onSaved?.();
    });

  const short = username.length < USERNAME_MIN && !/[^a-z0-9_]/.test(username);
  const note = error ?? problem ?? (!username ? "Letters, numbers and _" : mine ? "This is your username now" : free === null ? "Checking" : free ? `@${username} is free` : `@${username} is taken`);
  const others = ideas.filter((idea) => idea !== username);
  return (
    <Page title={title} footer={<Action label={busy ? "Saving" : label} onPress={save} disabled={busy || !username || problem !== null || free === false} />}>
      {header}
      <BigField
        key={filled}
        label="Username"
        defaultValue={text}
        placeholder="username"
        maxLength={USERNAME_MAX + 1}
        returnKeyType="done"
        onChangeText={type}
        start={<Text style={{ fontSize: 26, fontWeight: "700", color: colors.brand }}>@</Text>}
        end={asking ? <Spinner size={22} /> : free && !problem ? <Tick color={colors.brand} /> : null}
        note={note}
        alert={Boolean(error) || free === false || (problem !== null && !short)}
      />
      {others.length && (!username || free === false || ideas.includes(username)) ? (
        <View style={styles.ideas}>
          {others.map((idea) => (
            <SmallButton
              key={idea}
              label={`@${idea}`}
              name={`Use ${idea}`}
              onPress={() => {
                feel.tick();
                use(idea);
              }}
            />
          ))}
        </View>
      ) : null}
      <Text style={[styles.help, { color: colors.soft }]}>{FOUND_BY}</Text>
    </Page>
  );
}

const styles = StyleSheet.create({
  ideas: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: -6 },
  help: { paddingHorizontal: 8, fontSize: 14, lineHeight: 20 },
});
