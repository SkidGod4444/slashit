import { groupIcon, type GroupIcon } from "@slashit/core";
import type { ReactNode } from "react";
import { Image, StyleSheet, View, type ImageRequireSource } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { BOUNCE } from "./motion";
import { SnowCap } from "./snow-cap";
import { useColors } from "./theme";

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
  health: require("../../assets/images/groups/health.png"),
  people: require("../../assets/images/groups/people.png"),
};

/** A group's icon on an orange tile, like the app's own. It jumps when another icon takes its place. */
export const GroupBadge = ({ name, ...look }: { name: string; size: number; onOrange?: boolean }) => <IconBadge icon={groupIcon(name)} {...look} />;

/** In front of the words of a row. */
export const ROW_BADGE = 40;
/** Above the words of a page that is only a message. */
export const PAGE_BADGE = 84;

/** `still` is for the rows of a long list: it does not jump, and has no shadow to draw. */
export function IconBadge({ icon, size, onOrange, still, onReady }: { icon: GroupIcon; size: number; onOrange?: boolean; still?: boolean; /** The icon is there, so a picture can be taken. */ onReady?: () => void }) {
  const picture = <Image source={ICONS[icon]} fadeDuration={0} onLoadEnd={onReady} style={{ width: size * 0.7, height: size * 0.7 }} />;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, { width: size, height: size, borderRadius: size * 0.32 }, onOrange ? styles.glass : still ? styles.flat : styles.orange]}>
      {still ? (
        picture
      ) : (
        <Animated.View key={icon} entering={ZoomIn.springify(BOUNCE.duration).dampingRatio(BOUNCE.dampingRatio)}>
          {picture}
        </Animated.View>
      )}
    </View>
  );
}

/** What buttons and the cards of a friend show, drawn in the same way. They come from assets/logo/buttons. */
const STARTS = {
  friend: require("../../assets/images/buttons/friend.png"),
  ticket: require("../../assets/images/buttons/ticket.png"),
  swap: require("../../assets/images/buttons/swap.png"),
  people: ICONS.people,
  cart: ICONS.cart,
  coin: ICONS.coin,
} satisfies Record<string, ImageRequireSource>;
export type Start = keyof typeof STARTS;
export const StartBadge = ({ icon, size, onOrange }: { icon: Start; size: number; onOrange?: boolean }) => (
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, onOrange ? styles.glass : styles.orange, { width: size, height: size, borderRadius: size * 0.32 }]}>
    <Image source={STARTS[icon]} fadeDuration={0} style={{ width: size * 0.74, height: size * 0.74 }} />
  </View>
);

/** One of the line icons on the same tile, where there is no drawing. */
export const LineBadge = ({ size, alert, children }: { size: number; /** It takes something away. */ alert?: boolean; /** In white. */ children: ReactNode }) => (
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.badge, alert ? styles.alert : styles.orange, { width: size, height: size, borderRadius: size * 0.32 }]}>
    <View style={{ transform: [{ scale: size / ROW_BADGE }] }}>{children}</View>
  </View>
);

/** The panel at the top of a page, cut by the slash. It is orange, and dark when the sum on it is what you owe, as with the amounts and friends on Home. */
export function GroupCover({ owe, children }: { owe?: boolean; children: ReactNode }) {
  const colors = useColors();
  return (
    <View>
      <View style={[styles.cover, { backgroundColor: owe ? colors.owe : colors.brand }, owe && styles.dark]}>
        <View style={styles.slash} />
        {children}
      </View>
      <SnowCap radius={32} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  orange: { backgroundImage: "linear-gradient(160deg, #FF9A45, #F4640F 55%, #DC4600)", boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.45), 0 4px 12px rgba(190, 70, 0, 0.22)" },
  alert: { backgroundImage: "linear-gradient(160deg, #D9574E, #B3261E 60%, #971B14)" },
  flat: { backgroundImage: "linear-gradient(160deg, #FF9A45, #F4640F 55%, #DC4600)" },
  glass: { backgroundColor: "rgba(255, 255, 255, 0.2)", boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.55)" },
  cover: { gap: 18, padding: 22, borderRadius: 32, borderCurve: "continuous", overflow: "hidden", boxShadow: "0 12px 28px rgba(200, 70, 0, 0.26)" },
  dark: { boxShadow: "0 12px 28px rgba(60, 30, 10, 0.26)" },
  // The same slant as on Home and in the logo.
  slash: { position: "absolute", top: -60, bottom: -60, right: -70, width: 210, backgroundColor: "rgba(255, 255, 255, 0.13)", transform: [{ rotate: "20deg" }] },
});
