import { StyleSheet, View } from "react-native";

type IconProps = { color: string };

export const Back = ({ color }: IconProps) => <View style={[styles.back, { borderColor: color }]} />;
export const Forward = ({ color }: IconProps) => <View style={[styles.forward, { borderColor: color }]} />;
export const Down = ({ color }: IconProps) => <View style={[styles.down, { borderColor: color }]} />;
export const Tick = ({ color }: IconProps) => <View style={[styles.tick, { borderColor: color }]} />;
export const Cross = ({ color }: IconProps) => (
  <View style={styles.box}>
    <View style={[styles.stroke, { backgroundColor: color, transform: [{ rotate: "45deg" }] }]} />
    <View style={[styles.stroke, { backgroundColor: color, transform: [{ rotate: "-45deg" }] }]} />
  </View>
);
export const Bell = ({ color }: IconProps) => (
  <View style={styles.bell}>
    <View style={[styles.dome, { borderColor: color }]} />
    <View style={[styles.brim, { backgroundColor: color }]} />
    <View style={[styles.clapper, { backgroundColor: color }]} />
  </View>
);
export const Camera = ({ color }: IconProps) => (
  <View style={styles.camera}>
    <View style={[styles.hump, { backgroundColor: color }]} />
    <View style={[styles.body, { borderColor: color }]}>
      <View style={[styles.lens, { borderColor: color }]} />
    </View>
  </View>
);
export const Picture = ({ color }: IconProps) => (
  <View style={[styles.picture, { borderColor: color }]}>
    <View style={[styles.sun, { backgroundColor: color }]} />
    <View style={[styles.hill, { backgroundColor: color }]} />
  </View>
);
export const Phone = ({ color }: IconProps) => (
  <View style={[styles.phone, { borderColor: color }]}>
    <View style={[styles.chin, { backgroundColor: color }]} />
  </View>
);
/** Winter. */
export const Snowflake = ({ color }: IconProps) => (
  <View style={styles.flake}>
    {[0, 60, 120].map((turn) => (
      <View key={turn} style={[styles.ray, { backgroundColor: color, transform: [{ rotate: `${turn}deg` }] }]} />
    ))}
    <View style={[styles.core, { borderColor: color }]} />
  </View>
);
/** What happened before. */
export const Clock = ({ color }: IconProps) => (
  <View style={[styles.clock, { borderColor: color }]}>
    <View style={[styles.minutes, { backgroundColor: color }]} />
    <View style={[styles.hours, { backgroundColor: color }]} />
  </View>
);
/** Something to say to a friend. */
export const Bubble = ({ color }: IconProps) => (
  <View style={styles.bubble}>
    <View style={[styles.speech, { borderColor: color }]} />
    <View style={[styles.tail, { borderTopColor: color }]} />
  </View>
);
export const Pen = ({ color }: IconProps) => (
  <View style={styles.pen}>
    <View style={[styles.shaft, { borderColor: color }]} />
    <View style={[styles.nib, { borderTopColor: color }]} />
  </View>
);
export const Bin = ({ color }: IconProps) => (
  <View style={styles.bin}>
    <View style={[styles.grip, { backgroundColor: color }]} />
    <View style={[styles.lid, { backgroundColor: color }]} />
    <View style={[styles.can, { borderColor: color }]} />
  </View>
);
export const Person = ({ color }: IconProps) => (
  <View style={styles.person}>
    <View style={[styles.head, { borderColor: color }]} />
    <View style={[styles.shoulders, { borderColor: color }]} />
  </View>
);
export const Search = ({ color }: IconProps) => (
  <View style={styles.search}>
    <View style={[styles.ring, { borderColor: color }]} />
    <View style={[styles.handle, { backgroundColor: color }]} />
  </View>
);
export const Turn = ({ color }: IconProps) => (
  <View style={styles.turn}>
    <View style={[styles.arc, { borderColor: color, borderRightColor: "transparent" }]} />
    <View style={[styles.tip, { borderLeftColor: color }]} />
  </View>
);

