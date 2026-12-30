import { formatRupees, splitUnchecked } from "@slashit/core";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { Keyboard, Pressable, StyleSheet, View, type TextInputInstance } from "react-native";
import { Action } from "../components/action";
import { AmountField, useAmount } from "../components/amount-field";
import { openCalendar } from "../components/date-row";
import { GroupBadge } from "../components/group-look";
import { Ideas } from "../components/ideas";
import { Press } from "../components/motion";
import { Page } from "../components/screen";
import { Text, TextInput } from "../components/text";
import { sheet, useColors } from "../components/theme";
import { BillOrGiven, Each, useWho, Who } from "../components/who";
import { useDraft, type Draft } from "../lib/draft";
import { nearDay } from "../lib/format";
import { feel } from "../lib/haptics";
import { useSaveSplit } from "../lib/save-split";
import { useAction } from "../lib/use-action";

const IDEAS = ["Food", "Cab", "Groceries", "Movie", "Rent"];

/** Everything about a payment without a picture on one page: how much, what for, and who with. */
export default function NewPayment() {
  const { draft, finish } = useDraft();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the screen closes
  useEffect(() => finish, []);
  return draft?.paidAt ? <Form key={draft.id} draft={draft} paidAt={draft.paidAt} /> : <Redirect href="/" />;
}

function Form({ draft, paidAt }: { draft: Draft; paidAt: Date }) {
  const router = useRouter();
  const { update } = useDraft();
  const save = useSaveSplit();
  const who = useWho(draft);
  const { busy, error, run } = useAction();
  const { amountPaise } = draft;
  const amount = useAmount(amountPaise, (paise) => update({ amountPaise: paise }));
  const count = who.chosen.length;
  const split = splitUnchecked(draft, count, !who.given);

  function next() {
    if (!amountPaise) return amount.ask();
    Keyboard.dismiss();
    if (!split) return feel.wrong();
    void run(async () => {
      const equal = await who.split();
      await save({ ...draft, ...equal, amountPaise, paidAt }, equal.split.friends.map(({ person }, i) => ({ personId: person.id, amountPaise: split.friendPaise[i]! })));
    });
  }
  const change = () =>
    run(async () => {
      const equal = await who.split();
      update({ ...equal, split: { ...equal.split, custom: true, friends: equal.split.friends.map((friend, i) => ({ ...friend, amountPaise: split!.friendPaise[i]! })) } });
      router.push("/split");
    });

  const label = busy ? "Saving" : !amountPaise ? "Enter the amount" : !count ? (who.way === "group" ? "Choose a group" : "Choose friends") : `${who.given ? "Save" : "Split"} ${formatRupees(amountPaise)}`;
  return (
    <Page
      title="New payment"
      footer={
        <>
          {who.canGive && amountPaise ? <BillOrGiven given={who.given} /> : null}
          {split ? <Each paise={split.friendPaise[0]!} givenTo={who.given ? who.chosen[0]!.name : undefined} /> : null}
          <Action label={label} disabled={busy} onPress={next} />
          {split ? (
            // It keeps its place, so that the switch above does not move away from under a finger.
            <View style={who.given && { opacity: 0 }} pointerEvents={who.given ? "none" : "auto"} importantForAccessibility={who.given ? "no-hide-descendants" : "auto"} accessibilityElementsHidden={who.given}>
              <Action variant="text" label="Different amounts" disabled={busy} onPress={change} />
            </View>
          ) : null}
        </>
      }
    >
      <AmountField amount={amount} label="How much did you pay?" autoFocus={!amountPaise} />
      <View style={{ gap: 10 }}>
        <WhatFor value={draft.note} onChange={(note) => update({ note })} date={paidAt} onDate={(date) => update({ paidAt: date })} />
        <Ideas oneRow ideas={IDEAS} value={draft.note} onPick={(note) => update({ note: note === draft.note ? "" : note })} />
      </View>
      <Who who={who} error={error ?? (amountPaise && count && !split ? "This is too small to split." : null)} />
    </Page>
  );
}

/** What it was for, with an icon that follows the words, and the day beside it. */
function WhatFor({ value, onChange, date, onDate }: { value: string; onChange: (text: string) => void; date: Date; onDate: (date: Date) => void }) {
  const colors = useColors();
  const box = useRef<TextInputInstance>(null);
  const day = nearDay(date, new Date());
  return (
    <Pressable accessible={false} onPress={() => box.current?.focus()} style={[sheet, styles.what]}>
      <GroupBadge name={value} size={42} />
      <TextInput
        ref={box}
        accessibilityLabel="What for"
        value={value}
        onChangeText={onChange}
        placeholder="What for?"
        placeholderTextColor={colors.mine}
        selectionColor={colors.bar}
        cursorColor={colors.brand}
        autoCapitalize="sentences"
        maxLength={100}
        returnKeyType="done"
        style={[styles.text, { color: colors.ink }]}
      />
      <Press accessibilityLabel={`Paid: ${day}`} hitSlop={10} onPress={() => openCalendar(date, onDate)}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: colors.accent }}>{day}</Text>
      </Press>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  what: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 10, paddingRight: 20, borderRadius: 26 },
  text: { flex: 1, minHeight: 42, padding: 0, fontSize: 18, fontWeight: "500" },
});
