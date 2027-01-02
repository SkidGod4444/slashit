import { canBeGiven, daysAfter, formatRupees, IMAGE_DAYS, imageEnded, niceName, sentTo, UNNAMED_LOAN, type Payment, type PaymentShare } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Action } from "../../components/action";
import { Card, ListRow, ToggleRow } from "../../components/card";
import { openDays } from "../../components/date-row";
import { GroupBadge, IconBadge, LineBadge, ROW_BADGE } from "../../components/group-look";
import { Bin, Bubble, Pen, Picture } from "../../components/icons";
import { Monthly } from "../../components/monthly";
import { NoteField } from "../../components/note-field";
import { Question } from "../../components/question";
import { Repay } from "../../components/repay";
import { Loading, Page } from "../../components/screen";
import { Screenshot } from "../../components/screenshot";
import { noteIcon } from "../../components/spending";
import { piecesOf, Shade, SplitBar } from "../../components/split-bar";
import { SumCover } from "../../components/sum-cover";
import { useColors } from "../../components/theme";
import { cutText, leftText } from "../../lib/adjusted";
import { api } from "../../lib/api";
import { ask } from "../../lib/dialogs";
import { useDraft } from "../../lib/draft";
import { removeCopy } from "../../lib/files";
import { claimText, formatDay, silenceText, formatDateTime, whatFor } from "../../lib/format";
import { feel } from "../../lib/haptics";
import { adjustText, dueDay, today } from "../../lib/loans";
import { pickPicture } from "../../lib/pick";
import { fromLink } from "../../lib/picture";
import { useAction } from "../../lib/use-action";
import { useMe } from "../../lib/session";
import { useLoad } from "../../lib/use-load";

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, set } = useLoad(() => api.payment(id), id);
  return data ? <Details payment={data} onChange={set} reload={reload} /> : <Loading error={error} retry={reload} />;
}

