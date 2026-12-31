import type { Group } from "@slashit/core";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { roundRupees } from "../lib/format";
import { Faces } from "./faces";
import { GroupBadge } from "./group-look";
import { Press } from "./motion";
import { StartButton } from "./small-button";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

/** The groups you are in, and the two ways to get into one more. */
export function Groups({ groups }: { groups: Group[] }) {
  const router = useRouter();
  const colors = useColors();
  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
          Groups
        </Text>
        <StartButton icon="ticket" label="Join" name="Join a group with a code" onPress={() => router.push("/join")} />
        <StartButton icon="people" label="New group" onPress={() => router.push("/new-group")} />
      </View>
      {groups.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.cards}>
          {groups.map((group) => (
            <GroupCard key={group.id} group={group} onPress={() => router.push({ pathname: "/group/[id]", params: { id: group.id } })} />
          ))}
        </ScrollView>
      ) : (
        <Text style={[styles.none, { color: colors.soft }]}>For a trip, or your flat.</Text>
      )}
    </View>
  );
}

function GroupCard({ group: { name, members, netPaise: all, leftPaise: netPaise = all }, onPress }: { group: Group; onPress: () => void }) {
  const colors = useColors();
  const others = members.filter((member) => !member.isMe);
  const state = netPaise > 0 ? `you get ${roundRupees(netPaise)}` : netPaise < 0 ? `you owe ${roundRupees(-netPaise)}` : others.length ? "settled" : "only you so far";
  return (
    <Press accessibilityLabel={`${name}, ${members.length} ${members.length === 1 ? "person" : "people"}, ${state}`} onPress={onPress} style={[sheet, styles.card]}>
      <View style={styles.top}>
        <GroupBadge name={name} size={52} />
        <Faces people={others.slice(0, 2)} total={others.length} size={30} />
      </View>
      <Text numberOfLines={1} style={{ fontSize: 18, fontWeight: "700", color: colors.ink }}>
        {name}
      </Text>
      <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: netPaise ? "600" : "400", color: netPaise > 0 ? colors.accent : netPaise < 0 ? colors.owe : colors.soft }}>
        {state}
      </Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12, paddingBottom: 26 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 20, paddingRight: 16 },
  heading: { flex: 1, fontSize: 20, fontWeight: "700" },
  none: { paddingHorizontal: 20, fontSize: 15, lineHeight: 21 },
  // Room for the shadow under each card, which a scrolling row would otherwise cut off.
  scroll: { marginTop: -8, marginBottom: -20 },
  cards: { gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },
  card: { width: 178, gap: 3, padding: 16, borderRadius: 26 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 9 },
});
