import { formatRupees, splitEqually, splitUnchecked, type Group, type Person } from "@slashit/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { loadChoices } from "../lib/choices";
import { useDraft, type Draft } from "../lib/draft";
import { aboutPerson, nameList } from "../lib/format";
import { asFriend } from "../lib/groups";
import { feel } from "../lib/haptics";
import { useLoad } from "../lib/use-load";
import { Card, ListRow } from "./card";
import { GroupBadge } from "./group-look";
import { How } from "./how";
import { Segments } from "./segments";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { useColors } from "./theme";

const RECENT = 5;
type Way = "friends" | "group";
const othersIn = (group: Group) => group.members.filter((member) => !member.isMe);

/** Who a draft is split with so far: friends, or the people of a group. */
export function useWho(draft: Draft) {
  const { data, error, reload } = useLoad(loadChoices);
  const [picked, setWay] = useState<Way | null>(draft.group ? "group" : null);
  const { people = [], groups = [] } = data ?? {};
  const way = picked ?? (data && !people.length && groups.some((one) => othersIn(one).length) ? "group" : "friends");
  const group = way === "group" ? (groups.find((one) => one.id === draft.group?.id) ?? null) : null;
  const chosen: Person[] = way === "friends" ? draft.split.friends.map((friend) => friend.person) : group ? othersIn(group).filter((member) => !draft.leftOut.includes(member.userId)) : [];
  /** One friend alone can also have been given money. */
  const given = way === "friends" && chosen.length === 1 && draft.given;
  const payerIncluded = !given && draft.split.payerIncluded;
  /** An equal split between them, ready to be saved or changed. */
  const split = async (): Promise<Pick<Draft, "group" | "split">> => {
    const friends = await Promise.all(chosen.map(asFriend));
    return { group: group && { id: group.id, name: group.name }, split: { payerIncluded: draft.split.payerIncluded, custom: false, friends: friends.map((person) => ({ person, amountPaise: null })) } };
  };
  return {
    way,
    given,
    setWay,
    people,
    groups,
    group,
    chosen,
    loaded: Boolean(data),
    error,
    reload,
    /** What each one pays when it is split equally. Null when that cannot be done without a look at it. */
    equal: splitUnchecked(draft, chosen.length, payerIncluded),
    split,
    /** The same with an amount for each one, to be typed over. What was typed before stays. */
    amounts: async (): Promise<Pick<Draft, "group" | "split">> => {
      const next = await split();
      const friends = next.split.friends;
      const equal = splitEqually(draft.amountPaise ?? 0, friends.length, next.split.payerIncluded).friendPaise;
      const before = draft.split.custom ? draft.split.friends : [];
      return { ...next, split: { ...next.split, custom: true, friends: friends.map(({ person }, i) => ({ person, amountPaise: before.length ? (before.find((friend) => friend.person.id === person.id)?.amountPaise ?? null) : equal[i]! })) } };
    },
  };
}

/** Asks who shares a payment. */
export function Who({ who, error }: { who: ReturnType<typeof useWho>; error: string | null }) {
  const router = useRouter();
  const colors = useColors();
  const { update } = useDraft();
  const { way, people, groups, group, chosen } = who;

  const toggle = (person: Person) => {
    feel.tick();
    update(({ split }) => ({
      split: { ...split, friends: split.friends.some((friend) => friend.person.id === person.id) ? split.friends.filter((friend) => friend.person.id !== person.id) : [...split.friends, { person, amountPaise: null }] },
    }));
  };
  const pickGroup = (one: Group) => {
    feel.tick();
    update({ group: one === group ? null : { id: one.id, name: one.name }, leftOut: [] });
  };
  const leaveOut = (userId: string) => {
    feel.tick();
    update(({ leftOut }) => ({ leftOut: leftOut.includes(userId) ? leftOut.filter((id) => id !== userId) : [...leftOut, userId] }));
  };

  const row = (person: Person & { photo: string | null }) => (
    <ListRow key={person.id} title={person.name} face={person} text={aboutPerson(person)} ticked={chosen.some((one) => one.id === person.id)} onPress={() => toggle(person)} />
  );
  const rest = people.slice(RECENT).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <View style={{ gap: 12 }}>
        <Text accessibilityRole="header" style={{ paddingHorizontal: 6, fontSize: 20, fontWeight: "700", letterSpacing: -0.2, color: colors.ink }}>
          {who.given ? "Who got it?" : "Who was with you?"}
        </Text>
        <Segments
          label="Split with"
          value={way}
          options={[
            { value: "friends", label: "Friends" },
            { value: "group", label: "Group" },
          ]}
          onChange={who.setWay}
        />
      </View>
      {!who.loaded ? (
        <Card error={who.error}>{who.error ? <ListRow title="Try again" color={colors.accent} onPress={() => void who.reload()} /> : <View style={styles.loading}><Spinner size={72} /></View>}</Card>
      ) : way === "group" ? (
        <>
          <Card error={error} help={groups.length ? null : "No groups yet. Make one on Home."}>
            {groups.map((one) => {
              const names = othersIn(one).map((member) => member.name);
              return <ListRow key={one.id} title={one.name} start={<GroupBadge name={one.name} size={46} />} text={names.length ? nameList(names) : "Only you so far"} ticked={one === group} onPress={names.length ? () => pickGroup(one) : undefined} />;
            })}
          </Card>
          {group ? (
            <Card title={`Who in ${group.name}?`}>
              {othersIn(group).map((member) => (
                <ListRow key={member.userId} title={member.name} face={member} ticked={chosen.includes(member)} onPress={() => leaveOut(member.userId)} />
              ))}
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <Card error={error} help={people.length ? null : "Add who you split this with."}>
            {people.slice(0, RECENT).map(row)}
            <ListRow title="New friend" color={colors.accent} opens onPress={() => router.push({ pathname: "/add-friend", params: { split: "yes" } })} />
          </Card>
          {rest.length ? <Card title="All other friends">{rest.map(row)}</Card> : null}
        </>
      )}
    </>
  );
}

/** With one friend alone: whether it was a bill, or money that they were given. */
export function BillOrGiven({ given }: { given: boolean }) {
  const { update } = useDraft();
  return (
    <Segments
      label="What was it?"
      value={given}
      options={[
        { value: false, label: "Split a bill" },
        { value: true, label: "Gave money" },
      ]}
      onChange={(next) => update({ given: next })}
    />
  );
}

/** How it is split, right above the button that makes it so, with the other ways behind it. */
export function HowTheyPay({ who, draft, onAmounts }: { who: ReturnType<typeof useWho>; draft: Draft; onAmounts: () => void }) {
  const { update } = useDraft();
  if (!draft.amountPaise) return null;
  return (
    <How
      total={draft.amountPaise}
      names={who.chosen.map((person) => person.name)}
      withMe={draft.split.payerIncluded}
      custom={draft.split.custom}
      given={who.given}
      onPick={(payerIncluded) => update(({ split }) => ({ given: false, split: { ...split, payerIncluded, custom: false } }))}
      onGiven={() => update({ given: true })}
      onAmounts={() => {
        update({ given: false });
        onAmounts();
      }}
    />
  );
}

const styles = StyleSheet.create({ loading: { alignItems: "center", paddingVertical: 24 } });
