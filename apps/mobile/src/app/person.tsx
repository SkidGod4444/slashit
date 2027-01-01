import { emailSchema, formatPhone, normalizePhone } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Platform, View } from "react-native";
import { Action } from "../components/action";
import { Card, ListRow, TextRow } from "../components/card";
import { Face } from "../components/faces";
import { PAGE_BADGE, StartBadge } from "../components/group-look";
import { Page } from "../components/screen";
import { api, errorText } from "../lib/api";
import { tell } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { pickContact } from "../lib/pick";
import { useAction } from "../lib/use-action";

/** Adds a friend to the split, or edits one when an id is given. */
export default function PersonScreen() {
  const { id, ...given } = useLocalSearchParams<{ id?: string; name?: string; phone?: string; email?: string }>();
  const router = useRouter();
  const { draft, update } = useDraft();
  const { busy, error, setError, run } = useAction();
  const [name, setName] = useState(given.name ?? "");
  const [phone, setPhone] = useState(given.phone ?? "");
  const [email, setEmail] = useState(given.email ?? "");
  const [choices, setChoices] = useState<string[]>([]);
  // The boxes keep their own text, so a new key is how a picked contact gets into them.
  const [filled, setFilled] = useState(0);

  async function fromContacts() {
    try {
      const contact = await pickContact();
      if (!contact) return;
      if (contact.name) setName(contact.name);
      setPhone(contact.phones.length === 1 ? contact.phones[0]! : "");
      setChoices(contact.phones.length > 1 ? contact.phones : []);
      setFilled((count) => count + 1);
      setError(contact.phones.length ? null : "This contact has no mobile number. You can type one.");
    } catch (problem) {
      tell("Could not open contacts", errorText(problem));
    }
  }

  const save = () =>
    run(async () => {
      const number = phone.trim() ? normalizePhone(phone) : null;
      if (phone.trim() && !number) return setError("Enter a valid phone number, or leave it empty");
      const address = email.trim() ? emailSchema.safeParse(email).data : null;
      if (address === undefined) return setError("Enter an email address like name@example.com, or leave it empty");
      const fields = { name, phone: number, email: address };
      if (id) await api.updatePerson(id, fields);
      else {
        const person = await api.addPerson(fields);
        if (draft && !draft.split.friends.some((friend) => friend.person.id === person.id))
          update({ split: { ...draft.split, friends: [...draft.split.friends, { person, amountPaise: null }] } });
      }
      router.back();
    });

  return (
    <Page close title={id ? "Edit friend" : "New friend"} footer={<Action label={busy ? "Saving" : id ? "Save" : "Add friend"} onPress={save} disabled={busy || !name.trim()} />}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignItems: "center" }}>
        {name.trim() ? <Face name={name.trim()} size={PAGE_BADGE} /> : <StartBadge icon="friend" size={PAGE_BADGE} />}
      </View>
      {Platform.OS === "web" ? null : <Action variant="outlined" label="Choose from contacts" onPress={fromContacts} />}
      {choices.length ? (
        <Card title="Which number?" marked>
          {choices.map((choice) => (
            <ListRow
              key={choice}
              title={formatPhone(choice)}
              onPress={() => {
                setPhone(choice);
                setChoices([]);
                setFilled((count) => count + 1);
              }}
            />
          ))}
        </Card>
      ) : null}
      <Card error={error} help="With their email, they see the split in SlashIt. The number is for WhatsApp.">
        <TextRow key={`name${filled}`} label="Name" defaultValue={name} placeholder="Name" autoCapitalize="words" maxLength={60} onChangeText={setName} />
        <TextRow key={`phone${filled}`} label="Mobile number" defaultValue={phone && formatPhone(phone)} placeholder="Optional" keyboardType="phone-pad" onChangeText={setPhone} />
        <TextRow label="Email" defaultValue={email} placeholder="Optional" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} onChangeText={setEmail} />
      </Card>
    </Page>
  );
}
