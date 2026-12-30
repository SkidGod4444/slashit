import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { feel } from "../lib/haptics";
import { GroupBadge } from "./group-look";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

type IdeasProps = { ideas: string[]; value: string; /** In one row that can be moved sideways. */ oneRow?: boolean; onPick: (idea: string) => void };

/** Names to tap instead of typing one, each with its icon. */
export function Ideas({ ideas, value, oneRow, onPick }: IdeasProps) {
  const colors = useColors();
  const chips = ideas.map((idea) => (
    <Pressable
      key={idea}
      accessibilityRole="button"
      accessibilityState={{ selected: value === idea }}
      onPress={() => {
        feel.tick();
        onPick(idea);
      }}
      style={({ pressed }) => [sheet, styles.idea, (pressed || value === idea) && { backgroundColor: colors.accentSoft }]}
    >
      <GroupBadge name={idea} size={30} />
      <Text style={{ fontSize: 16, fontWeight: "600", color: colors.ink }}>{idea}</Text>
    </Pressable>
  ));
  if (!oneRow) return <View style={styles.wrapped}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.wide} contentContainerStyle={styles.row}>
      {chips}
    </ScrollView>
  );
}

const SHADOW = 24;

const styles = StyleSheet.create({
  wrapped: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
  // It goes on to the edges of the screen, past the sides of the page.
  // The room below is for the shadows, which it would cut off.
  wide: { marginHorizontal: -16, marginBottom: -SHADOW },
  row: { gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: SHADOW },
  idea: { height: 46, flexDirection: "row", alignItems: "center", gap: 9, paddingLeft: 8, paddingRight: 16, borderRadius: 23 },
});
