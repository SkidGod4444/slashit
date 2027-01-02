import { emailSchema } from "@slashit/core";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Action } from "../components/action";
import { Card, TextRow } from "../components/card";
import { Mark } from "../components/home-bar";
import { Intro } from "../components/intro";
import { Page } from "../components/screen";
import { useEmailCode } from "../lib/clerk";
import { openPrivacy } from "../lib/privacy";
import { useAction } from "../lib/use-action";

export default function SignIn() {
  const router = useRouter();
  const [text, setText] = useState("");
  const { send: sendCode } = useEmailCode();
  const { busy, error, setError, run } = useAction();

  const send = () =>
    run(async () => {
      const { data: email } = emailSchema.safeParse(text);
      if (!email) return setError("Enter an email address like name@example.com");
      await sendCode(email);
      router.push({ pathname: "/verify", params: { email } });
    });

  return (
    <Page footer={<Action label={busy ? "Sending code" : "Send code"} onPress={send} disabled={busy} />}>
      <Intro picture={<Mark style={{ width: 84, height: 84, marginLeft: -6 }} />} title="Split a UPI payment from its screenshot" text="You get a code by email. No password." />
      <Card error={error}>
        <TextRow label="Email" placeholder="name@example.com" keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} autoFocus submitBehavior="submit" onChangeText={setText} onSubmitEditing={send} />
      </Card>
      <Action label="What SlashIt keeps about you" variant="text" onPress={() => void openPrivacy()} />
    </Page>
  );
}
