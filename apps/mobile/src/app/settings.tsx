import type { NoticeSettings } from "@slashit/core";
import { openSettings } from "expo-linking";
import { useRouter } from "expo-router";
import { Card, ListRow, ToggleRow } from "../components/card";
import { ProfileForm } from "../components/profile-form";
import { FOUND_BY } from "../components/username-form";
import { useColors } from "../components/theme";
import { showWhatsNew } from "../components/whats-new";
import { errorText } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { useNotices } from "../lib/notices";
import { askFor } from "../lib/permissions";
import { pushPermission, type PushState } from "../lib/push";
import { useMe, useSession } from "../lib/session";
import { useLoad } from "../lib/use-load";

const PUSH_HELP: Record<PushState, string> = {
  on: "The bell on Home always shows everything.",
  off: "Off. You see them only while SlashIt is open.",
  blocked: "Blocked on this phone. You see them only while SlashIt is open.",
  unavailable: "For now, only while SlashIt is open.",
};

export default function Settings() {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { signOut } = useSession();
  const { finish } = useDraft();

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
    <ProfileForm title="Settings" label="Save" onSaved={() => router.back()}>
      <Card title="Username" help={FOUND_BY}>
        <ListRow title={me.username ? `@${me.username}` : "Pick a username"} opens onPress={() => router.push("/edit-username")} />
      </Card>
      <Card title="Notifications" help={push ? PUSH_HELP[push] : null}>
        {push === "off" ? <ListRow title="Turn on notifications" color={colors.accent} onPress={() => void turnOn()} /> : null}
        {push === "blocked" ? <ListRow title="Allow them in the phone's settings" color={colors.accent} opens onPress={() => void openSettings()} /> : null}
        {push === "unavailable" && permission && !permission.granted ? <ListRow title="Allow notifications on this phone" color={colors.accent} opens onPress={() => void allowReminders()} /> : null}
        {prefs ? <ToggleRow title="When I owe money" text="After 3 days, then once a week" value={prefs.enabled} onChange={(enabled) => void repayments.save({ ...prefs, enabled }).catch((problem) => tell("Not saved", errorText(problem)))} /> : null}
        <ToggleRow title="Friend requests" value={settings?.friends ?? true} disabled={!settings} onChange={(friends) => change({ friends })} />
        <ToggleRow title="New and changed splits" value={settings?.splits ?? true} disabled={!settings} onChange={(splits) => change({ splits })} />
        <ToggleRow title="Paid and not paid" value={settings?.paid ?? true} disabled={!settings} onChange={(paid) => change({ paid })} />
      </Card>
      <Card title="SlashIt">
        <ListRow title="What's new" opens onPress={() => showWhatsNew()} />
      </Card>
      <Card title="Payment pictures" help="SlashIt learns from your payment pictures, and the text in them, to read better. Friends never see them. They leave the app 30 days after everything is paid, but SlashIt keeps them. Delete the picture of a split yourself, and it is gone for good. Those of repayments stay." />
      <Card title="This phone" help="To fix problems, SlashIt saves phone details each time it opens, like model, system, language, battery and free space. Expo, which SlashIt is built with, gets how fast it opened and any crash. Never your payments, contacts or exact location." />
      <Card title="Account">
        <ListRow title="Email" text={me.email} />
        <ListRow title="Sign out" color={colors.accent} onPress={leave} />
      </Card>
    </ProfileForm>
  );
}
