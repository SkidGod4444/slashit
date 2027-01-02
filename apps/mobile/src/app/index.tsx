import { filterActivity, monthOf, spendingBy, sumActivity, unitOf, type Activity, type ActivityFilter, type Balances, type Group, type Unit } from "@slashit/core";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { SectionList, StyleSheet, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ADD_PAYMENT_SPACE, AddPayment } from "../components/add-payment";
import { Aside, type AsideMethods } from "../components/aside";
import { DateTile } from "../components/date-tile";
import { FirstHome } from "../components/first-home";
import { Filters } from "../components/filters";
import { Groups } from "../components/groups";
import { HomeBar } from "../components/home-bar";
import { RoomForQuestion } from "../components/banner";
import { Card } from "../components/card";
import { Friends, GivenTaken, YouOwe } from "../components/home-stats";
import { LastMonth } from "../components/last-month";
import { Press } from "../components/motion";
import { Pull } from "../components/pull";
import { Frame, Loading } from "../components/screen";
import { current, saysWhatFor, Spending, WhatFor } from "../components/spending";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { useBarHeight } from "../components/title-bar";
import { api, errorText } from "../lib/api";
import { tell } from "../lib/dialogs";
import { givenText, inPeriod, monthName, nameList, paidText, roundRupees, shortMonth } from "../lib/format";
import { feel } from "../lib/haptics";
import { clearCode } from "../lib/pay";
import { hasSharedImage } from "../lib/incoming-share";
import { waitingLink } from "../lib/waiting-link";
import { useNotices } from "../lib/notices";
import { useQuickSplits } from "../lib/quick-split";
import { useLoad } from "../lib/use-load";

export default function Home() {
  const router = useRouter();
  const { repayments } = useNotices();
  const { data, error, reload } = useLoad(() => Promise.all([repayments.activity(), api.balances(), api.groups()]));
  const { saved } = useQuickSplits();
  // One that is still there from last time may have been paid since.
  useEffect(clearCode, []);
  useEffect(() => {
    if (saved) void reload();
  }, [saved, reload]);

  // A screenshot shared or a link opened before signing in is still waiting here.
  useFocusEffect(
    useCallback(() => {
      const link = waitingLink();
      if (hasSharedImage()) router.push("/handle-share");
      else if (link) router.push(link);
    }, [router]),
  );

  return data ? <Overview activity={data[0]} balances={data[1]} groups={data[2]} error={error} reload={reload} /> : <Loading error={error} retry={reload} over={<HomeBar />} />;
}

