import { INVITE_LENGTH, readInvite, type Invite } from "@slashit/core";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { CodeBoxes } from "../components/code-boxes";
import { Faces } from "../components/faces";
import { GroupBadge, GroupCover, PAGE_BADGE, StartBadge } from "../components/group-look";
import { Message, Page } from "../components/screen";
import { Text } from "../components/text";
import { sheet, useColors } from "../components/theme";
import { api, errorText, RequestError } from "../lib/api";
import { formatDay, nameList } from "../lib/format";
import { feel } from "../lib/haptics";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";
import { forgetLink } from "../lib/waiting-link";

/** A link opens the invite itself. Without one, the code is typed first. */
export default function Join() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const linked = readInvite(code ?? "");
  // Another link opened on top of this one starts over with its own code.
  return <Start key={linked} linked={linked} />;
}

type Found = { code: string; invite: Invite };

function Start({ linked }: { linked: string | null }) {
  const [typing, setTyping] = useState(!linked);
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => forgetLink(), []);
  if (found) return <Invited {...found} />;
  return linked && !typing ? <Linked code={linked} onType={() => setTyping(true)} /> : <TypeCode onFound={setFound} />;
}

/** There is no such invite, which trying again would not change. */
const isWrong = (problem: unknown) => problem instanceof RequestError && problem.code === "wrong_invite";
const findInvite = (code: string) =>
  api.invite(code).catch((problem) => {
    if (isWrong(problem)) return null;
    throw problem;
  });

function Linked({ code, onType }: { code: string; onType: () => void }) {
  const { data: invite, error, reload } = useLoad(() => findInvite(code), code);
  if (invite) return <Invited code={code} invite={invite} />;
  if (invite === null)
    return (
      <Message close bar="Group invite" picture={<StartBadge icon="ticket" size={PAGE_BADGE} />} title="This invite no longer works" text="Ask your friend for a new one.">
        <Action label="Type a code instead" variant="outlined" onPress={onType} />
      </Message>
    );
  if (!error) return <Message close bar="Group invite" busy />;
  return (
    <Message close bar="Group invite" title="Not loaded" text={error}>
      <Action label="Try again" onPress={reload} />
    </Message>
  );
}

/** Which group it is, who is in it, and the choice to accept. Nothing happens before that. */
function Invited({ code, invite }: Found) {
  const router = useRouter();
  const colors = useColors();
  const { busy, error, run } = useAction();
  const { name, madeBy, madeAt, members, known, joined } = invite;

  const open = (id: string) => {
    router.dismissTo("/");
    router.push({ pathname: "/group/[id]", params: { id } });
  };
  const accept = () =>
    run(async () => {
      const { id } = await api.joinGroup(code);
      feel.done();
      open(id);
    });

  const others = members - known.length;
  const who = !known.length ? undefined : others ? `${known.slice(0, 2).join(", ")} and ${members - Math.min(2, known.length)} more` : nameList(known);
  return (
    <Page
      close
      title="Group invite"
      footer={
        joined ? (
          <Action label="Open group" onPress={() => open(invite.groupId)} />
        ) : (
          <>
            <Action label={busy ? "Joining" : "Accept invite"} disabled={busy} onPress={accept} />
            <Action label="Not now" variant="text" disabled={busy} onPress={() => router.dismissTo("/")} />
          </>
        )
      }
    >
      <View style={[sheet, styles.invite]}>
        <View style={[styles.slash, { backgroundColor: colors.accentSoft }]} />
        <GroupBadge name={name} size={96} />
        <View style={styles.words}>
          <Text style={{ fontSize: 17, color: colors.ink }}>{joined ? "You are already in" : "You are invited to"}</Text>
          <Text accessibilityRole="header" style={[styles.name, { color: colors.ink }]}>
            {name}
          </Text>
        </View>
        <Faces people={(known.length ? known : [madeBy]).map((name) => ({ name }))} total={members} size={44} />
      </View>
      <Card error={error} help={joined ? null : "Everyone sees each other's name and number, and the group's payments."}>
        <ListRow title={`Made by ${madeBy}`} text={formatDay(new Date(madeAt))} />
        <ListRow title={`${members} ${members === 1 ? "person" : "people"}`} text={who} />
      </Card>
    </Page>
  );
}

function TypeCode({ onFound }: { onFound: (found: Found) => void }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  /** The code in the boxes now. An answer about any other code comes too late to be used. */
  const current = useRef("");

  async function look(whole: string) {
    setLooking(true);
    setWrong(false);
    setError(null);
    try {
      const invite = await api.invite(whole);
      if (whole === current.current) onFound({ code: whole, invite });
    } catch (problem) {
      if (whole !== current.current) return;
      feel.wrong();
      setError(errorText(problem));
      setWrong(isWrong(problem));
      setLooking(false);
    }
  }
  function type(text: string) {
    // A whole link or message can be pasted too.
    const next = readInvite(text) ?? text.replace(/[^0-9a-z]/gi, "").toUpperCase().slice(0, INVITE_LENGTH);
    if (next === code) return;
    current.current = next;
    setCode(next);
    setLooking(false);
    setError(null);
    if (next.length === INVITE_LENGTH) void look(next);
  }
  /** What was copied is read only on this tap, and stays on the phone unless it has a code in it. */
  async function paste() {
    const copied = readInvite(await Clipboard.getStringAsync().catch(() => ""));
    if (copied && copied === code) return look(copied);
    if (copied) return type(copied);
    feel.wrong();
    setError("No group code in what you copied");
  }

  const again = looking || (code.length === INVITE_LENGTH && !wrong);
  return (
    <Page close title="Join a group" footer={again ? <Action label={looking ? "Looking it up" : "Try again"} disabled={looking} onPress={() => look(code)} /> : <Action label="Paste code" onPress={paste} />}>
      <GroupCover>
        <View style={styles.ticket}>
          <StartBadge icon="ticket" size={72} onOrange />
          <View style={{ flex: 1, gap: 2 }}>
            <Text accessibilityRole="header" style={styles.title}>
              Enter the code
            </Text>
            <Text style={styles.text}>Or paste your friend's whole message.</Text>
          </View>
        </View>
      </GroupCover>
      <CodeBoxes label={`${INVITE_LENGTH}-letter code`} length={INVITE_LENGTH} letters value={code} error={error} onChange={type} />
      <Card title="No code?">
        <ListRow start={<StartBadge icon="friend" size={46} />} title="Ask a friend in the group" text="The code is on the group's page. A link works too: just tap it." />
        <ListRow start={<StartBadge icon="people" size={46} />} title="Make your own group" opens onPress={() => router.replace("/new-group")} />
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  invite: { alignItems: "center", gap: 20, paddingTop: 34, paddingBottom: 30, paddingHorizontal: 22, borderRadius: 30, overflow: "hidden" },
  // The same slant as on Home and in the logo, across the top of the card.
  slash: { position: "absolute", left: -40, right: -40, top: -70, height: 138, transform: [{ rotate: "-8deg" }] },
  words: { alignItems: "center", gap: 4 },
  ticket: { flexDirection: "row", alignItems: "center", gap: 16 },
  title: { fontSize: 25, lineHeight: 31, fontWeight: "700", letterSpacing: -0.4, color: "#FFFFFF" },
  text: { fontSize: 16, lineHeight: 22, color: "#FFFFFF" },
  name: { fontSize: 36, lineHeight: 43, fontWeight: "700", letterSpacing: -0.7, textAlign: "center" },
});
