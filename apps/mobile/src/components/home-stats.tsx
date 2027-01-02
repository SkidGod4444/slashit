import type { Friend } from "@slashit/core";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { owesOf } from "../lib/adjusted";
import { roundRupees } from "../lib/format";
import { canAsk } from "../lib/loans";
import { pickFriend } from "./app-sheet";
import { Card, ListRow } from "./card";
import { Face } from "./faces";
import { StartBadge } from "./group-look";
import { Press } from "./motion";
import { StartButton } from "./small-button";
import { SnowCap } from "./snow-cap";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const SIDE = 20;
type Side = { paise: number; openPaise: number; /** Money given, and not a bill, that no bill has used up yet. */ unusedPaise: number };
const restOf = ({ paise, openPaise, unusedPaise }: Side) => (openPaise ? `${roundRupees(openPaise)} unpaid` : unusedPaise ? `${roundRupees(unusedPaise)} not used` : paise ? "All paid" : "Nothing yet");

/** Money given to friends and taken from them, in one panel cut by the slash. Tapping a side lists only those payments. `when` is the time that they are from, such as "in December". */
export function GivenTaken({ when, given, taken, onPick }: { when: string; given: Side; taken: Side; onPick: (kind: "given" | "taken") => void }) {
  const colors = useColors();
  // Both figures share one size, small enough for the longer one.
  const longest = Math.max(roundRupees(given.paise).length, roundRupees(taken.paise).length);
  const size = longest <= 7 ? 27 : longest <= 9 ? 19 : 16;
  return (
    <View style={styles.block}>
      <View style={styles.side}>
        <View style={[sheet, styles.panel]}>
          <View style={styles.cut}>
            <View style={[styles.half, { backgroundColor: colors.accentSoft }]} />
            <View style={styles.half} />
          </View>
          <Total label={`Given ${when}`} size={size} paise={given.paise} rest={restOf(given)} onPress={() => onPick("given")} />
          <Total label={`Taken ${when}`} size={size} paise={taken.paise} rest={restOf(taken)} onPress={() => onPick("taken")} second />
        </View>
        <SnowCap radius={30} />
      </View>
    </View>
  );
}

function Total({ label, size, paise, rest, onPress, second }: { label: string; size: number; paise: number; rest: string; onPress: () => void; second?: boolean }) {
  const colors = useColors();
  return (
    <Press accessibilityLabel={`${label}, ${roundRupees(paise)}. ${rest}`} onPress={onPress} style={[styles.total, second && styles.second]}>
      <Text style={{ fontSize: 14, color: colors.ink }} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Text>
      <Text style={[styles.amount, { color: colors.ink, fontSize: size }]} numberOfLines={1} adjustsFontSizeToFit>
        {roundRupees(paise)}
      </Text>
      <Text style={{ fontSize: 14, color: colors.ink }}>{rest}</Text>
    </Press>
  );
}

/** Everyone you have to pay back today, and the way to do it. */
export function YouOwe({ friends }: { friends: Friend[] }) {
  const router = useRouter();
  const colors = useColors();
  // Money that a friend gave you waits for the next bill, so there is nothing to repay.
  const owed = friends.flatMap((friend) => {
    const { owePaise } = owesOf(friend);
    return !friend.onlyGiven && (owePaise || (friend.restPaise === 0 && friend.netPaise < 0)) ? [{ friend, owePaise }] : [];
  });
  if (!owed.length) return null;
  return (
    <View style={styles.owed}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink, paddingHorizontal: SIDE - 16 }]}>
        You owe
      </Text>
      <Card>
        {owed.map(({ friend, owePaise }) => (
          <ListRow key={friend.key} title={friend.name} face={friend} text={owePaise ? roundRupees(owePaise) : `${roundRupees(-friend.netPaise)}, not confirmed yet`} button={owePaise ? "Repay" : undefined} onPress={() => router.push({ pathname: "/friend/[key]", params: { key: friend.key } })} />
        ))}
      </Card>
    </View>
  );
}

