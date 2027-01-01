import { formatRupees, type History } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Card, ListRow } from "../../components/card";
import { Loading, Page } from "../../components/screen";
import { useColors } from "../../components/theme";
import { api } from "../../lib/api";
import { nearDay } from "../../lib/format";
import { leftAfter, leftText, signed, stepText } from "../../lib/history";
import { useLoad } from "../../lib/use-load";

/** Everything between you and one friend, like the passbook of a bank: what happened, what it did, and what was left after it. */
export default function HistoryScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { data, error, reload } = useLoad(() => api.history(key), key);
  return data ? <Steps history={data} /> : <Loading error={error} retry={reload} />;
}

function Steps({ history: { name, list } }: { history: History }) {
  const router = useRouter();
  const colors = useColors();
  const now = new Date();
  const after = leftAfter(list);
  const left = new Map(list.map((step, i) => [step.id, after[i]!]));
  const days = [...Map.groupBy(list, (step) => nearDay(new Date(step.at), now))];
  return (
    <Page title={`You and ${name}`}>
      {days.map(([day, steps]) => (
        <Card key={day} title={day}>
          {steps.map((step) => (
            <ListRow
              key={step.id}
              title={step.title}
              text={stepText(step, name)}
              value={step.changePaise ? signed(step.changePaise) : formatRupees(step.amountPaise)}
              valueColor={step.changePaise > 0 ? colors.accent : step.changePaise ? colors.owe : colors.soft}
              state={!step.changePaise ? "No change" : step.apart ? "Not adjusted" : leftText(left.get(step.id)!)}
              onPress={step.paymentId ? () => router.push({ pathname: "/payment/[id]", params: { id: step.paymentId! } }) : undefined}
            />
          ))}
        </Card>
      ))}
    </Page>
  );
}
