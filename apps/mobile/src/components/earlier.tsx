import { formatRupees, splitEarlier, type GroupDetail } from "@slashit/core";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { api, errorText } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { nameList } from "../lib/format";
import { feel } from "../lib/haptics";
import { loadSecret, saveSecret } from "../lib/storage";
import { useAction } from "../lib/use-action";
import { Card } from "./card";
import { Faces } from "./faces";
import { SmallButton } from "./small-button";
import { Text } from "./text";
import { useColors } from "./theme";

const key = (groupId: string) => `earlier.${groupId}`;

/** Offers to split my earlier payments with those who joined the group after them. It goes away for good with either answer. */
export function EarlierCard({ group, onChange, reload }: { group: GroupDetail; onChange: (group: GroupDetail) => void; reload: () => Promise<void> }) {
  const colors = useColors();
  const { busy, run } = useAction();
  /** Whom I left out before, on this phone. Undefined until that is known. */
  const [out, setOut] = useState<string[]>();
  useEffect(() => {
    void loadSecret(key(group.id))
      .catch(() => null)
      .then((saved) => setOut(saved?.split(",") ?? []));
  }, [group.id]);

  const { payments, paid } = group.earlier;
  const late = group.members.filter((member) => !out?.includes(member.userId) && payments.some((payment) => payment.missing.includes(member.userId)));
  if (!out || !late.length) return null;

  const userIds = late.map((member) => member.userId);
  const { paymentIds, paise } = splitEarlier(payments, userIds);
  const names = nameList(late.map((member) => member.name));
  const count = paymentIds.length === 1 ? "1 payment" : `${paymentIds.length} payments`;

  async function split() {
    const titles = nameList(paymentIds.map((id) => group.payments.find((payment) => payment.id === id)?.title ?? "Payment"));
    const kept = !paid ? "" : paid === 1 ? " 1 payment that's already paid back stays as it is." : ` ${paid} payments that are already paid back stay as they are.`;
    if (!(await ask("Split equally?", `${titles}: ${names} will owe you ${formatRupees(paise)}, and everyone else pays less.${kept}`, "Split equally"))) return;
    await run(async () => {
      try {
        onChange(await api.splitEarlier(group.id, { userIds, paymentIds }));
        feel.done();
      } catch (problem) {
        // Someone may have paid in the meantime. Then this card can be gone in a moment, so it is not the place to say so.
        feel.wrong();
        tell("Not split yet", errorText(problem));
        await reload();
      }
    });
  }
  function leaveOut() {
    const all = [...new Set([...out!, ...userIds])];
    feel.tap();
    setOut(all);
    void saveSecret(key(group.id), all.join()).catch(() => {});
  }

  return (
    <Card marked>
      <View style={styles.inside}>
        <View style={styles.row}>
          <Faces people={late} size={46} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: "500", color: colors.ink }}>{`Split earlier payments with ${names}?`}</Text>
            <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{`${formatRupees(paise)} for ${count}`}</Text>
          </View>
        </View>
        <View style={styles.row}>
          <SmallButton filled label={busy ? "Splitting" : "Split equally"} disabled={busy} onPress={split} />
          <SmallButton label="Leave out" name={`Leave ${names} out of earlier payments`} disabled={busy} onPress={leaveOut} />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  inside: { gap: 14, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
});
