import { useRouter } from "expo-router";
import { Image, StyleSheet, View } from "react-native";
import { usePictureStart, useTypedStart } from "./add-payment";
import { GroupCover, StartBadge, type Start } from "./group-look";
import { Press } from "./motion";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

const HALVES = [require("../../assets/images/opening/half-top.png"), require("../../assets/images/opening/half-bottom.png")];

/** The top of Home until there is a payment. The figures and filters have nothing to say before that. */
export function FirstHome({ alone }: { /** No friends and no groups yet, so their lists are not on the page either. */ alone: boolean }) {
  const router = useRouter();
  const colors = useColors();
  const { reading, fromScreenshot } = usePictureStart();
  const typeIn = useTypedStart();
  return (
    <View style={styles.page}>
      <Press accessibilityLabel="Pick a screenshot to split your first bill" disabled={reading} onPress={fromScreenshot}>
        <GroupCover>
          <View style={styles.coin}>
            {HALVES.map((half, i) => (
              <Image key={i} source={half} fadeDuration={0} style={styles.half} />
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={styles.title}>Split your first bill</Text>
            <Text style={styles.text}>Share a UPI screenshot to SlashIt. It does the maths.</Text>
          </View>
          <View style={styles.button}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.accent }}>{reading ? "Reading picture" : "Pick a screenshot"}</Text>
          </View>
        </GroupCover>
      </Press>
      <Press hitSlop={8} disabled={reading} onPress={typeIn} style={styles.link}>
        <Text style={{ fontSize: 17, fontWeight: "700", color: colors.accent }}>No screenshot? Type the amount</Text>
      </Press>
      {alone ? (
        <>
          <View style={styles.tiles}>
            <Tile icon="friend" label="Add a friend" onPress={() => router.push("/add-friend")} />
            <Tile icon="people" label="Make a group" onPress={() => router.push("/new-group")} />
          </View>
          <Press hitSlop={8} onPress={() => router.push("/join")} style={styles.link}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: colors.accent }}>Got a group code?</Text>
          </Press>
        </>
      ) : null}
    </View>
  );
}

function Tile({ icon, label, onPress }: { icon: Start; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1 }}>
      <Press onPress={onPress} style={[sheet, styles.tile]}>
        <StartBadge icon={icon} size={56} />
        <Text style={{ fontSize: 17, fontWeight: "700", color: colors.ink }}>{label}</Text>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, paddingHorizontal: 16, paddingBottom: 26 },
  coin: { alignSelf: "center", width: 170, height: 170 },
  half: { position: "absolute", width: 170, height: 170 },
  title: { fontSize: 32, lineHeight: 37, fontWeight: "700", letterSpacing: -0.6, color: "#FFFFFF" },
  text: { fontSize: 17, lineHeight: 24, color: "#FFFFFF" },
  button: { height: 56, alignItems: "center", justifyContent: "center", borderRadius: 28, backgroundColor: "#FFFDF9" },
  tiles: { flexDirection: "row", gap: 12 },
  tile: { gap: 14, padding: 18, borderRadius: 28 },
  link: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
});
