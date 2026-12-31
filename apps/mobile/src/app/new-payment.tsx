import { formatRupees } from "@slashit/core";
import { Redirect, useRouter } from "expo-router";
import { useEffect } from "react";
import { Keyboard } from "react-native";
import { Action } from "../components/action";
import { AmountField, useAmount } from "../components/amount-field";
import { NoteField } from "../components/note-field";
import { Page } from "../components/screen";
import { HowTheyPay, useWho, Who } from "../components/who";
import { useDraft, type Draft } from "../lib/draft";
import { feel } from "../lib/haptics";
import { useSaveSplit } from "../lib/save-split";
import { useAction } from "../lib/use-action";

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
  const split = who.equal;
  const custom = draft.split.custom && !who.given && count > 0;

  function next() {
    if (!amountPaise) return amount.ask();
    Keyboard.dismiss();
    if (custom) return void amounts();
    if (!split) return feel.wrong();
    void run(async () => {
      const equal = await who.split();
      await save({ ...draft, ...equal, amountPaise, paidAt }, equal.split.friends.map(({ person }, i) => ({ personId: person.id, amountPaise: split.friendPaise[i]! })));
    });
  }
  const amounts = () =>
    run(async () => {
      update(await who.amounts());
      router.push("/split");
    });

  const label = busy ? "Saving" : !amountPaise ? "Enter the amount" : !count ? (who.way === "group" ? "Choose a group" : "Choose friends") : custom ? "Continue" : `${who.given ? "Save" : "Split"} ${formatRupees(amountPaise)}`;
  return (
    <Page
      title="New payment"
      footer={
        <>
          {split ? <HowTheyPay who={who} draft={draft} onAmounts={amounts} /> : null}
          <Action label={label} disabled={busy} onPress={next} />
        </>
      }
    >
      <AmountField amount={amount} label="How much did you pay?" autoFocus={!amountPaise} />
      <NoteField value={draft.note} onChange={(note) => update({ note })} day={{ date: paidAt, onChange: (date) => update({ paidAt: date }) }} />
      <Who who={who} error={error ?? (amountPaise && count && !split ? "This is too small to split." : null)} />
    </Page>
  );
}
