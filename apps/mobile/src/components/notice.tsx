import type { Same } from "@slashit/core";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { sameDetails } from "../lib/same";
import { Press } from "./motion";
import { Text } from "./text";
import { useColors } from "./theme";

/** Something about a payment that needs a second look. */
export function Notice({ children, action, onPress }: { children: ReactNode; action?: string; onPress?: () => void }) {
  const colors = useColors();
  return (
    <View style={[styles.notice, { backgroundColor: `${colors.alert}14` }]}>
      <Text style={{ fontSize: 15, lineHeight: 21, color: colors.alert }}>{children}</Text>
      {action ? (
        <Press hitSlop={10} onPress={onPress}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: colors.accent }}>{action}</Text>
        </Press>
      ) : null}
    </View>
  );
}

/** Says that a payment is, or may be, saved already, with the way to that one. */
export function SameNotice({ same }: { same: Same }) {
  const router = useRouter();
  const { by, certain } = same;
  return (
    <Notice action="Open that payment" onPress={() => router.replace({ pathname: "/payment/[id]", params: { id: same.paymentId } })}>
      {certain && !by ? "This payment is already in SlashIt." : `${by ? `${by} already added this payment` : "This looks like one you already added"}: ${sameDetails(same)}`}
    </Notice>
  );
}

const styles = StyleSheet.create({
  notice: { gap: 8, alignItems: "flex-start", paddingHorizontal: 18, paddingVertical: 14, borderRadius: 20, borderCurve: "continuous" },
});
