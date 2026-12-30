import { Redirect, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Action } from "../components/action";
import { CodeBoxes } from "../components/code-boxes";
import { Intro } from "../components/intro";
import { Page } from "../components/screen";
import { useEmailCode } from "../lib/clerk";
import { useSession } from "../lib/session";
import { useAction } from "../lib/use-action";

export default function Verify() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  return email ? <VerifyForm email={email} /> : <Redirect href="/sign-in" />;
}

function VerifyForm({ email }: { email: string }) {
  const { enter } = useSession();
  const { send, check: checkCode } = useEmailCode();
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(30);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const check = (value: string) =>
    run(async () => {
      if (!/^\d{6}$/.test(value)) return setError("Enter the 6-digit code");
      await checkCode(value);
      await enter();
    });

  const resend = () =>
    run(async () => {
      await send(email);
      setCode("");
      setWait(30);
    });

  return (
    <Page
      footer={
        <>
          {/* A whole code is checked by itself, so this is only for trying again. */}
          {code.length === 6 ? <Action label={busy ? "Checking" : "Try again"} onPress={() => check(code)} disabled={busy} /> : null}
          <Action variant="text" label={wait ? `Send a new code in ${wait}s` : "Send a new code"} onPress={resend} disabled={busy || wait > 0} />
        </>
      }
    >
      <Intro title="Enter the code" text={`Sent to ${email}. Check spam too.`} />
      <CodeBoxes
        label="6-digit code"
        length={6}
        value={code}
        error={error}
        onChange={(text) => {
          const value = text.replace(/\D/g, "").slice(0, 6);
          setCode(value);
          if (value.length === 6) void check(value);
        }}
      />
    </Page>
  );
}
