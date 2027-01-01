import { formatRupees, periodOf, UNNAMED_LOAN, type LoanRequest } from "@slashit/core";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Action } from "../../components/action";
import { Card, ListRow } from "../../components/card";
import { Repay } from "../../components/repay";
import { Loading, Message, Page } from "../../components/screen";
import { Text } from "../../components/text";
import { useColors } from "../../components/theme";
import { api, RequestError } from "../../lib/api";
import { ask } from "../../lib/dialogs";
import { feel } from "../../lib/haptics";
import { adjustText, dueDay } from "../../lib/loans";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";

/** Once the money is sent there is a payment with the same ID, and this page leads there. */
async function load(id: string): Promise<LoanRequest | "sent" | "over"> {
  const gone = (problem: unknown) => {
    if (problem instanceof RequestError && problem.code === "not_found") return null;
    throw problem;
  };
  return (await api.loan(id).catch(gone)) ?? ((await api.payment(id).catch(gone)) ? "sent" : "over");
}

/** A friend asks for money: whoever is asked says yes and sends it here, and whoever asked sees what it waits for. */
export default function LoanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, set } = useLoad(() => load(id), id);
  if (!data) return <Loading error={error} retry={reload} />;
  if (data === "sent") return <Redirect href={{ pathname: "/payment/[id]", params: { id } }} />;
  if (data === "over") return <Message bar="Borrow money" title="This request is over" text="Nothing was borrowed." />;
  return <Details loan={data} onChange={set} />;
}

function Details({ loan, onChange }: { loan: LoanRequest; onChange: (loan: LoanRequest) => void }) {
  const router = useRouter();
  const colors = useColors();
  const { busy, error, run } = useAction();
  const { id, mine, state, amountPaise, dueOn, note, ends, friend } = loan;
  const { name } = friend;
  const amount = formatRupees(amountPaise);
  const until = dueDay(periodOf("day", new Date(ends)));
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const open = () => router.replace({ pathname: "/payment/[id]", params: { id } });

  const answer = (yes: boolean) =>
    run(async () => {
      const next = await api.answerLoan(id, yes);
      if (!yes) return feel.tick(), leave();
      feel.done();
      onChange(next as LoanRequest);
    });
  const sent = async () => {
    if (!(await ask(`Did you send ${name} ${amount}?`, `${name} is asked if it arrived.`, "Yes, sent", { no: "Not yet" }))) return;
    await run(async () => {
      await api.sentLoan(id);
      feel.done();
      open();
    });
  };
  const drop = async () => {
    const [title, text, action] = mine ? ["Take it back?", state === "asked" ? `${name} isn't asked any more.` : `${name} hears that you don't need it.`, "Take it back"] : [`Not sending ${amount}?`, `${name} hears it and can ask someone else.`, "Can't send it"];
    if (!(await ask(title!, text!, action!))) return;
    await run(async () => {
      await api.dropLoan(id);
      feel.tick();
      leave();
    });
  };

  const headline = mine ? (state === "asked" ? `You asked ${name} for` : `${name} said yes to`) : state === "asked" ? `${name} asks to borrow` : `You lend ${name}`;
  const next = mine
    ? state === "asked" ? `Waiting for an answer. Without one it ends on ${until}.` : "You hear about it as soon as it's sent."
    : state === "asked" ? `Without an answer it ends on ${until}.` : state === "accepted" ? "It counts once you have sent it." : "This is over. If you sent it all the same, say so here.";
  return (
    <Page
      title={mine ? "Borrow money" : "Lend money"}
      footer={
        mine ? (
          <Action variant="outlined" label="Take it back" disabled={busy} onPress={drop} />
        ) : state === "asked" ? (
          <>
            <Action label="Accept" disabled={busy} onPress={() => answer(true)} />
            <Action variant="text" label="Reject" disabled={busy} onPress={() => answer(false)} />
          </>
        ) : (
          <>
            {state === "accepted" ? <Repay to={friend} paise={amountPaise} titles={[note ?? UNNAMED_LOAN]} what={{ loan: id }} onPaid={async () => open()} /> : null}
            <Action variant={state === "accepted" ? "text" : "filled"} label={state === "accepted" ? "I sent it already" : "I sent it"} disabled={busy} onPress={sent} />
          </>
        )
      }
    >
      <View accessible style={styles.header}>
        <Text style={{ fontSize: 17, color: colors.soft }}>{headline}</Text>
        <Text style={[styles.figure, { color: mine ? colors.owe : colors.brand }]}>{amount}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.next}>{next}</Text>
      </View>
      <Card error={error}>
        <ListRow title="Back by" value={dueDay(dueOn)} />
        {note ? <ListRow title="For" value={note} /> : null}
        <ListRow title={loan.adjusts ? "Adjusted with bills" : "Not adjusted"} text={adjustText(loan)} />
        {!mine && state === "accepted" ? <ListRow title="I can't send it" color={colors.alert} onPress={busy ? undefined : drop} /> : null}
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: 2, paddingVertical: 8 },
  figure: { fontSize: 50, lineHeight: 60, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
  next: { marginTop: 6, paddingHorizontal: 12, fontSize: 16, lineHeight: 23, textAlign: "center" },
});
