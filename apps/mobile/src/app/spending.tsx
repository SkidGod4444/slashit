import { addsUp, daysIn, filterActivity, formatRupees, friendTotals, kindOf, spendingBy, sumFriends, unitOf, whoPaid, within, type Activity, type FriendKey, type SpendingKind, type Unit } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Card, ListRow } from "../components/card";
import { SumCards } from "../components/friend-sum";
import { Loading, Page } from "../components/screen";
import { current, kindName, saysWhatFor, Smaller, Spending, WhatFor } from "../components/spending";
import { Shade, SplitBar } from "../components/split-bar";
import { useColors } from "../components/theme";
import { aboutTotal } from "../lib/adjusted";
import { api } from "../lib/api";
import { formatDay, inPeriod, roundRupees } from "../lib/format";
import { useLoad } from "../lib/use-load";

/** Long lists slow a page down, so the older ones wait for a tap. */
const FIRST = 20;

/** What you spent, what you and your friends owe each other and what of it is adjusted: of everything, or of one day, week, month or year. */
export default function TotalsScreen() {
  const { period } = useLocalSearchParams<{ period?: string }>();
  const { data, error, reload } = useLoad(api.activity);
  // Only for the pictures, so the page does not wait for it.
  const { data: balances } = useLoad(api.balances);
  return data ? <Details all={data} start={period || null} photos={new Map(balances?.friends.map((friend) => [friend.key, friend.photo]))} /> : <Loading error={error} retry={reload} />;
}

function Details({ all, start, photos }: { all: Activity[]; start: string | null; photos: Map<FriendKey, string | null> }) {
  const router = useRouter();
  const colors = useColors();
  const now = new Date();
  const [unit, setUnit] = useState<Unit>(start ? unitOf(start) : "month");
  const [period, setPeriod] = useState(start);
  const [kind, setKind] = useState<SpendingKind | null>(null);
  const [whole, setWhole] = useState(false);

  function show(next: string | null, of = unit) {
    setUnit(of);
    setPeriod(next);
    setKind(null);
    setWhole(false);
  }
  const list = filterActivity(all, { period, kind: null, friend: null, settled: null });
  const { paidPaise, friendsPaise, byFriendsPaise, spentPaise } = addsUp(list);
  const friends = friendTotals(list);
  const { owePaise, owedPaise, adjustedPaise } = sumFriends(friends);
  const payers = whoPaid(list);
  const others = payers.filter((one) => one.key);
  /** Which shade of the bar is theirs. */
  const friendOf = (key: string | null) => (key ? others.findIndex((one) => one.key === key) : null);
  const smaller = period ? within(period, all) : [];
  const spent = list.filter((entry) => entry.minePaise > 0);
  const shown = kind ? spent.filter((entry) => kindOf(entry.title) === kind) : spent;
  const sum = shown.reduce((total, entry) => total + entry.minePaise, 0);
  const named = saysWhatFor(list);
  const openFriend = (key: FriendKey) => router.push({ pathname: "/friend/[key]", params: { key } });
  const count = (many: number) => (many === 1 ? "1 payment" : `${many} payments`);

  return (
    <Page title="Totals">
      <Spending all unit={unit} bars={spendingBy(unit, all, now)} period={period} figure={formatRupees(spentPaise)} onUnit={(next) => show(current(next), next)} onPick={show} />
      <SumCards
        parts={[
          { label: "You owe", paise: owePaise, icon: "cart", color: colors.owe },
          { label: "Friends owe", paise: owedPaise, icon: "coin", color: colors.accent },
          { label: "Adjusted", paise: adjustedPaise, icon: "swap", color: colors.ink },
        ]}
      />
      {friends.length ? (
        <Card title="With friends" help={[period && `Payments ${inPeriod(period, now)}, as they stand now.`, adjustedPaise && "Adjusted is what you both owe each other, so nobody pays it."].filter(Boolean).join(" ") || null}>
          {friends.map(({ key, name, owePaise, owedPaise, ...rest }) => (
            <ListRow
              key={key}
              face={{ name, photo: photos.get(key) }}
              title={name}
              text={aboutTotal(rest)}
              {...(owePaise ? { value: formatRupees(owePaise), valueColor: colors.owe, state: owedPaise ? `you owe, owes you ${formatRupees(owedPaise)}` : "you owe" } : owedPaise ? { value: formatRupees(owedPaise), valueColor: colors.accent, state: "owes you" } : {})}
              onPress={() => openFriend(key)}
            />
          ))}
        </Card>
      ) : null}
      {spentPaise && smaller.length ? (
        <Card title={unit === "year" ? "Month by month" : "Day by day"} help={`${roundRupees(spentPaise / daysIn(period!, now))} a day on average.`}>
          <Smaller bars={smaller} onPick={(next) => show(next, unitOf(next))} />
        </Card>
      ) : null}
      {named ? (
        <Card title="Where it went">
          <WhatFor list={list} picked={kind} onPick={(next) => (setKind(next === kind ? null : next), setWhole(false))} />
        </Card>
      ) : null}
      {payers.length > 1 ? (
        <Card title="Who paid">
          <View style={styles.bar}>
            <SplitBar pieces={payers.map(({ key, paise }) => ({ key: key ?? "me", paise, friend: friendOf(key) }))} caption="Your share, by who paid the bill" />
          </View>
          {payers.map(({ key, name, paise }) => (
            <ListRow key={key ?? "me"} start={<Shade friend={friendOf(key)} />} title={name ?? "You"} value={formatRupees(paise)} opens={Boolean(key)} onPress={key ? () => openFriend(key) : undefined} />
          ))}
        </Card>
      ) : null}
      {spentPaise ? (
        <Card title="How it adds up">
          {paidPaise ? <ListRow title="Bills you paid" value={formatRupees(paidPaise)} /> : null}
          {friendsPaise ? <ListRow title="Friends' part of them" value={`-${formatRupees(friendsPaise)}`} valueColor={colors.accent} /> : null}
          {byFriendsPaise ? <ListRow title="Your part of bills friends paid" value={formatRupees(byFriendsPaise)} /> : null}
          <ListRow title="You spent" value={formatRupees(spentPaise)} />
        </Card>
      ) : null}
      <Card title={kind ? kindName(kind) : "Payments"} help={spent.length ? null : `Nothing spent ${period ? inPeriod(period, now) : "yet"}.`}>
        {(whole ? shown : shown.slice(0, FIRST)).map(({ paymentId, title, paidAt, kind: side, friends, totalPaise, minePaise }) => (
          <ListRow
            key={paymentId}
            title={title}
            text={`${formatDay(new Date(paidAt))}, ${side === "given" ? "you" : friends[0]!.name} paid ${formatRupees(totalPaise)}`}
            value={formatRupees(minePaise)}
            onPress={() => router.push({ pathname: "/payment/[id]", params: { id: paymentId } })}
          />
        ))}
        {!whole && shown.length > FIRST ? <ListRow title={`Show all ${shown.length}`} color={colors.accent} onPress={() => setWhole(true)} /> : null}
        {shown.length > 1 ? <ListRow title={`Your part of ${count(shown.length)}`} value={formatRupees(sum)} /> : null}
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({ bar: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14 } });
