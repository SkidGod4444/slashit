import type { GroupDetail, GroupMember } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { LineBadge, ROW_BADGE, StartBadge } from "../components/group-look";
import { GroupName } from "../components/group-name";
import { Bin } from "../components/icons";
import { Loading, Page } from "../components/screen";
import { useColors } from "../components/theme";
import { api } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { feel } from "../lib/haptics";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

/** For the person who made the group. */
export default function EditGroup() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, set } = useLoad(() => api.group(id), id);
  return data ? <Form group={data} onChange={set} /> : <Loading error={error} retry={reload} />;
}

function Form({ group, onChange }: { group: GroupDetail; onChange: (group: GroupDetail) => void }) {
  const router = useRouter();
  const colors = useColors();
  const { busy, error, run } = useAction();
  const [name, setName] = useState(group.name);
  const [changed, setChanged] = useState(false);
  const same = !name.trim() || name.trim() === group.name;
  const others = group.members.filter((member) => !member.isMe);
  const voteOn = (member: GroupMember) => group.votes?.find((vote) => vote.userId === member.userId);
  const unsettled = group.members.some((member) => member.unsettled);

  const save = () =>
    run(async () => {
      await api.renameGroup(group.id, name);
      router.back();
    });
  async function changeCode() {
    if (!(await ask("Change the code?", "Old links stop working. Nobody leaves.", "Change it"))) return;
    await run(async () => {
      onChange(await api.changeGroupCode(group.id));
      feel.done();
      setChanged(true);
    });
  }
  /** Someone who has not settled up goes only if everyone else agrees. */
  async function vote(member: GroupMember) {
    const stop = Boolean(voteOn(member));
    const alone = others.length === 1;
    const yes = stop
      ? await ask("Stop the vote?", `${member.name} stays in the group.`, "Stop it")
      : await ask(`Take ${member.name} out?`, `They aren't settled up yet.${alone ? "" : " Everyone else is asked, and one no is enough to keep them in."} What's open between you stays.`, alone ? "Take out" : "Ask everyone", { danger: true });
    if (yes) await run(async () => onChange(await api.voteOut(group.id, member.userId, !stop)));
  }
  async function remove(member: GroupMember) {
    if (member.unsettled) return vote(member);
    if (!(await ask(`Take ${member.name} out?`, "Their payments stay. The code changes, so the old one won't let them back in.", "Take out", { danger: true }))) return;
    await run(async () => {
      await api.removeFromGroup(group.id, member.userId);
      onChange(await api.group(group.id));
    });
  }
  async function erase() {
    if (unsettled) return tell("Settle up first", "You can delete the group once everyone here is settled up. Whoever gets money back can mark it as paid. If someone doesn't pay, tap their name to take them out.");
    if (!(await ask(`Delete ${group.name}?`, "It disappears for everyone. The payments stay.", "Delete", { danger: true }))) return;
    await run(async () => {
      await api.deleteGroup(group.id);
      router.dismissTo("/");
    });
  }

  return (
    <Page title="Edit group" footer={same ? null : <Action label={busy ? "Saving" : "Save"} disabled={busy} onPress={save} />}>
      <GroupName value={name} onChange={setName} onDone={() => (same ? undefined : save())} />
      {others.length ? (
        <Card title="People" help="Tap someone to take them out.">
          {others.map((member) => {
            const about = voteOn(member);
            return <ListRow key={member.userId} title={member.name} text={about ? `${about.yes} of ${about.of} agreed to take them out` : member.unsettled ? "Not settled up yet" : undefined} face={member} onPress={() => remove(member)} />;
          })}
        </Card>
      ) : null}
      <Card error={error}>
        <ListRow start={<StartBadge icon="ticket" size={ROW_BADGE} />} title="Change the code" text={changed ? "Done. Now send the new link" : "If the wrong people got it"} onPress={changeCode} />
        <ListRow start={<LineBadge alert size={ROW_BADGE}><Bin color={colors.onAccent} /></LineBadge>} title="Delete group" text={unsettled ? "Once everyone is settled up" : undefined} color={colors.alert} onPress={erase} />
      </Card>
    </Page>
  );
}
