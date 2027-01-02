import { formatRupees, forTitle, parseRupees, type Payment, type SplitMonth } from "@slashit/core";
import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "../lib/api";
import { useDraft } from "../lib/draft";
import { feel } from "../lib/haptics";
import { saveMonth } from "../lib/same";
import { useAction } from "../lib/use-action";
import { Card, ListRow, TextRow, ToggleRow } from "./card";
import { Question } from "./question";

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const date = (iso: string) => day.format(new Date(iso));

type Props = { payment: Payment; onChange: (next: Payment) => void; reload: () => Promise<void> };

export function Monthly({ payment, onChange, reload }: Props) {
  const router = useRouter();
  const { startFromPayment } = useDraft();
  const { busy, error, run } = useAction();
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const { monthly, id, amountPaise, shares } = payment;
  const gone = shares.filter((one) => monthly?.missing.includes(one.personId!));
  const toggle = (yes: boolean) => run(async () => {
    onChange(await api.setMonthly(id, yes));
    setEdit(null);
  });
  const answer = (month: SplitMonth, yes: boolean, amount: number | null) => run(async () => {
    if (yes && (gone.length || amount !== amountPaise)) {
      if (!amount) return;
      startFromPayment(payment, month, amount);
      router.push("/split");
      return;
    }
    try {
      const bill = { amountPaise, paidAt: month.dueAt, groupId: payment.group?.id, shares: shares.map((one) => ({ personId: one.personId!, amountPaise: one.amountPaise })) };
      const next = yes ? await saveMonth(id, month.id, bill) : await api.answerMonthly(id, month.id, { yes });
      setEdit(null);
      if (!yes) return onChange(next);
      feel.done();
      router.replace({ pathname: "/payment/[id]", params: { id: next.id } });
    } catch (problem) {
      await reload();
      throw problem;
    }
  });

  return (
    <>
      <Card error={error}>
        <ToggleRow title="Repeat every month" text={monthly ? `Next question on ${date(monthly.nextAt)}. Switch off to stop.` : "Only you are asked before each split."} value={!!monthly} disabled={busy} onChange={toggle} />
        {monthly && id !== monthly.templateId ? <ListRow title="Open latest bill" opens onPress={() => router.push({ pathname: "/payment/[id]", params: { id: monthly.templateId } })} /> : null}
      </Card>
      {monthly?.questions.map((month) => {
        const editing = edit?.id === month.id;
        const amount = editing ? parseRupees(edit.text) : amountPaise;
        const title = gone.length ? `${gone.map((one) => one.name).join(", ")} ${gone.length === 1 ? "is" : "are"} no longer in this split. Split it with the rest?` : `Paid ${formatRupees(amount ?? amountPaise)}${forTitle(payment.title)} again?`;
        return (
          <Card key={month.id} marked title={date(month.dueAt)} help={`Without an answer by ${date(month.expiresAt)}, this month is skipped.`}>
            {editing ? <TextRow label="Amount (₹)" autoFocus keyboardType="decimal-pad" value={edit.text} onChangeText={(text) => setEdit({ id: month.id, text })} alert={!amount} help={!amount ? "Enter the amount first" : null} /> : null}
            <Question title={title} text={gone.length || amount !== amountPaise ? "Check the shares before saving." : "Choose No to skip this month."} yes="Yes" no="No" busy={busy || !amount} onAnswer={(yes) => void answer(month, yes, amount)} />
            <ListRow title={editing ? "Keep original amount" : "Change amount"} onPress={() => setEdit(editing ? null : { id: month.id, text: formatRupees(amountPaise).slice(1) })} />
          </Card>
        );
      })}
    </>
  );
}
