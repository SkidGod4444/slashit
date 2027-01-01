import { recapOf, type Activity, type Recap } from "@slashit/core";
import { shareAsync } from "expo-sharing";
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { keep, readKept } from "../lib/files";
import { monthName } from "../lib/format";
import { recapSeen, recapWords, seenRecap } from "../lib/recap";
import { useMe } from "../lib/session";
import { useAction } from "../lib/use-action";
import { inviteUrl } from "../lib/whatsapp";
import { Action } from "./action";
import { Card, ToggleRow } from "./card";
import { Drawer } from "./drawer";
import { Drawn, useDrawing } from "./drawn";
import { IconBadge } from "./group-look";
import { Cross } from "./icons";
import { Press } from "./motion";
import { present } from "./overlay";
import { onTop, PictureTop, useAll, Words } from "./picture-top";
import { SnowCap } from "./snow-cap";
import { kindIcon, kindName } from "./spending";
import { Text } from "./text";
import { sheet, useColors } from "./theme";

/** At the start of a month, the last one in numbers. It is gone from Home once it was opened or closed. */
export function LastMonth({ activity }: { activity: Activity[] }) {
  const colors = useColors();
  const { id } = useMe();
  const [kept, setKept] = useState(() => readKept("recap"));
  const now = new Date();
  const recap = recapOf(activity, now);
  if (!recap || recapSeen(kept, id, recap.month)) return null;
  const seen = () => {
    const next = seenRecap(id, recap.month);
    keep("recap", next);
    setKept(next);
  };
  const open = () => {
    present((close) => <Month recap={recap} onClose={close} />);
    seen();
  };
  return (
    <View>
      <View style={[sheet, styles.card]}>
        <Press onPress={open} style={styles.open}>
          <IconBadge icon="party" size={52} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 19, lineHeight: 25, fontWeight: "700", color: colors.ink }}>{`Your ${monthName(recap.month, now)}`}</Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: colors.soft }}>See it and share it</Text>
          </View>
        </Press>
        <Press accessibilityLabel="Close" hitSlop={4} onPress={seen} style={styles.close}>
          <Cross color={colors.mine} />
        </Press>
      </View>
      <SnowCap radius={30} />
    </View>
  );
}

/** What the picture will look like, and the phone's own share menu, which has WhatsApp, Instagram and whatever else someone uses. */
function Month({ recap, onClose }: { recap: Recap; onClose: () => void }) {
  const [amounts, setAmounts] = useState(true);
  const { draw, picture } = useDrawing();
  const { busy, error, run } = useAction();
  const share = () =>
    run(async () => {
      const file = await draw((onDrawn) => <RecapPicture onDrawn={onDrawn}>{(onReady) => <Face recap={recap} amounts={amounts} onReady={onReady} />}</RecapPicture>);
      await shareAsync(file, { mimeType: "image/png", UTI: "public.png" });
    });
  return (
    <Drawer title={`Your ${monthName(recap.month, new Date())}`} onClose={onClose}>
      <View style={styles.preview}>
        <Face recap={recap} amounts={amounts} />
      </View>
      <Card error={error}>
        <ToggleRow title="Show amounts" value={amounts} disabled={busy} onChange={setAmounts} />
      </Card>
      <Action label="Share" disabled={busy} onPress={share} />
      {picture}
    </Drawer>
  );
}

/** Draws it out of sight, once all that is on it has loaded. */
function RecapPicture({ onDrawn, children }: { onDrawn: (file: Promise<string>) => void; children: (onReady: () => void) => ReactNode }) {
  const [ready, setReady] = useState(false);
  return (
    <Drawn ready={ready} onDrawn={onDrawn}>
      {children(() => setReady(true))}
    </Drawn>
  );
}

/** Last month, as everyone may see it. Nothing on it is a name, or was typed by someone. */
function Face({ recap, amounts, onReady }: { recap: Recap; amounts: boolean; /** Every picture on it has loaded. */ onReady?: () => void }) {
  const colors = useColors();
  const { heading, figure, splits, biggest } = recapWords(recap, amounts, new Date());
  const loaded = useAll(1 + Number(splits !== null) + Number(biggest !== null), onReady);
  return (
    <View style={{ backgroundColor: colors.background }}>
      <PictureTop heading={heading} figure={figure} onReady={loaded} />
      {splits || biggest ? (
        <View style={[onTop, styles.sheet, { backgroundColor: colors.card }]}>
          {splits ? (
            <View style={styles.row}>
              <IconBadge still icon="people" size={44} onReady={loaded} />
              <Words style={[styles.label, { color: colors.ink }]}>Splits</Words>
              <Words style={[styles.value, { color: colors.ink }]}>{splits}</Words>
            </View>
          ) : null}
          {biggest ? (
            <View style={[styles.row, splits ? { borderTopWidth: 1, borderTopColor: colors.line } : null]}>
              <IconBadge still icon={kindIcon(biggest.kind ?? "other")} size={44} onReady={loaded} />
              <View style={{ flex: 1 }}>
                <Words style={[styles.label, { color: colors.ink }]}>Biggest one</Words>
                {biggest.kind ? <Words style={{ fontSize: 15, lineHeight: 20, color: colors.soft }}>{kindName(biggest.kind)}</Words> : null}
              </View>
              {biggest.value ? <Words style={[styles.value, { color: colors.accent }]}>{biggest.value}</Words> : null}
            </View>
          ) : null}
        </View>
      ) : null}
      <View style={styles.end}>
        <Words style={{ fontSize: 15, lineHeight: 20, color: colors.soft }}>Split bills from a UPI screenshot</Words>
        {inviteUrl ? <Words style={{ fontSize: 15, lineHeight: 20, fontWeight: "700", color: colors.accent }}>{inviteUrl.replace(/^https?:\/\/|\/$/g, "")}</Words> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", borderRadius: 30 },
  open: { flex: 1, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingLeft: 16 },
  close: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  preview: { borderRadius: 30, borderCurve: "continuous", overflow: "hidden", boxShadow: "0 10px 28px rgba(120, 50, 0, 0.18)" },
  sheet: { paddingHorizontal: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 16 },
  label: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: "600" },
  value: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  end: { alignItems: "center", paddingTop: 18, paddingBottom: 24 },
});
