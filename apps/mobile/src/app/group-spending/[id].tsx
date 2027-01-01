import { daysIn, formatRupees, groupSpent, kindOf, spendingBy, unitOf, within, type GroupSpending, type SpendingKind, type Unit } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Card, ListRow } from "../../components/card";
import { Face } from "../../components/faces";
import { Loading, Page } from "../../components/screen";
import { current, kindName, saysWhatFor, Smaller, Spending, WhatFor } from "../../components/spending";
import { shadeOf, SplitBar } from "../../components/split-bar";
import { useColors } from "../../components/theme";
import { api } from "../../lib/api";
import { formatDay, inPeriod, roundRupees } from "../../lib/format";
import { useLoad } from "../../lib/use-load";

/** Long lists slow a page down, so the older ones wait for a tap. */
const FIRST = 20;

/** What everyone in a group spent together, who paid it and who had which part: of everything, or of one day, week, month or year. */
export default function GroupSpendingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => api.groupSpending(id), id);
  return data ? <Details group={data} /> : <Loading error={error} retry={reload} />;
}

function Details({ group: { name, people, bills: all } }: { group: GroupSpending }) {
  const router = useRouter();
  const colors = useColors();
  const now = new Date();
  const [unit, setUnit] = useState<Unit>("month");
  const [period, setPeriod] = useState<string | null>(null);
  const [kind, setKind] = useState<SpendingKind | null>(null);
  const [whole, setWhole] = useState(false);

  function show(next: string | null, of = unit) {
    setUnit(of);
    setPeriod(next);
    setKind(null);
    setWhole(false);
  }
  // For a group all of a bill counts, and not only your part.
  const counted = all.map((bill) => ({ ...bill, minePaise: bill.amountPaise }));
  const { bills, spentPaise, each } = groupSpent(people, counted, period);
  const smaller = period ? within(period, counted) : [];
  const shown = kind ? bills.filter((bill) => kindOf(bill.title) === kind) : bills;
  const sum = shown.reduce((total, bill) => total + bill.amountPaise, 0);
  const others = people.flatMap((person, who) => (person.isMe ? [] : [who]));
  /** Which shade is theirs. It stays the same whatever time is picked. */
  const friendOf = (who: number) => (people[who]!.isMe ? null : others.indexOf(who));
  const payers = each.filter((one) => one.paidPaise);

  return (
    <Page title={name}>
      <Spending all unit={unit} bars={spendingBy(unit, counted, now)} period={period} figure={formatRupees(spentPaise)} spent="Spent together" note="Everyone's part" onUnit={(next) => show(current(next), next)} onPick={show} />
      {each.length ? (
        <Card title="Each person" help="Paying each other back changes nothing here.">
          {payers.length > 1 ? (
            <View style={styles.bar}>
              <SplitBar pieces={payers.map(({ who, paidPaise }) => ({ key: String(who), paise: paidPaise, friend: friendOf(who) }))} caption="Who paid" />
            </View>
          ) : null}
          {each.map(({ who, isMe, paidPaise, partPaise }) => {
            const friend = friendOf(who);
            return (
              <ListRow
                key={who}
                start={<Face name={people[who]!.name} photo={people[who]!.photo} ring={friend === null ? colors.mine : shadeOf(friend)} size={46} />}
                title={isMe ? "You" : people[who]!.name}
                text={paidPaise ? `Paid ${formatRupees(paidPaise)}` : "Paid nothing"}
                value={formatRupees(partPaise)}
                state={isMe ? "your part" : "their part"}
              />
            );
          })}
        </Card>
      ) : null}
      {spentPaise && smaller.length ? (
        <Card title={unit === "year" ? "Month by month" : "Day by day"} help={`${roundRupees(spentPaise / daysIn(period!, now))} a day on average.`}>
          <Smaller bars={smaller} onPick={(next) => show(next, unitOf(next))} />
        </Card>
      ) : null}
      {saysWhatFor(bills) ? (
        <Card title="Where it went">
          <WhatFor list={bills} picked={kind} onPick={(next) => (setKind(next === kind ? null : next), setWhole(false))} />
        </Card>
      ) : null}
      <Card title={kind ? kindName(kind) : "Payments"} help={bills.length ? null : `Nothing spent ${period ? inPeriod(period, now) : "yet"}.`}>
        {(whole ? shown : shown.slice(0, FIRST)).map(({ paymentId, title, paidAt, payer, amountPaise }) => (
          <ListRow
            key={paymentId}
            title={title}
            text={`${formatDay(new Date(paidAt))}, ${people[payer]!.isMe ? "you" : people[payer]!.name} paid`}
            value={formatRupees(amountPaise)}
            onPress={() => router.push({ pathname: "/payment/[id]", params: { id: paymentId } })}
          />
        ))}
        {!whole && shown.length > FIRST ? <ListRow title={`Show all ${shown.length}`} color={colors.accent} onPress={() => setWhole(true)} /> : null}
        {shown.length > 1 ? <ListRow title={`${shown.length} payments`} value={formatRupees(sum)} /> : null}
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({ bar: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14 } });
