import { formatRupees, readPayLink, type PayRequest } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { Repay } from "../components/repay";
import { Message, Page } from "../components/screen";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { api, RequestError } from "../lib/api";
import { formatDay } from "../lib/format";
import { feel } from "../lib/haptics";
import { useLoad } from "../lib/use-load";
import { forgetLink } from "../lib/waiting-link";

/** What a link sent on WhatsApp opens: what someone owes a friend, and the way to pay it back. */
export default function Pay() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const wanted = readPayLink(code ?? "");
  useEffect(() => forgetLink(), []);
  return wanted ? <Linked key={wanted} code={wanted} /> : <Gone />;
}

/** Null when there is no such link, which trying again would not change. */
const find = (code: string) =>
  api.payRequest(code).catch((problem) => {
    if (problem instanceof RequestError && problem.code === "wrong_link") return null;
    throw problem;
  });

const Gone = () => <Message close bar="Repay" title="This link does not work" text="Ask your friend to send it again." />;

function Linked({ code }: { code: string }) {
  const { data, error, reload, set } = useLoad(() => find(code), code);
  if (data) return <Owed code={code} request={data} onChange={set} />;
  if (data === null) return <Gone />;
  if (!error) return <Message close bar="Repay" busy />;
  return (
    <Message close bar="Repay" title="Not loaded" text={error}>
      <Action label="Try again" onPress={reload} />
    </Message>
  );
}

function Owed({ code, request, onChange }: { code: string; request: PayRequest; onChange: (request: PayRequest) => void }) {
  const router = useRouter();
  const colors = useColors();
  const { to, people } = request;
  const [picked, setPicked] = useState<string | null>(null);
  const person = people.length === 1 ? people[0]! : people.find((one) => one.personId === picked || (!picked && one.isMe));

  if (!people.length) return <Message close bar="Repay" title="Nothing left to repay" text={`${to.name} deleted this payment.`} />;
  if (!person)
    return (
      <Page close title="Repay">
        <Card title="Who are you?" help={`Tap your name.`}>
          {people.map((one) => (
            <ListRow key={one.personId} title={one.name} face={one} text={one.netPaise > 0 ? undefined : "Paid"} value={one.netPaise > 0 ? formatRupees(one.netPaise) : undefined} opens onPress={() => setPicked(one.personId)} />
          ))}
        </Card>
      </Page>
    );

  const { netPaise, items, taken } = person;
  const open = items.filter((item) => !item.settledAt);
  const done = items.filter((item) => item.settledAt);
  const unpaid = open.filter((item) => !item.claimed);
  const waits = open.length > unpaid.length;
  const owes = to.isMe || taken ? `${person.name} owes ${to.isMe ? "you" : to.name}` : `You owe ${to.name}`;
  const row = (item: (typeof items)[number]) => (
    <ListRow
      key={item.shareId}
      title={item.title}
      text={`${formatDay(new Date(item.paidAt))}${item.settledAt ? ", paid" : item.claimed ? ", not confirmed yet" : item.direction === "owed" ? ", taken off" : ""}`}
      value={item.direction === "owed" ? `-${formatRupees(item.amountPaise)}` : formatRupees(item.amountPaise)}
      valueColor={item.settledAt || item.direction === "owed" ? colors.soft : colors.owe}
    />
  );
  return (
    <Page
      close
      title="Repay"
      footer={
        netPaise > 0 && person.isMe && to.key ? (
          <Action label="See what's left to pay" onPress={() => router.replace({ pathname: "/adjusted/[key]", params: { key: to.key! } })} />
        ) : netPaise > 0 && !to.isMe && !taken ? (
          <Repay
            to={{ name: to.name, upiId: to.upiId }}
            paise={netPaise}
            titles={unpaid.filter((item) => item.direction === "owe").map((item) => item.title)}
            onPaid={async () => {
              onChange(await api.payRequestPaid(code, person.personId));
              feel.done();
            }}
          />
        ) : (
          <Action label="Done" variant={netPaise > 0 ? "outlined" : "filled"} onPress={() => router.dismissTo("/")} />
        )
      }
    >
      <View accessible style={styles.header}>
        <Text style={{ fontSize: 17, color: colors.soft }}>{netPaise > 0 ? owes : waits ? `Waiting for ${to.isMe ? "you" : to.name} to confirm` : "All paid"}</Text>
        {netPaise > 0 ? <Text style={[styles.figure, { color: colors.owe }]}>{formatRupees(netPaise)}</Text> : null}
      </View>
      {open.length ? (
        <Card title="What it is for" help={to.key ? `${to.name} owes you too, so less may be left to pay.` : to.isMe ? "This is what your friend sees." : taken ? `${person.name} has SlashIt too, and can repay this there.` : null}>
          {open.map(row)}
        </Card>
      ) : null}
      {done.length ? <Card title="Paid">{done.map(row)}</Card> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: 2, paddingVertical: 8 },
  figure: { fontSize: 50, lineHeight: 60, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
});