function Details({ payment, onChange, reload }: { payment: Payment; onChange: (payment: Payment) => void; reload: () => Promise<void> }) {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { startFromPayment } = useDraft();
  const { busy, error, run } = useAction();
  const picture = useAction();
  const [note, setNote] = useState("");
  const { payer, image, given = false, loan } = payment;

  const remaining = (share: PaymentShare) => share.amountPaise - (share.groupPaidPaise ?? 0);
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
    if (share.settledAt && !(await ask("Not paid after all?", `This opens ${formatRupees(remaining(share))} again for both of you.`, "Not paid"))) return;
    // Paying it as well would be paying twice, so that takes a second look.
    if (!share.settledAt && !share.claim && share.cutPaise && share.cutPaise > (share.groupPaidPaise ?? 0) && friendOf(share)) {
      const answer = await ask(share.cutPaise >= share.amountPaise ? "Already adjusted" : `Only ${formatRupees(share.amountPaise - share.cutPaise)} is left`, `You and ${payer.isMe ? share.name : payer.name} owe each other, so ${formatRupees(share.cutPaise - (share.groupPaidPaise ?? 0))} of this needs no paying.`, "Show me", { no: "Mark as paid" });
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
  const canSay = !loan && !payment.groupLocked && payment.given !== undefined && (payer.isMe || !!myShare) && canBeGiven({ ...payment, groupId: payment.group?.id ?? null });
  /** The one who got the money, when a bill was split with them as well. Then it may be theirs, and no bill at all. */
  const gotIt = !loan && !payment.groupLocked && payer.isMe && !given && !canSay && payment.given !== undefined && payment.shares.every((share) => share.personId && !share.settledAt && !share.claim) ? sentTo(payment.payee ?? "", payment.shares) : null;
  async function makeGiven({ personId, name }: PaymentShare) {
    const others = payment.shares.length > 1 ? ` The others owe you nothing for it.` : "";
    if (!(await ask(`Was this money for ${name}?`, `${name} then has all of it, for your share of bills.${others}`, "Gave money"))) return;
    const { amountPaise, payee, note, paidAt, upiRef, sourceApp } = payment;
    await run(async () => {
      onChange(await api.updatePayment(payment.id, { amountPaise, payee: payee ?? "", note: note ?? "", paidAt, upiRef, sourceApp, groupId: null, shares: [{ personId: personId!, amountPaise }], given: true }));
      feel.done();
    });
  }
  const saveNote = (text: string) =>
    text.trim() &&
    run(async () => {
      onChange(await api.setNote(payment.id, text.trim()));
      feel.done();
    });
  /** The later day to start from is a week after the old one, or after today when that has passed. */
  const moreTime = () => {
    const after = loan!.dueOn > today() ? loan!.dueOn : today();
    openDays({
      start: daysAfter(after, 7),
      after,
      label: `Ask ${payer.name}`,
      onPick: (day) =>
        void run(async () => {
          onChange(await api.askLater(payment.id, day));
          feel.done();
        }),
    });
  };
  const answerLater = (id: string, yes: boolean) =>
    run(async () => {
      onChange((await api.answerLoan(id, yes)) as Payment);
      if (yes) feel.done();
      else feel.tick();
    });
  const canMark = (share: PaymentShare) => (payer.isMe || share.isMe) && !share.claim?.group && share.groupPaidPaise !== share.amountPaise;
  const remove = async () => {
    if (!(await ask(loan ? "Delete this loan?" : "Delete this payment?", loan ? `${payment.shares[0]!.name} then owes you nothing for it. You can't undo this.` : "It's gone for everyone. You can't undo this.", "Delete", { danger: true }))) return;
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
    if (claim?.group) return "Waiting for group confirmation";
    if (claim) return claim.by === "you" ? `Waiting for ${payer.isMe ? share.name : payer.name} to confirm${claim.until ? `, until ${formatDay(new Date(claim.until))}` : ""}` : claim.by === share.name ? `Says it's ${paid}` : `${claim.by} says it's ${paid}`;
    if (share.groupPaidPaise) return `${formatRupees(share.groupPaidPaise)} covered by the group`;
    if (agreed === false) return loan ? (isMe ? "You said it never arrived" : "Says it never arrived") : isMe ? "You said this is not right" : "Says this is not right";
    if (given) return (share.cutPaise ?? 0) >= share.amountPaise ? "All used up" : share.cutPaise ? "Not all used yet" : "Not used yet";
    if ((share.cutPaise ?? 0) >= share.amountPaise) return "Nothing left to pay";
    if (loan) return payer.isMe && agreed === null ? "Has not confirmed it yet" : "Not paid back";
    return payer.isMe && share.joined && agreed === null ? "Not paid, split not confirmed" : "Not paid";
  };
  const rupees = (share: PaymentShare) => formatRupees(share.amountPaise);
  /** What a friend says, and waits for me to answer. */
  const questions = [
    ...payment.shares.filter((share) => share.claim?.forMe).map((share) => <Question key={share.id} title={claimText(payer.isMe ? share.name : payer.name, payer.isMe ? remaining(share) : -remaining(share), given)} text={silenceText(share.claim!.until, given)} yes="Yes" no="No" busy={busy} onAnswer={(yes) => setPaid(share, yes)} />),
    ...(myShare && !myShare.settledAt && !myShare.claim && myShare.agreed === null ? [<Question key="share" title={loan ? `${payer.name} sent you ${rupees(myShare)}` : given ? `${payer.name} gave you ${rupees(myShare)}` : `Your share is ${rupees(myShare)}`} text={loan ? `You give it back by ${dueDay(loan.dueOn)}.` : !given && sentTo(payment.payee ?? "", [me]) ? `${payer.name} sent this to you. Say no if it was only money for you, and not a bill.` : undefined} yes="Yes" no="No" busy={busy} onAnswer={(yes) => setAgreed(myShare, yes)} />] : []),
  ];
  const wrong = payer.isMe ? payment.shares.filter((share) => share.agreed === false && !share.settledAt && !share.claim) : [];
  const badge = (icon: ReactNode, alert?: boolean) => (
    <LineBadge alert={alert} size={ROW_BADGE}>
      {icon}
    </LineBadge>
  );
  const loanOpen = loan && payment.shares.some((share) => !share.settledAt && !share.claim);
  return (
    <Page
      title={loan ? "Loan" : "Payment"}
      footer={
        !myShare || myShare.settledAt || myShare.claim || (given && !myShare.cutPaise) ? null : myShare.cutPaise && myShare.cutPaise > (myShare.groupPaidPaise ?? 0) && payer.key ? (
          <Action label={given ? "See how it was used" : "See what's left to pay"} onPress={() => showSum(myShare)} />
        ) : (
          <Repay to={{ name: payer.name, upiId: payer.upiId }} paise={remaining(myShare)} titles={[payment.title]} what={{ payment: payment.id, share: myShare.id }} onPaid={reload} />
        )
      }
    >
      <SumCover
        owe={Boolean(loanOpen) && !payer.isMe}
        picture={<IconBadge onOrange icon={given || loan ? "coin" : noteIcon(payment.title)} size={76} />}
        figure={formatRupees(payment.amountPaise)}
        title={loan && payment.title === UNNAMED_LOAN ? undefined : whatFor(payment)}
        text={`${payer.isMe ? "You" : payer.name} ${loan ? `lent it to ${myShare ? "you" : payment.shares[0]!.name}` : given ? `gave it to ${myShare ? "you" : payment.shares[0]!.name}` : payment.payee && payment.note ? `paid ${niceName(payment.payee)}` : "paid"} on ${formatDateTime(new Date(payment.paidAt))}`}
      />
      {given || loan ? null : <SplitBar pieces={piecesOf(payment)} caption={leftText(payment)} />}
      {payer.isMe && !given && !payment.note ? <NoteField value={note} onChange={setNote} onDone={saveNote} /> : null}
      {payer.isMe && payment.monthly !== undefined ? <Monthly payment={payment} onChange={onChange} reload={reload} /> : null}
      {questions.length ? (
        <Card marked title="Is this right?">
          {questions}
        </Card>
      ) : null}
      {loan?.later && !loan.later.mine ? (
        <Card marked>
          <Question title={`${payment.shares[0]!.name} asks for more time, until ${dueDay(loan.later.dueOn)}`} text={`Without an answer, ${dueDay(loan.dueOn)} stays.`} yes="Accept" no="Reject" busy={busy} onAnswer={(yes) => answerLater(loan.later!.id, yes)} />
        </Card>
      ) : null}
      {wrong.length ? (
        <Card marked>
          {wrong.map((share) => (
            <Question key={share.id} title={loan ? `${share.name} says ${rupees(share)} never arrived` : `${share.name} says ${rupees(share)} is not right`} text={loan ? "Look in your UPI app. If it did not go through, delete the loan." : undefined} yes={loan ? "Delete it" : "Change it"} busy={busy} onAnswer={loan ? remove : edit} />
          ))}
        </Card>
      ) : null}
      {myShare?.agreed === false && !myShare.settledAt ? (
        <Card marked>
          <Question title={loan ? "You said it never arrived" : "You said this is not right"} text={`${payer.name} can ${loan ? "delete" : "change"} it.`} yes={loan ? "It did arrive" : "It is right"} busy={busy} onAnswer={() => setAgreed(myShare, true)} />
        </Card>
      ) : null}
      <Card title={given || loan ? "Who has it" : "Shares"} error={error} help={!payment.shares.some(canMark) ? null : given && payment.shares.every((share) => !share.settledAt && !share.claim) ? (payer.isMe ? `Bills that ${payment.shares[0]!.name} splits with you use it up.` : `Bills that you split with ${payer.name} use it up.`) : given ? "Tap to undo." : "Tap to mark as paid, or to undo."}>
        {payment.payerPaise > 0 ? <ListRow start={<Shade friend={null} />} title={payer.isMe ? "You" : payer.name} text="Paid the bill" value={formatRupees(payment.payerPaise)} valueColor={colors.soft} /> : null}
        {payment.shares.map((share, i) => (
          <ListRow
            key={share.id}
            start={given || loan ? undefined : <Shade friend={i} />}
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
      {loan ? (
        <Card>
          <ListRow title="Back by" value={dueDay(loan.dueOn)} valueColor={loanOpen && loan.dueOn < today() ? colors.alert : undefined} />
          <ListRow title={loan.adjusts ? "Adjusted with bills" : "Not adjusted"} text={adjustText(loan)} />
          {loan.later?.mine ? (
            <ListRow title={`You asked for time until ${dueDay(loan.later.dueOn)}`} text={`Without an answer, ${dueDay(loan.dueOn)} stays`} />
          ) : myShare && loanOpen && !loan.later ? (
            <ListRow title="More time" color={colors.accent} onPress={busy ? undefined : moreTime} />
          ) : null}
        </Card>
      ) : null}
      {canSay || gotIt || payment.group || payment.upiRef ? (
        <Card title="Details">
          {gotIt ? <ToggleRow title="Money given, not a bill" text={`It went to ${gotIt.name}`} value={false} disabled={busy} onChange={() => makeGiven(gotIt)} /> : null}
          {canSay ? <ToggleRow title="Money given, not a bill" text="Used for bills later. Not your spending" value={given} disabled={busy} onChange={setGiven} /> : null}
          {payment.group ? <ListRow start={<GroupBadge name={payment.group.name} size={ROW_BADGE} />} title="Group" text={payment.group.name} /> : null}
          {payment.upiRef ? <ListRow title="UPI reference" text={payment.upiRef} /> : null}
        </Card>
      ) : null}
      {image ? <Screenshot source={fromLink(image)} app={payment.sourceApp} text="Friends can't see it. SlashIt learns from it to read better." /> : null}
      {payer.isMe ? (
        <Card error={picture.error}>
          {given || loan ? null : <ListRow start={badge(<Bubble color={colors.onAccent} />)} title="Send on WhatsApp" opens onPress={() => router.push({ pathname: "/send/[id]", params: { id: payment.id } })} />}
          {payment.groupLocked ? <ListRow title="Group settlement" text="To correct this payment, add a separate bill." /> : loan ? null : <ListRow start={badge(<Pen color={colors.onAccent} />)} title="Edit" opens onPress={edit} />}
          {image ? (
            <ListRow start={badge(<Picture color={colors.onAccent} />)} title="Delete picture" onPress={removeImage} />
          ) : payment.imageKept ? (
            <ListRow start={badge(<Picture color={colors.onAccent} />)} title="Delete old picture" text={`Hidden ${IMAGE_DAYS} days after it was all paid. SlashIt still learns from it.`} onPress={removeImage} />
          ) : imageEnded(payment.shares, new Date()) ? null : (
            <ListRow start={badge(<Picture color={colors.onAccent} />)} title={picture.busy ? "Saving the picture" : "Add a picture"} onPress={addImage} />
          )}
          {payment.groupLocked ? null : <ListRow start={badge(<Bin color={colors.onAccent} />, true)} title="Delete" color={colors.alert} onPress={remove} />}
        </Card>
      ) : null}
    </Page>
  );
}
