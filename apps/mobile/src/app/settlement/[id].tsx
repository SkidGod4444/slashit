import { formatRupees, groupTotals } from "@slashit/core";
import { useLocalSearchParams } from "expo-router";
import { Card, ListRow } from "../../components/card";
import { Faces } from "../../components/faces";
import { ROW_BADGE } from "../../components/group-look";
import { Loading, Message, Page } from "../../components/screen";
import { BillBadge } from "../../components/spending";
import { api } from "../../lib/api";
import { useLoad } from "../../lib/use-load";

export default function Settlement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => api.group(id), id);
  if (!data) return <Loading error={error} retry={reload} />;
  const { members, plan } = data;
  if (!plan?.active || error) return <Message close title="Plan unavailable" text={error ?? "Everyone has to agree first."} />;
  const person = (id: string) => members.find((one) => one.userId === id)!;
  const name = (id: string, mine = "You") => (person(id).isMe ? mine : person(id).name);
  const pays = (from: string, to: string) => `${name(from)} ${person(from).isMe ? "pay" : "pays"} ${name(to, "you")}`;
  const both = (from: string, to: string) => <Faces people={[person(from), person(to)]} size={ROW_BADGE} />;
  const totals = new Map(groupTotals([...plan.transfers, ...plan.pending]).map((one) => [one.id, one.paise]));
  return (
    <Page title="How it adds up">
      <Card title={data.name} help="Each person pays or receives only their total after debts in this group cancel out.">
        {members.map(({ userId }) => {
          const paise = totals.get(userId) ?? 0;
          return <ListRow key={userId} face={person(userId)} title={name(userId)} value={paise ? formatRupees(Math.abs(paise)) : "Even"} state={paise < 0 ? "Pays" : paise > 0 ? "Gets back" : undefined} />;
        })}
      </Card>
      {plan.pending.length ? (
        <Card title="Waiting for an answer" help="Shares that these cover are not listed below.">
          {plan.pending.map(({ id, from, to, paise }) => <ListRow key={id} start={both(from, to)} title={pays(from, to)} value={formatRupees(paise)} />)}
        </Card>
      ) : null}
      {plan.debts.length ? (
        <Card title="Open shares">
          {plan.debts.map(({ id, from, to, paise, title }) => <ListRow key={id} start={<BillBadge title={title} />} title={title} text={`${name(from)} ${name(from) === "You" ? "owe" : "owes"} ${name(to, "you")}`} value={formatRupees(paise)} />)}
        </Card>
      ) : null}
      {plan.transfers.length ? (
        <Card title={plan.exact ? "Fewest payments" : "Suggested payments"}>
          {plan.transfers.map(({ from, to, paise }) => <ListRow key={from + to} start={both(from, to)} title={pays(from, to)} value={formatRupees(paise)} />)}
        </Card>
      ) : null}
    </Page>
  );
}
