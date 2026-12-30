import { groupIcon, type GroupIcon } from "@slashit/core";
import { useRef, type ReactNode } from "react";
import { Image, Pressable, StyleSheet, View, type ImageRequireSource, type TextInputInstance } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { BOUNCE } from "./motion";
import { Text, TextInput } from "./text";
import { sheet, useColors } from "./theme";

/** Drawn for SlashIt and sliced like its coin. They come from assets/logo/groups. */
const ICONS: Record<GroupIcon, ImageRequireSource> = {
  coin: require("../../assets/images/groups/coin.png"),
  cake: require("../../assets/images/groups/cake.png"),
  ring: require("../../assets/images/groups/ring.png"),
  party: require("../../assets/images/groups/party.png"),
  beach: require("../../assets/images/groups/beach.png"),
  mountain: require("../../assets/images/groups/mountain.png"),
  home: require("../../assets/images/groups/home.png"),
  college: require("../../assets/images/groups/college.png"),
  work: require("../../assets/images/groups/work.png"),
  cricket: require("../../assets/images/groups/cricket.png"),
  football: require("../../assets/images/groups/football.png"),
  gym: require("../../assets/images/groups/gym.png"),
  film: require("../../assets/images/groups/film.png"),
  music: require("../../assets/images/groups/music.png"),
  game: require("../../assets/images/groups/game.png"),
  cup: require("../../assets/images/groups/cup.png"),
  food: require("../../assets/images/groups/food.png"),
  cart: require("../../assets/images/groups/cart.png"),
  car: require("../../assets/images/groups/car.png"),
  plane: require("../../assets/images/groups/plane.png"),
  people: require("../../assets/images/groups/people.png"),
};

/** A group's icon on an orange tile, like the app's own. It jumps when another icon takes its place. */
export function GroupBadge({ name, size, onOrange }: { name: string; size: number; onOrange?: boolean }) {
  const icon = groupIcon(name);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, { width: size, height: size, borderRadius: size * 0.32 }, onOrange ? styles.glass : styles.orange]}>
      <Animated.View key={icon} entering={ZoomIn.springify(BOUNCE.duration).dampingRatio(BOUNCE.dampingRatio)}>
        <Image source={ICONS[icon]} fadeDuration={0} style={{ width: size * 0.7, height: size * 0.7 }} />
      </Animated.View>
    </View>
  );
}

/** The orange panel at the top of a group, cut by the slash. */
export function GroupCover({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.cover, { backgroundColor: colors.brand }]}>
      <View style={styles.slash} />
      {children}
    </View>
  );
}

const IDEAS = ["Goa trip", "Flat", "Party", "Food", "Office"];

/** A group's name in large letters, with its icon above it, and a few names to start from. */
export function GroupName({ value, onChange, onDone, autoFocus, ideas }: { value: string; onChange: (name: string) => void; onDone: () => void; autoFocus?: boolean; ideas?: boolean }) {
  const colors = useColors();
  const input = useRef<TextInputInstance>(null);
  return (
    <View style={styles.form}>
      <GroupBadge name={value} size={112} />
      <Pressable accessible={false} onPress={() => input.current?.focus()} style={styles.field}>
        <TextInput
          ref={input}
          accessibilityLabel="Group name"
          value={value}
          onChangeText={onChange}
          onSubmitEditing={onDone}
          placeholder="Name it"
          // It would stand in the middle of the placeholder.
          caretHidden={!value}
          placeholderTextColor={colors.mine}
          selectionColor={colors.bar}
          cursorColor={colors.brand}
          autoFocus={autoFocus}
          autoCapitalize="sentences"
          maxLength={60}
          returnKeyType="done"
          style={[styles.name, { color: colors.ink }]}
        />
      </Pressable>
      {ideas ? (
        <View style={styles.ideas}>
          {IDEAS.map((idea) => (
            <Pressable key={idea} accessibilityRole="button" onPress={() => onChange(idea)} style={({ pressed }) => [sheet, styles.idea, (pressed || value === idea) && { backgroundColor: colors.accentSoft }]}>
              <GroupBadge name={idea} size={30} />
              <Text style={{ fontSize: 16, fontWeight: "600", color: colors.ink }}>{idea}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  orange: { backgroundImage: "linear-gradient(160deg, #FF9A45, #F4640F 55%, #DC4600)", boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.45), 0 4px 12px rgba(190, 70, 0, 0.22)" },
  glass: { backgroundColor: "rgba(255, 255, 255, 0.2)", boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.55)" },
  cover: { gap: 18, padding: 22, borderRadius: 32, borderCurve: "continuous", overflow: "hidden", boxShadow: "0 12px 28px rgba(200, 70, 0, 0.26)" },
  // The same slant as on Home and in the logo.
  slash: { position: "absolute", top: -60, bottom: -60, right: -70, width: 210, backgroundColor: "rgba(255, 255, 255, 0.13)", transform: [{ rotate: "20deg" }] },
  form: { alignItems: "center", gap: 14, paddingTop: 14 },
  field: { alignSelf: "stretch" },
  name: { minHeight: 56, padding: 0, fontSize: 36, fontWeight: "700", letterSpacing: -0.7, textAlign: "center" },
  ideas: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
  idea: { height: 46, flexDirection: "row", alignItems: "center", gap: 9, paddingLeft: 8, paddingRight: 16, borderRadius: 23 },
});
