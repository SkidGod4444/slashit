import type { NoticeSettings } from "@slashit/core";
import { nativeApplicationVersion } from "expo-application";
import { openSettings } from "expo-linking";
import { useRouter } from "expo-router";
import { createdAt } from "expo-updates";
import { StyleSheet, View } from "react-native";
import { Card, ListRow, ToggleRow } from "../components/card";
import { Face } from "../components/faces";
import { GroupCover, IconBadge, LineBadge, ROW_BADGE, StartBadge } from "../components/group-look";
import { Person, Phone, Picture, Search, Snowflake } from "../components/icons";
import { Press } from "../components/motion";
import { Page } from "../components/screen";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { showWhatsNew } from "../components/whats-new";
import { errorText } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { formatDateTime, formatDay } from "../lib/format";
import { useNotices } from "../lib/notices";
import { askFor } from "../lib/permissions";
import { isCold } from "../lib/cold";
import { openPrivacy } from "../lib/privacy";
import { pushPermission, type PushState } from "../lib/push";
import { setWinter, useWinter } from "../lib/season";
import { useMe, useSession } from "../lib/session";
import { useLoad } from "../lib/use-load";

const PUSH_HELP: Record<PushState, string> = {
  on: "The bell on Home always shows everything.",
  off: "Off. You see them only while SlashIt is open.",
  blocked: "Blocked on this phone. You see them only while SlashIt is open.",
  unavailable: "For now, only while SlashIt is open.",
};

/** What SlashIt keeps. The rows say it in short, and a tap says all of it. */
const PICTURES = "SlashIt learns from your payment pictures, and the text in them, to read better. Friends never see them. They leave the app 30 days after everything is paid, but SlashIt keeps them. Delete the picture of a split yourself, and it is gone for good. Those of repayments stay.";
const PHONE = "To fix problems, SlashIt saves phone details each time it opens, like model, system, language, battery and free space. Expo, which SlashIt is built with, gets how fast it opened and any crash. Never your payments, contacts or exact location.";

