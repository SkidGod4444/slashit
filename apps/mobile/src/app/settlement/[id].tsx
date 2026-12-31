import { formatRupees, groupTotals } from "@slashit/core";
import { useLocalSearchParams } from "expo-router";
import { Card, ListRow } from "../../components/card";
import { Loading, Message, Page } from "../../components/screen";
import { api } from "../../lib/api";
import { useLoad } from "../../lib/use-load";

export default function Settlement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => api.group(id), id);
  if (!data) return <Loading error={error} retry={reload} />;
  const { members, plan } = data;
  if (!plan || plan.votes !== members.length || error) return <Message close title="Plan unavailable" text={error ?? "Everyone has to agree first."} />;
  const name = (id: string) => members.find((member) => member.userId === id)!.name;
  return (
    <Page title="How it adds up">
      <Card title={data.name} help={plan.pending ? "These balances wait for confirmation. New bills count in the next plan." : "Each person pays or receives only their total after debts in this group cancel out."}>
        {groupTotals(plan.debts).map(({ id, paise }) => <ListRow key={id} title={name(id)} value={formatRupees(Math.abs(paise))} state={paise < 0 ? "Pays" : paise > 0 ? "Gets back" : "Even"} />)}
      </Card>
      <Card title="Open shares">
        {plan.debts.map(({ id, from, to, paise, title }) => <ListRow key={id} title={title} text={`${name(from)} owes ${name(to)}`} value={formatRupees(paise)} />)}
      </Card>
      <Card title={plan.exact ? "Fewest payments" : "Suggested payments"}>
        {plan.transfers.map(({ from, to, paise }) => <ListRow key={from + to} title={`${name(from)} → ${name(to)}`} value={formatRupees(paise)} />)}
      </Card>
    </Page>
  );
}
