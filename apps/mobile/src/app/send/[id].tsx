import { askMessage, formatRupees, type Payment, type PaymentShare } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Action } from "../../components/action";
import { Card, ListRow } from "../../components/card";
import { IconBadge, LineBadge, ROW_BADGE } from "../../components/group-look";
import { Bubble } from "../../components/icons";
import { Loading, Page } from "../../components/screen";
import { noteIcon } from "../../components/spending";
import { piecesOf, Shade, SplitBar } from "../../components/split-bar";
import { SumCover } from "../../components/sum-cover";
import { useColors } from "../../components/theme";
import { cutText } from "../../lib/adjusted";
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
  const figure = formatRupees(payment.amountPaise);
  const day = formatDay(new Date(payment.paidAt));
  const mark = (key: string, sent: boolean) => sent && setOpened((keys) => [...keys, key]);
  /** When the two owe each other, what is left is more or less than this share, so it is asked for on the friend's page. */
  const elsewhere = (share: PaymentShare) => !!share.cutPaise && !!share.personId;
  const sendOne = (share: PaymentShare) =>
    run(async () => {
      if (elsewhere(share)) return router.push({ pathname: "/adjusted/[key]", params: { key: `p_${share.personId}` } });
      const paise = share.amountPaise;
      const request = { shareIds: [share.id], owed: { heading: `You owe ${name}`, paise, rows: [{ title, text: day, paise }] }, text: (link: string) => askMessage({ name, paise }, link), phone: share.phone };
      mark(share.id, await askToPay(request));
    });
  const sendAll = () =>
    run(async () => {
      const rows = payment.shares.map((share) => ({ title: share.name, text: share.settledAt ? "Paid" : (share.cutPaise ?? 0) >= share.amountPaise ? "Adjusted" : "", paise: share.amountPaise }));
      mark("group", await askToPay({ shareIds: payment.shares.map((share) => share.id), owed: { heading: `${title}, paid by ${name}`, paise: payment.amountPaise, rows }, text: (link) => askMessage({ name, title }, link) }));
    });
  const status = (share: PaymentShare) =>
    opened.includes(share.id) ? "Opened in WhatsApp" : elsewhere(share) ? "You owe each other. See what's left" : share.joined ? "Told in SlashIt" : "Send on WhatsApp";

  return (
    <Page title="Tell your friends" footer={<Action label="Done" onPress={() => router.dismissTo("/")} />}>
      {picture}
      <SumCover picture={<IconBadge onOrange icon={noteIcon(title)} size={76} />} figure={figure} title={amountFor(payment).slice(figure.length).trim()} text="Saved" />
      <SplitBar pieces={piecesOf(payment)} />
      <Card title="One by one">
        {payment.shares.map((share, i) => (
          <ListRow key={share.id} start={<Shade friend={i} />} title={share.name} text={status(share)} value={formatRupees(share.amountPaise)} state={cutText(share.amountPaise, share.cutPaise)} valueColor={(share.cutPaise ?? 0) >= share.amountPaise ? colors.soft : colors.accent} onPress={() => sendOne(share)} />
        ))}
      </Card>
      <Card title="All together" error={error}>
        <ListRow
          start={<LineBadge size={ROW_BADGE}><Bubble color={colors.onAccent} /></LineBadge>}
          title="Send to a group"
          text={opened.includes("group") ? "Opened in WhatsApp" : "One picture with everyone's share"}
          opens
          onPress={sendAll}
        />
      </Card>
    </Page>
  );
}
