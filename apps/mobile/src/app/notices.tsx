import type { Notice, Person } from "@slashit/core";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { LineBadge, PAGE_BADGE, ROW_BADGE, StartBadge, type Start } from "../components/group-look";
import { Bell } from "../components/icons";
import { Question } from "../components/question";
import { Loading, Message, Page } from "../components/screen";
import { useColors } from "../components/theme";
import { aboutPerson, formatAgo } from "../lib/format";
import { answersOf } from "../lib/loans";
import { useNotices } from "../lib/notices";
import { useAction } from "../lib/use-action";

const TITLE = "Notifications";
/** The same pictures as at the switches in the settings. */
const KINDS = { friends: "friend", splits: "cart", paid: "swap" } satisfies Record<string, Start>;
/** How often the list is loaded again while someone looks at it. When the phone is told about everything, this is only for one that got lost. */
const EVERY = { told: 60_000, asking: 10_000 };

export default function NoticesScreen() {
  const router = useRouter();
  const colors = useColors();
  const { data, push, told, open, reload, markSeen, answer, turnOn } = useNotices();
  const { busy, error, run } = useAction();
  /** Those who got a yes while this screen is open. */
  const [friends, setFriends] = useState<Person[]>([]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => setNow(new Date()), [data]);
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => setNow(new Date()), 10_000);
      return () => clearInterval(timer);
    }, []),
  );
  /** What was new when this screen opened. Opening it marks everything as seen. */
  const [unseen, setUnseen] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      const look = () => AppState.currentState === "active" && void reload();
      look();
      const timer = setInterval(look, told ? EVERY.told : EVERY.asking);
      return () => clearInterval(timer);
    }, [told, reload]),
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
      if (key) void markSeen(key.split(",")).catch(() => {}); // It is tried again the next time this screen opens.
    }, [key, markSeen]),
  );

  if (!data) return <Loading retry={reload} />;
  const ask = push === "off" ? <Action label="Turn on notifications" onPress={() => void turnOn()} /> : null;
  if (!data.list.length && !friends.length)
    return (
      <Message bar={TITLE} picture={<LineBadge size={PAGE_BADGE}><Bell color={colors.onAccent} /></LineBadge>} title="Nothing yet" text="Friend requests, splits and payments show up here.">
        {ask}
      </Message>
    );
  const leads = (notice: Notice) => Boolean(notice.paymentId ?? notice.groupId ?? notice.loan ?? notice.friend);
  const about = (notice: Notice) => `${notice.text}\n${formatAgo(new Date(notice.createdAt), now)}`;
  const start = ({ kind, loan, paymentId, groupId }: Notice) =>
    loan ? <StartBadge icon="coin" size={ROW_BADGE} /> : kind === "splits" && groupId && !paymentId ? <StartBadge icon="people" size={ROW_BADGE} /> : kind ? <StartBadge icon={KINDS[kind]} size={ROW_BADGE} /> : <LineBadge size={ROW_BADGE}><Bell color={colors.onAccent} /></LineBadge>;
  const row = (notice: Notice) => <ListRow key={notice.id} start={start(notice)} dot={unseen.includes(notice.id)} title={notice.title} text={about(notice)} opens={leads(notice)} onPress={leads(notice) ? () => open(notice) : undefined} />;
  const requests = data.list.filter((notice) => notice.requestId);
  const questions = data.list.filter((notice) => notice.asks);
  const months = data.list.filter((notice) => notice.monthly);
  const asked = questions.length + months.length > 0;
  const rest = data.list.filter((notice) => !notice.requestId && !notice.asks && !notice.monthly);
  const fresh = rest.filter((notice) => unseen.includes(notice.id));
  const old = rest.filter((notice) => !unseen.includes(notice.id));
  const reply = (notice: Notice, yes: boolean) =>
    run(async () => {
      const { friend, next } = await answer(notice, yes);
      if (friend) setFriends((all) => [friend, ...all]);
      // A yes to lending leads on to sending it.
      if (yes && next && "loanId" in next) router.push({ pathname: "/loan/[id]", params: { id: next.loanId } });
    });
  return (
    <Page title={TITLE} footer={ask}>
      {asked ? (
        <Card title="Waiting for you" error={error}>
          {questions.map((notice) => {
            const [yes, no] = answersOf(notice);
            return <Question key={notice.id} start={start(notice)} title={notice.title} text={about(notice)} yes={yes} no={no} busy={busy} onOpen={leads(notice) ? () => open(notice) : undefined} onAnswer={(yes) => reply(notice, yes)} />;
          })}
          {months.map(row)}
        </Card>
      ) : null}
      {requests.length ? (
        <Card title="Friend requests" error={asked ? null : error} help="They aren't told if you reject.">
          {requests.map((notice) => (
            <Question key={notice.id} start={start(notice)} title={notice.title} text={about(notice)} yes="Accept" no="Reject" busy={busy} onAnswer={(yes) => reply(notice, yes)} />
          ))}
        </Card>
      ) : error && !asked ? (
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