function Overview({ activity, balances, groups, error, reload }: { activity: Activity[]; balances: Balances; groups: Group[]; error?: string; reload: () => Promise<void> }) {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const barHeight = useBarHeight();
  const scrolled = useSharedValue(0);
  /** Nothing to count or filter yet. */
  const fresh = !activity.length;
  const alone = fresh && !balances.friends.length && !groups.length;
  // The page has its own large button then.
  const small = useSharedValue(fresh ? 1 : 0);
  const [filter, setFilter] = useState<ActivityFilter>({ period: null, kind: null, friend: null, settled: null });
  const [unit, setUnit] = useState<Unit>("month");
  const change = (part: Partial<ActivityFilter>) => setFilter((old) => ({ ...old, ...part }));

  // The chart is about the day, week, month or year that it is now. Everything below it is about all there is, until someone picks
  // a time. Otherwise whatever is still unpaid would be gone from Home with each new month.
  const { period } = filter;
  const now = new Date();
  const charted = period ?? current(unit);
  const bars = spendingBy(unit, activity, now);
  const people = [...new Map(activity.flatMap((entry) => entry.friends.map((friend) => [friend.key, friend.name] as const)))].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  const all = { kind: null, friend: null, settled: null };
  const then = filterActivity(activity, { ...all, period: charted });
  // Given and taken are for the same payments as the list, because tapping one of them narrows it. Its other filters are left out.
  const total = sumActivity(period ? then : activity);
  const showSpending = () => router.push({ pathname: "/spending", params: period ? { period } : {} });
  const shown = filterActivity(activity, filter);
  const found = sumActivity(shown);
  const narrowed = filter.kind !== null || filter.friend !== null || filter.settled !== null;
  const sections: { key: string; data: Activity[] }[] = [];
  for (const entry of shown) {
    const key = monthOf(new Date(entry.paidAt));
    if (sections.at(-1)?.key === key) sections.at(-1)!.data.push(entry);
    else sections.push({ key, data: [entry] });
  }

  function onScroll(y: number) {
    const moved = y - scrolled.get();
    scrolled.set(y);
    if (fresh) return;
    if (y < 60 || moved < -6) small.set(0);
    else if (moved > 6) small.set(1);
  }

  return (
    <Frame
      scrolled={scrolled}
      over={
        <>
          <HomeBar />
          <AddPayment small={small} />
        </>
      }
    >
      <Pull scrolled={scrolled} onRefresh={reload}>
        <SectionList
          sections={sections}
          keyExtractor={(entry) => entry.paymentId}
          renderItem={({ item, index, section }) => <Row entry={item} first={index === 0} last={index === section.data.length - 1} reload={reload} />}
          renderSectionHeader={({ section }) => (period && unitOf(period) !== "year" ? null : <Text style={[styles.section, { color: colors.soft }]}>{monthName(section.key, now)}</Text>)}
          stickySectionHeadersEnabled={false}
          // Every part of the page is drawn once more for each piece of glass over it, so those out of sight are left out.
          removeClippedSubviews
          onScroll={(event) => onScroll(event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          overScrollMode="never"
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: barHeight + 8, paddingBottom: insets.bottom + ADD_PAYMENT_SPACE }}
          ListHeaderComponent={
            <>
              <RoomForQuestion />
              {error ? <Text style={[styles.error, { color: colors.alert }]}>{error}</Text> : null}
              {fresh ? (
                <FirstHome alone={alone} />
              ) : (
                <>
                  <View style={styles.charts}>
                    <LastMonth activity={activity} />
                    <Spending
                      unit={unit}
                      bars={bars}
                      period={charted}
                      figure={roundRupees(sumActivity(then).spentPaise)}
                      onUnit={(next) => {
                        setUnit(next);
                        change({ period: null });
                      }}
                      // The bar of now is lit before anyone has picked it, so the first tap on it picks it.
                      onPick={(picked) => change({ period: picked ?? (period ? null : charted) })}
                      onMore={showSpending}
                    />
                    {saysWhatFor(then) ? (
                      <Card>
                        <WhatFor list={then} most={3} onPick={showSpending} />
                      </Card>
                    ) : null}
                  </View>
                  <GivenTaken
                    when={period ? inPeriod(period, now) : "in all"}
                    given={{ paise: total.givenPaise, openPaise: total.givenOpenPaise, unusedPaise: total.givenUnusedPaise }}
                    taken={{ paise: total.takenPaise, openPaise: total.takenOpenPaise, unusedPaise: total.takenUnusedPaise }}
                    onPick={(kind) => {
                      feel.tick();
                      change({ kind: filter.kind === kind ? null : kind });
                    }}
                  />
                  <YouOwe friends={balances.friends} />
                </>
              )}
              {alone ? null : (
                <>
                  <Friends friends={balances.friends} />
                  <Groups groups={groups} />
                </>
              )}
              {fresh ? null : (
                <>
                  <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
                    Payments
                  </Text>
                  <Filters filter={filter} periods={bars.map((bar) => bar.period).reverse()} friends={people} onChange={change} />
                  {narrowed && shown.length ? (
                    <View style={styles.result}>
                      <Text style={{ flex: 1, fontSize: 15, color: colors.soft }}>
                        {[`${shown.length} ${shown.length === 1 ? "payment" : "payments"}`, found.givenPaise && `${roundRupees(found.givenPaise)} given`, found.takenPaise && `${roundRupees(found.takenPaise)} taken`].filter(Boolean).join(", ")}
                      </Text>
                      <Link label="Clear" onPress={() => change(all)} />
                    </View>
                  ) : (
                    <View style={{ height: 14 }} />
                  )}
                </>
              )}
            </>
          }
          ListEmptyComponent={
            fresh ? undefined : (
              <View style={styles.empty}>
                <Text style={{ fontSize: 17, lineHeight: 24, color: colors.soft }}>
                  {narrowed ? "Nothing matches." : `No payments ${period ? inPeriod(period, now) : "yet"}.`}
                </Text>
                <Link label={narrowed ? "Clear filters" : "Show all"} onPress={() => change(narrowed ? all : { period: null })} />
              </View>
            )
          }
        />
      </Pull>
    </Frame>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Press hitSlop={12} onPress={onPress}>
      <Text style={{ fontSize: 15, fontWeight: "600", color: colors.accent }}>{label}</Text>
    </Press>
  );
}

/** Marks everything still open between you and your friends in one payment as paid. */
async function settle(paymentId: string) {
  const { payer, shares } = await api.payment(paymentId);
  for (const share of shares) if (!share.settledAt && !share.claim?.group && share.claim?.by !== "you" && (payer.isMe || share.isMe)) await api.setSettled(share.id, true);
}