const styles = StyleSheet.create({
  flake: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  ray: { position: "absolute", width: 2.4, height: 22, borderRadius: 1.2 },
  core: { width: 11, height: 11, borderWidth: 2, borderRadius: 2.5, transform: [{ rotate: "45deg" }] },
  back: { width: 11, height: 11, marginLeft: 4, borderLeftWidth: 2.5, borderBottomWidth: 2.5, borderRadius: 1, transform: [{ rotate: "45deg" }] },
  forward: { width: 8, height: 8, borderRightWidth: 2, borderTopWidth: 2, borderRadius: 1, transform: [{ rotate: "45deg" }] },
  down: { width: 7, height: 7, marginTop: -4, borderRightWidth: 1.8, borderBottomWidth: 1.8, transform: [{ rotate: "45deg" }] },
  tick: { width: 7, height: 13, marginTop: -4, borderRightWidth: 2.4, borderBottomWidth: 2.4, transform: [{ rotate: "45deg" }] },
  box: { width: 18, height: 18, alignItems: "center", justifyContent: "center" },
  stroke: { position: "absolute", width: 17, height: 2.5, borderRadius: 1.25 },
  bell: { width: 20, height: 21, alignItems: "center" },
  dome: { width: 14, height: 14, borderWidth: 2.2, borderBottomWidth: 0, borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  brim: { width: 19, height: 2.4, borderRadius: 1.2 },
  camera: { width: 24, height: 20, alignItems: "center" },
  hump: { width: 9, height: 3, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  body: { width: 24, height: 17, borderWidth: 2.2, borderRadius: 5, alignItems: "center", justifyContent: "center" },
  lens: { width: 8, height: 8, borderWidth: 2, borderRadius: 4 },
  picture: { width: 23, height: 21, borderWidth: 2.2, borderRadius: 5, overflow: "hidden" },
  sun: { position: "absolute", top: 3, left: 3, width: 4.5, height: 4.5, borderRadius: 2.25 },
  hill: { position: "absolute", bottom: -9, right: 1, width: 14, height: 14, borderRadius: 2, transform: [{ rotate: "45deg" }] },
  phone: { width: 15, height: 23, borderWidth: 2.2, borderRadius: 4, alignItems: "center", justifyContent: "flex-end", paddingBottom: 2 },
  chin: { width: 5, height: 2, borderRadius: 1 },
  clock: { width: 22, height: 22, borderWidth: 2.2, borderRadius: 11 },
  minutes: { position: "absolute", left: 7.7, top: 3.4, width: 2.2, height: 7, borderRadius: 1.1 },
  hours: { position: "absolute", left: 7.7, top: 8.2, width: 6, height: 2.2, borderRadius: 1.1 },
  bubble: { width: 23, height: 21 },
  speech: { width: 23, height: 16, borderWidth: 2.2, borderRadius: 6 },
  tail: { position: "absolute", left: 5, top: 15, borderTopWidth: 6, borderRightWidth: 7, borderRightColor: "transparent" },
  pen: { width: 9, height: 24, alignItems: "center", transform: [{ rotate: "45deg" }] },
  shaft: { width: 9, height: 16, borderWidth: 2.2, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  nib: { borderTopWidth: 6, borderLeftWidth: 4.5, borderRightWidth: 4.5, borderLeftColor: "transparent", borderRightColor: "transparent" },
  bin: { width: 20, height: 21, alignItems: "center" },
  grip: { width: 7, height: 2.2, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  lid: { width: 19, height: 2.4, borderRadius: 1.2 },
  can: { width: 14, height: 14.5, marginTop: 1.6, borderWidth: 2.2, borderTopWidth: 0, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  person: { width: 20, height: 21, alignItems: "center", gap: 2 },
  head: { width: 10, height: 10, borderWidth: 2.2, borderRadius: 5 },
  shoulders: { width: 19, height: 9, borderWidth: 2.2, borderBottomWidth: 0, borderTopLeftRadius: 9.5, borderTopRightRadius: 9.5 },
  search: { width: 22, height: 22 },
  ring: { width: 16, height: 16, borderWidth: 2.4, borderRadius: 8 },
  handle: { position: "absolute", left: 12.5, top: 15.5, width: 8, height: 2.6, borderRadius: 1.3, transform: [{ rotate: "45deg" }] },
  turn: { width: 22, height: 22 },
  arc: { position: "absolute", inset: 1, borderWidth: 2.4, borderRadius: 10, transform: [{ rotate: "-20deg" }] },
  tip: { position: "absolute", top: 1, right: -1, borderLeftWidth: 8, borderTopWidth: 5, borderBottomWidth: 5, borderTopColor: "transparent", borderBottomColor: "transparent", transform: [{ rotate: "80deg" }] },
  clapper: { width: 6, height: 3, marginTop: 1.6, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
});
