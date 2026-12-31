import type { Me } from "@slashit/core";
import { StyleSheet, View } from "react-native";
import { api } from "../lib/api";
import { removeCopy } from "../lib/files";
import { feel } from "../lib/haptics";
import { pickPicture } from "../lib/pick";
import { useMe, useSession } from "../lib/session";
import { useAction } from "../lib/use-action";
import { cropPhoto } from "./cropper";
import { Face } from "./faces";
import { Press } from "./motion";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { useColors } from "./theme";

const SIZE = 104;

/** Your own picture. A new one is saved at once, without waiting for the rest of the page. */
export function PhotoPicker({ name }: { /** As it is being typed. */ name: string }) {
  const colors = useColors();
  const { photo } = useMe();
  const { setMe } = useSession();
  const { busy, error, run } = useAction();

  const save = (change: () => Promise<Me>) =>
    run(async () => {
      await setMe(await change());
      feel.done();
    });
  async function choose() {
    const uri = await pickPicture();
    if (!uri) return;
    const cut = await cropPhoto(uri);
    removeCopy(uri);
    if (!cut) return;
    await save(() => api.savePhoto(cut));
    removeCopy(cut);
  }

  const label = photo ? "Change photo" : "Add a photo";
  return (
    <View style={styles.box}>
      <Press accessibilityLabel={label} disabled={busy} onPress={choose}>
        <Face name={name || "+"} photo={photo} size={SIZE} />
        {busy ? (
          <View style={[styles.busy, { backgroundColor: `${colors.background}CC` }]}>
            <Spinner size={56} />
          </View>
        ) : null}
      </Press>
      <View style={styles.actions}>
        <Press hitSlop={8} disabled={busy} onPress={choose} style={styles.action}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: busy ? colors.soft : colors.accent }}>{busy ? "Saving" : label}</Text>
        </Press>
        {photo && !busy ? (
          <Press accessibilityLabel="Remove photo" hitSlop={8} onPress={() => save(api.removePhoto)} style={styles.action}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: colors.soft }}>Remove</Text>
          </Press>
        ) : null}
      </View>
      <Text accessibilityLiveRegion={error ? "polite" : "none"} style={[styles.help, { color: error ? colors.alert : colors.soft }]}>
        {error ?? "Only friends and people in your groups and splits see it."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: 6 },
  busy: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", borderRadius: SIZE / 2 },
  actions: { flexDirection: "row", gap: 6 },
  action: { minHeight: 36, justifyContent: "center", paddingHorizontal: 10 },
  help: { paddingHorizontal: 20, fontSize: 14, lineHeight: 20, textAlign: "center" },
});
