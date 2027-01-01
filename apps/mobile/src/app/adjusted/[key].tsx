import { formatRupees, type FriendDetail } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Action } from "../../components/action";
import { Card, ListRow } from "../../components/card";
import { Loading, Page } from "../../components/screen";
import { Text } from "../../components/text";
import { useColors } from "../../components/theme";
import { onlyGivenIn, partsOf, placesOf, sidesOf, standing } from "../../lib/adjusted";
import { api } from "../../lib/api";
import { signed } from "../../lib/history";
import { useLoad } from "../../lib/use-load";

/** Why someone who owes you ₹783 in a group may have nothing to pay: what you owe each other is adjusted, wherever it comes from. */
export default function AdjustedScreen() {
  const { key, from } = useLocalSearchParams<{ key: string; from?: string }>();
  const { data, error, reload } = useLoad(() => api.friend(key), key);
  return data ? <Sum friend={data} fromFriend={from === "friend"} /> : <Loading error={error} retry={reload} />;
}

function Sum({ friend: { key, name, items: all, onlyGiven: given }, fromFriend }: { friend: FriendDetail; fromFriend: boolean }) {
  const router = useRouter();
  const colors = useColors();
  const { main: items, apart } = partsOf(all);
  const onlyGiven = apart.length ? onlyGivenIn(items) : given;
  const { owed, owe, adjustedPaise, leftPaise } = sidesOf(items);
  const places = placesOf(items);
  const tint = (paise: number) => (paise > 0 ? colors.accent : paise < 0 ? colors.owe : colors.soft);
  const count = (many: number) => (many === 1 ? "1 payment" : `${many} payments`);
  const result = leftPaise ? standing(name, leftPaise, onlyGiven) : "Nothing left to pay";
  return (
    <Page title="How it adds up" footer={fromFriend ? null : <Action label={`Open ${name}`} onPress={() => router.push({ pathname: "/friend/[key]", params: { key } })} />}>
      <View accessible style={styles.header}>
        <Text style={{ fontSize: 17, color: colors.soft }}>{result}</Text>
        {leftPaise ? <Text style={[styles.figure, { color: leftPaise > 0 ? colors.brand : colors.owe }]}>{formatRupees(Math.abs(leftPaise))}</Text> : null}
        {adjustedPaise ? <Text style={styles.why}>{`You and ${name} owe each other. ${formatRupees(adjustedPaise)} is the same on both sides, so nobody pays it.`}</Text> : null}
      </View>
      <Card title="In all" help={apart.length ? `Without ${apart.length === 1 ? "the loan that bills don't" : "the loans that bills don't"} change.` : null}>
        <ListRow title={`${name} spent for you`} text={count(owe.count)} value={formatRupees(owe.paise)} valueColor={tint(-owe.paise)} />
        <ListRow title={`${name} owes you`} text={count(owed.count)} value={formatRupees(owed.paise)} valueColor={tint(owed.paise)} />
        <ListRow title="Adjusted" text="Taken off both sides" value={formatRupees(adjustedPaise)} valueColor={colors.soft} />
        <ListRow title={result} value={formatRupees(Math.abs(leftPaise))} valueColor={tint(leftPaise)} />
      </Card>
      {places.length > 1 ? (
        <Card title="Where" help="Groups are cleared first.">
          {places.map((place) => (
            <ListRow
              key={place.groupId ?? place.name ?? ""}
              title={place.name ?? "Not in a group"}
              text={place.netPaise > 0 ? `${name} owes you ${formatRupees(place.netPaise)}` : place.netPaise ? `You owe ${name} ${formatRupees(-place.netPaise)}` : "Even"}
              value={place.leftPaise ? signed(place.leftPaise) : formatRupees(0)}
              valueColor={tint(place.leftPaise)}
              state="left"
              onPress={place.groupId ? () => router.push({ pathname: "/group/[id]", params: { id: place.groupId! } }) : undefined}
            />
          ))}
        </Card>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: 2, paddingVertical: 8 },
  figure: { fontSize: 50, lineHeight: 60, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1 },
  why: { marginTop: 6, paddingHorizontal: 12, fontSize: 16, lineHeight: 23, textAlign: "center" },
});
