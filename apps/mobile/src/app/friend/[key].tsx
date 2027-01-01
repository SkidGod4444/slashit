import { askMessage, formatRupees, type FriendDetail } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Action } from "../../components/action";
import { Card, ListRow, ToggleRow } from "../../components/card";
import { FriendSum } from "../../components/friend-sum";
import { Question } from "../../components/question";
import { Repay } from "../../components/repay";
import { Loading, Page } from "../../components/screen";
import { Text } from "../../components/text";
import { useColors } from "../../components/theme";
import { cutText, onlyGivenIn, partsOf, restOf, sidesOf, standing } from "../../lib/adjusted";
import { api, errorText } from "../../lib/api";
import { ask, tell } from "../../lib/dialogs";
import { claimText, silenceText, formatDay } from "../../lib/format";
import { feel } from "../../lib/haptics";
import { signed } from "../../lib/history";
import { adjustText, loanText, requestText, dueDay } from "../../lib/loans";
import { useNotices } from "../../lib/notices";
import { useMe } from "../../lib/session";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";
import { useAskToPay } from "../../lib/whatsapp";

export default function FriendScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { data, error, reload, set } = useLoad(() => api.friend(key), key);
  return data ? <Details friend={data} onChange={set} reload={reload} /> : <Loading error={error} retry={reload} />;
}

