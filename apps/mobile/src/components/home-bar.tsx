import { useRouter } from "expo-router";
import { Image, StyleSheet, View, type ImageStyle, type StyleProp } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNotices } from "../lib/notices";
import { useWinter } from "../lib/season";
import { useMe } from "../lib/session";
import { Face } from "./faces";
import { Glass } from "./glass";
import { Bell } from "./icons";
import { ROUND, RoundButton } from "./round-button";
import { Text } from "./text";
import { useColors } from "./theme";
import { barStyles } from "./title-bar";
import { WordsButton } from "./words";

const MARK = require("../../assets/images/mark.png");
const SNOWY = require("../../assets/images/winter/mark.png");
/** The logo, with snow on it in winter. */
export const Mark = ({ style }: { style: StyleProp<ImageStyle> }) => <Image source={useWinter() ? SNOWY : MARK} fadeDuration={0} style={style} />;

/** Home's bar: the logo on the left, and what the words mean, what is new and you on the right. */
export function HomeBar() {
  const router = useRouter();
  const colors = useColors();
  const { name, photo } = useMe();
  const { top } = useSafeAreaInsets();
  const { data } = useNotices();
  const count = data?.list.filter((notice) => !notice.seen).length ?? 0;
  return (
    <View pointerEvents="box-none" style={[barStyles.bar, { top }]}>
      <Glass style={styles.logo}>
        <Mark style={styles.mark} />
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.name, { color: colors.ink }]}>
          SlashIt
        </Text>
      </Glass>
      <View style={styles.right}>
        <WordsButton />
        <View>
          <RoundButton label={count ? `Notifications, ${count} new` : "Notifications"} onPress={() => router.push("/notices")}>
            <Bell color={colors.accent} />
          </RoundButton>
          {count ? (
            <View pointerEvents="none" style={[styles.count, { backgroundColor: colors.brand }]}>
              <Text maxFontSizeMultiplier={1} style={{ fontSize: 12, fontWeight: "700", color: colors.onAccent }}>
                {count > 9 ? "9+" : count}
              </Text>
            </View>
          ) : null}
        </View>
        <RoundButton label="Settings" onPress={() => router.push("/settings")}>
          {photo ? <Face name={name} photo={photo} size={ROUND - 8} /> : <Text style={{ fontSize: 18, fontWeight: "700", color: colors.accent }}>{[...name][0]?.toUpperCase()}</Text>}
        </RoundButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  logo: { flexShrink: 1, height: ROUND, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 7, paddingRight: 18, borderRadius: ROUND / 2 },
  right: { flexDirection: "row", gap: 8 },
  count: { position: "absolute", top: -3, right: -3, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  mark: { width: 36, height: 36 },
  name: { flexShrink: 1, fontSize: 22, fontWeight: "800", letterSpacing: -0.5 },
});
