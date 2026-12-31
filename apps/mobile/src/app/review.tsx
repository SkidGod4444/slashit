import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { Action } from "../components/action";
import { AmountField, useAmount } from "../components/amount-field";
import { AmountGuesses } from "../components/amount-guesses";
import { Card, TextRow } from "../components/card";
import { DateRow } from "../components/date-row";
import { NoteField } from "../components/note-field";
import { Notice, SameNotice } from "../components/notice";
import { Page } from "../components/screen";
import { Screenshot } from "../components/screenshot";
import { STATUS_WARNINGS, useDraft, type Draft } from "../lib/draft";
import { feel } from "../lib/haptics";
import { useSame } from "../lib/same";

type Asked = "amount" | "payee" | "date";
const NAMES: Record<Asked, string> = { amount: "the amount", payee: "who you paid", date: "the date" };

/** Says what is still missing, and what happens if it is skipped. */
function missingText(missing: Asked[], readFailed: boolean) {
  const names = missing.map((field) => NAMES[field]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return [
    readFailed ? "Nothing could be read from this image." : `Could not find ${list}.`,
    !missing.includes("amount") ? "Fill in what you know, or skip." : missing.length > 1 ? "Only the amount is needed." : "Please type it in.",
    missing.includes("date") ? "No date means today." : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export default function Review() {
  const { draft, finish } = useDraft();
  // Leaving without saving forgets the payment and deletes the app's copy of the screenshot.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the screen closes
  useEffect(() => finish, []);
  return draft ? <ReviewForm key={draft.id} draft={draft} /> : <Redirect href="/" />;
}

function ReviewForm({ draft }: { draft: Draft }) {
  const router = useRouter();
  const { update } = useDraft();
  const amount = useAmount(draft.amountPaise, (amountPaise) => update({ amountPaise }));
  const same = useSame(draft);
  /** Set by the first try to go on, so that nobody is told off while still typing. */
  const [tried, setTried] = useState(false);
  const refBox = useRef<TextInputInstance>(null);

  const empty = { amount: draft.amountPaise === null, payee: !draft.payee, date: !draft.paidAt };
  // Fields the screenshot did not give are asked for first. The list stays the same while they are being filled in.
  const [asked] = useState(() => (draft.imageUri ? (Object.keys(empty) as Asked[]).filter((field) => empty[field]) : []));
  const missing = asked.filter((field) => empty[field]);
  const digits = draft.upiRef.length;
  const refOk = draft.upiRef === "" || /^\d{12}$/.test(draft.upiRef);

  function next() {
    if (empty.amount) return amount.ask();
    if (!refOk) {
      setTried(true);
      feel.wrong();
      return refBox.current?.focus();
    }
    if (!draft.paidAt) update({ paidAt: new Date() });
    router.push("/split");
  }

  const payee = <TextRow key="payee" label="Paid to" defaultValue={draft.payee} placeholder={asked.includes("payee") ? "Type it, or skip" : "Name or shop"} autoCapitalize="words" maxLength={100} onChangeText={(text) => update({ payee: text })} />;
  const date = <DateRow key="date" value={draft.paidAt} onChange={(paidAt) => update({ paidAt })} />;
  const found = (field: Asked) => !asked.includes(field);
  const warning = draft.status ? STATUS_WARNINGS[draft.status] : undefined;
  return (
    <Page title={draft.editing ? "Edit payment" : draft.imageUri ? "Check payment" : "New payment"} footer={<Action label={missing.some((field) => field !== "amount") ? "Skip and continue" : "Continue"} disabled={same !== null && same.certain && !same.by} onPress={next} />}>
      {warning ? <Notice>{warning}</Notice> : null}
      {same ? <SameNotice same={same} /> : null}
      <AmountField amount={amount} label={!missing.includes("amount") ? "Amount" : draft.amountGuesses.length ? "Tap the right amount, or type it in" : "Amount not found, please type it in"} autoFocus={empty.amount && !draft.imageUri} />
      {draft.amountGuesses.length ? <AmountGuesses guesses={draft.amountGuesses} value={draft.amountPaise} onPick={amount.set} /> : null}
      {draft.imageUri ? <Screenshot source={draft.imageUri} app={draft.sourceApp} text={`${missing.length ? missingText(missing, draft.readFailed) : "Check that it was read correctly."} It is saved. Friends can't see it. SlashIt learns from it to read better.`} /> : null}
      <NoteField value={draft.note} onChange={(note) => update({ note })} />
      {found("payee") && found("date") ? null : (
        <Card marked title="Not found in the picture">
          {found("payee") ? null : payee}
          {found("date") ? null : date}
        </Card>
      )}
      <Card>
        {found("payee") ? payee : null}
        {found("date") ? date : null}
        {/* Nobody types it from memory. It is there to be checked when it came out of a picture. */}
        {draft.imageUri || draft.upiRef ? (
          <TextRow
            input={refBox}
            label="UPI reference"
            defaultValue={draft.upiRef}
            placeholder="Optional"
            keyboardType="number-pad"
            help={refOk ? null : /^\d*$/.test(draft.upiRef) && digits < 12 ? `${digits} of 12 digits` : "It has 12 digits, and nothing else"}
            alert={tried || digits > 12}
            onChangeText={(text) => update({ upiRef: text.replace(/\s/g, "") })}
          />
        ) : null}
      </Card>
    </Page>
  );
}
