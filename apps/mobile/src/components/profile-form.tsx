import { formatPhone, normalizePhone } from "@slashit/core";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { api } from "../lib/api";
import { useMe, useSession } from "../lib/session";
import { useAction } from "../lib/use-action";
import { Action } from "./action";
import { Card, TextRow } from "./card";
import { PhotoPicker } from "./photo-picker";
import { Page } from "./screen";

export function ProfileForm({ title, header, label, children, onSaved }: { title?: string; header?: ReactNode; label: string; children?: ReactNode; onSaved?: () => void }) {
  const me = useMe();
  const { setMe } = useSession();
  const [name, setName] = useState(me.name);
  const [number, setNumber] = useState(me.phone ?? "");
  const [upiId, setUpiId] = useState(me.upiId ?? "");
  const { busy, error, setError, run } = useAction();
  const numberBox = useRef<TextInputInstance>(null);
  const upiBox = useRef<TextInputInstance>(null);

  const complete = [name, number, upiId].every((text) => text.trim());
  const save = () =>
    run(async () => {
      const phone = normalizePhone(number);
      if (!phone) return setError("Enter the 10-digit mobile number that your UPI is linked to");
      await setMe(await api.updateMe({ name, phone, upiId }));
      onSaved?.();
    });

  return (
    <Page title={title} footer={<Action label={busy ? "Saving" : label} onPress={save} disabled={busy || !complete} />}>
      {header}
      {/* The first time, what is needed comes first, so that the keyboard does not cover it. */}
      {header ? null : <PhotoPicker name={name} />}
      <Card error={error} help="Friends you split with use your number for WhatsApp, and your UPI ID to pay you back.">
        <TextRow label="Your name" defaultValue={me.name} placeholder="Name" autoCapitalize="words" autoComplete="name" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => numberBox.current?.focus()} onChangeText={setName} />
        <TextRow input={numberBox} label="UPI number" defaultValue={me.phone ? formatPhone(me.phone) : ""} placeholder="98765 43210" keyboardType="phone-pad" autoComplete="tel" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => upiBox.current?.focus()} onChangeText={setNumber} />
        <TextRow input={upiBox} label="UPI ID" defaultValue={me.upiId ?? ""} placeholder="name@bank" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={() => (complete ? save() : undefined)} onChangeText={setUpiId} />
      </Card>
      {header ? <PhotoPicker name={name} /> : null}
      {children}
    </Page>
  );
}
