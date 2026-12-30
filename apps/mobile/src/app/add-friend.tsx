import { SEARCH_MIN, SEARCH_MOST, usernameMessage, type Found, type Person } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Share } from "react-native";
import { BigField } from "../components/big-field";
import { Card, ListRow } from "../components/card";
import { Search } from "../components/icons";
import { Page } from "../components/screen";
import { Spinner } from "../components/spinner";
import { useColors } from "../components/theme";
import { api, errorText } from "../lib/api";
import { ask } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { feel } from "../lib/haptics";
import { useMe } from "../lib/session";
import { useAction } from "../lib/use-action";
import { inviteUrl } from "../lib/whatsapp";

type Params = {
  /** Set when a payment is being split. Whoever is picked goes into it. */
  split?: string;
  /** A friend already on the list, to say which account is theirs. */
  personId?: string;
  name?: string;
};
type Answer = { text: string; found?: Found[]; error?: string };

/** Finds people on SlashIt by their name, username or UPI ID. */
export default function AddFriend() {
  const { split, personId, name } = useLocalSearchParams<Params>();
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { update } = useDraft();
  const { busy, error, setError, run } = useAction();
  const [typed, setTyped] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);

  const text = typed.trim();
  const enough = text.length >= SEARCH_MIN;
  useEffect(() => {
    if (!enough) return;
    let wanted = true;
    const timer = setTimeout(() => {
      api.search(text).then(
        (found) => wanted && setAnswer({ text, found }),
        (problem) => wanted && setAnswer({ text, error: errorText(problem) }),
      );
    }, 300);
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
  }, [enough, text]);
  // The last answer stays until the next one is there, so that the list does not jump with every letter.
  const shown = enough ? answer : null;
  const found = shown?.found ?? [];

  const intoSplit = (person: Person) =>
    update((draft) => ({ split: { ...draft.split, friends: draft.split.friends.some((friend) => friend.person.id === person.id) ? draft.split.friends : [...draft.split.friends, { person, amountPaise: null }] } }));

  async function pick({ username, name: theirs, upiId, personId: known }: Found) {
    const who = [`@${username}`, upiId].filter(Boolean).join(", ");
    if (known && !split && !personId) return router.replace({ pathname: "/friend/[key]", params: { key: `p_${known}` } });
    const yes = personId
      ? await ask(`Is this ${name}?`, `${theirs}, ${who}. Once they accept, they see your splits, name, number and UPI ID.`, "Send request")
      : known || (await ask(`Add ${theirs}?`, `${who}. Once they accept, they see your splits, name, number and UPI ID.`, "Send request"));
    if (!yes) return;
    await run(async () => {
      const person = await api.askByUsername({ username, personId });
      feel.done();
      if (personId) return router.back();
      if (split) {
        intoSplit(person);
        return router.back();
      }
      // They stay on the screen, because the next friend is often added right after.
      setAnswer((old) => old && { ...old, found: old.found?.map((one) => (one.username === username ? { ...one, personId: person.id, joined: person.joined } : one)) });
    });
  }

  const note = !enough || shown?.text === text ? (shown?.error ?? null) : null;
  return (
    <Page close title={personId ? `Find ${name}` : "Add friend"}>
      <BigField
        label="Name, username or UPI ID"
        placeholder="Name or @username"
        size={21}
        maxLength={100}
        autoFocus
        returnKeyType="search"
        onChangeText={(next) => {
          setTyped(next);
          setError(null);
        }}
        start={<Search color={colors.brand} />}
        end={busy || (enough && shown?.text !== text) ? <Spinner size={22} /> : null}
        note={error ?? note ?? (enough ? (shown?.found && !found.length ? `Nobody found for “${shown.text}”` : null) : "Or their full UPI ID")}
        alert={Boolean(error ?? note)}
      />
      {found.length ? (
        <Card help={found.length === SEARCH_MOST ? "Type more to find others." : null}>
          {found.map((one) => {
            const action = personId ? "Pick" : split || !one.personId ? "Add" : null;
            return (
              <ListRow
                key={one.username}
                face={{ name: one.name }}
                title={one.name}
                text={[`@${one.username}`, one.upiId].filter(Boolean).join("\n")}
                value={action ?? (one.joined ? "Added" : "Requested")}
                valueColor={action ? colors.accent : colors.soft}
                onPress={() => void pick(one)}
              />
            );
          })}
        </Card>
      ) : null}
      {personId ? null : (
        <>
          <Card title="Not on SlashIt yet?">
            <ListRow title="Add them by name" text="Just a name is enough" opens onPress={() => router.replace("/person")} />
          </Card>
          {me.username ? (
            <Card title="Let friends find you">
              <ListRow title={`@${me.username}`} text="Send your username to a friend" opens onPress={() => void Share.share({ message: usernameMessage(me.username!, inviteUrl) }).catch(() => {})} />
            </Card>
          ) : null}
        </>
      )}
    </Page>
  );
}