export default function Settings() {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { signOut } = useSession();
  const { finish } = useDraft();
  const winter = useWinter();

  const { data, push, save, turnOn, repayments } = useNotices();
  const { data: permission, reload } = useLoad(pushPermission);
  const { prefs } = repayments;
  async function allowReminders() {
    if (!permission?.canAskAgain) return openSettings();
    await askFor("notifications");
    await reload();
  }
  const settings = data?.settings;
  const change = (part: Partial<NoticeSettings>) => settings && save({ ...settings, ...part }).catch((problem) => tell("Not saved", errorText(problem)));

  async function leave() {
    if (!(await ask("Sign out?", "Your splits stay saved.", "Sign out"))) return;
    finish();
    await signOut();
  }

  return (
    <Page title="Settings">
      <You />
      <Card title="Notifications" help={push ? PUSH_HELP[push] : null}>
        {push === "off" ? <ListRow title="Turn on notifications" color={colors.accent} onPress={() => void turnOn()} /> : null}
        {push === "blocked" ? <ListRow title="Allow them in the phone's settings" color={colors.accent} opens onPress={() => void openSettings()} /> : null}
        {push === "unavailable" && permission && !permission.granted ? <ListRow title="Allow notifications on this phone" color={colors.accent} opens onPress={() => void allowReminders()} /> : null}
        {prefs ? <ToggleRow start={<StartBadge icon="coin" size={ROW_BADGE} />} title="When I owe money" text="After 3 days, then weekly" value={prefs.enabled} onChange={(enabled) => void repayments.save({ ...prefs, enabled }).catch((problem) => tell("Not saved", errorText(problem)))} /> : null}
        <ToggleRow start={<StartBadge icon="friend" size={ROW_BADGE} />} title="Friend requests" value={settings?.friends ?? true} disabled={!settings} onChange={(friends) => change({ friends })} />
        <ToggleRow start={<StartBadge icon="cart" size={ROW_BADGE} />} title="New and changed splits" value={settings?.splits ?? true} disabled={!settings} onChange={(splits) => change({ splits })} />
        <ToggleRow start={<StartBadge icon="swap" size={ROW_BADGE} />} title="Paid and not paid" value={settings?.paid ?? true} disabled={!settings} onChange={(paid) => change({ paid })} />
      </Card>
      <Card title="What SlashIt keeps">
        <ListRow start={<LineBadge size={ROW_BADGE}><Picture color={colors.onAccent} /></LineBadge>} title="Payment pictures" text="To learn from. Friends never see them." opens onPress={() => tell("Payment pictures", PICTURES)} />
        <ListRow start={<LineBadge size={ROW_BADGE}><Phone color={colors.onAccent} /></LineBadge>} title="This phone" text="To fix problems. Never your payments." opens onPress={() => tell("This phone", PHONE)} />
        <ListRow start={<LineBadge size={ROW_BADGE}><Search color={colors.onAccent} /></LineBadge>} title="Privacy" text="What we keep, and who sees it" opens onPress={() => void openPrivacy()} />
      </Card>
      <Card title="SlashIt">
        {isCold() ? <ToggleRow start={<LineBadge size={ROW_BADGE}><Snowflake color={colors.onAccent} /></LineBadge>} title="Winter theme" text="Push the snow off the cards" value={winter} onChange={setWinter} /> : null}
        <ListRow start={<IconBadge icon="party" size={ROW_BADGE} />} title="What's new" opens onPress={() => showWhatsNew()} />
      </Card>
      <Card title="Account">
        <ListRow start={<LineBadge size={ROW_BADGE}><Person color={colors.onAccent} /></LineBadge>} title="Email" text={me.email} />
        <ListRow title="Sign out" color={colors.accent} onPress={leave} />
        <ListRow title={me.deletesAt ? `Your account goes on ${formatDay(new Date(me.deletesAt))}` : "Delete account"} text={me.deletesAt ? "Tap to keep it" : undefined} color={colors.alert} opens onPress={() => router.push("/delete-account")} />
      </Card>
      {/* An update changes the day and not the number, so that someone can tell whether they have it. */}
      <Text style={[styles.version, { color: colors.soft }]}>{`Version ${nativeApplicationVersion}${createdAt ? ` from ${formatDateTime(createdAt)}` : ""}`}</Text>
    </Page>
  );
}

/** How friends see you, and the way to change it. */
function You() {
  const router = useRouter();
  const colors = useColors();
  const { name, username, upiId, photo } = useMe();
  return (
    <Press accessibilityLabel={`Edit profile. ${[name, username && `@${username}`, upiId].filter(Boolean).join(", ")}`} onPress={() => router.push("/edit-profile")}>
      <GroupCover>
        <View style={styles.you}>
          <View style={styles.ring}>
            <Face name={name} photo={photo} size={76} />
          </View>
          <View style={styles.about}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.name}>
              {name}
            </Text>
            {[username && `@${username}`, upiId].map((line) =>
              line ? (
                <Text key={line} numberOfLines={1} style={styles.line}>
                  {line}
                </Text>
              ) : null,
            )}
          </View>
        </View>
        <View style={styles.edit}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: colors.accent }}>Edit profile</Text>
        </View>
      </GroupCover>
    </Press>
  );
}

const styles = StyleSheet.create({
  you: { flexDirection: "row", alignItems: "center", gap: 16 },
  ring: { padding: 3, borderRadius: 41, backgroundColor: "#FFFFFF" },
  about: { flex: 1, gap: 1 },
  name: { fontSize: 26, lineHeight: 33, fontWeight: "700", letterSpacing: -0.4, color: "#FFFFFF" },
  line: { fontSize: 16, lineHeight: 22, color: "#FFFFFF" },
  edit: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: "#FFFDF9" },
  version: { textAlign: "center", fontSize: 14 },
});
