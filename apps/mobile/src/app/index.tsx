import { filterActivity, monthOf, spendingByMonth, sumActivity, type Activity, type ActivityFilter, type Balances, type Group } from "@slashit/core";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { SectionList, StyleSheet, View } from "react-native";
import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ADD_PAYMENT_SPACE, AddPayment } from "../components/add-payment";
import { DateTile } from "../components/date-tile";
import { FirstHome } from "../components/first-home";
import { Filters } from "../components/filters";
import { Groups } from "../components/groups";
import { HomeBar } from "../components/home-bar";
import { Friends, GivenTaken, Spending, YouOwe } from "../components/home-stats";
import { Press } from "../components/motion";
import { Pull } from "../components/pull";
import { Frame, Loading } from "../components/screen";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { useBarHeight } from "../components/title-bar";
import { api, errorText } from "../lib/api";
import { tell } from "../lib/dialogs";
import { givenText, monthName, nameList, paidText, roundRupees, shortMonth } from "../lib/format";
import { feel } from "../lib/haptics";
import { clearCode } from "../lib/pay";
import { hasSharedImage } from "../lib/incoming-share";
import { waitingLink } from "../lib/waiting-link";
import { useQuickSplits } from "../lib/quick-split";
import { useLoad } from "../lib/use-load";

const loadHome = () => Promise.all([api.activity(), api.balances(), api.groups()]);

