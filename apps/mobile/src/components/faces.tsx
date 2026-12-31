import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { fromLink } from "../lib/picture";
import { Text } from "./text";
import { useColors } from "./theme";

const MOST = 4;

export type Someone = { name: string; photo?: string | null; /** A colour around it, that stands for them somewhere else on the page. */ ring?: string };

/** Someone's picture, or their first letter as long as there is none to show. */
export function Face({ name, photo, ring, size, color, letter }: Someone & { size: number; /** Behind the letter. */ color?: string; letter?: string }) {
  const colors = useColors();
  const picture = photo ? fromLink(photo) : null;
  /** The picture that could be loaded. The letter goes away then, because a picture can be see-through. */
  const [loaded, setLoaded] = useState<string | null>(null);
  return (
    <View style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? colors.accentSoft }]}>
      {picture && picture.cacheKey === loaded ? null : (
        <Text maxFontSizeMultiplier={1.1} style={{ fontSize: size * 0.4, fontWeight: "700", color: letter ?? colors.ink }}>
          {[...name][0]?.toUpperCase()}
        </Text>
      )}
      {picture ? <Image source={picture} onLoad={() => setLoaded(picture.cacheKey)} contentFit="cover" cachePolicy="memory-disk" style={StyleSheet.absoluteFill} /> : null}
      {ring ? <View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 3, borderColor: ring }]} /> : null}
    </View>
  );
}

/** A few people, one over the other, and how many more there are. */
export function Faces({ people, total = people.length, size = 34, onOrange }: { people: Someone[]; /** How many people there are, when not all are named. */ total?: number; size?: number; onOrange?: boolean }) {
  const colors = useColors();
  const shown = people.slice(0, MOST);
  const more = total - shown.length;
  const edge = size / 17;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.faces}>
      {shown.map((person, i) => (
        <View key={i} style={{ padding: edge, marginLeft: i ? size * -0.26 : 0, borderRadius: size / 2, backgroundColor: colors.card }}>
          <Face name={person.name} photo={person.photo} size={size - 2 * edge} />
        </View>
      ))}
      {more > 0 ? <Text style={{ paddingLeft: 6, fontSize: Math.max(14, size * 0.3), color: onOrange ? colors.onAccent : colors.soft }}>+{more}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  faces: { flexDirection: "row", alignItems: "center" },
  face: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
