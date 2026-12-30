import { askMessage, formatRupees, type Payment, type PaymentShare } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Action } from "../../components/action";
import { Card, ListRow } from "../../components/card";
import { Loading, Page } from "../../components/screen";
import { piecesOf, SplitBar } from "../../components/split-bar";
import { useColors } from "../../components/theme";
import { api } from "../../lib/api";
import { amountFor, formatDay } from "../../lib/format";
import { useMe } from "../../lib/session";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";
import { useAskToPay } from "../../lib/whatsapp";

export default function Send() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => api.payment(id), id);
  return data ? <SendList payment={data} /> : <Loading error={error} retry={reload} />;
}

function SendList({ payment }: { payment: Payment }) {
  const router = useRouter();
  const colors = useColors();
  const { name } = useMe();
  const { error, run } = useAction();
  const { askToPay, picture } = useAskToPay();
  const [opened, setOpened] = useState<string[]>([]);

  const { title } = payment;
  const day = formatDay(new Date(payment.paidAt));
  const mark = (key: string, sent: boolean) => sent && setOpened((keys) => [...keys, key]);
  const sendOne = (share: PaymentShare) =>
    run(async () => {
      const paise = share.amountPaise;
      const request = { shareIds: [share.id], owed: { heading: `You owe ${name}`, paise, rows: [{ title, text: day, paise }] }, text: (link: string) => askMessage({ name, paise }, link), phone: share.phone };
      mark(share.id, await askToPay(request));
    });
  const sendAll = () =>
    run(async () => {
      const rows = payment.shares.map((share) => ({ title: share.name, text: share.settledAt ? "Paid" : "", paise: share.amountPaise }));
      mark("group", await askToPay({ shareIds: payment.shares.map((share) => share.id), owed: { heading: `${title}, paid by ${name}`, paise: payment.amountPaise, rows }, text: (link) => askMessage({ name, title }, link) }));
    });
  const status = (share: PaymentShare) =>
    opened.includes(share.id) ? "Opened in WhatsApp" : share.joined ? "Told in SlashIt" : "Send on WhatsApp";

  return (
    <Page title="Tell your friends" footer={<Action label="Done" onPress={() => router.dismissTo("/")} />}>
      {picture}
      <SplitBar pieces={piecesOf(payment)} caption={`${amountFor(payment)}, saved`} />
      <Card title="One by one">
        {payment.shares.map((share) => (
          <ListRow key={share.id} title={share.name} text={status(share)} value={formatRupees(share.amountPaise)} valueColor={colors.accent} onPress={() => sendOne(share)} />
        ))}
      </Card>
      <Card title="All together" error={error}>
        <ListRow
          title="Send to a group"
          text={opened.includes("group") ? "Opened in WhatsApp" : "One picture with everyone's share"}
          opens
          onPress={sendAll}
        />
      </Card>
    </Page>
  );
}
