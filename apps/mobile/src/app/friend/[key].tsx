import { askMessage, formatRupees, type FriendDetail } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Action } from "../../components/action";
import { Card, ListRow } from "../../components/card";
import { Repay } from "../../components/repay";
import { Loading, Page } from "../../components/screen";
import { Text } from "../../components/text";
import { useColors } from "../../components/theme";
import { api } from "../../lib/api";
import { ask, tell } from "../../lib/dialogs";
import { formatDay } from "../../lib/format";
import { feel } from "../../lib/haptics";
import { useMe } from "../../lib/session";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";
import { useAskToPay } from "../../lib/whatsapp";

export default function FriendScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { data, error, reload, set } = useLoad(() => api.friend(key), key);
  return data ? <Details friend={data} onChange={set} /> : <Loading error={error} retry={reload} />;
}

function Details({ friend, onChange }: { friend: FriendDetail; onChange: (friend: FriendDetail) => void }) {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { busy, error, run } = useAction();
  const { askToPay, picture } = useAskToPay();
  const [opened, setOpened] = useState(false);

  const { name, netPaise, items } = friend;
  const open = items.filter((item) => !item.settledAt);
  const closed = items.filter((item) => item.settledAt);
  const headline = !items.length ? `No splits with ${name} yet` : netPaise > 0 ? `${name} owes you` : netPaise < 0 ? `You owe ${name}` : `You and ${name} are settled`;

  const remind = () =>
    run(async () => {
      const rows = open.map((item) => ({ title: item.title, text: `${formatDay(new Date(item.paidAt))}${item.direction === "owe" ? ", taken off" : ""}`, paise: item.direction === "owed" ? item.amountPaise : -item.amountPaise }));
      const sent = await askToPay({
        shareIds: open.map((item) => item.shareId),
        owed: { heading: `You owe ${me.name}`, paise: netPaise, rows },
        text: (link) => askMessage({ name: me.name, paise: netPaise }, link),
        phone: friend.phone,
      });
      if (sent) setOpened(true);
    });
  async function settle() {
    const count = open.length === 1 ? "1 payment" : `${open.length} payments`;
    if (await ask("Mark everything as paid?", `This marks ${count} between you and ${name} as paid.`, "Mark as paid"))
      await run(async () => {
        onChange(await api.settleAll(friend.key));
        feel.done();
      });
  }

  async function unfriend() {
    if (open.length) return tell("Settle up first", `${open.length === 1 ? "1 payment is" : `${open.length} payments are`} still unpaid.`);
    const what = friend.joined ? "They won't be told. Past payments stay." : "Past payments stay. You can add them again.";
    if (!(await ask(`${friend.joined ? "Unfriend" : "Remove"} ${name}?`, what, friend.joined ? "Unfriend" : "Remove", { danger: true }))) return;
    await run(async () => {
      await api.unfriend(friend.key);
      router.back();
    });
  }

  const row = (item: FriendDetail["items"][number]) => (
    <ListRow
      key={item.shareId}
      title={item.title}
      text={`${formatDay(new Date(item.paidAt))}, ${item.settledAt ? `paid${item.settledBy ? `, marked by ${item.settledBy}` : ""}` : item.direction === "owed" ? "owes you" : "you owe"}`}
      value={formatRupees(item.amountPaise)}
      valueColor={item.settledAt ? colors.soft : item.direction === "owed" ? colors.accent : colors.owe}
      onPress={() => router.push({ pathname: "/payment/[id]", params: { id: item.paymentId } })}
    />
  );

  return (
    <Page
      title={name}
      footer={
        open.length ? (
          <>
            {netPaise > 0 ? <Action label={opened ? "Opened in WhatsApp" : "Send on WhatsApp"} disabled={busy} onPress={remind} /> : null}
            {netPaise < 0 ? (
              <Repay
                to={{ name, upiId: friend.upiId }}
                paise={-netPaise}
                titles={open.filter((item) => item.direction === "owe").map((item) => item.title)}
                onPaid={async () => {
                  onChange(await api.settleAll(friend.key));
                  feel.done();
                }}
              />
            ) : null}
            <Action variant="text" label="Mark all as paid" onPress={settle} />
          </>
        ) : null
      }
    >
      {picture}
      <View accessible style={styles.header}>
        <Text style={{ fontSize: 17, color: colors.soft }}>{headline}</Text>
        {netPaise ? <Text style={[styles.figure, { color: netPaise > 0 ? colors.brand : colors.owe }]}>{formatRupees(Math.abs(netPaise))}</Text> : null}
      </View>
      {open.length ? (
        <Card title="To pay" error={error}>
          {open.map(row)}
        </Card>
      ) : null}
      {closed.length ? <Card title="Paid">{closed.map(row)}</Card> : null}
      {friend.personId || friend.connected ? (
        <Card error={open.length ? null : error}>
          {friend.joined || !friend.personId ? null : (
            <ListRow title={friend.username ? `Request sent to @${friend.username}` : "Find them on SlashIt"} text={friend.username ? "Waiting for them. Wrong person? Tap here" : "By their name or username"} color={colors.accent} opens onPress={() => router.push({ pathname: "/add-friend", params: { personId: friend.personId!, name } })} />
          )}
          {friend.personId ? (
            <ListRow
              title={friend.phone || friend.email ? "Edit friend" : "Add email or number"}
              text={friend.joined ? (friend.username ? `@${friend.username}` : "On SlashIt") : friend.email ? `${friend.email}, not on SlashIt yet` : "So they see the split too"}
              opens
              onPress={() => router.push({ pathname: "/person", params: { id: friend.personId!, name, phone: friend.phone ?? "", email: friend.email ?? "" } })}
            />
          ) : null}
          {friend.connected ? <ListRow title={friend.joined ? "Unfriend" : "Remove friend"} text={open.length ? "Once everything between you is paid" : undefined} color={colors.alert} onPress={unfriend} /> : null}
        </Card>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: 2, paddingVertical: 8 },
  figure: { fontSize: 50, lineHeight: 60, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
});
