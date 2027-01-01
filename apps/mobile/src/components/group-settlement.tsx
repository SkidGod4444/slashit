import { formatRupees, type GroupDetail, type GroupPlan, type SettlementInput } from "@slashit/core";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "../lib/api";
import { ask } from "../lib/dialogs";
import { useMe } from "../lib/session";
import { useAction } from "../lib/use-action";
import { Action } from "./action";
import { Card, ListRow, ToggleRow } from "./card";
import { Faces } from "./faces";
import { ROW_BADGE, StartBadge } from "./group-look";
import { Question } from "./question";
import { Repay } from "./repay";

type Props = { group: GroupDetail; plan: GroupPlan; onChange: (next: GroupDetail) => void; reload: () => Promise<void> };

export function GroupSettlement({ group, plan, onChange, reload }: Props) {
  const router = useRouter();
  const me = useMe();
  const { busy, error, run } = useAction();
  const [selected, select] = useState<string>();
  /** The next payment that is sent. A new plan brings a new one. */
  const [next] = useState(randomUUID);
  const { members, id } = group;
  const { active, votes, optedIn, pending, transfers, debts, version } = plan;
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
  /** What I have to pay comes first. */
  const sorted = [...transfers].sort((a, b) => Number(b.from === me.id) - Number(a.from === me.id));
  const chosen = transfers.find((one) => one.from === me.id && one.to === selected);
  const detail = () => router.push({ pathname: "/settlement/[id]", params: { id } });
  const mark = async () => {
    if (chosen) await save({ action: "paid", id: next, to: chosen.to, paise: chosen.paise, version });
  };
  const manual = async () => {
    if (chosen && await ask(`Paid ${name(chosen.to)} ${formatRupees(chosen.paise)}?`, "They’ll be asked if it arrived.", "Mark as paid")) await mark();
  };
  return (
    <>
      <Card title="Fewer payments" error={error} help={pending.length ? "Without an answer in 7 days, it doesn’t count as paid." : active ? "Only this group’s bills. Disputed shares and payments awaiting confirmation are left out." : "Everyone must agree before the group can see who pays whom."}>
        {pending.map(({ id, from, to, paise }) =>
          to === me.id ? (
            <Question key={id} title={`Received ${formatRupees(paise)} from ${name(from)}?`} text="Check your account first." yes="Received" no="Not received" busy={busy} onAnswer={(yes) => void save({ action: "answer", id, yes })} />
          ) : (
            <ListRow key={id} start={<Faces people={[person(from), person(to)]} size={ROW_BADGE} />} title={`Waiting for ${name(to)} to confirm`} text={`${name(from)} sent ${formatRupees(paise)}`} button={from === me.id ? "Undo" : undefined} onPress={!busy && from === me.id ? () => void save({ action: "answer", id, yes: false }) : undefined} />
          ),
        )}
        {sorted.map(({ from, to, paise }) => {
          // As on Home, a row with a button has its amount below the name, because there is no room for both on the right.
          if (from === me.id) return <ListRow key={from + to} face={person(to)} title={`You pay ${name(to)}`} text={formatRupees(paise)} button={selected === to ? "Close" : "Repay"} onPress={() => select(selected === to ? undefined : to)} />;
          return <ListRow key={from + to} start={<Faces people={[person(from), person(to)]} size={ROW_BADGE} />} title={`${name(from)} pays ${to === me.id ? "you" : name(to)}`} value={formatRupees(paise)} />;
        })}
        {debts.length && !transfers.length && !pending.length ? (
          <Question title="These balances cancel out" text="Clear the covered shares without sending money." yes="Clear balances" busy={busy} onAnswer={() => void save({ action: "clear", version })} />
        ) : null}
        {debts.length || transfers.length ? <ListRow start={<StartBadge icon="swap" size={ROW_BADGE} />} title="How it adds up" opens onPress={detail} /> : null}
        {members.length > 2 ? <ToggleRow start={<StartBadge icon="people" size={ROW_BADGE} />} title="Simplify group debts" text={`${votes} of ${members.length} agreed`} value={optedIn} disabled={busy} onChange={vote} /> : null}
      </Card>
      {chosen ? (
        <>
          <Repay to={{ name: name(chosen.to), upiId: chosen.upiId ?? null }} paise={chosen.paise} titles={[group.name]} what={{ group: id, transfer: { action: "paid", id: next, to: chosen.to, paise: chosen.paise, version } }} onPaid={reload} />
          <Action variant="text" label={`Already paid ${name(chosen.to)}`} disabled={busy} onPress={manual} />
        </>
      ) : null}
    </>
  );
}