export default function Home() {
  const router = useRouter();
  const { data, error, reload } = useLoad(loadHome);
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
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const barHeight = useBarHeight();
  const scrolled = useSharedValue(0);
  /** Nothing to count or filter yet. */
  const fresh = !activity.length;
  const alone = fresh && !balances.friends.length && !groups.length;
  // The page has its own large button then.
  const small = useSharedValue(fresh ? 1 : 0);
  const [filter, setFilter] = useState<ActivityFilter>(() => ({ month: monthOf(new Date()), kind: null, friend: null, settled: null }));
  const change = (part: Partial<ActivityFilter>) => setFilter((old) => ({ ...old, ...part }));

  const { month } = filter;
  const months = spendingByMonth(activity, new Date());
  const people = [...new Map(activity.flatMap((entry) => entry.friends.map((friend) => [friend.key, friend.name] as const)))].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  // The figures at the top follow the month. The other filters are for the list.
  const total = sumActivity(filterActivity(activity, { month, kind: null, friend: null, settled: null }));
  const shown = filterActivity(activity, filter);
  const found = sumActivity(shown);
  const narrowed = filter.kind !== null || filter.friend !== null || filter.settled !== null;
  const sections: { key: string; data: Activity[] }[] = [];
  for (const entry of shown) {
    const key = monthOf(new Date(entry.paidAt));
    if (sections.at(-1)?.key === key) sections.at(-1)!.data.push(entry);
    else sections.push({ key, data: [entry] });
  }
  const clear = { kind: null, friend: null, settled: null };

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
          renderSectionHeader={({ section }) => (month ? null : <Text style={[styles.section, { color: colors.soft }]}>{monthName(section.key)}</Text>)}
          stickySectionHeadersEnabled={false}
          onScroll={(event) => onScroll(event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          overScrollMode="never"
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: barHeight + 8, paddingBottom: insets.bottom + ADD_PAYMENT_SPACE }}
          ListHeaderComponent={
            <>
              {error ? <Text style={[styles.error, { color: colors.alert }]}>{error}</Text> : null}
              {fresh ? (
                <FirstHome alone={alone} />
              ) : (
                <>
                  <Spending months={months} month={month} spentPaise={total.spentPaise} onPick={(picked) => change({ month: picked })} />
                  <GivenTaken
                    given={{ paise: total.givenPaise, openPaise: total.givenOpenPaise }}
                    taken={{ paise: total.takenPaise, openPaise: total.takenOpenPaise }}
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
                  <Filters filter={filter} months={months.map((m) => m.month).reverse()} friends={people} onChange={change} />
                  {narrowed && shown.length ? (
                    <View style={styles.result}>
                      <Text style={{ flex: 1, fontSize: 15, color: colors.soft }}>
                        {[`${shown.length} ${shown.length === 1 ? "payment" : "payments"}`, found.givenPaise && `${roundRupees(found.givenPaise)} given`, found.takenPaise && `${roundRupees(found.takenPaise)} taken`].filter(Boolean).join(", ")}
                      </Text>
                      <Link label="Clear" onPress={() => change(clear)} />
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
                  {narrowed ? "Nothing matches." : `No payments in ${month ? monthName(month) : "any month"}.`}
                </Text>
                <Link label={narrowed ? "Clear filters" : "Show all months"} onPress={() => change(narrowed ? clear : { month: null })} />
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
  for (const share of shares) if (!share.settledAt && share.claim?.by !== "you" && (payer.isMe || share.isMe)) await api.setSettled(share.id, true);
}

/** One payment. Swipe it left to mark it as paid, or to repay it. */
function Row({ entry, first, last, reload }: { entry: Activity; first: boolean; last: boolean; reload: () => Promise<void> }) {
  const router = useRouter();
  const colors = useColors();
  const swipe = useRef<SwipeableMethods>(null);
  const { kind, title, paymentId } = entry;
  const given = kind === "given";
  const date = new Date(entry.paidAt);
  const paise = entry.friends.reduce((sum, friend) => sum + friend.amountPaise, 0);
  const open = entry.friends.reduce((sum, friend) => sum + (friend.settled ? 0 : friend.amountPaise), 0);
  /** Nobody says yet that this part is paid. */
  const unpaid = entry.friends.reduce((sum, friend) => sum + (friend.settled || friend.claimed ? 0 : friend.amountPaise), 0);
  const names = nameList(entry.friends.map((friend) => friend.name));
  const who = entry.given ? (given ? `You gave ${names} money` : `${names} gave you money`) : given ? `You paid for ${names}` : `${names} paid for you`;
  const left = entry.friends.reduce((sum, friend) => sum + (friend.settled ? 0 : friend.amountPaise - (friend.cutPaise ?? 0)), 0);
  const status = (entry.given ? givenText : paidText)(paise, open, unpaid, left);

  const show = () => router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
  const repay = () => {
    swipe.current?.close();
    show();
  };
  async function markPaid() {
    swipe.current?.close();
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
      <Swipeable
        ref={swipe}
        enabled={open > 0}
        friction={1.6}
        rightThreshold={44}
        overshootFriction={8}
        onSwipeableWillOpen={feel.tap}
        renderRightActions={() => (
          <View style={{ flexDirection: "row" }}>
            {given || !unpaid ? null : (
              <Press accessibilityLabel={`Repay ${title}`} onPress={repay} style={[styles.side, { backgroundColor: colors.brand }]}>
                <Text style={{ fontSize: 19, fontWeight: "700", color: colors.onAccent }}>Repay</Text>
              </Press>
            )}
            <Press accessibilityLabel={entry.given ? `Clear ${title}` : `Mark ${title} as paid`} onPress={markPaid} style={[styles.side, { backgroundColor: given ? colors.brand : colors.accentSoft }]}>
              <Text style={{ fontSize: 19, fontWeight: "700", color: given ? colors.onAccent : colors.ink }}>{entry.given ? "Clear" : "Paid"}</Text>
            </Press>
          </View>
        )}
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
      </Swipeable>
      {last ? null : <View style={[styles.line, { backgroundColor: colors.line }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  error: { paddingHorizontal: 20, paddingBottom: 12, fontSize: 15 },
  heading: { fontSize: 22, fontWeight: "700", paddingHorizontal: 20, paddingBottom: 12 },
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
  side: { width: 92, alignItems: "center", justifyContent: "center" },
});
