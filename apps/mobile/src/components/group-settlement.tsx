import { formatRupees, type GroupDetail, type GroupPlan, type SettlementInput } from "@slashit/core";
import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "../lib/api";
import { ask } from "../lib/dialogs";
import { useMe } from "../lib/session";
import { useAction } from "../lib/use-action";
import { Action } from "./action";
import { Card, ListRow, ToggleRow } from "./card";
import { Question } from "./question";
import { Repay } from "./repay";

type Props = { group: GroupDetail; plan: GroupPlan; onChange: (next: GroupDetail) => void; reload: () => Promise<void> };

export function GroupSettlement({ group, plan, onChange, reload }: Props) {
  const router = useRouter();
  const me = useMe();
  const { busy, error, run } = useAction();
  const [selected, select] = useState<string>();
  const { members, id } = group;
  const { votes, optedIn, pending, transfers, debts, version } = plan;
  const active = votes === members.length;
  const person = (userId: string) => members.find((member) => member.userId === userId)!;
  const name = (userId: string) => userId === me.id ? "You" : person(userId).name;
  const save = (input: SettlementInput) => run(async () => {
    try {
      onChange(await api.settleGroup(id, input));
      select(undefined);
    } catch (problem) {
      await reload();
      throw problem;
    }
  });
  const vote = async (yes: boolean) => {
    if (yes && !(await ask("Use fewer payments?", "Once everyone agrees, members can see who owes whom in this group. You may pay someone else directly. The person paying sees the recipient’s UPI ID. Only the recipient confirms.", "Agree"))) return;
    await save({ action: "vote", yes });
  };
  const chosen = !pending && transfers.find((one) => one.from === me.id && one.to === selected);
  const detail = () => router.push({ pathname: "/settlement/[id]", params: { id } });
  const mark = async () => {
    if (chosen) await save({ action: "paid", to: chosen.to, paise: chosen.paise, version });
  };
  const manual = async () => {
    if (chosen && await ask(`Paid ${name(chosen.to)} ${formatRupees(chosen.paise)}?`, "They’ll be asked to confirm. All group repayments wait for their answer.", "Mark as paid")) await mark();
  };
  return (
    <>
      <Card title="Fewer payments" error={error} help={pending ? "New bills count after this payment is confirmed or declined." : active ? "Only this group’s bills. Disputed shares and payments awaiting confirmation are left out." : "Everyone must agree before the group can see who pays whom."}>
        {pending ? (
          pending.to === me.id ? (
            <Question title={`Received ${formatRupees(pending.paise)} from ${name(pending.from)}?`} text="Check your account before confirming. This settles the shares it covers." yes="Received" no="Not received" busy={busy} onAnswer={(yes) => void save({ action: "answer", id: pending.id, yes })} />
          ) : (
            <ListRow title={`Waiting for ${name(pending.to)} to confirm`} text={`${name(pending.from)} sent ${formatRupees(pending.paise)}`} button={pending.from === me.id ? "Undo" : undefined} onPress={!busy && pending.from === me.id ? () => void save({ action: "answer", id: pending.id, yes: false }) : undefined} />
          )
        ) : null}
        {transfers.map(({ from, to, paise }) => {
          if (pending?.from === from && pending.to === to) return null;
          const mine = from === me.id && !pending;
          return <ListRow key={from + to} title={`${name(from)} → ${to === me.id ? "you" : name(to)}`} value={formatRupees(paise)} button={mine ? selected === to ? "Close" : "Repay" : undefined} onPress={mine ? () => select(selected === to ? undefined : to) : undefined} />;
        })}
        {active && debts.length && !transfers.length ? (
          <Question title="These balances cancel out" text="Clear the covered shares without sending money." yes="Clear balances" busy={busy} onAnswer={() => void save({ action: "clear", version })} />
        ) : null}
        {active && debts.length ? <ListRow title="How it adds up" opens onPress={detail} /> : null}
        <ToggleRow title="Simplify group debts" text={`${votes} of ${members.length} agreed`} value={optedIn} disabled={busy || !!pending} onChange={vote} />
      </Card>
      {chosen ? (
        <>
          <Repay to={{ name: name(chosen.to), upiId: chosen.upiId ?? null }} paise={chosen.paise} titles={[group.name]} what={{ group: id, transfer: { action: "paid", to: chosen.to, paise: chosen.paise, version } }} onPaid={reload} />
          <Action variant="text" label={`Already paid ${name(chosen.to)}`} disabled={busy} onPress={manual} />
        </>
      ) : null}
    </>
  );
}