function Details({ friend, onChange, reload }: { friend: FriendDetail; onChange: (friend: FriendDetail) => void; reload: () => Promise<void> }) {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { repayments } = useNotices();
  const { prefs } = repayments;
  const { busy, error, run } = useAction();
  const { askToPay, picture } = useAskToPay();
  const [opened, setOpened] = useState(false);

  const { name, loans } = friend;
  const all = friend.items.filter((item) => !item.settledAt);
  const closed = friend.items.filter((item) => item.settledAt);
  // A loan that bills do not change is paid on its own, so it is in none of the sums here.
  const { main: items, apart } = partsOf(friend.items);
  const onlyGiven = apart.length ? onlyGivenIn(items) : friend.onlyGiven;
  const restPaise = friend.restPaise - restOf(apart);
  const open = items.filter((item) => !item.settledAt);
  /** Nobody says yet that these are paid. */
  const unpaid = open.filter((item) => !item.claim);
  /** They say that these are paid, and I have not confirmed it. */
  const asked = all.filter((item) => item.claim?.forMe);
  const askedPaise = asked.reduce((sum, item) => sum + (item.direction === "owed" ? item.amountPaise : -item.amountPaise), 0);
  const askedGiven = asked.every((item) => item.given);
  const { owed, owe, leftPaise: netPaise } = sidesOf(items);
  const direct = open.filter((item) => !item.claim?.group);
  const both = owed.count > 0 && owe.count > 0;
  const count = (list: typeof open) => (list.length === 1 ? "1 payment" : `${list.length} payments`);
  const headline = !netPaise && open.length > direct.length ? "Waiting for group confirmation" : items.length ? standing(name, netPaise, onlyGiven) : `No splits with ${name} yet`;

  const remind = () =>
    run(async () => {
      const rows = unpaid.map((item) => ({ title: item.title, text: `${formatDay(new Date(item.paidAt))}${item.direction === "owe" ? ", taken off" : ""}`, paise: item.direction === "owed" ? item.amountPaise : -item.amountPaise }));
      const sent = await askToPay({
        shareIds: unpaid.map((item) => item.shareId),
        owed: { heading: `You owe ${me.name}`, paise: restPaise, rows },
        text: (link) => askMessage({ name: me.name, paise: restPaise }, link),
        phone: friend.phone,
      });
      if (sent) setOpened(true);
    });
  async function settle() {
    if (await ask(apart.length ? "Mark it as paid?" : "Mark everything as paid?", `This marks ${count(direct)} between you and ${name} as paid.${friend.joined && unpaid.length ? " They have to confirm it." : ""}`, "Mark as paid"))
      await run(async () => {
        onChange(await api.settleAll(friend.key, apart.length ? direct.map((item) => item.shareId) : undefined));
        feel.done();
      });
  }

  const answer = (yes: boolean) =>
    run(async () => {
      onChange(await api.answerClaims(friend.key, yes));
      if (yes) feel.done();
      else feel.tick();
    });

  const answerLoan = (id: string, yes: boolean) =>
    run(async () => {
      await api.answerLoan(id, yes);
      if (yes) {
        feel.done();
        router.push({ pathname: "/loan/[id]", params: { id } });
      } else {
        feel.tick();
        await reload();
      }
    });

  async function unfriend() {
    if (all.length) return tell("Settle up first", `${all.length === 1 ? "1 payment is" : `${all.length} payments are`} still unpaid.`);
    const what = friend.joined ? "They won't be told. Past payments stay." : "Past payments stay. You can add them again.";
    if (!(await ask(`${friend.joined ? "Unfriend" : "Remove"} ${name}?`, what, friend.joined ? "Unfriend" : "Remove", { danger: true }))) return;
    await run(async () => {
      await api.unfriend(friend.key);
      router.back();
    });
  }

  /** They wait for my yes or no. */
  const requests = (loans ?? []).filter((loan) => !loan.mine && loan.state === "asked");
  const waiting = (loans ?? []).filter((loan) => !requests.includes(loan));
  const canBorrow = !!loans && !!friend.personId && !loans.some((loan) => loan.mine);

  const row = (item: FriendDetail["items"][number]) => (
    <ListRow
      key={item.shareId}
      title={item.title}
      text={`${formatDay(new Date(item.paidAt))}${item.group ? `, ${item.group}` : ""}, ${item.settledAt ? `${item.given ? "cleared" : "paid"}${item.settledBy ? `, marked by ${item.settledBy}` : ""}` : item.claim?.group ? "waiting for group confirmation" : item.claim ? (item.claim.forMe ? `${name} says it's ${item.given ? "cleared" : "paid"}` : `waiting for ${name} to confirm`) : item.loan ? loanText(item.loan, item.direction) : item.given ? (item.direction === "owed" ? "you gave them" : "they gave you") : item.direction === "owed" ? "owes you" : "you owe"}`}
      value={both && !item.settledAt ? signed(item.direction === "owed" ? item.amountPaise : -item.amountPaise) : formatRupees(item.amountPaise)}
      valueColor={item.settledAt || (item.cutPaise ?? 0) >= item.amountPaise ? colors.soft : item.direction === "owed" ? colors.accent : colors.owe}
      state={item.settledAt ? undefined : cutText(item.amountPaise, item.cutPaise)}
      onPress={() => router.push({ pathname: "/payment/[id]", params: { id: item.paymentId } })}
    />
  );

  return (
    <Page
      title={name}
      footer={
        unpaid.length ? (
          <>
            {restPaise > 0 ? <Action label={opened ? "Opened in WhatsApp" : "Send on WhatsApp"} disabled={busy} onPress={remind} /> : null}
            {restPaise < 0 ? (
              <Repay
                to={{ name, upiId: friend.upiId }}
                paise={-restPaise}
                kept={onlyGiven}
                titles={unpaid.filter((item) => item.direction === "owe").map((item) => item.title)}
                what={{ friend: friend.key, shareIds: unpaid.map((item) => item.shareId) }}
                onPaid={reload}
              />
            ) : null}
            <Action variant="text" label={apart.length ? "Mark as paid" : direct.length === open.length ? "Mark all as paid" : "Mark remaining as paid"} onPress={settle} />
          </>
        ) : null
      }
    >
      {picture}
      <View accessible style={styles.header}>
        <Text style={{ fontSize: 17, color: colors.soft }}>{headline}</Text>
        {netPaise ? <Text style={[styles.figure, { color: netPaise > 0 ? colors.brand : colors.owe }]}>{formatRupees(Math.abs(netPaise))}</Text> : null}
      </View>
      {asked.length ? (
        <Card marked title="Is this right?">
          <Question
            title={claimText(name, askedPaise, askedGiven)}
            text={silenceText(asked.flatMap((item) => item.claim!.until ?? []).sort()[0], askedGiven)}
            yes="Yes"
            no="No"
            busy={busy}
            onAnswer={answer}
          />
        </Card>
      ) : null}
      {requests.length ? (
        <Card marked title="Borrow money">
          {requests.map(({ id, amountPaise, dueOn, note, ...loan }) => (
            <Question
              key={id}
              title={`${name} asks for ${formatRupees(amountPaise)} until ${dueDay(dueOn)}`}
              text={`${note ? `${note}. ` : ""}${adjustText(loan)}.`}
              yes="Accept"
              no="Reject"
              busy={busy}
              onOpen={() => router.push({ pathname: "/loan/[id]", params: { id } })}
              onAnswer={(yes) => answerLoan(id, yes)}
            />
          ))}
        </Card>
      ) : null}
      {waiting.length ? (
        <Card>
          {waiting.map((loan) => (
            <ListRow key={loan.id} {...requestText(loan)} color={loan.mine ? undefined : colors.accent} opens onPress={() => router.push({ pathname: "/loan/[id]", params: { id: loan.id } })} />
          ))}
        </Card>
      ) : null}
      {items.length ? <FriendSum items={items} /> : null}
      {apart.length ? (
        <Card title={apart.length === 1 ? "Loan" : "Loans"} help={`Bills between you don't change it.${apart.some((item) => item.direction === "owe" && !item.claim) ? " Tap it to pay it back." : ""}`}>
          {apart.map(row)}
        </Card>
      ) : null}
      {items.length || canBorrow ? (
        <Card>
          {canBorrow ? <ListRow title="Borrow money" opens onPress={() => router.push({ pathname: "/borrow/[key]", params: { key: friend.key } })} /> : null}
          {both ? <ListRow title="How it adds up" opens onPress={() => router.push({ pathname: "/adjusted/[key]", params: { key: friend.key, from: "friend" } })} /> : null}
          {prefs?.enabled && friend.joined && friend.items.length ? (
            <ToggleRow
              title="Remind me when I owe them"
              value={!prefs.muted.includes(friend.key)}
              onChange={(enabled) => {
                const muted = prefs.muted.filter((key) => key !== friend.key);
                if (!enabled) muted.push(friend.key);
                void repayments.save({ ...prefs, muted }).catch((problem) => tell("Not saved", errorText(problem)));
              }}
            />
          ) : null}
          {friend.items.length ? <ListRow title="History" opens onPress={() => router.push({ pathname: "/history/[key]", params: { key: friend.key } })} /> : null}
        </Card>
      ) : null}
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
          {friend.connected ? <ListRow title={friend.joined ? "Unfriend" : "Remove friend"} text={all.length ? "Once everything between you is paid" : undefined} color={colors.alert} onPress={unfriend} /> : null}
        </Card>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: 2, paddingVertical: 8 },
  figure: { fontSize: 50, lineHeight: 60, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
});
