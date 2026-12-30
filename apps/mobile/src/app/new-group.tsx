import { useRouter } from "expo-router";
import { useState } from "react";
import { Action } from "../components/action";
import { GroupName } from "../components/group-name";
import { Page } from "../components/screen";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { api } from "../lib/api";
import { feel } from "../lib/haptics";
import { useAction } from "../lib/use-action";

/** Only a name. Friends come in with the link on the next screen. */
export default function NewGroup() {
  const router = useRouter();
  const colors = useColors();
  const { busy, error, run } = useAction();
  const [name, setName] = useState("");
  const make = () =>
    run(async () => {
      const { id } = await api.createGroup(name);
      feel.done();
      router.replace({ pathname: "/group/[id]", params: { id } });
    });
  return (
    <Page close title="New group" footer={<Action label={busy ? "Making it" : "Make group"} disabled={busy || !name.trim()} onPress={make} />}>
      <GroupName autoFocus ideas value={name} onChange={setName} onDone={() => (name.trim() ? make() : undefined)} />
      {error ? <Text accessibilityLiveRegion="polite" style={{ fontSize: 15, textAlign: "center", color: colors.alert }}>{error}</Text> : null}
    </Page>
  );
}
