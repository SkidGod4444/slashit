import { formatRupees, type Payment, type PaymentShare } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";
import { Card, ListRow } from "../../components/card";
import { Intro } from "../../components/intro";
import { Repay } from "../../components/repay";
import { Loading, Page } from "../../components/screen";
import { Screenshot } from "../../components/screenshot";
import { piecesOf, SplitBar } from "../../components/split-bar";
import { useColors } from "../../components/theme";
import { api } from "../../lib/api";
import { ask } from "../../lib/dialogs";
import { useDraft } from "../../lib/draft";
import { removeCopy } from "../../lib/files";
import { amountFor, formatDateTime } from "../../lib/format";
import { feel } from "../../lib/haptics";
import { pickPicture } from "../../lib/pick";
import { fromLink } from "../../lib/picture";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, set } = useLoad(() => api.payment(id), id);
  return data ? <Details payment={data} onChange={set} /> : <Loading error={error} retry={reload} />;
}

function Details({ payment, onChange }: { payment: Payment; onChange: (payment: Payment) => void }) {
  const router = useRouter();
  const colors = useColors();
  const { startFromPayment } = useDraft();
  const { error, run } = useAction();
  const picture = useAction();
  const { payer, image } = payment;

  const toggle = (share: PaymentShare) =>
    run(async () => {
      onChange(await api.setSettled(share.id, !share.settledAt));
      if (share.settledAt) feel.tick();
      else feel.done();
    });
  const myShare = payer.isMe ? undefined : payment.shares.find((share) => share.isMe);
  const canMark = (share: PaymentShare) => payer.isMe || share.isMe;
  const remove = async () => {
    if (!(await ask("Delete this payment?", "It's gone for everyone. You can't undo this.", "Delete", { danger: true }))) return;
    await run(async () => {
      await api.deletePayment(payment.id);
      router.dismissTo("/");
    });
  };

  const addImage = () =>
    picture.run(async () => {
      const uri = await pickPicture();
      if (!uri) return;
      onChange(await api.saveScreenshot(payment.id, uri).finally(() => removeCopy(uri)));
      feel.done();
    });
  const removeImage = async () => {
    if (await ask("Remove the picture?", "The split stays.", "Remove", { danger: true })) await picture.run(async () => onChange(await api.removeScreenshot(payment.id)));
  };

  return (
    <Page
      title="Payment"
      footer={
        myShare && !myShare.settledAt ? (
          <Repay to={{ name: payer.name, upiId: payer.upiId }} paise={myShare.amountPaise} titles={[payment.title]} onPaid={async () => (onChange(await api.setSettled(myShare.id, true)), feel.done())} />
        ) : null
      }
    >
      <View style={{ gap: 18 }}>
        <Intro title={amountFor(payment)} text={`${payer.isMe ? "You" : payer.name} paid on ${formatDateTime(new Date(payment.paidAt))}`} />
        <SplitBar pieces={piecesOf(payment)} />
      </View>
      <Card title="Shares" error={error} help={payment.shares.some(canMark) ? "Tap to mark as paid, or to undo." : null}>
        {payment.payerPaise > 0 ? <ListRow title={payer.isMe ? "You" : payer.name} text="Paid the bill" value={formatRupees(payment.payerPaise)} valueColor={colors.soft} /> : null}
        {payment.shares.map((share) => (
          <ListRow
            key={share.id}
            title={share.isMe ? "You" : share.name}
            text={!share.settledAt ? "Not paid" : share.settledBy ? `Paid, marked by ${share.settledBy}` : "Paid"}
            ticked={share.settledAt !== null}
            onPress={canMark(share) ? () => toggle(share) : undefined}
            value={formatRupees(share.amountPaise)}
            valueColor={share.settledAt ? colors.soft : share.isMe ? colors.owe : payer.isMe ? colors.accent : colors.ink}
          />
        ))}
      </Card>
      {payment.group || payment.payee || payment.upiRef ? (
        <Card title="Details">
          {payment.group ? <ListRow title="Group" text={payment.group.name} /> : null}
          {payment.payee ? <ListRow title="Paid to" text={payment.payee} /> : null}
          {payment.upiRef ? <ListRow title="UPI reference" text={payment.upiRef} /> : null}
        </Card>
      ) : null}
      {image ? <Screenshot source={fromLink(image)} app={payment.sourceApp} text="Friends can't see it. SlashIt learns from it to read better." /> : null}
      {payer.isMe ? (
        <Card error={picture.error}>
          <ListRow title="Send on WhatsApp" opens onPress={() => router.push({ pathname: "/send/[id]", params: { id: payment.id } })} />
          <ListRow
            title="Edit"
            opens
            onPress={() => {
              startFromPayment(payment);
              router.push("/review");
            }}
          />
          {image ? <ListRow title="Remove picture" onPress={removeImage} /> : <ListRow title={picture.busy ? "Saving the picture" : "Add a picture"} onPress={addImage} />}
          <ListRow title="Delete" color={colors.alert} onPress={remove} />
        </Card>
      ) : null}
    </Page>
  );
}
