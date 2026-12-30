import type { Notice, Person } from "@slashit/core";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { Loading, Message, Page } from "../components/screen";
import { SmallButton } from "../components/small-button";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { aboutPerson, formatAgo } from "../lib/format";
import { useNotices } from "../lib/notices";
import { useAction } from "../lib/use-action";

const TITLE = "Notifications";

export default function NoticesScreen() {
  const router = useRouter();
  const { data, push, open, reload, markSeen, answer, turnOn } = useNotices();
  const { busy, error, run } = useAction();
  /** Those who got a yes while this screen is open. */
  const [friends, setFriends] = useState<Person[]>([]);
  const [now, setNow] = useState(() => new Date());
  /** What was new when this screen opened. Opening it marks everything as seen. */
  const [unseen, setUnseen] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      void reload();
    }, [reload]),
  );
  const waiting = data?.list.filter((notice) => !notice.seen).map((notice) => notice.id) ?? [];
  if (waiting.length) {
    // Kept for this visit, so that a notice does not lose its mark while it is being read.
    const added = waiting.filter((id) => !unseen.includes(id));
    if (added.length) setUnseen([...unseen, ...added]);
  }
  const key = waiting.join();
  useFocusEffect(
    useCallback(() => {
      if (key) void markSeen().catch(() => {}); // It is tried again the next time this screen opens.
    }, [key, markSeen]),
  );

  if (!data) return <Loading retry={reload} />;
  const ask = push === "off" ? <Action label="Turn on notifications" onPress={() => void turnOn()} /> : null;
  if (!data.list.length && !friends.length)
    return (
      <Message bar={TITLE} title="Nothing yet" text="Friend requests, splits and payments show up here.">
        {ask}
      </Message>
    );
  const row = (notice: Notice) => <ListRow key={notice.id} dot={unseen.includes(notice.id)} title={notice.title} text={`${notice.text}\n${formatAgo(new Date(notice.createdAt), now)}`} opens={notice.paymentId !== null} onPress={notice.paymentId ? () => open(notice) : undefined} />;
  const requests = data.list.filter((notice) => notice.requestId);
  const rest = data.list.filter((notice) => !notice.requestId);
  const fresh = rest.filter((notice) => unseen.includes(notice.id));
  const old = rest.filter((notice) => !unseen.includes(notice.id));
  const reply = (requestId: string, yes: boolean) =>
    run(async () => {
      const friend = await answer(requestId, yes);
      if (friend) setFriends((all) => [friend, ...all]);
    });
  return (
    <Page title={TITLE} footer={ask}>
      {requests.length ? (
        <Card title="Friend requests" error={error} help="They aren't told if you reject.">
          {requests.map((notice) => (
            <Request key={notice.id} notice={notice} now={now} busy={busy} onAnswer={(yes) => reply(notice.requestId!, yes)} />
          ))}
        </Card>
      ) : error ? (
        <Card error={error} />
      ) : null}
      {friends.length ? (
        <Card title="New friends">
          {friends.map((friend) => (
            <ListRow key={friend.id} face={friend} title={friend.name} text={aboutPerson(friend)} opens onPress={() => router.push({ pathname: "/friend/[key]", params: { key: `p_${friend.id}` } })} />
          ))}
        </Card>
      ) : null}
      {fresh.length ? <Card title="New">{fresh.map(row)}</Card> : null}
      {old.length ? <Card title={fresh.length ? "Earlier" : undefined}>{old.map(row)}</Card> : null}
    </Page>
  );
}

/** Someone who wants to be a friend, and the two answers. */
function Request({ notice, now, busy, onAnswer }: { notice: Notice; now: Date; busy: boolean; onAnswer: (yes: boolean) => void }) {
  const colors = useColors();
  return (
    <View style={styles.request}>
      <View style={{ gap: 1 }}>
        <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: "500", color: colors.ink }}>{notice.title}</Text>
        <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{`${notice.text}\n${formatAgo(new Date(notice.createdAt), now)}`}</Text>
      </View>
      <View style={styles.answers}>
        <SmallButton label="Accept" name={`Accept. ${notice.title}`} filled disabled={busy} onPress={() => onAnswer(true)} />
        <SmallButton label="Reject" name={`Reject. ${notice.title}`} disabled={busy} onPress={() => onAnswer(false)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  request: { gap: 12, paddingHorizontal: 20, paddingTop: 13, paddingBottom: 16 },
  answers: { flexDirection: "row", gap: 10 },
});
