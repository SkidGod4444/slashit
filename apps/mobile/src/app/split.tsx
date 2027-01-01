import { formatRupees, niceName, splitCustom, splitEqually, type Group, type Person } from "@slashit/core";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { PartRow } from "../components/part-row";
import { Loading, Page } from "../components/screen";
import { Segments } from "../components/segments";
import { shadeOf, SplitBar } from "../components/split-bar";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { BillOrGiven } from "../components/who";
import { loadChoices, type Choices } from "../lib/choices";
import { useDraft, type Draft } from "../lib/draft";
import { aboutPerson, nameList } from "../lib/format";
import { asFriend, friendsIn } from "../lib/groups";
import { feel } from "../lib/haptics";
import { useSaveSplit } from "../lib/save-split";
import { useQuickSplits } from "../lib/quick-split";
import { useSession } from "../lib/session";
import { sayWhatItWas } from "../lib/sent-to";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

export default function Split() {
  const { draft, finish } = useDraft();
  // Monthly questions open Split directly, without Review to clear the draft on leaving.
  useEffect(() => draft?.monthly ? finish : undefined, []);
  const choices = useLoad(loadChoices);
  if (!draft?.amountPaise || !draft.paidAt) return <Redirect href="/" />;
  if (!choices.data) return <Loading error={choices.error} retry={choices.reload} />;
  return <SplitForm draft={draft} total={draft.amountPaise} paidAt={draft.paidAt} {...choices.data} />;
}

