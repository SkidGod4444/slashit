import { daysToGiveBack } from "@slashit/core";
import { randomUUID } from "expo-crypto";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Action } from "../../components/action";
import { AmountField, useAmount } from "../../components/amount-field";
import { Card, TextRow, ToggleRow } from "../../components/card";
import { openDays } from "../../components/date-row";
import { PAGE_BADGE, StartBadge } from "../../components/group-look";
import { Loading, Message, Page } from "../../components/screen";
import { Segments } from "../../components/segments";
import { Text } from "../../components/text";
import { useColors } from "../../components/theme";
import { api } from "../../lib/api";
import { feel } from "../../lib/haptics";
import { adjustText, dueDay, today } from "../../lib/loans";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";

/** Asks a friend for money until a day. */
export default function BorrowScreen() {
  const { key, from } = useLocalSearchParams<{ key: string; /** Home says nothing about a request, so it goes on to the request itself. */ from?: "home" }>();
  const { data, error, reload } = useLoad(() => api.friend(key), key);
  if (!data) return <Loading error={error} retry={reload} />;
  const { name, personId, loans } = data;
  const asked = loans?.find((loan) => loan.mine);
  if (asked) return <Redirect href={{ pathname: "/loan/[id]", params: { id: asked.id } }} />;
  if (!loans || !personId) return <Message bar="Borrow money" picture={<StartBadge icon="friend" size={PAGE_BADGE} />} title="Add each other first" text={`You can ask ${name} once you have both added each other on SlashIt.`} />;
  return <Ask name={name} personId={personId} fromHome={from === "home"} />;
}

type When = "week" | "first" | "day";

function Ask({ name, personId, fromHome }: { name: string; personId: string; fromHome: boolean }) {
  const router = useRouter();
  const colors = useColors();
  const { busy, error, run } = useAction();
  // The same one when it is tried again, so that they are not asked twice.
  const [id] = useState(() => randomUUID());
  const [amountPaise, setAmountPaise] = useState<number | null>(null);
  const amount = useAmount(null, setAmountPaise);
  const [when, setWhen] = useState<When>("week");
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [adjusts, setAdjusts] = useState(true);
  const days = daysToGiveBack(today());
  const dueOn = when === "day" ? picked! : days[when];

  const pick = (next: When) => {
    if (next !== "day") return setWhen(next);
    openDays({ start: picked ?? dueOn, after: today(), label: "Set day", onPick: (day) => (setPicked(day), setWhen("day")) });
  };
  const ask = () => {
    if (!amountPaise) return amount.ask();
    void run(async () => {
      await api.askLoan({ id, personId, amountPaise, dueOn, note: note.trim(), adjusts });
      feel.done();
      if (fromHome) router.replace({ pathname: "/loan/[id]", params: { id } });
      else router.back();
    });
  };
  return (
    <Page title="Borrow money" footer={<Action label={busy ? "Asking" : `Ask ${name}`} disabled={busy} onPress={ask} />}>
      <AmountField amount={amount} label={`From ${name}`} autoFocus />
      <View style={{ gap: 9 }}>
        <Segments<When> label="When you give it back" value={when} options={[{ value: "week", label: "In a week" }, { value: "first", label: "On the 1st" }, { value: "day", label: "Pick a day" }]} onChange={pick} />
        <Text accessibilityLiveRegion="polite" style={{ textAlign: "center", fontSize: 15, color: colors.soft }}>{`You give it back by ${dueDay(dueOn)}`}</Text>
      </View>
      <Card error={error}>
        <TextRow label="What for" value={note} onChangeText={setNote} placeholder="You can skip this" autoCapitalize="sentences" maxLength={100} returnKeyType="done" />
        <ToggleRow title="Adjust with bills" text={adjustText({ adjusts })} value={adjusts} onChange={setAdjusts} />
      </Card>
    </Page>
  );
}
