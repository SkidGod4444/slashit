import { formatRupees, parseRupees, splitCustom, splitEqually, type Group, type Payment, type Person } from "@slashit/core";
import { Redirect, useRouter } from "expo-router";
import { Action } from "../components/action";
import { Card, ListRow, TextRow, ToggleRow } from "../components/card";
import { Loading, Page } from "../components/screen";
import { SplitBar } from "../components/split-bar";
import { useColors } from "../components/theme";
import { api, errorText, RequestError } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { loadChoices, type Choices } from "../lib/choices";
import { useDraft, toPayment, toReading, type Draft } from "../lib/draft";
import { aboutPerson, nameList } from "../lib/format";
import { asFriend, friendsIn } from "../lib/groups";
import { feel } from "../lib/haptics";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

export default function Split() {
  const { draft } = useDraft();
  const choices = useLoad(loadChoices);
  if (!draft?.amountPaise || !draft.paidAt) return <Redirect href="/" />;
  if (!choices.data) return <Loading error={choices.error} retry={choices.reload} />;
  return <SplitForm draft={draft} total={draft.amountPaise} paidAt={draft.paidAt} {...choices.data} />;
}

function SplitForm({ draft, total, paidAt, people, groups }: { draft: Draft; total: number; paidAt: Date } & Choices) {
  const router = useRouter();
  const colors = useColors();
  const { update } = useDraft();
  const { busy, error, run } = useAction();
  const { friends, payerIncluded, custom } = draft.split;

  const equal = splitEqually(total, friends.length, payerIncluded);
  const typed = splitCustom(total, friends.map((friend) => friend.amountPaise), payerIncluded);
  const amounts = custom ? friends.map((friend) => friend.amountPaise) : equal.friendPaise;
  const payerPaise = custom ? typed.payerPaise : equal.payerPaise;
  const ready = custom ? typed.ready : friends.length > 0 && amounts.every((paise) => paise !== null && paise > 0);
  const difference = custom ? typed.differencePaise : 0;

  const change = (split: Partial<Draft["split"]>) => update((old) => ({ split: { ...old.split, ...split } }));
  const addAll = (added: Person[]) =>
    update(({ split }) => ({ split: { ...split, friends: [...split.friends, ...added.filter((person) => !split.friends.some((friend) => friend.person.id === person.id)).map((person) => ({ person, amountPaise: null }))] } }));
  // Someone who left a group while this was open cannot save to it.
  const group = groups.find((one) => one.id === draft.group?.id) ?? null;
  async function add(found: Person) {
    const person = await asFriend(found);
    feel.tick();
    addAll([person]);
  }
  const remove = (id: string) => {
    feel.tick();
    change({ friends: friends.filter((friend) => friend.person.id !== id) });
  };

  /** Brings everyone in the group into the split, or takes them out again. */
  async function pick(next: Group) {
    const isIn = (of: Group | null, person: Person) => Boolean(of?.members.some((member) => !member.isMe && member.userId === person.userId));
    const added = next === group ? [] : await friendsIn(next);
    feel.tick();
    update(({ split }) => ({ group: next === group ? null : { id: next.id, name: next.name }, split: { ...split, friends: split.friends.filter(({ person }) => !isIn(group, person)) } }));
    addAll(added);
  }

  async function save() {
    const shares = friends.map((friend, i) => ({ personId: friend.person.id, amountPaise: amounts[i]! }));
    const changed = draft.paid.filter((old) => shares.find((share) => share.personId === old.personId)?.amountPaise !== old.amountPaise);
    if (changed.length) {
      const names = changed.map((share) => share.name).join(", ");
      if (!(await ask("Change a paid share?", `${names} already paid. The new amount will show as not paid.`, "Change it"))) return;
    }
    const fields = toPayment({ ...draft, amountPaise: total, paidAt }, group?.id ?? null, shares);
    let saved: Payment;
    try {
      saved = draft.editing ? await api.updatePayment(draft.id, fields) : await api.createPayment({ id: draft.id, reading: toReading(draft, true), ...fields });
    } catch (problem) {
      if (problem instanceof RequestError && problem.code === "duplicate" && problem.paymentId) {
        const { paymentId } = problem;
        if (await ask("Already saved", "A payment with this UPI reference is already in SlashIt.", "Open it")) {
          router.dismissTo("/");
          router.push({ pathname: "/payment/[id]", params: { id: paymentId } });
        }
        return;
      }
      throw problem;
    }
    // The split is saved by now, so a picture that does not get through stops nobody.
    if (draft.imageUri) await api.saveScreenshot(draft.id, draft.imageUri).catch((problem) => tell("Picture not saved", `${errorText(problem)}. The split itself is saved, and you can add the picture to it later.`));
    feel.done();
    router.dismissTo("/");
    // Friends on SlashIt are told by it. The others need a message.
    const told = saved.shares.every((share) => share.joined || share.settledAt);
    router.push({ pathname: told ? "/payment/[id]" : "/send/[id]", params: { id: draft.id } });
  }

  const others = people.filter((person) => !friends.some((friend) => friend.person.id === person.id || (person.userId && friend.person.userId === person.userId)));
  const pieces = [
    ...(payerPaise > 0 ? [{ key: "payer", paise: payerPaise, state: "mine" as const }] : []),
    ...friends.flatMap(({ person }, i) => (amounts[i] ? [{ key: person.id, paise: amounts[i], state: "open" as const }] : [])),
  ];
  const problem =
    difference > 0 ? `${formatRupees(difference)} left to split` : difference < 0 ? `${formatRupees(-difference)} more than the total` : null;

  return (
    <Page title="Split" footer={<Action label={busy ? "Saving" : "Save split"} disabled={busy || !ready} onPress={() => run(save)} />}>
      <SplitBar pieces={pieces} caption={`${formatRupees(total)}${draft.note || draft.payee ? ` for ${draft.note || draft.payee}` : ""}`} />
      <Card error={error ?? problem}>
        <ToggleRow title="Split equally" value={!custom} onChange={(on) => change(on ? { custom: false } : { custom: true, friends: friends.map((friend, i) => ({ ...friend, amountPaise: amounts[i] ?? null })) })} />
        <ToggleRow title="Include me" value={payerIncluded} onChange={(on) => change({ payerIncluded: on })} />
      </Card>

      {groups.length ? (
        <Card title="For a group">
          {groups.map((one) => {
            const names = one.members.filter((member) => !member.isMe).map((member) => member.name);
            return <ListRow key={one.id} title={one.name} text={names.length ? nameList(names) : "Only you so far"} ticked={one === group} onPress={() => run(() => pick(one))} />;
          })}
        </Card>
      ) : null}

      <Card title="In this split" help={!friends.length ? "Who shares this?" : custom ? "To remove someone, turn on Split equally." : "Tap a friend to remove them."}>
        {payerIncluded ? <ListRow title="You" value={formatRupees(payerPaise)} valueColor={colors.soft} /> : null}
        {friends.map(({ person, amountPaise }, i) =>
          custom ? (
            <TextRow
              key={person.id}
              label={person.name}
              defaultValue={amountPaise ? formatRupees(amountPaise).slice(1) : ""}
              placeholder="₹0"
              keyboardType="decimal-pad"
              onChangeText={(text) => change({ friends: friends.map((friend) => (friend.person.id === person.id ? { ...friend, amountPaise: parseRupees(text) } : friend)) })}
            />
          ) : (
            <ListRow key={person.id} title={person.name} ticked onPress={() => remove(person.id)} value={formatRupees(amounts[i] ?? 0)} valueColor={colors.accent} />
          ),
        )}
      </Card>

      <Card title="Add friends">
        <ListRow title="New friend" color={colors.accent} opens onPress={() => router.push({ pathname: "/add-friend", params: { split: "yes" } })} />
        {others.map((person) => (
          <ListRow key={person.id} title={person.name} text={aboutPerson(person)} ticked={false} onPress={() => run(() => add(person))} />
        ))}
      </Card>
    </Page>
  );
}