/** One payment. Swipe it left to mark it as paid, or to repay it. */
function Row({ entry, first, last, reload }: { entry: Activity; first: boolean; last: boolean; reload: () => Promise<void> }) {
  const router = useRouter();
  const colors = useColors();
  const aside = useRef<AsideMethods>(null);
  const { kind, title, paymentId } = entry;
  const given = kind === "given";
  const date = new Date(entry.paidAt);
  const paise = entry.friends.reduce((sum, friend) => sum + friend.amountPaise, 0);
  const open = entry.friends.reduce((sum, friend) => sum + (friend.settled ? 0 : friend.amountPaise), 0);
  /** Nobody says yet that this part is paid. */
  const unpaid = entry.friends.reduce((sum, friend) => sum + (friend.settled || friend.claimed ? 0 : friend.amountPaise), 0);
  const names = nameList(entry.friends.map((friend) => friend.name));
  const who = entry.loan ? (given ? `You lent ${names} money` : `${names} lent you money`) : entry.given ? (given ? `You gave ${names} money` : `${names} gave you money`) : given ? `You paid for ${names}` : `${names} paid for you`;
  const left = entry.friends.reduce((sum, friend) => sum + (friend.settled ? 0 : friend.amountPaise - (friend.cutPaise ?? 0)), 0);
  const status = (entry.given ? givenText : paidText)(paise, open, unpaid, left);

  const show = () => router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
  const repay = () => {
    aside.current?.close();
    show();
  };
  async function markPaid() {
    aside.current?.close();
    // Its page asks first, because nobody has to pay a share that is adjusted, or money that bills use up by themselves.
    if (entry.given || entry.friends.some((friend) => !friend.settled && friend.cutPaise)) return show();
    try {
      await settle(paymentId);
      feel.done();
    } catch (problem) {
      feel.wrong();
      tell("Could not mark it as paid", errorText(problem));
    }
    await reload();
  }

  return (
    <View style={[styles.group, first && styles.first, last && styles.last]}>
      <Aside
        ref={aside}
        buttons={[
          ...(given || !unpaid ? [] : [{ text: "Repay", label: `Repay ${title}`, strong: true, onPress: repay }]),
          ...(open ? [{ text: entry.given ? "Clear" : "Paid", label: entry.given ? `Clear ${title}` : `Mark ${title} as paid`, strong: given, onPress: markPaid }] : []),
        ]}
      >
        <Press
          accessibilityLabel={`${title}, ${date.getDate()} ${shortMonth(date)}. ${who}. ${roundRupees(paise)}, ${status}`}
          accessibilityActions={open ? [{ name: "paid", label: entry.given ? "Clear it" : "Mark as paid" }] : undefined}
          onAccessibilityAction={markPaid}
          onPress={show}
          style={[styles.row, { backgroundColor: colors.card }]}
        >
          <DateTile date={date} />
          <View style={styles.what}>
            <Text style={{ fontSize: 17, fontWeight: "500", color: colors.ink }} numberOfLines={1}>
              {title}
            </Text>
            <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }} numberOfLines={2}>
              {who}
            </Text>
          </View>
          <View style={styles.amount}>
            <Text style={{ fontSize: 17, fontWeight: "600", fontVariant: ["tabular-nums"], color: !open ? colors.soft : given ? colors.accent : colors.owe }}>{roundRupees(paise)}</Text>
            <Text style={{ fontSize: 13, color: colors.soft }}>{status}</Text>
          </View>
        </Press>
      </Aside>
      {last ? null : <View style={[styles.line, { backgroundColor: colors.line }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  charts: { gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  error: { paddingHorizontal: 20, paddingBottom: 12, fontSize: 15 },
  heading: { fontSize: 20, fontWeight: "700", paddingHorizontal: 20, paddingBottom: 12 },
  section: { fontSize: 15, fontWeight: "600", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  result: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 },
  empty: { paddingHorizontal: 20, paddingVertical: 12, gap: 12, alignItems: "flex-start" },
  group: { marginHorizontal: 16, borderLeftWidth: 1, borderRightWidth: 1, borderColor: "#FFFFFF", borderCurve: "continuous", overflow: "hidden", backgroundColor: "rgba(255, 253, 249, 0.78)" },
  first: { borderTopWidth: 1, borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  last: { borderBottomWidth: 1, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  line: { height: 1, marginLeft: 68 },
  row: { minHeight: 70, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 12, paddingRight: 18, paddingVertical: 11 },
  what: { flex: 1, gap: 2 },
  amount: { alignItems: "flex-end", gap: 2 },
});