function SplitForm({ draft, total, paidAt, people, groups }: { draft: Draft; total: number; paidAt: Date } & Choices) {
  const router = useRouter();
  const colors = useColors();
  const { update } = useDraft();
  const saveSplit = useSaveSplit();
  const { hold } = useQuickSplits();
  const { me } = useSession();
  const { busy, error, run } = useAction();
  const { friends } = draft.split;
  // Someone who left a group while this was open cannot save to it.
  const group = groups.find((one) => one.id === draft.group?.id) ?? null;
  /** Money given is all for one friend, so there is nothing to split. */
  const canGive = !draft.monthly && friends.length === 1 && !group;
  const given = canGive && draft.given;
  const payerIncluded = !given && draft.split.payerIncluded;
  const custom = !given && draft.split.custom;

  const equal = splitEqually(total, friends.length, payerIncluded);
  const typed = splitCustom(total, friends.map((friend) => friend.amountPaise), payerIncluded);
  const amounts = custom ? friends.map((friend) => friend.amountPaise) : equal.friendPaise;
  const payerPaise = custom ? typed.payerPaise : equal.payerPaise;
  const ready = custom ? typed.ready : friends.length > 0 && amounts.every((paise) => paise !== null && paise > 0);
  const difference = custom ? typed.differencePaise : 0;

  const change = (split: Partial<Draft["split"]>) => update((old) => ({ split: { ...old.split, ...split } }));
  const [editing, setEditing] = useState<string | null>(null);
  /** What each one pays stays as it was, until someone types something else. */
  function setCustom(on: boolean, id: string | null = null) {
    setEditing(id);
    change(on ? { custom: true, friends: friends.map((friend, i) => ({ ...friend, amountPaise: amounts[i] ?? null })) } : { custom: false });
  }
  const addAll = (added: Person[]) =>
    update(({ split }) => ({ split: { ...split, friends: [...split.friends, ...added.filter((person) => !split.friends.some((friend) => friend.person.id === person.id)).map((person) => ({ person, amountPaise: null }))] } }));
  async function add(found: Person) {
    const person = await asFriend(found);
    feel.tick();
    addAll([person]);
  }
  const remove = (id: string) => change({ friends: friends.filter((friend) => friend.person.id !== id) });

  /** Brings everyone in the group into the split, or takes them out again. */
  async function pick(next: Group) {
    const isIn = (of: Group | null, person: Person) => Boolean(of?.members.some((member) => !member.isMe && member.userId === person.userId));
    const added = next === group ? [] : await friendsIn(next);
    feel.tick();
    update(({ split }) => ({ group: next === group ? null : { id: next.id, name: next.name }, split: { ...split, friends: split.friends.filter(({ person }) => !isIn(group, person)) } }));
    addAll(added);
  }

  async function save() {
    const said = await sayWhatItWas({ ...draft, given, group: group && { id: group.id, name: group.name } }, friends.map((friend) => friend.person), (held, text) => hold(held, text, { byHand: true }));
    const shares = said.given ? said.split.friends.map(({ person }) => ({ personId: person.id, amountPaise: total })) : friends.map((friend, i) => ({ personId: friend.person.id, amountPaise: amounts[i]! }));
    await saveSplit({ ...said, amountPaise: total, paidAt }, shares);
  }

  const available = draft.monthly && group ? people.filter((person) => group.members.some((member) => member.userId === person.userId)) : people;
  const others = available.filter((person) => !friends.some((friend) => friend.person.id === person.id || (person.userId && friend.person.userId === person.userId)));
  const pieces = [
    ...(payerPaise > 0 ? [{ key: "payer", paise: payerPaise, friend: null }] : []),
    ...friends.flatMap(({ person }, i) => (amounts[i] ? [{ key: person.id, paise: amounts[i], friend: i }] : [])),
  ];
  const missing = custom ? friends.find((friend) => friend.amountPaise === null) : undefined;
  const problem = !friends.length ? null : difference < 0 ? `${formatRupees(-difference)} more than the total` : missing ? `What does ${missing.person.name} pay?` : difference > 0 ? `${formatRupees(difference)} left to split` : null;

  return (
    <Page
      title="Split"
      footer={
        <>
          {/* Beside the button that waits for it, so it is also seen above the keyboard. */}
          {problem ? (
            <Text accessibilityLiveRegion="polite" style={{ textAlign: "center", fontSize: 16, fontWeight: "700", color: colors.alert }}>
              {problem}
            </Text>
          ) : null}
          <Action label={busy ? "Saving" : draft.monthly ? "Yes, save split" : given ? `Save ${formatRupees(total)}` : "Save split"} disabled={busy || !ready} onPress={() => run(save)} />
        </>
      }
    >
      <SplitBar pieces={pieces} caption={`${formatRupees(total)}${draft.note ? ` for ${draft.note}` : draft.payee ? ` to ${niceName(draft.payee)}` : ""}`} />
      {canGive ? <BillOrGiven given={given} /> : null}
      <View style={{ gap: 12 }}>
        <Text accessibilityRole="header" style={{ paddingHorizontal: 6, fontSize: 20, fontWeight: "700", letterSpacing: -0.2, color: colors.ink }}>
          {given ? "Who got it?" : friends.length ? "Who pays what?" : "Who shares this?"}
        </Text>
        {friends.length && !given ? (
          <Segments
            label="Who pays what?"
            value={custom}
            options={[
              { value: false, label: "Equally" },
              { value: true, label: "Different amounts" },
            ]}
            onChange={(on) => on !== custom && setCustom(on)}
          />
        ) : null}
        <Card error={error} help={custom && payerIncluded ? "You pay what is left." : null}>
          {given ? null : <PartRow face={{ name: "You", photo: me?.photo, ring: payerIncluded ? colors.mine : undefined }} ticked={payerIncluded} onTick={() => change({ payerIncluded: !payerIncluded })} paise={payerPaise} />}
          {friends.map(({ person }, i) => (
            <PartRow
              key={person.id}
              face={{ name: person.name, photo: people.find((one) => one.id === person.id)?.photo, ring: shadeOf(i) }}
              ticked
              onTick={() => remove(person.id)}
              paise={amounts[i] ?? null}
              typed={custom}
              autoFocus={person.id === editing}
              onEdit={given ? undefined : () => setCustom(true, person.id)}
              onType={(paise) => change({ friends: friends.map((friend) => (friend.person.id === person.id ? { ...friend, amountPaise: paise } : friend)) })}
            />
          ))}
        </Card>
      </View>

      {!draft.monthly && groups.length ? (
        <Card title="For a group">
          {groups.map((one) => {
            const names = one.members.filter((member) => !member.isMe).map((member) => member.name);
            return <ListRow key={one.id} title={one.name} text={names.length ? nameList(names) : "Only you so far"} ticked={one === group} onPress={() => run(() => pick(one))} />;
          })}
        </Card>
      ) : null}

      <Card title="Add friends">
        {draft.monthly && group ? null : <ListRow title="New friend" color={colors.accent} opens onPress={() => router.push({ pathname: "/add-friend", params: { split: "yes" } })} />}
        {others.map((person) => (
          <ListRow key={person.id} title={person.name} text={aboutPerson(person)} ticked={false} onPress={() => run(() => add(person))} />
        ))}
      </Card>
    </Page>
  );
}