/** Everyone on your list and where you stand today, whatever month is picked, and the ways to add one more and to ask one for money. */
export function Friends({ friends }: { friends: Friend[] }) {
  const router = useRouter();
  const colors = useColors();
  const look = (paise: number, met: boolean, onlyGiven = false) =>
    paise > 0
      ? { text: `${onlyGiven ? "has your" : "owes"} ${roundRupees(paise)}`, color: colors.accent, face: colors.accentSoft, letter: colors.ink }
      : paise < 0
        ? { text: `you ${onlyGiven ? "have" : "owe"} ${roundRupees(-paise)}`, color: colors.owe, face: colors.ink, letter: colors.background }
        : { text: met ? "settled" : "no splits yet", color: colors.soft, face: colors.line, letter: colors.soft };
  const lenders = canAsk(friends);
  async function borrow() {
    const friend = lenders.length === 1 ? lenders[0]! : await pickFriend("Borrow from", lenders);
    if (friend) router.push({ pathname: "/borrow/[key]", params: { key: friend.key, from: "home" } });
  }
  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.heading, { flex: 1, color: colors.ink }]}>
          Friends
        </Text>
        <StartButton icon="friend" label="Add friend" onPress={() => router.push("/add-friend")} />
      </View>
      {friends.length ? null : <Text style={[styles.none, { color: colors.soft }]}>Find them by name or username.</Text>}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.friends}>
        {lenders.length ? (
          <Press accessibilityLabel="Borrow money from a friend" onPress={borrow} style={styles.friend}>
            <View style={styles.face}>
              <StartBadge icon="coin" size={54} />
            </View>
            <Text style={[styles.name, { color: colors.ink }]}>Borrow</Text>
            <Text style={{ fontSize: 13, color: colors.soft }}>from a friend</Text>
          </Press>
        ) : null}
        {friends.map((friend) => {
          const { key, name, photo, netPaise, onlyGiven, lastPaidAt } = friend;
          // With a loan that stays apart, both can owe each other. What you owe comes first.
          const { owePaise, owedPaise } = owesOf(friend);
          const { text: balance, color, face, letter } = look(-owePaise || owedPaise, lastPaidAt !== null, onlyGiven);
          const text = !owePaise && !owedPaise && netPaise ? "waiting" : balance;
          return (
            <Press key={key} accessibilityLabel={`${name}, ${text}`} onPress={() => router.push({ pathname: "/friend/[key]", params: { key } })} style={styles.friend}>
              <View style={styles.face}>
                <Face name={name} photo={photo} size={54} color={face} letter={letter} />
              </View>
              <Text style={[styles.name, { color: colors.ink }]} numberOfLines={1}>
                {name}
              </Text>
              <Text style={{ fontSize: 13, color }} numberOfLines={1}>
                {text}
              </Text>
            </Press>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12, paddingBottom: 26 },
  owed: { gap: 12, paddingHorizontal: 16, paddingBottom: 26 },
  head: { flexDirection: "row", alignItems: "center", paddingLeft: SIDE, paddingRight: 16 },
  heading: { fontSize: 20, fontWeight: "700" },
  none: { paddingHorizontal: SIDE, fontSize: 15, lineHeight: 21 },
  side: { marginHorizontal: 16 },
  panel: { flexDirection: "row", borderRadius: 30, overflow: "hidden" },
  // Wider than the panel, so that the slant shows only in the middle.
  cut: { ...StyleSheet.absoluteFill, flexDirection: "row", gap: 5, marginHorizontal: -24 },
  half: { flex: 1, transform: [{ skewX: "-20deg" }] },
  total: { flex: 1, gap: 2, paddingVertical: 18, paddingLeft: 20, paddingRight: 16 },
  second: { paddingLeft: 24, paddingRight: 10 },
  amount: { lineHeight: 34, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.5 },
  friends: { paddingHorizontal: SIDE - 6, gap: 2 },
  // As wide as the amount needs, so that a figure is never cut short. Long names are.
  friend: { minWidth: 92, paddingHorizontal: 7, alignItems: "center", gap: 3 },
  name: { maxWidth: 110, fontSize: 15, fontWeight: "600" },
  face: { marginBottom: 3 },
});
