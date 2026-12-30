import { canBeGiven, formatRupees, IMAGE_DAYS, imageEnded, type Payment, type PaymentShare } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";
import { Action } from "../../components/action";
import { Card, ListRow, ToggleRow } from "../../components/card";
import { Intro } from "../../components/intro";
import { Question } from "../../components/question";
import { Repay } from "../../components/repay";
import { Loading, Page } from "../../components/screen";
import { Screenshot } from "../../components/screenshot";
import { piecesOf, SplitBar } from "../../components/split-bar";
import { useColors } from "../../components/theme";
import { cutText } from "../../lib/adjusted";
import { api } from "../../lib/api";
import { ask } from "../../lib/dialogs";
import { useDraft } from "../../lib/draft";
import { removeCopy } from "../../lib/files";
import { formatDay, silenceText, amountFor, formatDateTime } from "../../lib/format";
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
  const { busy, error, run } = useAction();
  const picture = useAction();
  const { payer, image, given = false } = payment;

  const setPaid = (share: PaymentShare, paid: boolean) =>
    run(async () => {
      onChange(await api.setSettled(share.id, paid));
      if (paid) feel.done();
      else feel.tick();
    });
  /** The friend on the other side of a share. */
  const friendOf = (share: PaymentShare) => (share.isMe ? payer.key : share.personId ? `p_${share.personId}` : undefined);
  const showSum = (share: PaymentShare) => router.push({ pathname: "/adjusted/[key]", params: { key: friendOf(share)! } });
  /** Everything that was given is spent or handed back. */
  async function clear(share: PaymentShare) {
    const other = payer.isMe ? (share.joined ? share.name : null) : payer.name;
    const text = `Only if it was spent outside SlashIt, or paid back.${other ? ` ${other} is asked to confirm.` : ""}`;
    if (await ask(`Clear ${rupees(share)}?`, text, "Clear it")) await setPaid(share, true);
  }
  async function toggle(share: PaymentShare) {
    if (given && !share.settledAt && !share.claim && !share.cutPaise) return clear(share);
    // Both have agreed on it by now, so a slip of the finger must not undo it.
    if (share.settledAt && !(await ask("Not paid after all?", `This opens ${formatRupees(share.amountPaise)} again for both of you.`, "Not paid"))) return;
    // Paying it as well would be paying twice, so that takes a second look.
    if (!share.settledAt && !share.claim && share.cutPaise && friendOf(share)) {
      const answer = await ask(share.cutPaise >= share.amountPaise ? "Already adjusted" : `Only ${formatRupees(share.amountPaise - share.cutPaise)} is left`, `You and ${payer.isMe ? share.name : payer.name} owe each other, so ${formatRupees(share.cutPaise)} of this needs no paying.`, "Show me", { no: "Mark as paid" });
      if (answer === null) return;
      if (answer) return showSum(share);
    }
    await setPaid(share, !share.settledAt && share.claim?.by !== "you");
  }
  const setAgreed = (share: PaymentShare, yes: boolean) =>
    run(async () => {
      onChange(await api.setAgreed(share.id, yes));
      if (yes) feel.done();
      else feel.tick();
    });
  const edit = () => {
    startFromPayment(payment);
    router.push("/review");
  };
  const myShare = payer.isMe ? undefined : payment.shares.find((share) => share.isMe);
  const setGiven = (yes: boolean) =>
    run(async () => {
      onChange(await api.setGiven(payment.id, yes));
      feel.tick();
    });
  /** Only the two it is between can say what it was. */
  const canSay = payment.given !== undefined && (payer.isMe || !!myShare) && canBeGiven({ ...payment, groupId: payment.group?.id ?? null });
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
    if (await ask("Delete the picture?", "It's gone for good. The split stays.", "Delete", { danger: true })) await picture.run(async () => onChange(await api.removeScreenshot(payment.id)));
  };

  const status = (share: PaymentShare) => {
    const { settledAt, settledBy, claim, agreed, isMe } = share;
    const paid = given ? "cleared" : "paid";
    if (settledAt) return `${given ? "Cleared" : "Paid"}${settledBy ? `, marked by ${settledBy}` : ""}`;
    if (claim) return claim.by === "you" ? `Waiting for ${payer.isMe ? share.name : payer.name} to confirm${claim.until ? `, until ${formatDay(new Date(claim.until))}` : ""}` : claim.by === share.name ? `Says it's ${paid}` : `${claim.by} says it's ${paid}`;
    if (agreed === false) return isMe ? "You said this is not right" : "Says this is not right";
    if (given) return (share.cutPaise ?? 0) >= share.amountPaise ? "All used up" : share.cutPaise ? "Not all used yet" : "Not used yet";
    if ((share.cutPaise ?? 0) >= share.amountPaise) return "Nothing left to pay";
    return payer.isMe && share.joined && agreed === null ? "Not paid, split not confirmed" : "Not paid";
  };
  const rupees = (share: PaymentShare) => formatRupees(share.amountPaise);
  /** What a friend says, and waits for me to answer. */
  const questions = [
    ...payment.shares.filter((share) => share.claim?.forMe).map((share) => <Question key={share.id} title={given ? `${payer.isMe ? share.name : payer.name} says the ${rupees(share)} ${payer.isMe ? "you" : "they"} gave is cleared` : payer.isMe ? `${share.name} says they paid you ${rupees(share)}` : `${payer.name} says you paid them ${rupees(share)}`} text={silenceText(share.claim!.until)} yes="Yes" no="No" busy={busy} onAnswer={(yes) => setPaid(share, yes)} />),
    ...(myShare && !myShare.settledAt && !myShare.claim && myShare.agreed === null ? [<Question key="share" title={given ? `${payer.name} gave you ${rupees(myShare)}` : `Your share is ${rupees(myShare)}`} yes="Yes" no="No" busy={busy} onAnswer={(yes) => setAgreed(myShare, yes)} />] : []),
  ];
  const wrong = payer.isMe ? payment.shares.filter((share) => share.agreed === false && !share.settledAt && !share.claim) : [];
  return (
    <Page
      title="Payment"
      footer={
        !myShare || myShare.settledAt || myShare.claim || (given && !myShare.cutPaise) ? null : myShare.cutPaise && payer.key ? (
          <Action label={given ? "See how it was used" : "See what's left to pay"} onPress={() => showSum(myShare)} />
        ) : (
          <Repay to={{ name: payer.name, upiId: payer.upiId }} paise={myShare.amountPaise} titles={[payment.title]} onPaid={async () => (onChange(await api.setSettled(myShare.id, true)), feel.done())} />
        )
      }
    >
      <View style={{ gap: 18 }}>
        <Intro title={amountFor(payment)} text={`${payer.isMe ? "You" : payer.name} ${given ? `gave it to ${myShare ? "you" : payment.shares[0]!.name}` : "paid"} on ${formatDateTime(new Date(payment.paidAt))}`} />
        {given ? null : <SplitBar pieces={piecesOf(payment)} />}
      </View>
      {questions.length ? (
        <Card marked title="Is this right?">
          {questions}
        </Card>
      ) : null}
      {wrong.length ? (
        <Card marked>
          {wrong.map((share) => (
            <Question key={share.id} title={`${share.name} says ${rupees(share)} is not right`} yes="Change it" busy={busy} onAnswer={edit} />
          ))}
        </Card>
      ) : null}
      {myShare?.agreed === false && !myShare.settledAt ? (
        <Card marked>
          <Question title="You said this is not right" text={`${payer.name} can change it.`} yes="It is right" busy={busy} onAnswer={() => setAgreed(myShare, true)} />
        </Card>
      ) : null}
      <Card title={given ? "Who has it" : "Shares"} error={error} help={!payment.shares.some(canMark) ? null : given && payment.shares.every((share) => !share.settledAt && !share.claim) ? (payer.isMe ? `Bills that ${payment.shares[0]!.name} splits with you use it up.` : `Bills that you split with ${payer.name} use it up.`) : given ? "Tap to undo." : "Tap to mark as paid, or to undo."}>
        {payment.payerPaise > 0 ? <ListRow title={payer.isMe ? "You" : payer.name} text="Paid the bill" value={formatRupees(payment.payerPaise)} valueColor={colors.soft} /> : null}
        {payment.shares.map((share) => (
          <ListRow
            key={share.id}
            title={share.isMe ? "You" : share.name}
            text={status(share)}
            ticked={share.settledAt !== null}
            onPress={canMark(share) ? () => toggle(share) : undefined}
            value={formatRupees(share.amountPaise)}
            state={share.settledAt ? undefined : cutText(share.amountPaise, share.cutPaise)}
            valueColor={share.settledAt || (share.cutPaise ?? 0) >= share.amountPaise ? colors.soft : share.isMe ? colors.owe : payer.isMe ? colors.accent : colors.ink}
          />
        ))}
        {given ? payment.shares.filter((share) => canMark(share) && !share.settledAt && !share.claim && !share.cutPaise).map((share) => <ListRow key="clear" title="Clear it" text="All spent, or paid back" color={colors.accent} onPress={busy ? undefined : () => clear(share)} />) : null}
      </Card>
      {canSay || payment.group || payment.payee || payment.upiRef ? (
        <Card title="Details">
          {canSay ? <ToggleRow title="Money given, not a bill" text="Used for bills later. Not your spending" value={given} disabled={busy} onChange={setGiven} /> : null}
          {payment.group ? <ListRow title="Group" text={payment.group.name} /> : null}
          {payment.payee ? <ListRow title="Paid to" text={payment.payee} /> : null}
          {payment.upiRef ? <ListRow title="UPI reference" text={payment.upiRef} /> : null}
        </Card>
      ) : null}
      {image ? <Screenshot source={fromLink(image)} app={payment.sourceApp} text="Friends can't see it. SlashIt learns from it to read better." /> : null}
      {payer.isMe ? (
        <Card error={picture.error}>
          {given ? null : <ListRow title="Send on WhatsApp" opens onPress={() => router.push({ pathname: "/send/[id]", params: { id: payment.id } })} />}
          <ListRow
            title="Edit"
            opens
            onPress={edit}
          />
          {image ? (
            <ListRow title="Delete picture" onPress={removeImage} />
          ) : payment.imageKept ? (
            <ListRow title="Delete old picture" text={`Hidden ${IMAGE_DAYS} days after it was all paid. SlashIt still learns from it.`} onPress={removeImage} />
          ) : imageEnded(payment.shares, new Date()) ? null : (
            <ListRow title={picture.busy ? "Saving the picture" : "Add a picture"} onPress={addImage} />
          )}
          <ListRow title="Delete" color={colors.alert} onPress={remove} />
        </Card>
      ) : null}
    </Page>
  );
}
